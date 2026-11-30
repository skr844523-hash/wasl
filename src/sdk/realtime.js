// Realtime on the Firebase database: live collection watches (what the WebSocket
// "change" notices used to do), presence rooms with automatic disconnect cleanup,
// and per-user notification delivery. No socket server needed — the database pushes.
import { ref, onValue, onDisconnect, set, update, remove, onChildAdded, off } from 'firebase/database'
import { rtdb, fauth } from './firebase'
import { listQueries, myChatIds } from './db'

const uid = () => (fauth.currentUser && fauth.currentUser.uid) || ''

const changeListeners = new Set()
const resyncListeners = new Set()
const notifyListeners = new Set()
const statusListeners = new Set()
let connected = false

function setConnected(v) {
  if (connected === v) return
  connected = v
  for (const f of statusListeners) { try { f(v) } catch { /* ignore */ } }
  if (v) for (const f of resyncListeners) { try { f() } catch { /* ignore */ } }
}

/* connection state: the database's own .info/connected */
let connWatched = false
function watchConnection() {
  if (connWatched) return
  connWatched = true
  onValue(ref(rtdb, '.info/connected'), (snap) => setConnected(!!snap.val()))
}

/* collection watches: ref-counted onValue per path, emitting { t:'change', collection } */
const watches = new Map() // path -> { refs, collection, ref }

// "My chats" = my index list plus each chat row; a change to either is a change to the list.
function watchMyChats(key, collection) {
  const w = { refs: 1, collection, unsubs: [], rows: new Map() }
  const fire = () => { for (const f of changeListeners) { try { f({ t: 'change', collection }) } catch { /* ignore */ } } }
  const idxRef = ref(rtdb, 'shared/wasl_chatidx/' + uid())
  let idxFirst = true
  const idxUnsub = onValue(idxRef, (snap) => {
    const ids = Object.keys(snap.val() || {})
    for (const id of ids) {
      if (w.rows.has(id)) continue
      let first = true
      const un = onValue(ref(rtdb, 'shared/wasl_chats/' + id), () => { if (first) { first = false; return } fire() }, () => {})
      w.rows.set(id, un)
    }
    if (idxFirst) { idxFirst = false; return }
    fire()
  }, () => {})
  w.unsubs.push(idxUnsub, () => { for (const u of w.rows.values()) { try { u() } catch { /* ignore */ } } w.rows.clear() })
  watches.set(key, w)
  return () => {
    w.refs--
    if (w.refs <= 0) { for (const u of w.unsubs) { try { u() } catch { /* ignore */ } } watches.delete(key) }
  }
}

export function watchCollection(collection, shared = true, filters = {}) {
  const me = uid()
  if (!me || !collection) return () => {}
  watchConnection()
  const path = shared ? 'shared/' + collection : 'users/' + me + '/' + collection
  // watch exactly what the screen reads, so the rules allow it and nothing extra is downloaded
  const key = path + '|' + JSON.stringify(filters || {})
  let w = watches.get(key)
  if (!w) {
    if (shared && collection === 'wasl_chats' && !Object.keys(filters || {}).length) return watchMyChats(key, collection)
    const sources = shared ? listQueries(path, filters || {}, {}) : [ref(rtdb, path)]
    w = { refs: 0, collection, unsubs: [], first: sources.length }
    for (const src of sources) {
      let firstSeen = false
      w.unsubs.push(onValue(src, () => {
        // the first snapshot is the initial load (useLive fetches anyway); later ones are changes
        if (!firstSeen) { firstSeen = true; return }
        for (const f of changeListeners) { try { f({ t: 'change', collection }) } catch { /* ignore */ } }
      }, () => {}))
    }
    watches.set(key, w)
  }
  w.refs++
  return () => {
    w.refs--
    if (w.refs <= 0) { for (const u of w.unsubs) { try { u() } catch { /* ignore */ } } watches.delete(key) }
  }
}

/* notification delivery: rows under notifications/{uid}, removed once delivered */
let notifyWatch = null
function watchNotifications() {
  const me = uid()
  if (!me || notifyWatch === me) return
  notifyWatch = me
  const nref = ref(rtdb, 'notifications/' + me)
  onChildAdded(nref, (snap) => {
    const n = snap.val()
    if (!n) return
    remove(ref(rtdb, 'notifications/' + me + '/' + snap.key)).catch(() => {})
    for (const f of notifyListeners) { try { f({ t: 'notify', ...n }) } catch { /* ignore */ } }
  })
}

export function startRealtime() { watchConnection(); watchNotifications() }
export function stopRealtime() { /* the database client manages its own socket */ }

export const onChange = (fn) => { changeListeners.add(fn); return () => changeListeners.delete(fn) }
export const onResync = (fn) => { resyncListeners.add(fn); return () => resyncListeners.delete(fn) }
export const onNotify = (fn) => { notifyListeners.add(fn); return () => notifyListeners.delete(fn) }
export const onStatus = (fn) => { statusListeners.add(fn); fn(connected); watchConnection(); return () => statusListeners.delete(fn) }
export const isConnected = () => connected

const FRESH_MS = 75 * 1000   // a presence entry without a heartbeat for this long is not "online"
const BEAT_MS = 25 * 1000

export const realtime = {
  /**
   * Join a presence room. info is shared with everyone in the room (who is online, who is typing).
   * The entry is (re)written whenever the connection is (re)established, removed by the server the
   * moment the socket drops, removed by us as soon as the app goes to the background, kept fresh by
   * a heartbeat, and ignored by readers when the heartbeat stops.
   */
  presence(room, info = {}) {
    const me = uid()
    watchConnection()
    const listeners = new Set()
    const myRef = me ? ref(rtdb, 'presence/' + room + '/' + me) : null
    const roomRef = ref(rtdb, 'presence/' + room)
    let dead = false
    let paused = false
    let connUnsub = null
    let beat = null
    let last = {}
    let cur = { ...info }

    const emit = () => {
      if (dead) return
      const cutoff = Date.now() - FRESH_MS
      const users = Object.values(last).filter((u) => u && u.at && u.at > cutoff)
      for (const cb of listeners) { try { cb(users) } catch { /* ignore */ } }
    }
    const announce = () => {
      if (!myRef || dead || paused) return
      set(myRef, { ...cur, uid: me, at: Date.now() }).catch(() => {})
      onDisconnect(myRef).remove().catch(() => {})
    }

    if (myRef) {
      connUnsub = onValue(ref(rtdb, '.info/connected'), (snap) => { if (snap.val()) announce() })
      beat = setInterval(() => {
        if (dead || paused) return
        if (myRef) update(myRef, { at: Date.now() }).catch(() => {})
        emit()
      }, BEAT_MS)
    }
    const unsub = onValue(roomRef, (snap) => { last = snap.val() || {}; emit() }, () => {})

    return {
      onSync(cb) { listeners.add(cb); return () => listeners.delete(cb) },
      updateInfo(next) {
        cur = { ...cur, ...next }
        if (myRef && !paused) update(myRef, { ...next, uid: me, at: Date.now() }).catch(() => {})
      },
      /** app went to the background: leave right away instead of waiting for the socket to time out */
      pause() {
        if (paused || dead) return
        paused = true
        if (myRef) { try { onDisconnect(myRef).cancel() } catch { /* ignore */ } remove(myRef).catch(() => {}) }
      },
      resume() {
        if (!paused || dead) return
        paused = false
        announce()
      },
      leave() {
        dead = true
        listeners.clear()
        try { unsub() } catch { /* ignore */ }
        try { connUnsub && connUnsub() } catch { /* ignore */ }
        if (beat) clearInterval(beat)
        if (myRef) {
          try { onDisconnect(myRef).cancel() } catch { /* ignore */ }
          remove(myRef).catch(() => {})
        }
      },
    }
  },
}
