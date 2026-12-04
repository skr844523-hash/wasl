import { ref as dbRef, get as dbGet, set as dbSet, remove as dbRemove } from 'firebase/database'
import { rtdb, fauth } from '../sdk/firebase'
import { db, ensureChatIndexed } from '../sdk/db'
import { notifyFollow } from './notify'
import { social } from '../sdk/social'
import { storage } from '../sdk/storage'
import { useLiveShared } from '../sdk/useLive'
import { notifyInvite, notifyMessage, notifyMessageRequest, notifyReaction, notifyRequestAccepted } from './notify'

// One collection per concept. Rows that belong to a conversation are bound to that
// conversation's social group, so the server (not the UI) decides who reads them.
export const C = {
  chats: 'wasl_chats',
  messages: 'wasl_messages',
  profiles: 'wasl_profiles',
  reads: 'wasl_reads',
  reactions: 'wasl_reactions',
  channels: 'wasl_channels',
  posts: 'wasl_posts',
  stories: 'wasl_stories',
  storyViews: 'wasl_story_views',
  storyLikes: 'wasl_story_likes',
  contacts: 'wasl_contacts',
  blocked: 'wasl_blocked',
  reports: 'wasl_reports',
  moderation: 'wasl_moderation',
  requests: 'wasl_requests',
  prefs: 'wasl_prefs',
  stars: 'wasl_stars',
  hidden: 'wasl_hidden',
  pins: 'wasl_pins',
  settings: 'wasl_app',
  subs: 'wasl_subs',
  follows: 'wasl_follows',
  inbox: 'wasl_inbox',
  votes: 'wasl_votes',
  roles: 'wasl_roles',
  verified: 'wasl_verified',
  audit: 'wasl_audit',
}

/* ───────── app-wide settings (one public row, written by the owner only) ───────── */

export const APP_SETTINGS_ID = 'app'

/**
 * Features the owner switched on in the admin panel. The row is public so every
 * device can read it, but only its creator (the app owner) can change it.
 */
export function useAppSettings() {
  const { data, loading } = useLiveShared(C.settings, { limit: 4 })
  const row = (data || []).find((r) => r.id === APP_SETTINGS_ID) || {}
  return {
    loading,
    ai: row.ai !== false,
    aiTranslate: row.ai !== false && row.aiTranslate !== false,
    aiRewrite: row.ai !== false && row.aiRewrite !== false,
  }
}

export async function saveAppSettings(patch) {
  return db.upsertShared(C.settings, patch, APP_SETTINGS_ID, { visibleTo: 'public' })
}

export const DEFAULT_PRIVACY = {
  lastSeen: true,
  online: true,
  photo: true,
  bio: true,
  receipts: true,
  discoverable: true,
  // 'people' = findable by name or @username, 'handle' = exact @username only
  searchMode: 'people',
  invites: 'everyone',
  messages: 'everyone',
}

export const MODERATION_SCOPE = 'key:wasl-moderation'

export async function safe(promise, fallback = null) {
  try { return await promise } catch (e) { return fallback }
}

export function preview(msg) {
  if (!msg) return ''
  if (msg.deletedAt) return '—'
  if (msg.type === 'image') return '📷'
  if (msg.type === 'sticker') return (msg.mediaName ? '🔊 ' : '') + (msg.text || '🖼️')
  if (msg.type === 'video') return '🎬'
  if (msg.type === 'audio') return '🎤'
  if (msg.type === 'file') return '📎 ' + (msg.mediaName || '')
  if (msg.type === 'location') return '📍'
  if (msg.type === 'call') return '📞'
  if (msg.type === 'poll') return '📊 ' + (msg.text || '')
  return msg.text || ''
}

export function kindOf(file) {
  const t = (file && file.type) || ''
  if (t.startsWith('image/')) return 'image'
  if (t.startsWith('video/')) return 'video'
  if (t.startsWith('audio/')) return 'audio'
  return 'file'
}

export async function compressImage(file, maxEdge = 1400, quality = 0.82) {
  if (!file || !file.type || !file.type.startsWith('image/')) return file
  if (file.size < 220 * 1024) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
    const w = Math.round(bitmap.width * scale)
    const h = Math.round(bitmap.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h)
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality))
    if (!blob) return file
    if (blob.size >= file.size) return file
    return new File([blob], (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch (e) {
    return file
  }
}

export async function uploadMedia(file, { compress = true } = {}) {
  if (!file) throw new Error('EMPTY')
  if (file.size > 25 * 1024 * 1024) {
    const err = new Error('TOO_LARGE')
    err.code = 'TOO_LARGE'
    throw err
  }
  const out = compress && file.type && file.type.startsWith('image/') ? await compressImage(file) : file
  const { url } = await storage.upload(out, out.name || 'upload')
  return { url, name: out.name || 'file', size: out.size, mime: out.type || file.type || '' }
}

/**
 * How many conversations hold something I have not read yet — one live number for
 * the navigation badge. Counts conversations, not messages, so it stays exact
 * without a query per chat.
 */
export function useUnreadChatCount(userId) {
  const { data: chats } = useLiveShared(C.chats, { order: '-lastMessageAt', limit: 120 })
  const { data: reads } = useLiveShared(C.reads, { filters: { userId: userId || '' }, limit: 200 })
  if (!userId) return 0
  const marks = {}
  for (const r of reads || []) marks[r.chatId] = r.lastReadAt || ''
  let n = 0
  for (const c of chats || []) {
    if (!c || !c.lastSenderId || c.lastSenderId === userId) continue
    const last = c.lastMessageAt || c.createdAt || ''
    if (!last) continue
    if (last > (marks[c.id] || '')) n += 1
  }
  return n
}

/* ───────── profiles ───────── */

export function slugifyUsername(raw, userId) {
  const base = String(raw || '').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 22)
  const tail = (userId || '').replace(/[^a-z0-9]/g, '').slice(0, 4) || 'wasl'
  return base.length >= 3 ? base : base + tail
}

export async function ensureProfile(user) {
  const existing = await safe(db.getShared(C.profiles, user.id))
  if (existing) return existing
  const seed = user.email ? user.email.split('@')[0] : user.displayName
  const row = {
    userId: user.id,
    username: slugifyUsername(seed, user.id),
    displayName: user.displayName || user.email || 'WASL',
    bio: '',
    avatarUrl: user.avatarUrl || '',
    privacy: { ...DEFAULT_PRIVACY },
    lastSeen: new Date().toISOString(),
  }
  try {
    return await db.insertShared(C.profiles, row, user.id, { visibleTo: 'public' })
  } catch (e) {
    const again = await safe(db.getShared(C.profiles, user.id))
    if (again) return again
    throw e
  }
}

/** One-time: the app owner's own account becomes "WASL" / @wasl with the verified tick (only if @wasl is free). */
export async function applyOwnerBrand(userId) {
  const taken = await safe(db.selectShared(C.profiles, { username: 'wasl' }, { limit: 5 }), [])
  if ((taken || []).some((p) => (p.userId || p.id) !== userId)) return { ok: false, reason: 'taken' }
  await db.updateShared(C.profiles, userId, { displayName: 'WASL', username: 'wasl', brandApplied: true })
  await db.upsertShared(C.verified, { userId }, userId, { groupId: undefined, visibleTo: 'public' })
  return { ok: true }
}

/* every sensitive staff action leaves a record only the owner can read */
export async function logAudit(actorId, action, targetId, note) {
  try { await db.insertShared(C.audit, { actorId, action, targetId: targetId || '', note: note || '', at: new Date().toISOString() }) } catch (e) { /* the action itself already happened */ }
}

export async function updateProfile(userId, patch) {
  return db.updateShared(C.profiles, userId, patch)
}

/** A profile photo the owner hid is never rendered — one rule for every list. */
export function avatarFor(row) {
  if (!row) return ''
  if (row.privacy && row.privacy.photo === false) return ''
  return row.avatarUrl || ''
}

/**
 * Whether a person's OWN settings allow them to appear for this search term.
 * Discovery is decided by the row's owner, never by the screen that searches.
 */
export function findableBy(row, term) {
  if (!row || !row.userId) return false
  if (row.suspended) return false
  const pv = privacyOf(row)
  if (pv.discoverable === false) return false
  if (pv.searchMode === 'handle') {
    const clean = String(term || '').trim().replace(/^@/, '').toLowerCase()
    if (clean.length < 2) return false
    return String(row.username || '').toLowerCase() === clean
  }
  return true
}

/**
 * ONE search path for every screen: the server does the matching, then each row is
 * checked against its owner's privacy block. Nobody is browsable — a term is required.
 */
export async function searchPeople(term, meId, { limit = 20 } = {}) {
  const clean = String(term || '').trim()
  if (clean.replace(/^@/, '').length < 2) return []
  const rows = await safe(
    db.searchShared(C.profiles, clean.replace(/^@/, ''), { fields: ['username', 'displayName'], limit: 40 }),
    [],
  )
  const seen = new Set()
  const out = []
  for (const r of rows || []) {
    if (!r || !r.userId || r.userId === meId || seen.has(r.userId)) continue
    if (!findableBy(r, clean)) continue
    seen.add(r.userId)
    out.push(r)
  }
  return out.slice(0, limit)
}

export async function findProfileByHandle(handle) {
  const clean = String(handle || '').trim().replace(/^@/, '').toLowerCase()
  if (!clean) return null
  const rows = await safe(db.searchShared(C.profiles, clean, { fields: ['username', 'displayName'], limit: 20 }), [])
  const hit = (rows || []).find((r) => String(r.username || '').toLowerCase() === clean)
  if (!hit) return null
  return hit.privacy && hit.privacy.discoverable === false ? null : hit
}

/** A profile's privacy block with defaults filled in (older rows have no new keys). */
export function privacyOf(row) {
  return { ...DEFAULT_PRIVACY, ...((row && row.privacy) || {}) }
}

export async function touchLastSeen(userId) {
  await safe(db.updateShared(C.profiles, userId, { lastSeen: new Date().toISOString() }), null)
}

/* ───────── conversations ───────── */

export function dmId(a, b) {
  return 'dm_' + [a, b].sort().join('_')
}

/**
 * Their privacy decides whether a NEW conversation may start.
 * Existing conversations always stay open.
 */
async function assertCanMessage(meId, otherId) {
  const target = await safe(db.getShared(C.profiles, otherId))
  if (target && target.suspended) {
    throw Object.assign(new Error('USER_SUSPENDED'), { code: 'USER_SUSPENDED' })
  }
  const pv = privacyOf(target)
  if (pv.messages === 'nobody') {
    throw Object.assign(new Error('MESSAGES_BLOCKED'), { code: 'MESSAGES_BLOCKED' })
  }
  if (pv.messages === 'contacts' || pv.messages === 'requests') {
    if (!(await isContactOf(otherId, meId))) {
      const code = pv.messages === 'requests' ? 'REQUEST_REQUIRED' : 'CONTACTS_ONLY'
      throw Object.assign(new Error(code), { code })
    }
  }
  return pv
}

export async function openDm(me, other, { approved = false } = {}) {
  const otherId = other.userId || other.id
  const id = dmId(me.id, otherId)
  const existing = await safe(db.getShared(C.chats, id))
  if (existing) { ensureChatIndexed(id); return existing }
  if (!approved) await assertCanMessage(me.id, otherId)
  const group = await social.createGroup({ name: 'WASL', closed: true })
  const invited = await safe(social.inviteToGroup(group.id, otherId), null)
  // A conversation the other person can never open is worse than a clear failure:
  // if they were not added to the room, say so instead of writing a silent dead chat.
  if (invited === null) {
    await safe(social.leaveGroup(group.id), null)
    throw Object.assign(new Error('CANNOT_OPEN'), { code: 'CANNOT_OPEN' })
  }
  const row = {
    type: 'dm',
    title: other.displayName || 'WASL',
    avatarUrl: other.avatarUrl || '',
    members: [me.id, other.userId || other.id],
    groupId: group.id,
    lastMessageAt: new Date().toISOString(),
    lastMessageText: '',
    lastSenderId: '',
  }
  try {
    return await db.insertShared(C.chats, row, id, {
      groupId: group.id,
      visibleTo: 'group',
      writableBy: 'members',
      writableFields: ['lastMessageAt', 'lastMessageText', 'lastSenderId'],
    })
  } catch (e) {
    const again = await safe(db.getShared(C.chats, id))
    if (again) return again
    throw e
  }
}

export function dmErrorText(code, t) {
  if (code === 'MESSAGES_BLOCKED') return t('msgBlocked')
  if (code === 'USER_SUSPENDED') return t('suspendedUser')
  if (code === 'CANNOT_OPEN') return t('chatOpenFailed')
  if (code === 'CONTACTS_ONLY') return t('contactsOnlyError')
  if (code === 'REQUEST_REQUIRED') return t('requestRequired')
  return t('error')
}

/* ───────── message requests (a stranger needs approval before a chat exists) ───────── */

/**
 * Ask before a conversation exists. One request per pair (stable id), readable and
 * answerable by its recipient alone — not by the sender, not by other users.
 */
export async function sendMessageRequest(me, other, note = '') {
  const otherId = other.userId || other.id
  // an existing conversation is already an open door — never ask again
  const existingChat = await safe(db.getShared(C.chats, dmId(me.id, otherId)))
  if (existingChat) return { chat: existingChat }
  const target = await safe(db.getShared(C.profiles, otherId))
  const pv = privacyOf(target)
  if (target && target.suspended) {
    throw Object.assign(new Error('USER_SUSPENDED'), { code: 'USER_SUSPENDED' })
  }
  if (pv.messages === 'nobody') {
    throw Object.assign(new Error('MESSAGES_BLOCKED'), { code: 'MESSAGES_BLOCKED' })
  }
  // if they already accept messages from anyone, just open the chat
  if (pv.messages !== 'requests' && pv.messages !== 'contacts') {
    return { chat: await openDm(me, other) }
  }
  if (pv.messages === 'contacts') {
    return { chat: await openDm(me, other) }
  }
  const id = 'rq_' + dmId(me.id, otherId)
  const row = {
    fromId: me.id,
    fromName: me.displayName || '',
    fromAvatar: me.avatarUrl || '',
    toId: otherId,
    note: String(note || '').slice(0, 200),
    status: 'pending',
    at: new Date().toISOString(),
  }
  let asked = false
  let failure = null
  try {
    await db.insertShared(C.requests, row, id, { visibleTo: 'user:' + otherId, writableBy: 'user:' + otherId })
    asked = true
  } catch (e) {
    // An existing pending request is fine (the recipient still has the first one) —
    // any OTHER refusal must reach the sender instead of being reported as sent.
    const code = String((e && e.code) || '')
    const status = (e && e.status) || 0
    const msg = String((e && e.message) || '')
    const duplicate = status === 409 || /DUPLICATE|CONFLICT|EXISTS|already/i.test(code + ' ' + msg)
    if (!duplicate) failure = e
  }
  if (failure) throw failure
  // tell them it is waiting; a request nobody hears about is never answered
  if (asked) notifyMessageRequest({ me, targetId: otherId, note })
  return { requested: true }
}

/** Was a request already sent to this person (and still waiting)? Readable by its sender. */
export async function hasPendingRequest(meId, otherId) {
  if (!meId || !otherId) return false
  const row = await safe(db.getShared(C.requests, 'rq_' + dmId(meId, otherId)))
  return !!(row && (row.status || 'pending') === 'pending')
}

/** Incoming requests I may answer (only rows addressed to me are readable). */
export async function listRequests(meId) {
  const rows = await safe(db.selectShared(C.requests, {}, { order: '-at', limit: 60 }), [])
  return (rows || []).filter((r) => r.toId === meId && (r.status || 'pending') === 'pending')
}

/**
 * Accepting creates the real conversation (the recipient authors it, which is the
 * approval), then closes the request. Accepting twice is harmless.
 */
export async function acceptRequest(req, me) {
  const chat = await openDm(
    { id: me.id, displayName: me.displayName, avatarUrl: me.avatarUrl },
    { userId: req.fromId, displayName: req.fromName, avatarUrl: req.fromAvatar },
    { approved: true },
  )
  await safe(db.updateShared(C.requests, req.id, { status: 'accepted', answeredAt: new Date().toISOString() }), null)
  // the sender waited for an answer — tell them the door is open
  notifyRequestAccepted({ me, requesterId: req.fromId })
  return chat
}

export async function declineRequest(req) {
  return safe(db.deleteShared(C.requests, req.id), null)
}

/** Split a list of people into who their own privacy settings allow us to add. */
export async function filterInvitable(ids) {
  const list = [...new Set((ids || []).filter(Boolean))]
  if (!list.length) return { allowed: [], blocked: [] }
  const meNow = myUid()
  const rows = await safe(db.selectShared(C.profiles, { userId: { in: list } }, { limit: 200 }), [])
  const contactIds = new Set()
  await Promise.all(list.map(async (id) => { if (await isContactOf(id, meNow)) contactIds.add(id) }))
  const allowed = []
  const blocked = []
  for (const id of list) {
    const p = (rows || []).find((r) => r.userId === id)
    const pv = privacyOf(p)
    if (pv.invites === 'nobody' || (pv.invites === 'contacts' && !contactIds.has(id))) { blocked.push(id); continue }
    allowed.push(id)
  }
  return { allowed, blocked }
}

export async function createGroupChat(me, { name, description, avatarUrl, memberIds }) {
  const group = await social.createGroup({ name: String(name || 'WASL').slice(0, 60), closed: true })
  const { allowed } = await filterInvitable(memberIds)
  for (const id of allowed) await safe(social.inviteToGroup(group.id, id), null)
  const row = {
    type: 'group',
    title: name,
    description: description || '',
    avatarUrl: avatarUrl || '',
    members: [me.id, ...allowed],
    groupId: group.id,
    lastMessageAt: new Date().toISOString(),
    lastMessageText: '',
    lastSenderId: '',
  }
  const created = await db.insertShared(C.chats, row, 'grp_' + group.id, {
    groupId: group.id,
    visibleTo: 'group',
    writableBy: 'members',
    writableFields: ['lastMessageAt', 'lastMessageText', 'lastSenderId'],
  })
  if (allowed.length) notifyInvite({ me, chat: created, memberIds: allowed })
  return created
}

export async function createChannel(me, { name, handle, description, isPublic }) {
  const group = await social.createGroup({ name: String(name || 'WASL').slice(0, 60), closed: !isPublic })
  const row = {
    type: 'channel',
    title: name,
    handle: String(handle || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24),
    description: description || '',
    isPublic: !!isPublic,
    ownerId: me.id,
    groupId: group.id,
    subscribers: 1,
    posts: 0,
  }
  // Subscribers (any signed-in person) may bump the two counters and nothing else.
  return db.insertShared(C.channels, row, 'ch_' + group.id, {
    groupId: group.id,
    visibleTo: isPublic ? 'public' : 'group',
    writableBy: 'anyone',
    writableFields: ['subscribers', 'posts'],
  })
}

export async function subscribeChannel(channel) {
  // A closed (private) channel refuses self-joining — surface that instead of
  // counting a subscriber who was never added.
  await social.joinGroup(channel.groupId)
  await safe(db.incrementShared(C.channels, channel.id, 'subscribers', 1), null)
  await safe(markSubscribed(channel.id), null)
}

/** The device-independent record that I subscribed (one row per channel, per login). */
export async function markSubscribed(channelId) {
  return db.upsert(C.subs, { channelId }, 's_' + channelId)
}

/** One contact row per person (re-adding replaces, never duplicates). */
export async function addContact(userId, name) {
  const out = await db.upsert(C.contacts, { userId, name }, 'c_' + userId)
  // a small index so THEY can check (rule-safely) that I added them; only they and I can read the entry
  safe(dbSet(dbRef(rtdb, 'contactidx/' + myUid() + '/' + userId), true), null)
  return out
}

const myUid = () => (fauth.currentUser && fauth.currentUser.uid) || ''

/** Does `ownerId` have me in their contacts? (their private list is not readable, this index is) */
export async function isContactOf(ownerId, meId) {
  try { const s = await dbGet(dbRef(rtdb, 'contactidx/' + ownerId + '/' + meId)); return s.val() === true } catch { return false }
}

/** Make sure my existing private contacts are in the index (runs once per session). */
export async function syncContactIndex(meId) {
  try {
    const rows = await db.select(C.contacts, {}, { limit: 500 })
    await Promise.all((rows || []).map((c) => c.userId && dbSet(dbRef(rtdb, 'contactidx/' + meId + '/' + c.userId), true).catch(() => {})))
  } catch { /* best effort */ }
}

export async function removeContact(userId) {
  safe(dbRemove(dbRef(rtdb, 'contactidx/' + myUid() + '/' + userId)), null)
  return safe(db.delete(C.contacts, 'c_' + userId), null)
}

/* ───────── messages ───────── */

function replySnippet(msg) {
  if (!msg) return null
  return {
    id: msg.id,
    name: msg.senderName || '',
    text: msg.deletedAt ? '' : preview(msg).slice(0, 120),
    type: msg.type || 'text',
  }
}

export async function sendMessage(chat, me, payload = {}) {
  const row = {
    chatId: chat.id,
    senderId: me.id,
    senderName: me.displayName || '',
    senderAvatar: me.avatarUrl || '',
    forwardedFrom: payload.forwardedFrom || '',
    type: payload.type || 'text',
    text: payload.text || '',
    mediaUrl: payload.mediaUrl || '',
    mediaName: payload.mediaName || '',
    mime: payload.mime || '',
    duration: payload.duration || 0,
    lat: payload.lat ?? null,
    lng: payload.lng ?? null,
    ...(payload.type === 'poll' ? { pollOptions: (payload.pollOptions || []).slice(0, 8).map((x) => String(x).slice(0, 80)), pollMulti: !!payload.pollMulti } : {}),
    ...(chat.disappearAfter > 0 ? { expiresAt: new Date(Date.now() + chat.disappearAfter * 1000).toISOString() } : {}),
    ...(payload.preview ? { preview: payload.preview } : {}),
    ...(payload.call ? { call: payload.call } : {}),
    replyTo: payload.replyTo ? replySnippet(payload.replyTo) : null,
    chatTitle: chat.title || '',
    deletedAt: null,
    editedAt: null,
  }
  const saved = await db.insertShared(C.messages, row, undefined, { groupId: chat.groupId, visibleTo: 'group' })
  await safe(
    db.updateShared(C.chats, chat.id, {
      lastMessageAt: saved.createdAt || new Date().toISOString(),
      lastMessageText: row.deletedAt ? '' : preview(row).slice(0, 140),
      lastSenderId: me.id,
    }),
    null,
  )
  // Tell the other members — after the row exists, and without making the sender
  // wait on (or fail because of) a notification that could not be delivered.
  notifyMessage({ chat, me, message: saved })
  return saved
}

/**
 * Editing and deleting a message stay with its author (and the app admin) — never
 * with everyone in the room. The row's own writableBy already says exactly that, so
 * the group is deliberately NOT passed here: handing the groupId over would let any
 * member edit somebody else's message.
 */
export async function editMessage(id, text) {
  return db.updateShared(C.messages, id, { text, editedAt: new Date().toISOString() })
}

export async function deleteMessage(id) {
  return db.updateShared(C.messages, id, {
    deletedAt: new Date().toISOString(),
    text: '',
    mediaUrl: '',
    mediaName: '',
  })
}

export async function markRead(chat, userId, upto) {
  if (!chat || !chat.groupId) return null
  const now = upto || new Date().toISOString()
  return safe(
    db.upsertShared(C.reads, { chatId: chat.id, userId, lastReadAt: now }, chat.id + ':' + userId, {
      groupId: chat.groupId,
      visibleTo: 'group',
    }),
    null,
  )
}

/* ───────── pinned message (one row per conversation, any member may move it) ───────── */

export async function pinMessage(chat, msg, me) {
  if (!chat || !chat.groupId) return null
  const row = {
    chatId: chat.id,
    messageId: msg.id,
    text: preview(msg).slice(0, 160),
    senderName: msg.senderName || '',
    pinnedBy: me && me.displayName ? me.displayName : '',
    at: new Date().toISOString(),
  }
  return db.upsertShared(C.pins, row, chat.id, {
    groupId: chat.groupId,
    visibleTo: 'group',
    writableBy: 'members',
  })
}

export async function unpinMessage(chat) {
  if (!chat || !chat.groupId) return null
  return safe(db.deleteShared(C.pins, chat.id, { groupId: chat.groupId }), null)
}


/* ───────── blocking (WhatsApp-style) — user edge + per-DM-group edge, both server-enforced ───────── */

export async function setBlock(meId, partner, chat) {
  await safe(db.insert(C.blocked, { userId: partner.userId, name: partner.displayName }), null)
  await dbSet(dbRef(rtdb, 'shared/wasl_block_users/' + meId + '/' + partner.userId), true)
  const g = (chat && chat.groupId) || ''
  if (g) await safe(dbSet(dbRef(rtdb, 'shared/wasl_block_groups/' + g + '/' + partner.userId), meId), null)
}

export async function unsetBlock(meId, partner, chat) {
  const rows = await safe(db.select(C.blocked, { userId: partner.userId }), [])
  for (const r of rows || []) await safe(db.delete(C.blocked, r.id), null)
  await safe(dbRemove(dbRef(rtdb, 'shared/wasl_block_users/' + meId + '/' + partner.userId)), null)
  const g = (chat && chat.groupId) || ''
  if (g) await safe(dbRemove(dbRef(rtdb, 'shared/wasl_block_groups/' + g + '/' + partner.userId)), null)
}

/* { blocked: I blocked them, blockedBy: they blocked me } from the shared edges */
export async function getBlockState(meId, otherId) {
  const [a, b] = await Promise.all([
    safe(dbGet(dbRef(rtdb, 'shared/wasl_block_users/' + meId + '/' + otherId)), null),
    safe(dbGet(dbRef(rtdb, 'shared/wasl_block_users/' + otherId + '/' + meId)), null),
  ])
  return { blocked: !!(a && a.val && a.val()), blockedBy: !!(b && b.val && b.val()) }
}

/* blocking from a profile (no open chat): find the DM so the group edge is written too */
export async function findDmChat(otherId) {
  const me = myUid()
  if (!me) return null
  const idx = (await safe(dbGet(dbRef(rtdb, 'shared/wasl_chatidx/' + me)), null))
  const map = (idx && idx.val && idx.val()) || {}
  for (const id of Object.keys(map)) {
    const c = await safe(db.getShared(C.chats, id), null)
    if (c && c.type === 'dm' && (c.members || []).includes(otherId)) return c
  }
  return null
}

/* opening a DM re-asserts the group edge whenever I have the user blocked */
export async function syncBlockEdge(chat, meId, otherId) {
  try {
    if (!chat || !chat.groupId || !otherId) return
    const a = await dbGet(dbRef(rtdb, 'shared/wasl_block_users/' + meId + '/' + otherId))
    if (a.val()) await dbSet(dbRef(rtdb, 'shared/wasl_block_groups/' + chat.groupId + '/' + otherId), meId)
  } catch { /* ignore */ }
}

/* ───────── deleted-for-me — per-user, private, never touches the message ───────── */

export async function hideMessage(msg, chat) {
  return db.upsert(
    C.hidden,
    { messageId: msg.id, chatId: msg.chatId || (chat && chat.id) || '', hiddenAt: new Date().toISOString() },
    msg.id,
  )
}

/* ───────── saved (starred) messages — per-user, private ───────── */

export async function toggleStar(msg, chat) {
  const id = msg.id
  const existing = await safe(db.get(C.stars, id))
  if (existing) {
    await safe(db.delete(C.stars, id), null)
    return false
  }
  await safe(
    db.upsert(
      C.stars,
      {
        messageId: msg.id,
        chatId: msg.chatId || (chat && chat.id) || '',
        chatTitle: (chat && chat.title) || '',
        senderName: msg.senderName || '',
        type: msg.type || 'text',
        text: msg.text || '',
        mediaUrl: msg.mediaUrl || '',
        at: msg.createdAt || new Date().toISOString(),
      },
      id,
    ),
    null,
  )
  return true
}

/**
 * React to a message. `msg` may be the whole message (so its author can be told)
 * or just an id; the author is alerted on the person's own device, after the row
 * exists, and only if their settings allow it.
 */
export async function toggleReaction(chat, msg, me, emoji) {
  const message = typeof msg === 'string' ? { id: msg } : msg || {}
  const messageId = message.id
  const userId = me && me.id
  if (!messageId || !userId) return false
  const id = `${messageId}:${userId}:${emoji}`
  const existing = await safe(db.getShared(C.reactions, id))
  if (existing) {
    await safe(db.deleteShared(C.reactions, id), null)
    return false
  }
  await safe(
    db.insertShared(C.reactions, { chatId: chat.id, messageId, userId, emoji }, id, {
      groupId: chat.groupId,
      visibleTo: 'group',
    }),
    null,
  )
  notifyReaction({ chat, message, me, emoji })
  return true
}

/* ───────── stories ───────── */

export async function addStory(profile, { type, text, mediaUrl, bg }) {
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString()
  return db.insertShared(
    C.stories,
    {
      userId: profile.userId,
      userName: profile.displayName,
      userAvatar: profile.avatarUrl || '',
      type,
      text: text || '',
      mediaUrl: mediaUrl || '',
      bg: bg || '',
      expiresAt,
    },
    undefined,
    { visibleTo: 'public', expiresAt },
  )
}

export async function viewStory(storyId, userId) {
  const id = storyId + ':' + userId
  const existing = await safe(db.getShared(C.storyViews, id))
  if (existing) return
  // views and reactions only live while they are useful (2 days), so an expired
  // story does not leave rows behind forever
  const expiresAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString()
  await safe(db.insertShared(C.storyViews, { storyId, userId }, id, { visibleTo: 'public', expiresAt }), null)
}

/**
 * One reaction per person per story (stable id), so tapping the same emoji
 * removes it and a different one replaces it — never a pile of duplicates.
 */
export async function setStoryReaction(story, me, emoji) {
  const id = story.id + ':' + me.id
  const existing = await safe(db.getShared(C.storyLikes, id))
  if (existing && existing.emoji === emoji) {
    await safe(db.deleteShared(C.storyLikes, id), null)
    return ''
  }
  await safe(
    db.upsertShared(
      C.storyLikes,
      { storyId: story.id, userId: me.id, userName: me.displayName || '', emoji },
      id,
      { visibleTo: 'public', expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString() },
    ),
    null,
  )
  return emoji
}

/* ───────── moderation ───────── */

export async function submitReport(me, { targetType, targetId, targetName, reason }) {
  return db.insertShared(
    C.reports,
    {
      reporterId: me.id,
      reporterName: me.displayName || '',
      targetType,
      targetId,
      targetName: targetName || '',
      reason: reason || '',
      status: 'open',
    },
    undefined,
    { groupId: MODERATION_SCOPE, visibleTo: 'creator-and-admin' },
  )
}

/* ───────── niceties ───────── */

export function timeLabel(iso, lang) {
  if (!iso) return ''
  const d = new Date(iso)
  const diff = Date.now() - d.getTime()
  const locale = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  if (diff < 60 * 1000) return lang === 'ar' ? 'الآن' : 'now'
  if (diff < 24 * 3600 * 1000 && d.getDate() === new Date().getDate()) {
    return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  }
  if (diff < 48 * 3600 * 1000) return lang === 'ar' ? 'أمس' : 'yesterday'
  return d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })
}

export function dayKey(iso) {
  const d = new Date(iso)
  return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate()
}

export function dayLabel(iso, lang, t) {
  const d = new Date(iso)
  const today = new Date()
  const yest = new Date(Date.now() - 86400000)
  const locale = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  if (dayKey(iso) === dayKey(today)) return t('today')
  if (dayKey(iso) === dayKey(yest)) return t('yesterday')
  return d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
}

export function clockLabel(iso, lang) {
  const d = new Date(iso)
  const locale = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
}

export function lastSeenLabel(iso, lang, t) {
  if (!iso) return t('offline')
  const diff = Date.now() - new Date(iso).getTime()
  const locale = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  if (diff < 60 * 1000) return t('lastSeen') + ' · ' + (lang === 'ar' ? 'الآن' : 'just now')
  if (diff < 3600 * 1000) return t('lastSeen') + ' · ' + Math.round(diff / 60000) + (lang === 'ar' ? ' د' : 'm')
  if (diff < 86400 * 1000) return t('lastSeen') + ' · ' + Math.round(diff / 3600000) + (lang === 'ar' ? ' س' : 'h')
  return t('lastSeen') + ' · ' + new Date(iso).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })
}


/* ───────── follows ───────── */

export const followId = (a, b) => 'f_' + a + '_' + b

export async function followUser(me, targetId) {
  if (!me || !targetId || me.id === targetId) return
  await db.insertShared(C.follows, { followerId: me.id, targetId }, followId(me.id, targetId))
  notifyFollow({ me, targetId })
}

export async function unfollowUser(meId, targetId) {
  await db.deleteShared(C.follows, followId(meId, targetId))
}


/* ───────── polls ───────── */

export const voteId = (messageId, userId) => 'v_' + messageId + '_' + userId

/** Cast / change / withdraw my vote. Single-choice polls replace the vote; multi-choice toggles an option. */
export async function castVote(chat, msg, me, optionIndex, current) {
  const id = voteId(msg.id, me.id)
  let next
  if (msg.pollMulti) {
    const cur = new Set((current && current.options) || [])
    if (cur.has(optionIndex)) cur.delete(optionIndex); else cur.add(optionIndex)
    next = [...cur].sort()
  } else {
    next = current && (current.options || [])[0] === optionIndex && (current.options || []).length === 1 ? [] : [optionIndex]
  }
  if (!next.length) { await db.deleteShared(C.votes, id); return [] }
  await db.insertShared(C.votes, { chatId: chat.id, messageId: msg.id, userId: me.id, options: next }, id, { groupId: chat.groupId, visibleTo: 'group' })
  return next
}
