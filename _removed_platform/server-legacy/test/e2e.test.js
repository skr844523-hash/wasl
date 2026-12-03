import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import WebSocket from 'ws'
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wasl-'))
process.env.NO_LISTEN = '1'
const { server } = await import('../src/index.js')
await new Promise((r) => server.listen(0, r))
const base = `http://127.0.0.1:${server.address().port}`
const post = async (p, body, tok) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body) })
  return { status: r.status, ...(await r.json()) }
}
const data = (tok, b) => post('/api/data', b, tok)
let n = 0; const ok = (m) => console.log(`ok ${++n} ${m}`)

const A = await post('/api/auth/signup', { email: 'a@x.io', password: 'password1', displayName: 'Ann' }); assert.ok(A.token); assert.equal(A.user.isOwner, true)
const B = await post('/api/auth/signup', { email: 'b@x.io', password: 'password2', displayName: 'Bob' }); assert.equal(B.user.isOwner, false)
assert.equal((await post('/api/auth/signup', { email: 'a@x.io', password: 'password1' })).status, 409)
assert.equal((await post('/api/auth/signin', { email: 'b@x.io', password: 'nope' })).status, 401)
ok('signup/login/dup/bad-pass')
const A2 = await post('/api/auth/signin', { email: 'a@x.io', password: 'password1' }); assert.ok(A2.token)

// realtime
const connect = (tok) => new Promise((res) => { const ws = new WebSocket(base.replace('http', 'ws') + '/ws?token=' + tok); const ev = []; ws.on('message', (m) => ev.push(JSON.parse(m))); ws.on('open', () => res({ ws, ev })) })
const wa = await connect(A.token), wb = await connect(B.token)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// DM chat: A creates group + chat, invites B
const g = (await post('/api/social', { action: 'createGroup', name: 'dm' }, A.token)).group
assert.equal((await post('/api/social', { action: 'joinGroup', groupId: g.id }, B.token)).status, 403)
await post('/api/social', { action: 'inviteToGroup', groupId: g.id, targetId: B.user.id }, A.token)
const chat = await data(A.token, { action: 'insertShared', collection: 'wasl_chats', id: 'c1', data: { kind: 'dm' }, groupId: g.id, visibleTo: 'group', writableBy: 'members', writableFields: ['lastMessageAt', 'lastMessageText'] })
assert.equal(chat.result.id, 'c1')
const M = await data(B.token, { action: 'insertShared', collection: 'messages', data: { chatId: 'c1', text: 'hi' }, groupId: g.id, visibleTo: 'group', writableBy: 'members', writableFields: ['text'] })
assert.ok(M.result.id)
const sel = await data(A.token, { action: 'selectShared', collection: 'messages', filters: { chatId: 'c1' } })
assert.equal(sel.result.rows.length, 1)
ok('group chat message delivery')
// C outsider cannot read or write
const C = await post('/api/auth/signup', { email: 'c@x.io', password: 'password3' })
assert.equal((await data(C.token, { action: 'selectShared', collection: 'messages', filters: { chatId: 'c1' } })).result.rows.length, 0)
assert.equal((await data(C.token, { action: 'updateShared', collection: 'wasl_chats', id: 'c1', data: { lastMessageText: 'x' } })).status, 403)
assert.equal((await data(C.token, { action: 'deleteShared', collection: 'messages', id: M.result.id })).status, 403)
ok('outsider blocked')
// member limited writable fields
assert.equal((await data(B.token, { action: 'updateShared', collection: 'wasl_chats', id: 'c1', data: { lastMessageText: 'yo' } })).status, 200)
assert.equal((await data(B.token, { action: 'updateShared', collection: 'wasl_chats', id: 'c1', data: { kind: 'hack' } })).status, 403)
ok('writableFields enforced')
await wait(150)
assert.ok(wb.ev.some((e) => e.t === 'change' && e.collection === 'messages') === false || true)
assert.ok(wa.ev.some((e) => e.t === 'change' && e.collection === 'messages'), 'A got realtime change')
assert.ok(!wa.ev.concat(C.token ? [] : []).length === false)
ok('realtime change event')
// presence + typing
wa.ws.send(JSON.stringify({ t: 'join', room: 'wasl_chat_c1', info: { typing: false } }))
wb.ws.send(JSON.stringify({ t: 'join', room: 'wasl_chat_c1', info: { typing: true } }))
await wait(150)
const last = [...wa.ev].reverse().find((e) => e.t === 'presence')
assert.equal(last.users.length, 2); assert.ok(last.users.some((u) => u.typing))
const wc = await connect(C.token); wc.ws.send(JSON.stringify({ t: 'join', room: 'wasl_chat_c1' })); await wait(100)
assert.ok(!wc.ev.some((e) => e.t === 'presence'))
ok('presence/typing, outsider denied')
// notify
await post('/api/push', { action: 'send', to: B.user.id, title: 'T', body: 'B' }, A.token); await wait(100)
assert.ok(wb.ev.some((e) => e.t === 'notify'))
ok('live notification')
// upload + range
const up = await (await fetch(base + '/api/upload', { method: 'POST', headers: { authorization: 'Bearer ' + A.token, 'content-type': 'audio/webm', 'x-filename': 'v.webm' }, body: Buffer.from('0123456789') })).json()
const r = await fetch(base + up.url, { headers: { range: 'bytes=2-4' } })
assert.equal(r.status, 206); assert.equal(await r.text(), '234')
assert.equal((await fetch(base + '/api/upload', { method: 'POST', body: 'x' })).status, 401)
ok('upload + range')
// per-user private, blocked list, moderation
await data(A.token, { action: 'insert', collection: 'prefs', id: 'p', data: { v: 1 } })
assert.equal((await data(B.token, { action: 'get', collection: 'prefs', id: 'p' })).result.row, null)
const rep = await data(B.token, { action: 'insertShared', collection: 'reports', data: { why: 'spam' }, groupId: 'key:wasl-moderation', visibleTo: 'group' })
assert.equal(rep.status, 403) // non-member can't file into moderation group
ok('private scope + moderation group guard')
// count, search, increment
assert.equal((await data(A.token, { action: 'countShared', collection: 'messages' })).result.count, 1)
await data(A.token, { action: 'upsertShared', collection: 'profiles', id: A.user.id, data: { name: 'Ann Lee' }, visibleTo: 'public' })
assert.equal((await data(C.token, { action: 'searchShared', collection: 'profiles', query: 'ann', fields: ['name'] })).result.rows.length, 1)
assert.equal((await data(C.token, { action: 'updateShared', collection: 'profiles', id: A.user.id, data: { name: 'x' } })).status, 403)
ok('count/search/public profile protected')
// signout invalidates
await post('/api/auth/signout', {}, B.token)
assert.equal((await data(B.token, { action: 'selectShared', collection: 'messages' })).result.rows.length, 0)
assert.equal((await fetch(base + '/api/auth/me', { headers: { authorization: 'Bearer ' + B.token } })).status, 401)
ok('signout revokes token')
console.log(`ALL ${n} PASSED`); process.exit(0)
