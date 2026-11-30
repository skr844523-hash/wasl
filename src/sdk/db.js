// WASL data on Firebase Realtime Database.
// Private rows live under users/{uid}/{collection}; shared rows under shared/{collection}.
// Access rules are enforced by the database's security rules (see firebase/database.rules.json);
// write-metadata (groupId / visibleTo / writableBy) is stored on the row as _g/_vis/_vu/_cr
// so the rules can decide exactly who reads and writes what.
import { ref, get, set, update, remove, push, query, orderByChild, equalTo, limitToLast, increment as fbIncrement } from 'firebase/database'
import { rtdb, fauth } from './firebase'

const READ_KEYS = ['order', 'limit', 'offset', 'fields']
const WRITE_KEYS = ['groupId', 'visibleTo', 'writableBy', 'writableFields', 'expiresAt']

function sdkError(message, code, status) {
  return Object.assign(new Error(message || code || 'ERROR'), { code: code || 'ERROR', status: status || 0 })
}

const uid = () => (fauth.currentUser && fauth.currentUser.uid) || ''

function needAuth() {
  if (!uid()) throw sdkError('AUTH_REQUIRED', 'AUTH_REQUIRED', 401)
}

// Realtime Database stores neither undefined nor empty arrays/objects; strip both.
function clean(v) {
  if (v === undefined || v === null) return undefined
  if (Array.isArray(v)) {
    const arr = v.map(clean).filter((x) => x !== undefined)
    return arr.length ? arr : undefined
  }
  if (typeof v === 'object') {
    const out = {}
    for (const k of Object.keys(v)) {
      const c = clean(v[k])
      if (c !== undefined) out[k] = c
    }
    return Object.keys(out).length ? out : undefined
  }
  return v
}

// RTDB keys cannot contain . # $ [ ] /
function safeKey(id) {
  return String(id).replace(/[.#$\[\]\/]/g, '_')
}

const privateRoot = (collection) => 'users/' + uid() + '/' + collection
const sharedRoot = (collection) => 'shared/' + collection

function metaFrom(options) {
  const m = {}
  const o = options || {}
  if (o.groupId) m._g = String(o.groupId)
  const vis = o.visibleTo
  if (vis === 'public') m._vis = 'public'
  else if (vis === 'group') m._vis = 'group'
  else if (typeof vis === 'string' && vis.startsWith('user:')) { m._vis = 'user'; m._vu = vis.slice(5) }
  else if (vis === 'creator-and-admin') m._vis = 'admin'
  if (o.expiresAt) m._exp = String(o.expiresAt)
  return m
}

function matchFilters(row, filters) {
  if (!filters) return true
  for (const k of Object.keys(filters)) {
    const f = filters[k]
    const v = row ? row[k] : undefined
    if (f && typeof f === 'object' && !Array.isArray(f)) {
      if (Array.isArray(f.in)) { if (!f.in.includes(v)) return false }
      if (f.ne !== undefined && v === f.ne) return false
      if (f.lt !== undefined && !(v < f.lt)) return false
      if (f.lte !== undefined && !(v <= f.lte)) return false
      if (f.gt !== undefined && !(v > f.gt)) return false
      if (f.gte !== undefined && !(v >= f.gte)) return false
    } else if (v !== f) return false
  }
  return true
}

function applyRead(rows, { order, limit, offset } = {}) {
  let out = rows
  if (order) {
    const desc = String(order).startsWith('-')
    const field = desc ? String(order).slice(1) : String(order)
    out = [...out].sort((a, b) => {
      const x = a ? a[field] : undefined
      const y = b ? b[field] : undefined
      if (x === undefined || x === null) return 1
      if (y === undefined || y === null) return -1
      if (x < y) return desc ? 1 : -1
      if (x > y) return desc ? -1 : 1
      return 0
    })
  }
  if (offset) out = out.slice(offset)
  if (limit) out = out.slice(0, limit)
  return out
}

function snapRows(snap) {
  const val = snap.val()
  if (!val) return []
  return Object.keys(val).map((id) => ({ id, ...val[id] }))
}

// The security rules only allow list reads that are provably safe (a chat's rows for its members,
// my own chats via the member index, requests addressed to or sent by me, public channels...).
// So every list read runs as a server-side query the rules can verify, never as a whole-collection read.
const SCOPED_SHARED = {
  'shared/wasl_requests': () => [['toId', uid()], ['fromId', uid()]],
  'shared/wasl_channels': () => [['isPublic', true], ['ownerId', uid()]],
}

export function listQueries(root, filters, options = {}) {
  const f = filters || {}
  const keys = Object.keys(f)
  const isEq = (k) => f[k] !== null && f[k] !== undefined && typeof f[k] !== 'object'
  const pick = keys.includes('chatId') && isEq('chatId') ? 'chatId' : keys.find(isEq)
  let pairs = null
  if (pick) pairs = [[pick, f[pick]]]
  else if (!options.all && SCOPED_SHARED[root]) pairs = SCOPED_SHARED[root]()
  if (!pairs) return [ref(rtdb, root)]
  const lim = limitToLast(Math.max(options.limit || 0, 2000))
  return pairs.map(([k, v]) => query(ref(rtdb, root), orderByChild(k), equalTo(v), lim))
}

export async function myChatIds() {
  const snap = await get(ref(rtdb, 'shared/wasl_chatidx/' + uid()))
  return Object.keys(snap.val() || {})
}

async function readMyChats() {
  const ids = await myChatIds()
  const rows = await Promise.all(ids.map((id) => get(ref(rtdb, 'shared/wasl_chats/' + id)).then((s) => (s.val() ? { id, ...s.val() } : null)).catch(() => null)))
  return rows.filter(Boolean)
}

async function readAll(root, filters, options = {}) {
  needAuth()
  if (root === 'shared/wasl_chats' && !options.all && !Object.keys(filters || {}).length) {
    return applyRead(await readMyChats(), options)
  }
  const snaps = await Promise.all(listQueries(root, filters, options).map((q) => get(q)))
  const byId = new Map()
  for (const snap of snaps) for (const r of snapRows(snap)) byId.set(r.id, r)
  return applyRead([...byId.values()].filter((r) => matchFilters(r, filters)), options)
}

// A chat row lists who is in it. Each member also gets an entry in shared/wasl_chatidx/{uid}/{chatId},
// the only list the security rules let a person read, so "my chats" is that list plus one read per chat.
async function indexChatMembers(chatId, members) {
  // my own entry first and on its own: a refused entry for someone else must never hide the chat from me
  const me = uid()
  const others = (members || []).filter((m) => m && m !== me)
  if (me && (members || []).includes(me)) { try { await set(ref(rtdb, 'shared/wasl_chatidx/' + me + '/' + chatId), true) } catch { /* retried on open */ } }
  if (others.length) {
    const patch = {}
    for (const m of others) patch[m + '/' + chatId] = true
    try { await update(ref(rtdb, 'shared/wasl_chatidx'), patch) } catch {
      for (const m of others) { try { await set(ref(rtdb, 'shared/wasl_chatidx/' + m + '/' + chatId), true) } catch { /* their own app heals it */ } }
    }
  }
}

// Self-heal: every time a chat is opened, make sure it is in MY list (older chats had no entry).
export async function ensureChatIndexed(chatId) {
  try {
    if (!uid() || !chatId) return
    const r = ref(rtdb, 'shared/wasl_chatidx/' + uid() + '/' + chatId)
    if (!(await get(r)).val()) await set(r, true)
  } catch { /* ignore */ }
}

async function writeRow(root, data, id, { isUpdate = false, meta = {} } = {}) {
  needAuth()
  const key = id ? safeKey(id) : push(ref(rtdb, root)).key
  const now = new Date().toISOString()
  const rowRef = ref(rtdb, root + '/' + key)
  if (isUpdate) {
    const patch = clean(data)
    if (patch && typeof patch === 'object') await update(rowRef, { ...patch, updatedAt: now })
    if (root.endsWith('/wasl_chats') && patch && Array.isArray(patch.members)) await indexChatMembers(key, patch.members)
    const snap = await get(rowRef)
    return { id: key, ...(snap.val() || {}) }
  }
  const body = clean({ ...data, ...meta })
  let exists = null
  try { exists = (await get(rowRef)).val() } catch { /* rules deny reads of rows that do not exist yet */ }
  await set(rowRef, { ...(body || {}), _cr: (exists && exists._cr) || uid(), createdAt: (exists && exists.createdAt) || now, updatedAt: now })
  if (root.endsWith('/wasl_chats') && body && Array.isArray(body.members)) await indexChatMembers(key, body.members)
  try { const snap = await get(rowRef); return { id: key, ...(snap.val() || {}) } } catch { return { id: key, ...(body || {}) } }
}

const pickWrite = (o) => { const out = {}; if (o && typeof o === 'object') for (const k of WRITE_KEYS) if (o[k] !== undefined) out[k] = o[k]; return out }
const readOpts = (o) => { const out = {}; if (o && typeof o === 'object') for (const k of READ_KEYS) if (o[k] !== undefined) out[k] = o[k]; return out }
// legacy: updateShared(table, id, data, groupId) / deleteShared(table, id, groupId)
const normWrite = (x) => (typeof x === 'string' ? { groupId: x } : pickWrite(x))

async function searchRows(root, queryText, options = {}) {
  needAuth()
  const term = String(queryText || '').trim().toLowerCase()
  if (!term) return []
  const fields = options.fields && options.fields.length ? options.fields : null
  const snap = await get(ref(rtdb, root))
  const rows = snapRows(snap).filter((r) => {
    if (!matchFilters(r, options.filters)) return false
    const hay = fields ? fields.map((f) => r[f]) : Object.values(r)
    return hay.some((v) => typeof v === 'string' && v.toLowerCase().includes(term))
  })
  return applyRead(rows, options)
}

async function groupByRows(root, groupField, options = {}) {
  needAuth()
  const snap = await get(ref(rtdb, root))
  const rows = snapRows(snap).filter((r) => matchFilters(r, options.filters))
  const buckets = new Map()
  for (const r of rows) {
    let key
    if (groupField && typeof groupField === 'object' && groupField.month) {
      key = String(r[groupField.month] || '').slice(0, 7) || '—'
    } else {
      key = String(r[groupField] ?? '—')
    }
    buckets.set(key, (buckets.get(key) || 0) + 1)
  }
  let out = [...buckets.entries()].map(([key, count]) => ({ key, group: key, count }))
  out.sort((a, b) => (a.key < b.key ? -1 : 1))
  if (options.limit) out = out.slice(-options.limit)
  return out
}

export const db = {
  // private (per-person) records
  async insert(collection, data, id, options) { return writeRow(privateRoot(collection), data, id, { meta: metaFrom(pickWrite(options)) }) },
  async select(collection, filters = {}, options) { return readAll(privateRoot(collection), filters, readOpts(options)) },
  async get(collection, id) { needAuth(); const s = await get(ref(rtdb, privateRoot(collection) + '/' + safeKey(id))); return s.val() ? { id: safeKey(id), ...s.val() } : null },
  async update(collection, id, data) { return writeRow(privateRoot(collection), data, id, { isUpdate: true }) },
  async delete(collection, id) { needAuth(); await remove(ref(rtdb, privateRoot(collection) + '/' + safeKey(id))); return { id: safeKey(id) } },
  async upsert(collection, data, id) {
    const existing = await this.get(collection, id).catch(() => null)
    return writeRow(privateRoot(collection), data, id, { isUpdate: !!existing })
  },
  async count(collection, filters = {}) { return (await readAll(privateRoot(collection), filters, {})).length },
  async increment(collection, id, field, by = 1) {
    needAuth()
    await update(ref(rtdb, privateRoot(collection) + '/' + safeKey(id)), { [field]: fbIncrement(by) })
    return { id: safeKey(id) }
  },
  async search(collection, query, options = {}) { return searchRows(privateRoot(collection), query, options) },

  // shared records (the security rules decide who reads them)
  async insertShared(collection, data, id, options) { return writeRow(sharedRoot(collection), data, id, { meta: metaFrom(pickWrite(options)) }) },
  async selectShared(collection, filters = {}, options) { return readAll(sharedRoot(collection), filters, readOpts(options)) },
  async getShared(collection, id) { needAuth(); const s = await get(ref(rtdb, sharedRoot(collection) + '/' + safeKey(id))); return s.val() ? { id: safeKey(id), ...s.val() } : null },
  async updateShared(collection, id, data, a, b) { return writeRow(sharedRoot(collection), data, id, { isUpdate: true }) },
  async deleteShared(collection, id, a) { needAuth(); await remove(ref(rtdb, sharedRoot(collection) + '/' + safeKey(id))); return { id: safeKey(id) } },
  async upsertShared(collection, data, id, a, b) {
    const opts = { ...normWrite(a), ...pickWrite(b) }
    const existing = await this.getShared(collection, id).catch(() => null)
    return writeRow(sharedRoot(collection), data, id, { isUpdate: !!existing, meta: existing ? {} : metaFrom(opts) })
  },
  async countShared(collection, filters = {}) { return (await readAll(sharedRoot(collection), filters, { all: true })).length },
  async incrementShared(collection, id, field, by = 1) {
    needAuth()
    await update(ref(rtdb, sharedRoot(collection) + '/' + safeKey(id)), { [field]: fbIncrement(by) })
    return { id: safeKey(id) }
  },
  async searchShared(collection, query, options = {}) { return searchRows(sharedRoot(collection), query, options) },
  async groupByShared(collection, groupField, options = {}) { return groupByRows(sharedRoot(collection), groupField, options) },
  async groupBy(collection, groupField, options = {}) { return groupByRows(privateRoot(collection), groupField, options) },
}

// Recovery for an empty chat list. Reports what it saw so a screenshot is enough to diagnose, and
// re-adds chats that exist but are missing from MY index: DMs with every readable profile (their id
// is derived from the two uids) and, for the app owner, any chat that lists me as a member.
export async function recoverChatIndex(profileIds = []) {
  const out = { idx: 0, found: 0, error: '' }
  const me = uid()
  if (!me) { out.error = 'no-session'; return out }
  try {
    out.idx = (await myChatIds()).length
  } catch (e) { out.error = 'idx:' + (e && e.code ? e.code : 'read'); return out }
  if (out.idx > 0) return out
  const have = new Set()
  const tryId = async (id, row) => {
    try {
      const v = row || (await get(ref(rtdb, 'shared/wasl_chats/' + id))).val()
      if (v && Array.isArray(v.members) && v.members.includes(me) && !have.has(id)) {
        have.add(id)
        await set(ref(rtdb, 'shared/wasl_chatidx/' + me + '/' + id), true)
        out.found += 1
      }
    } catch { /* not readable: not mine */ }
  }
  for (const other of profileIds) {
    if (other && other !== me) await tryId('dm_' + [me, other].sort().join('_'))
  }
  try {
    const all = (await get(ref(rtdb, 'shared/wasl_chats'))).val() || {}
    for (const [id, v] of Object.entries(all)) await tryId(id, v)
  } catch { /* only the owner can read the whole list */ }
  return out
}
