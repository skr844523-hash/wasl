// Realtime on the Firebase database: live collection watches (what the WebSocket
// "change" notices used to do), presence rooms with automatic disconnect cleanup,
// and per-user notification delivery. No socket server needed — the database pushes.
import { ref, onValue, onDisconnect, set, update, remove, onChildAdded, off } from 'firebase/database'
import { rtdb, fauth } from './firebase'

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

export function watchCollection(collection, shared = true) {
  const me = uid()
  if (!me || !collection) return () => {}
  watchConnection()
  const path = shared ? 'shared/' + collection : 'users/' + me + '/' + collection
  let w = watches.get(path)
  if (!w) {
    w = { refs: 0, collection, ref: ref(rtdb, path), first: true }
    w.unsub = onValue(w.ref, () => {
      // the first snapshot is the initial load (useLive fetches anyway); later ones are changes
      if (w.first) { w.first = false; return }
      for (const f of changeListeners) { try { f({ t: 'change', collection }) } catch { /* ignore */ } }
    }, () => {})
    watches.set(path, w)
  }
  w.refs++
  return () => {
    w.refs--
    if (w.refs <= 0) { try { w.unsub() } catch { /* ignore */ } watches.delete(path) }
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

export const realtime = {
  /** Join a presence room. info is shared with everyone in the room (who is online, who is typing). */
  presence(room, info = {}) {
    const me = uid()
    watchConnection()
    const listeners = new Set()
    const myRef = me ? ref(rtdb, 'presence/' + room + '/' + me) : null
    const roomRef = ref(rtdb, 'presence/' + room)
    let dead = false

    if (myRef) {
      set(myRef, { ...info, uid: me, at: Date.now() }).catch(() => {})
      onDisconnect(myRef).remove().catch(() => {})
    }
    const unsub = onValue(roomRef, (snap) => {
      if (dead) return
      const v = snap.val() || {}
      // fresh entries only: a leftover older than 3h is stale, not present
      const cutoff = Date.now() - 3 * 3600 * 1000
      const users = Object.values(v).filter((u) => u && (!u.at || u.at > cutoff))
      for (const cb of listeners) { try { cb(users) } catch { /* ignore */ } }
    }, () => {})

    return {
      onSync(cb) { listeners.add(cb); return () => listeners.delete(cb) },
      updateInfo(next) {
        if (myRef) update(myRef, { ...next, uid: me, at: Date.now() }).catch(() => {})
      },
      leave() {
        dead = true
        listeners.clear()
        try { unsub() } catch { /* ignore */ }
        if (myRef) {
          try { onDisconnect(myRef).cancel() } catch { /* ignore */ }
          remove(myRef).catch(() => {})
        }
      },
    }
  },
}
