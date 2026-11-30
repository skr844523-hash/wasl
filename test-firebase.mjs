// Live end-to-end test of the WASL Firebase backend against the owner's project.
// Creates a throwaway account, exercises every seam, then removes its data.
import { initializeApp, deleteApp } from 'firebase/app'
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, deleteUser,
} from 'firebase/auth'
import { getDatabase, ref, get, set, update, remove, push, onValue } from 'firebase/database'
import { getStorage, ref as sref, uploadBytes, getDownloadURL } from 'firebase/storage'

const firebaseConfig = {
  apiKey: 'AIzaSyDgg24OUQmYpmwTSBOBEd8mn6qjmmNRrKc',
  authDomain: 'wasl-5adea.firebaseapp.com',
  databaseURL: 'https://wasl-5adea-default-rtdb.firebaseio.com',
  projectId: 'wasl-5adea',
  storageBucket: 'wasl-5adea.firebasestorage.app',
  messagingSenderId: '354579820313',
  appId: '1:354579820313:web:885714fc38cfa1e0a91f88',
}

const stamp = Date.now()
const EMAIL = `wasl-test-${stamp}@example.com`
const PASS = 'test-pass-' + stamp

const results = []
const ok = (name, extra = '') => { results.push(['PASS', name, extra]); console.log('PASS', name, extra) }
const bad = (name, e) => { results.push(['FAIL', name, String((e && e.code) || (e && e.message) || e)]); console.log('FAIL', name, String((e && e.code) || (e && e.message) || e)) }

const app = initializeApp(firebaseConfig)
const auth = getAuth(app)
const db = getDatabase(app)
const storage = getStorage(app)

let uid = ''
const cleanup = []

async function main() {
  // 1. sign up
  try {
    const res = await createUserWithEmailAndPassword(auth, EMAIL, PASS)
    uid = res.user.uid
    ok('auth.signUp', uid)
  } catch (e) { bad('auth.signUp', e); return finish() }

  // 2. first account claims admin
  try {
    const snap = await get(ref(db, 'admins'))
    if (!snap.exists()) await set(ref(db, 'admins/' + uid), true)
    const v = (await get(ref(db, 'admins/' + uid))).val()
    if (v === true) { ok('admin.claim') } else { bad('admin.claim', new Error('value=' + v)) }
    cleanup.push(['admins/' + uid])
  } catch (e) { bad('admin.claim', e) }

  // 3. profile row
  try {
    await set(ref(db, 'shared/wasl_profiles/' + uid), {
      userId: uid, username: 'tester' + stamp, displayName: 'Test User', bio: '', avatarUrl: '',
      _vis: 'public', _cr: uid, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    })
    ok('db.profile.write')
    cleanup.push(['shared/wasl_profiles/' + uid])
  } catch (e) { bad('db.profile.write', e) }

  // 4. group + chat + message
  let gid = ''
  try {
    gid = push(ref(db, 'groups')).key
    await set(ref(db, 'groups/' + gid), {
      name: 'Test', closed: true, owner: uid, createdAt: new Date().toISOString(),
      members: { [uid]: true }, admins: { [uid]: true },
    })
    ok('social.createGroup', gid)
    cleanup.push(['groups/' + gid])
  } catch (e) { bad('social.createGroup', e) }

  if (gid) {
    try {
      const chatId = 'dm_test_' + stamp
      await set(ref(db, 'shared/wasl_chats/' + chatId), {
        type: 'dm', title: 'T', members: [uid], _g: gid, _vis: 'group', _cr: uid,
        lastMessageAt: new Date().toISOString(), lastMessageText: '', lastSenderId: '',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      })
      const mid = push(ref(db, 'shared/wasl_messages')).key
      await set(ref(db, 'shared/wasl_messages/' + mid), {
        chatId, senderId: uid, senderName: 'Test User', type: 'text', text: 'hello world',
        _g: gid, _vis: 'group', _cr: uid, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      })
      ok('chat.write')
      cleanup.push(['shared/wasl_chats/' + chatId], ['shared/wasl_messages/' + mid])
      // read back through a query like the app does
      const { query, orderByChild, equalTo } = await import('firebase/database')
      const q = query(ref(db, 'shared/wasl_messages'), orderByChild('chatId'), equalTo(chatId))
      const rows = (await get(q)).val() || {}
      const hit = Object.values(rows).find((r) => r.text === 'hello world')
      if (hit) { ok('chat.queryRead') } else { bad('chat.queryRead', new Error('empty')) }
    } catch (e) { bad('chat.write', e) }
  }

  // 5. presence + onDisconnect
  try {
    await set(ref(db, 'presence/wasl_online/' + uid), { uid, name: 'Test', at: Date.now() })
    const v = (await get(ref(db, 'presence/wasl_online/' + uid))).val()
    if (v && v.uid === uid) { ok('presence.write') }
    cleanup.push(['presence/wasl_online/' + uid])
  } catch (e) { bad('presence.write', e) }

  // 6. notification row
  try {
    const nref = push(ref(db, 'notifications/' + uid))
    await set(nref, { title: 't', body: 'b', url: '', icon: '', from: uid, at: Date.now() })
    ok('notify.write')
    cleanup.push(['notifications/' + uid + '/' + nref.key])
  } catch (e) { bad('notify.write', e) }

  // 7. private prefs
  try {
    await set(ref(db, 'users/' + uid + '/wasl_prefs/settings'), { wallpaper: 'aurora' })
    ok('db.private.write')
    cleanup.push(['users/' + uid])
  } catch (e) { bad('db.private.write', e) }

  // 8. storage upload
  try {
    const r = sref(storage, 'uploads/' + uid + '/test_' + stamp + '.txt')
    await uploadBytes(r, new Blob(['wasl test']), { contentType: 'text/plain' })
    const url = await getDownloadURL(r)
    ok('storage.upload', url.slice(0, 60) + '…')
  } catch (e) { bad('storage.upload', e) }

  // 9. sign in again (password flow)
  try {
    await signInWithEmailAndPassword(auth, EMAIL, PASS)
    ok('auth.signIn')
  } catch (e) { bad('auth.signIn', e) }

  await finish()
}

async function finish() {
  for (const [path] of cleanup.reverse()) {
    try { await remove(ref(db, path)) } catch { /* best effort */ }
  }
  try { if (auth.currentUser) await deleteUser(auth.currentUser) } catch { /* best effort */ }
  const failed = results.filter(([s]) => s === 'FAIL')
  console.log('\n==== SUMMARY:', results.length - failed.length, 'passed,', failed.length, 'failed')
  for (const [s, n, x] of results) console.log(s, n, x || '')
  process.exit(failed.length ? 1 : 0)
}

main().catch((e) => { console.error('FATAL', e); process.exit(2) })
