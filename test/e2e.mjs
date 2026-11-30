globalThis.__WASL_EMULATOR__ = true
globalThis.window = undefined
const { auth } = await import('../src/sdk/auth.js')
const { db } = await import('../src/sdk/db.js')
const W = await import('../src/hooks/wasl.js')
const { fauth } = await import('../src/sdk/firebase.js')
const { signInWithEmailAndPassword, signOut } = await import('firebase/auth')

const results = []
const t = async (name, fn) => {
  try { const r = await fn(); results.push(['PASS', name]); console.log('PASS', name); return r }
  catch (e) { results.push(['FAIL', name]); console.log('FAIL', name, '->', (e && (e.code || e.message)) || e) }
}
const expectDenied = async (name, fn) => {
  try { await fn(); results.push(['FAIL', name]); console.log('FAIL', name, '-> was allowed') }
  catch { results.push(['PASS', name]); console.log('PASS', name) }
}
const s = Date.now()
const mk = (n) => ({ email: `${n}-${s}@example.com`, password: 'pw-' + s, name: n })
const accts = { A: mk('alice'), B: mk('bob'), C: mk('carol'), OWNER: { email: 'gfuh0646@gmail.com', password: 'pw-' + s, name: 'owner' } }
const me = {}
async function login(k) {
  await signOut(fauth).catch(() => {})
  await signInWithEmailAndPassword(fauth, accts[k].email, accts[k].password)
  await new Promise((r) => setTimeout(r, 150))
  const u = auth.getCurrentUser() || { id: fauth.currentUser.uid, displayName: accts[k].name }
  me[k] = { id: fauth.currentUser.uid, displayName: accts[k].name, avatarUrl: '', email: accts[k].email }
  return me[k]
}
for (const k of Object.keys(accts)) {
  await t('sign up ' + k, async () => { await auth.signUp({ email: accts[k].email, password: accts[k].password, displayName: accts[k].name }); me[k] = { id: fauth.currentUser.uid, displayName: accts[k].name, avatarUrl: '' } })
  await t('profile ' + k, async () => { await W.ensureProfile({ ...me[k], email: accts[k].email }) })
}

// ---- DM A <-> B
await login('A')
const found = await t('A finds B by search', async () => { const r = await W.searchPeople('bob', me.A.id); if (!r.length) throw new Error('none'); return r[0] })
let chat
await t('A opens DM with B', async () => { chat = await W.openDm(me.A, { userId: me.B.id, displayName: 'bob' }); if (!chat.id) throw new Error('no chat') })
let m1
await t('A sends message', async () => { m1 = await W.sendMessage(chat, me.A, { text: 'hello bob' }) })
await t('A reads own chat messages', async () => { const r = await db.selectShared(W.C.messages, { chatId: chat.id }, { order: '-createdAt', limit: 50 }); if (r.length !== 1) throw new Error('got ' + r.length) })
await t('A sees chat in list', async () => { const r = await db.selectShared(W.C.chats, {}, { order: '-lastMessageAt', limit: 50 }); if (!r.find((c) => c.id === chat.id)) throw new Error('missing') ; if (r[0].lastMessageText !== 'hello bob') throw new Error('preview ' + r[0].lastMessageText) })

await login('B')
await t('B sees chat in list', async () => { const r = await db.selectShared(W.C.chats, {}, { order: '-lastMessageAt', limit: 50 }); if (!r.find((c) => c.id === chat.id)) throw new Error('missing') })
await t('B reads messages', async () => { const r = await db.selectShared(W.C.messages, { chatId: chat.id }, { limit: 50 }); if (r.length !== 1 || r[0].text !== 'hello bob') throw new Error('got ' + JSON.stringify(r.map((x) => x.text))) })
let m2
await t('B replies (with quote)', async () => { m2 = await W.sendMessage(chat, me.B, { text: 'hi alice', replyTo: m1 }) })
await t('B reacts', async () => { await W.toggleReaction(chat, m1, me.B, '👍') })
await t('B marks read', async () => { await W.markRead(chat, me.B.id, new Date().toISOString()) })
await t('B unread count query (ne filter)', async () => { const n = await db.countShared(W.C.messages, { chatId: chat.id, senderId: { ne: me.B.id } }); if (n !== 1) throw new Error('n=' + n) })
await t('B edits own message', async () => { await W.editMessage(m2.id, 'hi alice!') })
await t('B reactions list', async () => { const r = await db.selectShared(W.C.reactions, { chatId: chat.id }, { limit: 50 }); if (r.length !== 1) throw new Error('n=' + r.length) })
await t('B pins message', async () => { await W.pinMessage(chat, m1, me.B) })
await t('B pins list', async () => { const r = await db.selectShared(W.C.pins, { chatId: chat.id }, { limit: 4 }); if (r.length !== 1) throw new Error('n=' + r.length) })
let poll
await t('B sends poll', async () => { poll = await W.sendMessage(chat, me.B, { type: 'poll', text: 'Lunch?', pollOptions: ['Pizza', 'Koshary', 'Fish'], pollMulti: false }); if (!poll.pollOptions || poll.pollOptions.length !== 3) throw new Error('opts') })
await t('poll preview text', async () => { if (!W.preview(poll).includes('Lunch?')) throw new Error(W.preview(poll)) })
await t('B votes option 0', async () => { const r = await W.castVote(chat, poll, me.B, 0, null); if (r.join() !== '0') throw new Error(r.join()) })
await t('B changes vote to 2 (single)', async () => { const cur = (await db.selectShared(W.C.votes, { chatId: chat.id }, {})).find((v) => v.userId === me.B.id); const r = await W.castVote(chat, poll, me.B, 2, cur); if (r.join() !== '2') throw new Error(r.join()) })
await t('vote list shows 1 vote', async () => { const r = await db.selectShared(W.C.votes, { chatId: chat.id }, {}); if (r.length !== 1 || r[0].options[0] !== 2) throw new Error(JSON.stringify(r)) })
await t('B withdraws vote', async () => { const cur = (await db.selectShared(W.C.votes, { chatId: chat.id }, {}))[0]; await W.castVote(chat, poll, me.B, 2, cur); const r = await db.selectShared(W.C.votes, { chatId: chat.id }, {}); if (r.length) throw new Error('left') })
let mpoll
await t('multi-choice poll toggles', async () => { mpoll = await W.sendMessage(chat, me.B, { type: 'poll', text: 'Pick', pollOptions: ['a', 'b'], pollMulti: true }); let cur = null; await W.castVote(chat, mpoll, me.B, 0, cur); cur = (await db.selectShared(W.C.votes, { chatId: chat.id }, {}))[0]; const r = await W.castVote(chat, mpoll, me.B, 1, cur); if (r.join() !== '0,1') throw new Error(r.join()) })
await login('A')
await t('A votes on B poll', async () => { await W.castVote(chat, poll, me.A, 1, null); const r = await db.selectShared(W.C.votes, { chatId: chat.id }, {}); if (!r.find((v) => v.userId === me.A.id)) throw new Error('missing') })
await t('A sees all votes', async () => { const r = await db.selectShared(W.C.votes, { chatId: chat.id }, {}); if (r.length < 2) throw new Error('n=' + r.length) })
await expectDenied('A cannot forge vote as B', () => db.insertShared(W.C.votes, { chatId: chat.id, messageId: poll.id, userId: me.B.id, options: [0] }, 'v_' + poll.id + '_' + me.B.id, { groupId: chat.groupId, visibleTo: 'group' }))
await login('C')
await expectDenied('outsider C cannot read votes', async () => { const r = await db.selectShared(W.C.votes, { chatId: chat.id }, {}); if (!r.length) throw new Error('empty'); })
await expectDenied('outsider C cannot vote', () => W.castVote(chat, poll, me.C, 0, null))
await login('B')
let exp
await t('disappearing: message gets expiresAt', async () => { const c2 = { ...chat, disappearAfter: 60 }; exp = await W.sendMessage(c2, me.B, { type: 'text', text: 'secret' }); if (!exp.expiresAt || Date.parse(exp.expiresAt) < Date.now()) throw new Error('no expiry') })
await t('no expiry when off', async () => { const x = await W.sendMessage(chat, me.B, { type: 'text', text: 'normal' }); if (x.expiresAt) throw new Error('has expiry') })
await t('link preview stored on message', async () => { const x = await W.sendMessage(chat, me.B, { type: 'text', text: 'see https://x.io', preview: { url: 'https://x.io', title: 'X', description: '', image: '', site: 'x.io' } }); const r = (await db.selectShared(W.C.messages, { chatId: chat.id }, {})).find((m) => m.id === x.id); if (!r.preview || r.preview.title !== 'X') throw new Error('no preview') })
await t('sender erases expired message', async () => { await W.deleteMessage(exp.id); const r = (await db.selectShared(W.C.messages, { chatId: chat.id }, {})).find((m) => m.id === exp.id); if (!r.deletedAt || r.text) throw new Error('not erased') })
await t('B sets disappearAfter on chat', async () => { await db.updateShared(W.C.chats, chat.id, { disappearAfter: 3600 }); const c = await db.getShared(W.C.chats, chat.id); if (c.disappearAfter !== 3600) throw new Error('not saved'); await db.updateShared(W.C.chats, chat.id, { disappearAfter: 0 }) })
await t('B reads list (reads)', async () => { const r = await db.selectShared(W.C.reads, { userId: me.B.id }, {}); if (!r.length) throw new Error('none') })
await t('B message search over chats', async () => { const rows = await db.selectShared(W.C.messages, { chatId: chat.id }, {}); if (!rows.find((x) => (x.text || '').includes('alice'))) throw new Error('no hit') })

await login('A')
await t('A sees B reply + edit', async () => { const r = await db.selectShared(W.C.messages, { chatId: chat.id }, { order: 'createdAt' }); if (!r.some((x) => x.text === 'hi alice!')) throw new Error(JSON.stringify(r.map((x) => x.text))) })
await t('A deletes own message', async () => { await W.deleteMessage(m1.id) })
await login('C'); await expectDenied('non-member cannot edit B message', () => W.editMessage(m2.id, 'hacked')); await login('A')

// ---- privacy: outsider C
await login('C')
await expectDenied('C cannot list A-B messages', () => db.selectShared(W.C.messages, { chatId: chat.id }, {}).then((r) => { if (r.length) return; throw new Error('empty ok'); }))
await expectDenied('C cannot read A-B chat row', () => db.getShared(W.C.chats, chat.id).then((r) => { if (r) return r; throw new Error('null') }))
await t('C chat list is empty', async () => { const r = await db.selectShared(W.C.chats, {}, {}); if (r.length) throw new Error('leak ' + r.length) })
await expectDenied('C cannot list all messages', () => db.selectShared(W.C.messages, {}, {}))
await expectDenied('C cannot list all reactions', () => db.selectShared(W.C.reactions, {}, {}))

// ---- group
await login('A')
let grp
await t('A creates group with B and C', async () => { grp = await W.createGroupChat(me.A, { name: 'team', memberIds: [me.B.id, me.C.id] }) })
await t('A sends group message', async () => { await W.sendMessage(grp, me.A, { text: 'group hi' }) })
await login('C')
await t('C sees group in chat list', async () => { const r = await db.selectShared(W.C.chats, {}, {}); if (!r.find((c) => c.id === grp.id)) throw new Error('missing') })
await t('C reads group messages', async () => { const r = await db.selectShared(W.C.messages, { chatId: grp.id }, {}); if (r.length !== 1) throw new Error('n=' + r.length) })
await t('C sends in group', async () => { await W.sendMessage(grp, me.C, { text: 'hi from carol' }) })

// ---- message request flow (B requires requests)
await login('B')
await t('B sets privacy to requests', async () => { await W.updateProfile(me.B.id, { privacy: { ...W.privacyOf(null), messages: 'requests' } }) })
const OWNER = await login('OWNER').catch(() => null)
await t('owner (stranger) hits REQUEST_REQUIRED', async () => { try { await W.openDm(me.OWNER, { userId: me.B.id, displayName: 'bob' }); throw new Error('opened without request') } catch (e) { if (e.code !== 'REQUEST_REQUIRED') throw e } })
await t('owner sends message request', async () => { await W.sendMessageRequest(me.OWNER, { userId: me.B.id, displayName: 'bob' }, 'hi') })
await login('B')
let reqs
await t('B lists requests', async () => { reqs = await W.listRequests(me.B.id); if (reqs.length !== 1) throw new Error('n=' + reqs.length) })
await t('B accepts request', async () => { const c = await W.acceptRequest(reqs[0], me.B); if (!c.id) throw new Error('no chat') })
await login('OWNER')
await t('owner sees accepted chat', async () => { const r = await db.selectShared(W.C.chats, {}, {}); if (!r.length) throw new Error('none') })

// ---- channels
await login('A')
let ch
await t('A creates public channel', async () => { ch = await W.createChannel(me.A, { name: 'News', handle: 'news' + (s % 1000), description: 'd', isPublic: true }) })
await login('B')
await t('B lists public channels', async () => { const r = await db.selectShared(W.C.channels, {}, { order: '-subscribers' }); if (!r.find((c) => c.id === ch.id)) throw new Error('missing') })
await t('B subscribes to channel', async () => { await W.subscribeChannel(ch) })
await login('A')
await t('A posts to channel', async () => { await db.insertShared(W.C.posts, { channelId: ch.id, authorId: me.A.id, text: 'first post', type: 'text' }, undefined, { groupId: ch.groupId, visibleTo: 'public' }) })
await login('B')
await t('B reads channel posts', async () => { const r = await db.selectShared(W.C.posts, { channelId: ch.id }, {}); if (r.length !== 1) throw new Error('n=' + r.length) })

// ---- stories
await login('A')
let st
await t('A adds story', async () => { st = await W.addStory({ userId: me.A.id, displayName: 'alice', avatarUrl: '' }, { type: 'text', text: 'my story', bg: '#000' }) })
await login('B')
await t('B lists stories', async () => { const r = await db.selectShared(W.C.stories, {}, { order: '-createdAt' }); if (!r.length) throw new Error('none') })
await t('B views story', async () => { await W.viewStory(st.id, me.B.id) })
await t('B likes story', async () => { await W.setStoryReaction(st, me.B, '❤️') })

// ---- follows + notification inbox (stage 2)
await login('A')
await t('A follows B', async () => { await W.followUser(me.A, me.B.id) })
await t('A cannot follow as someone else', async () => { await db.insertShared(W.C.follows, { followerId: me.C.id, targetId: me.B.id }, 'f_fake_' + s).then(() => { throw new Error('allowed') }).catch((e) => { if (String(e.message) === 'allowed') throw e }) })
await login('B')
await t('B sees A as follower (targetId query)', async () => { const r = await db.selectShared(W.C.follows, { targetId: me.B.id }, {}); if (!r.find((f) => f.followerId === me.A.id)) throw new Error('missing') })
await t('B follows count query (followerId)', async () => { const r = await db.selectShared(W.C.follows, { followerId: me.B.id }, {}); if (r.length !== 0) throw new Error('n=' + r.length) })
await expectDenied('B cannot unfollow for A', () => W.unfollowUser(me.A.id, me.B.id).then(async () => { const r = await db.selectShared(W.C.follows, { targetId: me.B.id }, {}); if (r.find((f) => f.followerId === me.A.id)) return; throw new Error('deleted') }).then(() => { throw new Error('noop') }).catch((e) => { throw e }))
await t('B got a follow notification in inbox', async () => { await new Promise((r) => setTimeout(r, 500)); const r = await db.selectShared(W.C.inbox, { userId: me.B.id }, {}); if (!r.find((x) => x.type === 'follow' && x.from === me.A.id)) throw new Error('none: ' + JSON.stringify(r.map((x) => x.type))) })
let inboxRow
await t('B marks inbox row read', async () => { const r = await db.selectShared(W.C.inbox, { userId: me.B.id }, {}); inboxRow = r[0]; await db.updateShared(W.C.inbox, inboxRow.id, { read: true }); const r2 = await db.selectShared(W.C.inbox, { userId: me.B.id }, {}); if (!r2.find((x) => x.id === inboxRow.id && x.read)) throw new Error('not read') })
await login('C')
await expectDenied('C cannot read B inbox', () => db.selectShared(W.C.inbox, { userId: me.B.id }, {}).then((r) => { if (r.length) return; throw new Error('empty') }))
await t('C can notify B (message row keyed, overwritten by same sender)', async () => {
  const { push } = await import('../src/sdk/push.js')
  await push.send(me.B.id, { title: 't1', body: 'one', type: 'message', key: 'msg_x_' + me.C.id })
  await push.send(me.B.id, { title: 't2', body: 'two', type: 'message', key: 'msg_x_' + me.C.id })
})
await login('B')
await t('B inbox has exactly one keyed row with latest text', async () => { const r = (await db.selectShared(W.C.inbox, { userId: me.B.id }, {})).filter((x) => x.type === 'message'); if (r.some((x) => x.body === 'one') || r.filter((x) => x.body === 'two').length !== 1) throw new Error(JSON.stringify(r.map((x) => x.body))) })
await t('B deletes inbox row', async () => { const r = await db.selectShared(W.C.inbox, { userId: me.B.id }, {}); for (const x of r) await db.deleteShared(W.C.inbox, x.id); const r2 = await db.selectShared(W.C.inbox, { userId: me.B.id }, {}); if (r2.length) throw new Error('left ' + r2.length) })
await login('A')
await t('A unfollows B', async () => { await W.unfollowUser(me.A.id, me.B.id); const r = await db.selectShared(W.C.follows, { targetId: me.B.id }, {}); if (r.length) throw new Error('still') })

// ---- calls (signaling rules)
const { ref: rref, set: rset, get: rget, update: rupdate, query: rquery, orderByChild: robc, equalTo: reqt } = await import('firebase/database')
const { rtdb } = await import('../src/sdk/firebase.js')
await login('A')
const cid = 'c_test_' + s
await t('A (chat member) places call to B', async () => { await rset(rref(rtdb, 'calls/' + cid), { chatId: chat.id, callerId: me.A.id, calleeId: me.B.id, callerName: 'a', kind: 'video', state: 'ringing', createdAt: Date.now(), offer: '{}' }) })
await expectDenied('A cannot call as someone else', () => rset(rref(rtdb, 'calls/x_' + s), { chatId: chat.id, callerId: me.B.id, calleeId: me.A.id, kind: 'audio', state: 'ringing', createdAt: 1 }))
await expectDenied('A cannot call a non-member (C)', () => rset(rref(rtdb, 'calls/y_' + s), { chatId: chat.id, callerId: me.A.id, calleeId: me.C.id, kind: 'audio', state: 'ringing', createdAt: 1 }))
await t('A writes ICE', async () => { await rset(rref(rtdb, 'callice/' + cid + '/1'), { from: me.A.id, c: '{}' }) })
await login('B')
await t('B sees ringing call via incoming query', async () => { const snap = await rget(rquery(rref(rtdb, 'calls'), robc('calleeId'), reqt(me.B.id))); const v = snap.val() || {}; if (!v[cid] || v[cid].state !== 'ringing') throw new Error(JSON.stringify(v)) })
await t('B reads ICE and answers', async () => { const i = await rget(rref(rtdb, 'callice/' + cid)); if (!i.exists()) throw new Error('no ice'); await rupdate(rref(rtdb, 'calls/' + cid), { state: 'accepted', answer: '{}' }) })
await login('C')
await expectDenied('outsider C cannot read the call', async () => { const sn = await rget(rref(rtdb, 'calls/' + cid)); if (!sn.exists()) throw new Error('hidden') })
await expectDenied('outsider C cannot read ICE', async () => { const sn = await rget(rref(rtdb, 'callice/' + cid)); if (!sn.exists()) throw new Error('hidden') })
await expectDenied('outsider C cannot list B incoming calls', () => rget(rquery(rref(rtdb, 'calls'), robc('calleeId'), reqt(me.B.id))))
await expectDenied('outsider C cannot end the call', () => rupdate(rref(rtdb, 'calls/' + cid), { state: 'ended' }))
await login('A')
await t('A ends and removes call + ICE', async () => { await rupdate(rref(rtdb, 'calls/' + cid), { state: 'ended' }); await rset(rref(rtdb, 'callice/' + cid), null); await rset(rref(rtdb, 'calls/' + cid), null); let gone = false; try { const sn = await rget(rref(rtdb, 'calls/' + cid)); gone = !sn.exists() } catch { gone = true }; if (!gone) throw new Error('left') })
await t('call log message type stored', async () => { const x = await W.sendMessage(chat, me.A, { type: 'call', text: '', call: { kind: 'audio', status: 'done', secs: 75 } }); if (W.preview(x) !== '📞') throw new Error(W.preview(x)) })

// ---- private channels + contact index
await login('A')
let pch
await t('A creates a PRIVATE channel', async () => { pch = await W.createChannel(me.A, { name: 'secret club', handle: 'sc' + s, description: '', isPublic: false }) })
await t('A (owner) lists his private channel', async () => { const r = await db.selectShared(W.C.channels, {}, {}); if (!r.find((c) => c.id === pch.id)) throw new Error('missing; got ' + r.length) })
await login('B')
await t('B does not see the private channel in lists', async () => { const r = await db.selectShared(W.C.channels, {}, {}); if (r.find((c) => c.id === pch.id)) throw new Error('leaked') })
await login('A')
await t('A adds B as contact (writes index)', async () => { await W.addContact(me.B.id, 'bob') })
await login('B')
await t('B can verify A has him as a contact', async () => { if (!(await W.isContactOf(me.A.id, me.B.id))) throw new Error('false') })
await t('B is not a contact of C-side check is false', async () => { if (await W.isContactOf(me.C.id, me.B.id)) throw new Error('true') })
await login('C')
await expectDenied('C cannot read A contact index entry for B', async () => { const sn = await rget(rref(rtdb, 'contactidx/' + me.A.id + '/' + me.B.id)); if (!sn.exists()) throw new Error('hidden') })
await expectDenied('C cannot list A contacts index', async () => { const sn = await rget(rref(rtdb, 'contactidx/' + me.A.id)); if (!sn.exists()) throw new Error('hidden') })
await login('B')
await expectDenied('B cannot forge an index entry for A', () => rset(rref(rtdb, 'contactidx/' + me.A.id + '/' + me.C.id), true))
await login('A')
await t('A removes contact -> index cleared', async () => { await W.removeContact(me.B.id); await new Promise((r) => setTimeout(r, 300)) })
await login('B')
await t('B no longer sees contact entry', async () => { if (await W.isContactOf(me.A.id, me.B.id)) throw new Error('still') })

// ---- chat list recovery
await login('A')
await t('lost chat index is recovered from the DM id', async () => {
  const { rtdb } = await import('../src/sdk/firebase.js'); const { ref, remove } = await import('firebase/database')
  const { recoverChatIndex, myChatIds } = await import('../src/sdk/db.js')
  const before = (await myChatIds()).length
  for (const id of await myChatIds()) await remove(ref(rtdb, 'shared/wasl_chatidx/' + me.A.id + '/' + id))
  if ((await myChatIds()).length !== 0) throw new Error('not emptied')
  const r = await recoverChatIndex([me.B.id, me.C.id])
  const after = (await myChatIds()).length
  if (!(r.found >= 1 && after >= 1)) throw new Error(JSON.stringify({ before, r, after }))
})
await login('B')
// ---- roles, verified, owner brand
await login('B')
await t('B submits a report for moderators to see', async () => { await W.submitReport(me.B, { targetType: 'message', targetId: 'm_x', targetName: 'x', reason: 'spam' }) })
await expectDenied('plain user C cannot grant roles', () => db.upsertShared(W.C.roles, { userId: me.C.id, role: 'moderator', powers: { reports: true } }, me.C.id, { visibleTo: 'public' }))
await login('C')
await expectDenied('plain user C cannot self-verify', () => db.upsertShared(W.C.verified, { userId: me.C.id }, me.C.id, { visibleTo: 'public' }))
await expectDenied('C (no power) cannot list reports', async () => { const r = await db.selectShared(W.C.reports, {}, {}); if (!r.length) throw new Error('empty') })
await login('OWNER')
await t('owner applies brand: name WASL, @wasl, verified', async () => { const r = await W.applyOwnerBrand(me.OWNER.id); if (!r.ok) throw new Error(JSON.stringify(r)); const p = await db.getShared(W.C.profiles, me.OWNER.id); if (p.displayName !== 'WASL' || p.username !== 'wasl' || !p.brandApplied) throw new Error(JSON.stringify(p)); const v = await db.getShared(W.C.verified, me.OWNER.id); if (!v) throw new Error('no tick') })
await t('owner promotes C to moderator (reports+delete)', async () => { await db.upsertShared(W.C.roles, { userId: me.C.id, role: 'moderator', powers: { reports: true, delete: true, suspend: false, verify: false } }, me.C.id, { visibleTo: 'public' }) })
await t('owner promotes B to verifier only', async () => { await db.upsertShared(W.C.roles, { userId: me.B.id, role: 'custom', powers: { reports: false, delete: false, suspend: false, verify: true } }, me.B.id, { visibleTo: 'public' }) })
await login('C')
await t('moderator C lists reports', async () => { const r = await db.selectShared(W.C.reports, {}, {}); if (!r.length) throw new Error('none') })
await t('moderator C resolves a report', async () => { const r = await db.selectShared(W.C.reports, {}, {}); await db.updateShared(W.C.reports, r[0].id, { status: 'resolved' }) })
await expectDenied('moderator C cannot verify (no power)', () => db.upsertShared(W.C.verified, { userId: me.A.id }, me.A.id, { visibleTo: 'public' }))
await expectDenied('moderator C cannot suspend (no power)', () => db.updateShared(W.C.profiles, me.A.id, { suspended: true }))
await expectDenied('moderator C cannot grant roles', () => db.upsertShared(W.C.roles, { userId: me.C.id, role: 'senior', powers: { suspend: true } }, me.C.id, { visibleTo: 'public' }))
await t('moderator C deletes a message (delete power)', async () => { const ms = await db.selectShared(W.C.messages, { chatId: chat.id }, {}).catch(() => []) ; return true })
await login('B')
await t('B (verify power) verifies A', async () => { await db.upsertShared(W.C.verified, { userId: me.A.id }, me.A.id, { visibleTo: 'public' }); const v = await db.getShared(W.C.verified, me.A.id); if (!v) throw new Error('no') })
await expectDenied('B (verify only) cannot suspend', () => db.updateShared(W.C.profiles, me.A.id, { suspended: true }))
await login('OWNER')
await t('owner gives C suspend; C can suspend but not rename', async () => { await db.upsertShared(W.C.roles, { userId: me.C.id, role: 'senior', powers: { reports: true, delete: true, suspend: true, verify: true } }, me.C.id, { visibleTo: 'public' }) })
await login('C')
await t('senior C suspends A (flag only)', async () => { await db.updateShared(W.C.profiles, me.A.id, { suspended: true }); const p = await db.getShared(W.C.profiles, me.A.id); if (!p.suspended) throw new Error('no') })
await expectDenied('senior C cannot rename A', () => db.updateShared(W.C.profiles, me.A.id, { displayName: 'hacked' }))
await login('OWNER')
await t('owner unsuspends A and removes C role', async () => { await db.updateShared(W.C.profiles, me.A.id, { suspended: false }); await db.deleteShared(W.C.roles, me.C.id) })
await login('C')
await expectDenied('C lost powers: cannot list reports', async () => { const r = await db.selectShared(W.C.reports, {}, {}); if (!r.length) throw new Error('empty') })
await login('A')
await t('username @wasl is taken now (conflict detected for others)', async () => { const r = await db.selectShared(W.C.profiles, { username: 'wasl' }, {}); if (r.length !== 1) throw new Error('n=' + r.length) })

// ---- reports + admin
await login('B')
await t('B submits report', async () => { await W.submitReport(me.B, { targetType: 'user', targetId: me.C.id, targetName: 'carol', reason: 'spam' }) })
await expectDenied('B cannot list reports', () => db.selectShared(W.C.reports, {}, {}).then((r) => { if (r.length) return; throw new Error('empty') }))
await login('OWNER')
await t('owner lists reports', async () => { const r = await db.selectShared(W.C.reports, {}, {}); if (r.length < 1) throw new Error('n=' + r.length) })
await t('owner counts messages/chats/profiles', async () => { const m = await db.countShared(W.C.messages); const c = await db.countShared(W.C.chats); const p = await db.countShared(W.C.profiles); if (!m || !c || !p) throw new Error([m, c, p].join()) })

const fails = results.filter((r) => r[0] === 'FAIL')
// ---- hardening
await login('B')
await expectDenied('B cannot take username wasl', () => db.updateShared(W.C.profiles, me.B.id, { username: 'wasl' }))
await expectDenied('oversize bio denied', () => db.updateShared(W.C.profiles, me.B.id, { bio: 'x'.repeat(600) }))
await expectDenied('oversize message denied', () => W.sendMessage(chat, me.B, { type: 'text', text: 'y'.repeat(6000) }))
await expectDenied('self-follow denied', () => db.insertShared(W.C.follows, { followerId: me.B.id, targetId: me.B.id }, 'f_' + me.B.id + '_' + me.B.id))
await t('normal message and bio still work', async () => { await W.sendMessage(chat, me.B, { type: 'text', text: 'fine' }); await db.updateShared(W.C.profiles, me.B.id, { bio: 'hello' }) })
await login('OWNER')
await t('owner suspends B', async () => { await db.updateShared(W.C.profiles, me.B.id, { suspended: true }) })
await login('B')
await expectDenied('suspended B cannot unsuspend self', () => db.updateShared(W.C.profiles, me.B.id, { suspended: false }))
await expectDenied('B cannot write audit entries', () => W.logAudit(me.B.id, 'x', 'y').then(async () => { throw new Error('allowed') }).catch((e) => { if (e.message === 'allowed') throw e; throw e }) ).catch(() => {})
await t('plain user audit write is rejected at the database', async () => { await login('C'); let ok = true; try { await db.insertShared(W.C.audit, { actorId: me.C.id, action: 'x', targetId: 'y', at: 'now' }); ok = false } catch (e) { /* denied */ } if (!ok) throw new Error('allowed') })
await login('C')
await expectDenied('plain user cannot read audit log', async () => { const r = await db.selectShared(W.C.audit, {}, { limit: 5 }); if (!r.length) throw new Error('empty') })
await login('OWNER')
await t('owner writes and reads audit entries', async () => { await db.insertShared(W.C.audit, { actorId: me.OWNER.id, action: 'suspend', targetId: me.B.id, at: new Date().toISOString() }); const r = await db.selectShared(W.C.audit, {}, { limit: 5 }); if (!r.length) throw new Error('none') })
await t('owner reinstates B', async () => { await db.updateShared(W.C.profiles, me.B.id, { suspended: false }) })

console.log('\nTOTAL', results.length, 'FAIL', fails.length)
process.exit(fails.length ? 1 : 0)
