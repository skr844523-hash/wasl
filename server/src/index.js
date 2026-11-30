import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { WebSocketServer } from 'ws'
import * as S from './store.js'

const { db, now, uuid, httpError } = S
const PORT = Number(process.env.PORT || 8787)
const MAX_UPLOAD = Number(process.env.MAX_UPLOAD_MB || 25) * 1024 * 1024
const TOKEN_DAYS = 60

// ───────── secrets ─────────
function loadSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET
  const f = path.join(S.DATA_DIR, 'jwt.secret')
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim()
  const s = crypto.randomBytes(48).toString('hex')
  fs.writeFileSync(f, s, { mode: 0o600 })
  return s
}
const SECRET = loadSecret()
const OWNER_EMAILS = (process.env.OWNER_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)

// ───────── passwords + tokens (no third-party auth) ─────────
function hashPassword(pw) {
  const salt = crypto.randomBytes(16)
  const h = crypto.scryptSync(pw, salt, 64)
  return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`
}
function checkPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$')
  if (alg !== 'scrypt') return false
  const h = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64)
  return crypto.timingSafeEqual(h, Buffer.from(hashHex, 'hex'))
}
const b64 = (b) => Buffer.from(b).toString('base64url')
function signToken(user) {
  const payload = b64(JSON.stringify({ sub: user.id, v: user.token_version, exp: Date.now() + TOKEN_DAYS * 86400000 }))
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url')
  return `${payload}.${sig}`
}
function readToken(token) {
  if (!token || typeof token !== 'string') return null
  const [payload, sig] = token.split('.')
  if (!payload || !sig) return null
  const good = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url')
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null
  let p
  try { p = JSON.parse(Buffer.from(payload, 'base64url').toString()) } catch { return null }
  if (!p.exp || p.exp < Date.now()) return null
  const u = S.userById(p.sub)
  if (!u || u.disabled || u.token_version !== p.v) return null
  return u
}

// ───────── tiny rate limiter ─────────
const hits = new Map()
function limit(key, max, windowMs) {
  const t = Date.now()
  const arr = (hits.get(key) || []).filter((x) => t - x < windowMs)
  arr.push(t)
  hits.set(key, arr)
  if (arr.length > max) throw httpError(429, 'RATE_LIMITED', 'Too many requests, try again shortly')
}
setInterval(() => { const t = Date.now(); for (const [k, v] of hits) if (!v.some((x) => t - x < 600000)) hits.delete(k) }, 60000).unref()

// ───────── realtime hub ─────────
const sockets = new Set() // { ws, userId, rooms:Map }
const rooms = new Map() // room -> Map(connId -> info)
const PRESENCE_ROOM = /^[A-Za-z0-9_:.-]{1,120}$/

function send(c, msg) { try { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg)) } catch { /* ignore */ } }
function emitChange(collection, op, row) {
  for (const c of sockets) {
    if (!c.userId && row.visible_to !== 'public') continue
    if (!S.canReadRow(c.userId, row)) continue
    send(c, { t: 'change', collection, op, id: row.id })
  }
}
function roomAllowed(userId, room) {
  if (!PRESENCE_ROOM.test(room)) return false
  if (room.startsWith('wasl_chat_')) {
    const chat = db.prepare("SELECT group_id FROM records WHERE collection = 'wasl_chats' AND id = ? AND scope = ''").get(room.slice(10))
    return !!chat && !!S.memberRole(chat.group_id, userId)
  }
  return true
}
function roomUsers(room) {
  return [...(rooms.get(room) || new Map()).values()]
}
function broadcastRoom(room) {
  const users = roomUsers(room)
  for (const c of sockets) if (c.rooms.has(room)) send(c, { t: 'presence', room, users })
}
function leaveAll(c) {
  for (const room of c.rooms.keys()) {
    const m = rooms.get(room)
    if (m) { m.delete(c.id); if (!m.size) rooms.delete(room) }
    broadcastRoom(room)
  }
  c.rooms.clear()
}
function notifyUser(userId, payload) {
  for (const c of sockets) if (c.userId === userId) send(c, { t: 'notify', ...payload })
}

// ───────── helpers ─────────
function need(user) { if (!user) throw httpError(401, 'AUTH_REQUIRED', 'Sign in required'); return user }
function str(v, max, name) {
  if (typeof v !== 'string' || !v.trim()) throw httpError(400, 'BAD_REQUEST', `${name} is required`)
  if (v.length > max) throw httpError(400, 'BAD_REQUEST', `${name} is too long`)
  return v.trim()
}
function validCollection(c) {
  if (typeof c !== 'string' || !/^[a-z][a-z0-9_]{1,63}$/.test(c)) throw httpError(400, 'BAD_REQUEST', 'Invalid collection')
  return c
}
function validId(id) {
  if (typeof id !== 'string' || !id || id.length > 200) throw httpError(400, 'BAD_REQUEST', 'Invalid id')
  return id
}
const MAX_DATA = 64 * 1024

// ───────── auth routes ─────────
function authResponse(u) {
  return { token: signToken(u), user: S.publicUser(u) }
}
function signup(body, ip) {
  limit('signup:' + ip, 10, 3600000)
  const email = str(body.email, 200, 'email').toLowerCase()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw httpError(400, 'BAD_REQUEST', 'Enter a valid email')
  const password = str(body.password, 200, 'password')
  if (password.length < 8) throw httpError(400, 'WEAK_PASSWORD', 'Password must be at least 8 characters')
  if (S.userByEmail(email)) throw httpError(409, 'EMAIL_TAKEN', 'This email already has an account')
  const id = uuid()
  const first = db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0
  const owner = first || OWNER_EMAILS.includes(email) ? 1 : 0
  db.prepare('INSERT INTO users (id, email, password_hash, display_name, is_owner, created_at) VALUES (?,?,?,?,?,?)').run(
    id, email, hashPassword(password), String(body.displayName || email.split('@')[0]).slice(0, 60), owner, now(),
  )
  if (owner) S.ensureKeyGroup('key:wasl-moderation')
  return authResponse(S.userById(id))
}
function signin(body, ip) {
  limit('signin:' + ip, 20, 600000)
  const email = String(body.email || '').trim().toLowerCase()
  limit('signin-acct:' + email, 10, 600000)
  const u = S.userByEmail(email)
  if (!u || !checkPassword(String(body.password || ''), u.password_hash)) throw httpError(401, 'BAD_CREDENTIALS', 'Wrong email or password')
  if (u.disabled) throw httpError(403, 'ACCOUNT_DISABLED', 'This account is disabled')
  return authResponse(u)
}

// ───────── data actions ─────────
function shapeOpts(b) {
  const o = {}
  o.groupId = b.groupId ? String(b.groupId) : null
  o.visibleTo = b.visibleTo ? String(b.visibleTo) : null
  o.writableBy = b.writableBy ? String(b.writableBy) : null
  o.writableFields = Array.isArray(b.writableFields) ? b.writableFields.map(String) : null
  o.expiresAt = b.expiresAt ? new Date(b.expiresAt).toISOString() : null
  return o
}

function getRow(collection, id, shared, user) {
  const scope = shared ? '' : need(user).id
  return db.prepare('SELECT rowid AS _rid, * FROM records WHERE collection = ? AND id = ? AND scope = ?').get(collection, id, scope)
}

function insertRow(user, b, shared, upsert) {
  const collection = validCollection(b.collection)
  const id = b.id === undefined || b.id === null ? uuid() : validId(String(b.id))
  const data = b.data && typeof b.data === 'object' && !Array.isArray(b.data) ? b.data : {}
  const json = JSON.stringify(data)
  if (json.length > MAX_DATA) throw httpError(413, 'PAYLOAD_TOO_LARGE', 'Record too large')
  const o = shapeOpts(b)
  if (!shared) { o.groupId = null; o.visibleTo = 'creator-and-admin'; o.writableBy = null; o.writableFields = null }
  const owner = need(user).id
  if (shared) {
    const v = o.visibleTo || 'creator-and-admin'
    if (!['public', 'group', 'creator-and-admin'].includes(v) && !/^(role|user):.+/.test(v)) throw httpError(400, 'BAD_REQUEST', 'Invalid visibleTo')
    o.visibleTo = v
    if ((v === 'group' || v.startsWith('role:') || o.writableBy === 'members') && !o.groupId) throw httpError(400, 'BAD_REQUEST', 'groupId required')
    if (o.groupId) {
      if (o.groupId.startsWith('key:')) S.ensureKeyGroup(o.groupId)
      const role = S.memberRole(o.groupId, owner)
      const me = S.userById(owner)
      if (!role && !me.is_owner) throw httpError(403, 'FORBIDDEN', 'Join the group first')
    }
  }
  const scope = shared ? '' : owner
  const t = now()
  const existing = db.prepare('SELECT * FROM records WHERE collection = ? AND id = ? AND scope = ?').get(collection, id, scope)
  if (existing) {
    if (!upsert) throw httpError(409, 'ID_EXISTS', 'A record with this id already exists')
    if (shared && !S.canWriteRow(owner, existing, Object.keys(data))) throw httpError(403, 'FORBIDDEN', 'You cannot change this record')
    const merged = { ...JSON.parse(existing.data), ...data }
    db.prepare('UPDATE records SET data = ?, updated_at = ? WHERE collection = ? AND id = ? AND scope = ?').run(JSON.stringify(merged), t, collection, id, scope)
    const row = db.prepare('SELECT * FROM records WHERE collection = ? AND id = ? AND scope = ?').get(collection, id, scope)
    emitChange(collection, 'update', row)
    return S.toRow(row)
  }
  db.prepare(
    `INSERT INTO records (collection, id, scope, owner_id, group_id, visible_to, writable_by, writable_fields, data, created_at, updated_at, expires_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(collection, id, scope, owner, o.groupId, o.visibleTo || 'creator-and-admin', o.writableBy, o.writableFields ? JSON.stringify(o.writableFields) : null, json, t, t, o.expiresAt)
  const row = db.prepare('SELECT * FROM records WHERE collection = ? AND id = ? AND scope = ?').get(collection, id, scope)
  emitChange(collection, 'insert', row)
  return S.toRow(row)
}

function selectRows(user, b, shared) {
  const collection = validCollection(b.collection)
  const f = S.buildFilters(b.filters)
  const where = [`collection = ?`, `(expires_at IS NULL OR expires_at > ?)`, f.sql]
  const params = [collection, now(), ...f.params]
  if (shared) {
    const r = S.readableSql(user && user.id)
    where.push('scope = ?', r.sql)
    params.push('', ...r.params)
  } else {
    where.push('scope = ?')
    params.push(need(user).id)
  }
  const limitN = Math.min(Math.max(parseInt(b.limit, 10) || 100, 1), 1000)
  const offset = Math.max(parseInt(b.offset, 10) || 0, 0)
  const rows = db.prepare(`SELECT * FROM records WHERE ${where.join(' AND ')} ORDER BY ${S.orderSql(b.order)} LIMIT ${limitN} OFFSET ${offset}`).all(...params)
  return rows.map(S.toRow)
}

function whereFor(user, b, shared) {
  const collection = validCollection(b.collection)
  const f = S.buildFilters(b.filters)
  const where = [`collection = ?`, `(expires_at IS NULL OR expires_at > ?)`, f.sql]
  const params = [collection, now(), ...f.params]
  if (shared) {
    const r = S.readableSql(user && user.id)
    where.push('scope = ?', r.sql)
    params.push('', ...r.params)
  } else {
    where.push('scope = ?')
    params.push(need(user).id)
  }
  return { where: where.join(' AND '), params }
}

function dataAction(user, b) {
  const a = String(b.action || '')
  const shared = a.endsWith('Shared') || a === 'searchShared'
  const base = a.replace(/Shared$/, '')
  switch (base) {
    case 'insert': return insertRow(user, b, shared, false)
    case 'upsert': return insertRow(user, b, shared, true)
    case 'select': return { rows: selectRows(user, b, shared) }
    case 'get': {
      const collection = validCollection(b.collection)
      const row = getRow(collection, validId(String(b.id)), shared, user)
      if (!row || (row.expires_at && row.expires_at < now())) return { row: null }
      if (shared && !S.canReadRow(user && user.id, row)) return { row: null }
      return { row: S.toRow(row) }
    }
    case 'update': {
      const collection = validCollection(b.collection)
      const row = getRow(collection, validId(String(b.id)), shared, user)
      if (!row) throw httpError(404, 'NOT_FOUND', 'Record not found')
      const patch = b.data && typeof b.data === 'object' ? b.data : {}
      if (shared && !(S.canReadRow(need(user).id, row) && S.canWriteRow(user.id, row, Object.keys(patch)))) throw httpError(403, 'FORBIDDEN', 'You cannot change this record')
      const merged = { ...JSON.parse(row.data), ...patch }
      const json = JSON.stringify(merged)
      if (json.length > MAX_DATA) throw httpError(413, 'PAYLOAD_TOO_LARGE', 'Record too large')
      db.prepare('UPDATE records SET data = ?, updated_at = ? WHERE collection = ? AND id = ? AND scope = ?').run(json, now(), collection, row.id, row.scope)
      const out = db.prepare('SELECT * FROM records WHERE collection = ? AND id = ? AND scope = ?').get(collection, row.id, row.scope)
      emitChange(collection, 'update', out)
      return S.toRow(out)
    }
    case 'delete': {
      const collection = validCollection(b.collection)
      const row = getRow(collection, validId(String(b.id)), shared, user)
      if (!row) return { deleted: false }
      if (shared && !S.canWriteRow(need(user).id, row)) throw httpError(403, 'FORBIDDEN', 'You cannot delete this record')
      db.prepare('DELETE FROM records WHERE collection = ? AND id = ? AND scope = ?').run(collection, row.id, row.scope)
      emitChange(collection, 'delete', row)
      return { deleted: true }
    }
    case 'increment': {
      const collection = validCollection(b.collection)
      const row = getRow(collection, validId(String(b.id)), shared, user)
      if (!row) return null
      if (shared && !S.canReadRow(user && user.id, row)) return null
      const field = String(b.field || '')
      if (!/^[A-Za-z0-9_]{1,64}$/.test(field)) throw httpError(400, 'BAD_REQUEST', 'Invalid field')
      const data = JSON.parse(row.data)
      data[field] = (Number(data[field]) || 0) + (Number(b.by) || 1)
      db.prepare('UPDATE records SET data = ?, updated_at = ? WHERE collection = ? AND id = ? AND scope = ?').run(JSON.stringify(data), now(), collection, row.id, row.scope)
      const out = db.prepare('SELECT * FROM records WHERE collection = ? AND id = ? AND scope = ?').get(collection, row.id, row.scope)
      emitChange(collection, 'update', out)
      return S.toRow(out)
    }
    case 'count': {
      const w = whereFor(user, b, shared)
      return { count: db.prepare(`SELECT COUNT(*) AS n FROM records WHERE ${w.where}`).get(...w.params).n }
    }
    case 'groupBy': {
      const w = whereFor(user, b, shared)
      const spec = b.groupField && typeof b.groupField === 'object' ? b.groupField : { value: b.groupField }
      const [[, field]] = Object.entries(spec).length ? Object.entries(spec) : [['', String(b.groupField || 'id')]]
      const isMonth = spec.month !== undefined
      const col = S.jf(String(field))
      const expr = isMonth ? `substr(${col}, 1, 7)` : col
      const lim = Math.min(parseInt(b.limit, 10) || 50, 500)
      const rows = db.prepare(`SELECT ${expr} AS k, COUNT(*) AS n FROM records WHERE ${w.where} GROUP BY k ORDER BY k DESC LIMIT ${lim}`).all(...w.params)
      return rows.map((r) => ({ key: r.k, value: r.k, count: r.n }))
    }
    case 'search': {
      const q = String(b.query || '').trim().toLowerCase()
      if (q.length < 1) return { rows: [] }
      const fields = Array.isArray(b.fields) && b.fields.length ? b.fields : ['name']
      const w = whereFor(user, { collection: b.collection, filters: b.filters }, shared)
      const like = `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`
      const ors = fields.map((f) => `LOWER(CAST(${S.jf(String(f))} AS TEXT)) LIKE ? ESCAPE '\\'`).join(' OR ')
      const lim = Math.min(Math.max(parseInt(b.limit, 10) || 50, 1), 200)
      const rows = db.prepare(`SELECT * FROM records WHERE ${w.where} AND (${ors}) ORDER BY ${S.orderSql(b.order)} LIMIT ${lim}`).all(...w.params, ...fields.map(() => like))
      return { rows: rows.map(S.toRow) }
    }
    default: throw httpError(400, 'BAD_REQUEST', 'Unknown action')
  }
}

// ───────── groups ─────────
function groupOut(g, role) {
  return { id: g.id, name: g.name, description: g.description, avatarUrl: g.avatar_url, closed: !!g.closed, createdBy: g.created_by, createdAt: g.created_at, ...(role ? { role } : {}) }
}
function groupAction(user, b) {
  const a = String(b.action)
  need(user)
  const gid = b.groupId ? String(b.groupId) : null
  if (gid && gid.startsWith('key:')) S.ensureKeyGroup(gid)
  const group = gid ? db.prepare('SELECT * FROM groups_ WHERE id = ?').get(gid) : null
  const isAdmin = gid ? S.isGroupAdmin(gid, user.id) || !!user.is_owner : false
  switch (a) {
    case 'createGroup': {
      limit('mkgroup:' + user.id, 60, 3600000)
      const id = uuid()
      db.prepare('INSERT INTO groups_ (id, name, description, avatar_url, closed, created_by, created_at) VALUES (?,?,?,?,?,?,?)').run(
        id, String(b.name || 'Group').slice(0, 80), String(b.description || '').slice(0, 300), String(b.avatarUrl || ''), b.closed === false ? 0 : 1, user.id, now(),
      )
      S.addMember(id, user.id, 'owner')
      return { group: groupOut(db.prepare('SELECT * FROM groups_ WHERE id = ?').get(id), 'owner') }
    }
    case 'getGroups': {
      const rows = db.prepare('SELECT g.*, m.role AS role FROM groups_ g JOIN group_members m ON m.group_id = g.id WHERE m.user_id = ?').all(user.id)
      return { groups: rows.map((g) => groupOut(g, g.role)) }
    }
    case 'joinGroup': {
      if (!group) throw httpError(404, 'NOT_FOUND', 'Group not found')
      if (group.closed && !S.memberRole(gid, user.id)) throw httpError(403, 'GROUP_CLOSED', 'This group is invite only')
      S.addMember(gid, user.id, 'member')
      return { ok: true }
    }
    case 'leaveGroup': {
      if (!group) return { ok: true }
      const role = S.memberRole(gid, user.id)
      db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(gid, user.id)
      if (role === 'owner') {
        const next = db.prepare('SELECT user_id FROM group_members WHERE group_id = ? ORDER BY (role = \'admin\') DESC, joined_at LIMIT 1').get(gid)
        if (next) db.prepare("UPDATE group_members SET role = 'owner' WHERE group_id = ? AND user_id = ?").run(gid, next.user_id)
      }
      return { ok: true }
    }
    case 'getGroupMembers': {
      if (!group) throw httpError(404, 'NOT_FOUND', 'Group not found')
      if (!S.memberRole(gid, user.id) && !user.is_owner) throw httpError(403, 'FORBIDDEN', 'Not a member')
      const rows = db.prepare(`SELECT m.user_id, m.role, m.joined_at, u.display_name, u.avatar_url FROM group_members m LEFT JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY m.joined_at`).all(gid)
      return { members: rows.map((r) => ({ userId: r.user_id, role: r.role, joinedAt: r.joined_at, displayName: r.display_name || '', avatarUrl: r.avatar_url || '' })) }
    }
    case 'inviteToGroup': {
      if (!group) throw httpError(404, 'NOT_FOUND', 'Group not found')
      const target = S.userById(String(b.targetId || ''))
      if (!target || target.disabled) throw httpError(404, 'NOT_FOUND', 'Person not found')
      if (!S.memberRole(gid, user.id)) throw httpError(403, 'FORBIDDEN', 'Not a member')
      if (group.closed && !isAdmin) throw httpError(403, 'FORBIDDEN', 'Only admins can add people')
      S.addMember(gid, target.id, 'member')
      return { ok: true }
    }
    case 'getMyRole': return { role: S.memberRole(gid, user.id) }
    case 'canAdmin': return { canAdmin: isAdmin }
    case 'getMyPowers': {
      const role = S.memberRole(gid, user.id)
      if (role === 'owner' || role === 'admin' || user.is_owner) return { powers: ['read', 'write', 'manage'] }
      return { powers: role ? ['read', 'write'] : [] }
    }
    case 'appointAdmin':
    case 'revokeAdmin': {
      if (!isAdmin) throw httpError(403, 'FORBIDDEN', 'Admins only')
      const t = String(b.targetId || b.userId || '')
      const r = S.memberRole(gid, t)
      if (!r) throw httpError(404, 'NOT_FOUND', 'Not a member')
      if (r === 'owner') throw httpError(400, 'BAD_REQUEST', 'The owner keeps their role')
      db.prepare('UPDATE group_members SET role = ? WHERE group_id = ? AND user_id = ?').run(a === 'appointAdmin' ? 'admin' : 'member', gid, t)
      return { ok: true }
    }
    default: throw httpError(400, 'BAD_REQUEST', 'Unknown group action')
  }
}

// ───────── AI proxy (Gemini key stays on the server) ─────────
async function aiAction(user, b) {
  need(user)
  const key = process.env.GEMINI_API_KEY
  if (!key) throw httpError(503, 'SECRET_MISSING', 'AI is not configured on the server')
  limit('ai:' + user.id, 40, 600000)
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
  const mode = b.mode === 'rewrite' ? 'rewrite' : 'translate'
  const prompt = str(b.prompt, 6000, 'prompt')
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: mode === 'rewrite' ? 0.6 : 0.2, maxOutputTokens: mode === 'rewrite' ? 400 : 900 },
    }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw httpError(res.status === 429 ? 429 : 502, res.status === 429 ? 'QUOTA_EXCEEDED' : 'UPSTREAM_FAILED', 'AI provider error')
  return json
}
async function aiStatus(user) {
  need(user)
  if (!user.is_owner) throw httpError(403, 'FORBIDDEN', 'Owner only')
  if (!process.env.GEMINI_API_KEY) throw httpError(503, 'SECRET_MISSING', 'No key')
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY } })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw httpError(res.status, 'UPSTREAM_FAILED', 'AI provider error')
  return { models: json.models || [] }
}

// ───────── push (in-app live now; device push gateway plugs in here) ─────────
function pushAction(user, b) {
  need(user)
  const a = String(b.action)
  if (a === 'register') {
    db.prepare('INSERT OR REPLACE INTO push_tokens (user_id, token, platform, created_at) VALUES (?,?,?,?)').run(user.id, str(b.token, 400, 'token'), String(b.platform || 'android'), now())
    return { ok: true }
  }
  if (a === 'unregister') {
    db.prepare('DELETE FROM push_tokens WHERE user_id = ? AND token = ?').run(user.id, String(b.token || ''))
    return { ok: true }
  }
  if (a === 'broadcast') {
    if (!user.is_owner) throw httpError(403, 'FORBIDDEN', 'Owner only')
    const msg = { title: String(b.title || '').slice(0, 120), body: String(b.body || '').slice(0, 300), url: b.url ? String(b.url).slice(0, 200) : undefined, from: user.id }
    const all = db.prepare('SELECT id FROM users WHERE disabled = 0').all()
    for (const u of all) notifyUser(u.id, msg)
    return { sent: all.length }
  }
  if (a === 'send' || a === 'sendToGroup') {
    limit('push:' + user.id, 300, 600000)
    const msg = { title: String(b.title || '').slice(0, 120), body: String(b.body || '').slice(0, 300), icon: b.icon ? String(b.icon) : undefined, url: b.url ? String(b.url).slice(0, 200) : undefined, from: user.id }
    let targets = []
    if (a === 'send') targets = [String(b.to || user.id)]
    else {
      const gid = String(b.groupId || '')
      if (!S.memberRole(gid, user.id)) throw httpError(403, 'FORBIDDEN', 'Not a member')
      targets = db.prepare('SELECT user_id FROM group_members WHERE group_id = ? AND user_id != ?').all(gid, user.id).map((r) => r.user_id)
    }
    for (const t of targets) notifyUser(t, msg)
    return { sent: targets.length }
  }
  throw httpError(400, 'BAD_REQUEST', 'Unknown push action')
}

// ───────── uploads ─────────
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let n = 0
    req.on('data', (c) => {
      n += c.length
      if (n > max) { reject(httpError(413, 'PAYLOAD_TOO_LARGE', 'Body too large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}
const SAFE_MIME = /^(image|video|audio)\/[a-z0-9.+-]+$|^(application\/(pdf|zip|json|msword|vnd\.[a-z0-9.+-]+|octet-stream)|text\/plain)$/i
async function upload(user, req) {
  need(user)
  limit('upload:' + user.id, 120, 3600000)
  const buf = await readBody(req, MAX_UPLOAD)
  if (!buf.length) throw httpError(400, 'BAD_REQUEST', 'Empty file')
  const name = String(decodeURIComponent(req.headers['x-filename'] || 'file.bin')).replace(/[^\w.\- ]+/g, '_').slice(-100) || 'file.bin'
  let mime = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim()
  if (!SAFE_MIME.test(mime)) mime = 'application/octet-stream'
  const id = uuid()
  fs.writeFileSync(path.join(S.DATA_DIR, 'uploads', id), buf)
  db.prepare('INSERT INTO files (id, owner_id, name, mime, size, created_at) VALUES (?,?,?,?,?,?)').run(id, user.id, name, mime, buf.length, now())
  return { id, url: `/files/${id}/${encodeURIComponent(name)}`, name, size: buf.length, mime }
}
function serveFile(req, res, id) {
  const f = db.prepare('SELECT * FROM files WHERE id = ?').get(id)
  const p = path.join(S.DATA_DIR, 'uploads', id)
  if (!f || !fs.existsSync(p)) return json(res, 404, { error: 'Not found', code: 'NOT_FOUND' })
  const total = f.size
  const inline = /^(image|video|audio)\//.test(f.mime) || f.mime === 'application/pdf'
  const headers = {
    'content-type': f.mime, 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox",
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
  }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
  if (range) {
    let start = range[1] ? parseInt(range[1], 10) : total - parseInt(range[2], 10)
    let end = range[1] && range[2] ? parseInt(range[2], 10) : total - 1
    if (!(start >= 0 && end < total && start <= end)) { res.writeHead(416, { 'content-range': `bytes */${total}` }); return res.end() }
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${total}`, 'content-length': end - start + 1 })
    return fs.createReadStream(p, { start, end }).pipe(res)
  }
  res.writeHead(200, { ...headers, 'content-length': total })
  fs.createReadStream(p).pipe(res)
}

// ───────── HTTP server ─────────
function cors(res) {
  res.setHeader('access-control-allow-origin', process.env.CORS_ORIGIN || '*')
  res.setHeader('access-control-allow-headers', 'content-type, authorization, x-filename')
  res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS')
  res.setHeader('access-control-max-age', '86400')
}
function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}
async function readJson(req) {
  const buf = await readBody(req, 512 * 1024)
  if (!buf.length) return {}
  try { return JSON.parse(buf.toString('utf8')) } catch { throw httpError(400, 'BAD_REQUEST', 'Invalid JSON') }
}
function bearer(req) {
  const h = String(req.headers.authorization || '')
  return h.startsWith('Bearer ') ? h.slice(7) : null
}

const server = http.createServer(async (req, res) => {
  cors(res)
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end() }
  const url = new URL(req.url, 'http://x')
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim()
  try {
    if (url.pathname === '/health') return json(res, 200, { ok: true, time: now() })
    const m = /^\/files\/([0-9a-f-]{36})(\/.*)?$/.exec(url.pathname)
    if (m && req.method === 'GET') return serveFile(req, res, m[1])
    const user = readToken(bearer(req))
    if (req.method === 'POST' && url.pathname === '/api/upload') return json(res, 200, await upload(user, req))
    if (req.method === 'GET' && url.pathname === '/api/auth/me') return json(res, 200, { user: S.publicUser(need(user)) })
    if (req.method !== 'POST') return json(res, 404, { error: 'Not found', code: 'NOT_FOUND' })
    const body = await readJson(req)
    switch (url.pathname) {
      case '/api/auth/signup': return json(res, 200, signup(body, ip))
      case '/api/auth/signin': return json(res, 200, signin(body, ip))
      case '/api/auth/signout': {
        if (user) db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(user.id)
        return json(res, 200, { ok: true })
      }
      case '/api/auth/profile': {
        need(user)
        const dn = body.displayName !== undefined ? String(body.displayName).slice(0, 60) : user.display_name
        db.prepare('UPDATE users SET display_name = ?, avatar_url = ? WHERE id = ?').run(dn, body.avatarUrl !== undefined ? String(body.avatarUrl) : user.avatar_url, user.id)
        return json(res, 200, { user: S.publicUser(S.userById(user.id)) })
      }
      case '/api/auth/delete-account': {
        need(user)
        if (!checkPassword(String(body.password || ''), user.password_hash)) throw httpError(401, 'BAD_CREDENTIALS', 'Wrong password')
        db.prepare('DELETE FROM records WHERE owner_id = ?').run(user.id)
        db.prepare('DELETE FROM group_members WHERE user_id = ?').run(user.id)
        db.prepare('DELETE FROM push_tokens WHERE user_id = ?').run(user.id)
        db.prepare('DELETE FROM users WHERE id = ?').run(user.id)
        return json(res, 200, { ok: true })
      }
      case '/api/data': limit('data:' + (user ? user.id : ip), 1200, 60000); return json(res, 200, { result: dataAction(user, body) })
      case '/api/social': return json(res, 200, groupAction(user, body))
      case '/api/ai': return json(res, 200, await aiAction(user, body))
      case '/api/ai/status': return json(res, 200, await aiStatus(user))
      case '/api/files/summary': {
        need(user)
        const r = db.prepare('SELECT COALESCE(SUM(size),0) AS bytes, COUNT(*) AS count FROM files WHERE owner_id = ?').get(user.id)
        return json(res, 200, { bytes: r.bytes, count: r.count })
      }
      case '/api/push': return json(res, 200, pushAction(user, body))
      default: return json(res, 404, { error: 'Not found', code: 'NOT_FOUND' })
    }
  } catch (e) {
    const status = e.status || 500
    if (status >= 500) console.error(e)
    json(res, status, { error: status >= 500 ? 'Server error' : e.message, code: e.code || (status >= 500 ? 'SERVER_ERROR' : 'ERROR') })
  }
})

// ───────── WebSocket ─────────
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 })
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname !== '/ws') return socket.destroy()
  const user = readToken(url.searchParams.get('token'))
  wss.handleUpgrade(req, socket, head, (ws) => {
    const c = { id: uuid(), ws, userId: user ? user.id : null, rooms: new Map(), alive: true }
    sockets.add(c)
    send(c, { t: 'hello', userId: c.userId })
    ws.on('pong', () => { c.alive = true })
    ws.on('message', (raw) => {
      let m
      try { m = JSON.parse(raw.toString()) } catch { return }
      if (!c.userId) return
      if (m.t === 'join' && typeof m.room === 'string' && roomAllowed(c.userId, m.room) && c.rooms.size < 20) {
        const info = { ...(m.info && typeof m.info === 'object' ? m.info : {}), uid: c.userId }
        c.rooms.set(m.room, info)
        if (!rooms.has(m.room)) rooms.set(m.room, new Map())
        rooms.get(m.room).set(c.id, info)
        broadcastRoom(m.room)
      } else if (m.t === 'update' && c.rooms.has(m.room)) {
        const info = { ...(m.info && typeof m.info === 'object' ? m.info : {}), uid: c.userId }
        c.rooms.set(m.room, info)
        rooms.get(m.room).set(c.id, info)
        broadcastRoom(m.room)
      } else if (m.t === 'leave' && c.rooms.has(m.room)) {
        const mm = rooms.get(m.room)
        if (mm) { mm.delete(c.id); if (!mm.size) rooms.delete(m.room) }
        c.rooms.delete(m.room)
        broadcastRoom(m.room)
        send(c, { t: 'presence', room: m.room, users: roomUsers(m.room) })
      } else if (m.t === 'ping') send(c, { t: 'pong' })
    })
    ws.on('close', () => { leaveAll(c); sockets.delete(c) })
    ws.on('error', () => {})
  })
})
setInterval(() => {
  for (const c of sockets) {
    if (!c.alive) { try { c.ws.terminate() } catch {} continue }
    c.alive = false
    try { c.ws.ping() } catch {}
  }
  S.purgeExpired()
}, 30000).unref()

for (const k of ['key:wasl-moderation']) { try { S.ensureKeyGroup(k) } catch {} }
export { server }
if (process.env.NO_LISTEN !== '1') {
  server.listen(PORT, () => console.log(`WASL server listening on :${PORT} (data: ${S.DATA_DIR})`))
}
