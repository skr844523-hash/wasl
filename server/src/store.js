// WASL data layer. SQLite via node:sqlite (built into Node 22.5+). All SQL here uses
// json_extract for record fields; a PostgreSQL port only needs the jf() helper and the
// connection wrapper replaced (see docs/BACKEND.md).
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data')
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true })

export const db = new DatabaseSync(process.env.DB_FILE || path.join(DATA_DIR, 'wasl.db'))
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '', avatar_url TEXT NOT NULL DEFAULT '',
  is_owner INTEGER NOT NULL DEFAULT 0, disabled INTEGER NOT NULL DEFAULT 0,
  token_version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS records (
  collection TEXT NOT NULL, id TEXT NOT NULL, scope TEXT NOT NULL DEFAULT '',
  owner_id TEXT, group_id TEXT, visible_to TEXT NOT NULL DEFAULT 'creator-and-admin',
  writable_by TEXT, writable_fields TEXT, data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, expires_at TEXT,
  PRIMARY KEY (collection, id, scope)
);
CREATE INDEX IF NOT EXISTS records_group ON records (collection, group_id);
CREATE INDEX IF NOT EXISTS records_owner ON records (collection, owner_id);
CREATE INDEX IF NOT EXISTS records_created ON records (collection, created_at);
CREATE TABLE IF NOT EXISTS groups_ (
  id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '', closed INTEGER NOT NULL DEFAULT 1,
  key TEXT UNIQUE, created_by TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT NOT NULL, PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS gm_user ON group_members (user_id);
CREATE TABLE IF NOT EXISTS push_tokens (
  user_id TEXT NOT NULL, token TEXT NOT NULL, platform TEXT NOT NULL DEFAULT 'android',
  created_at TEXT NOT NULL, PRIMARY KEY (user_id, token)
);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL,
  size INTEGER NOT NULL, created_at TEXT NOT NULL
);
`)

export const now = () => new Date().toISOString()
export const uuid = () => crypto.randomUUID()

/** SQL expression for a record field (document fields live in the JSON column). */
export function jf(field) {
  if (field === 'id') return 'id'
  if (field === 'createdAt') return 'created_at'
  if (field === 'updatedAt') return 'updated_at'
  if (!/^[A-Za-z0-9_.]{1,64}$/.test(field)) throw httpError(400, 'BAD_REQUEST', 'Invalid field name')
  return `json_extract(data, '$.${field}')`
}

export function httpError(status, code, message) {
  return Object.assign(new Error(message || code), { status, code })
}

// ───────── users ─────────
export function userById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id)
}
export function userByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).trim().toLowerCase())
}
export function publicUser(u) {
  if (!u) return null
  return { id: u.id, email: u.email, displayName: u.display_name, avatarUrl: u.avatar_url, isOwner: !!u.is_owner }
}

// ───────── groups ─────────
export function memberRole(groupId, userId) {
  if (!groupId || !userId) return null
  const r = db.prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?').get(groupId, userId)
  return r ? r.role : null
}
export function isGroupAdmin(groupId, userId) {
  const r = memberRole(groupId, userId)
  return r === 'owner' || r === 'admin'
}
export function addMember(groupId, userId, role = 'member') {
  db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?,?,?,?)').run(
    groupId, userId, role, now(),
  )
}
/** Virtual groups named key:<slug> (e.g. key:wasl-moderation) have the app owners as admins. */
export function ensureKeyGroup(key) {
  let g = db.prepare('SELECT * FROM groups_ WHERE id = ?').get(key)
  if (!g) {
    db.prepare('INSERT INTO groups_ (id, name, closed, key, created_at) VALUES (?,?,1,?,?)').run(key, key, key, now())
  }
  for (const o of db.prepare('SELECT id FROM users WHERE is_owner = 1').all()) addMember(key, o.id, 'admin')
}

// ───────── record visibility (the server decides who reads and writes, not the UI) ─────────
/** SQL fragment + params that restrict records to what `userId` may read. */
export function readableSql(userId) {
  if (!userId) return { sql: "(visible_to = 'public')", params: [] }
  return {
    sql: `(
      visible_to = 'public'
      OR owner_id = ?
      OR (visible_to = 'group' AND group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))
      OR visible_to = 'user:' || ?
      OR (group_id IS NOT NULL AND group_id IN (SELECT group_id FROM group_members WHERE user_id = ? AND role IN ('owner','admin')))
      OR (visible_to LIKE 'role:%' AND group_id IN (SELECT group_id FROM group_members WHERE user_id = ? AND role = substr(visible_to, 6)))
      OR EXISTS (SELECT 1 FROM users WHERE id = ? AND is_owner = 1)
    )`,
    params: [userId, userId, userId, userId, userId, userId],
  }
}

export function canReadRow(userId, row) {
  if (row.visible_to === 'public') return true
  if (!userId) return false
  if (row.owner_id === userId) return true
  const u = userById(userId)
  if (u && u.is_owner) return true
  const v = row.visible_to
  if (v === 'group') return !!memberRole(row.group_id, userId)
  if (v === `user:${userId}`) return true
  if (row.group_id && isGroupAdmin(row.group_id, userId)) return true
  if (v.startsWith('role:')) return memberRole(row.group_id, userId) === v.slice(5)
  return false
}

/** May `userId` change or delete this row? `fields` = keys being changed (undefined on delete). */
export function canWriteRow(userId, row, fields) {
  if (!userId) return false
  if (row.owner_id === userId) return true
  const u = userById(userId)
  if (u && u.is_owner) return true
  if (row.group_id && isGroupAdmin(row.group_id, userId)) return true
  const w = row.writable_by
  if (!w) return false
  let allowed = false
  if (w === 'anyone') allowed = canReadRow(userId, row)
  else if (w === 'members') allowed = !!memberRole(row.group_id, userId)
  else if (w === 'admins') allowed = false
  else if (w === `user:${userId}`) allowed = true
  if (!allowed) return false
  if (fields && row.writable_fields) {
    const ok = new Set(JSON.parse(row.writable_fields))
    return fields.every((f) => ok.has(f))
  }
  return true
}

export function toRow(r) {
  const data = JSON.parse(r.data || '{}')
  return { ...data, id: r.id, createdAt: r.created_at, updatedAt: r.updated_at, _createdBy: r.owner_id || null }
}

// ───────── filters ─────────
const OPS = { gte: '>=', gt: '>', lte: '<=', lt: '<', ne: '!=' }
export function buildFilters(filters) {
  const sql = []
  const params = []
  for (const [field, cond] of Object.entries(filters || {})) {
    const col = jf(field)
    if (cond !== null && typeof cond === 'object' && !Array.isArray(cond)) {
      for (const [op, val] of Object.entries(cond)) {
        if (op === 'in') {
          const list = Array.isArray(val) ? val : []
          if (!list.length) { sql.push('0'); continue }
          sql.push(`${col} IN (${list.map(() => '?').join(',')})`)
          params.push(...list.map(norm))
        } else if (op === 'between') {
          sql.push(`${col} BETWEEN ? AND ?`)
          params.push(norm(val[0]), norm(val[1]))
        } else if (OPS[op]) {
          sql.push(`${col} ${OPS[op]} ?`)
          params.push(norm(val))
        } else throw httpError(400, 'BAD_REQUEST', `Unknown filter operator ${op}`)
      }
    } else if (cond === null) {
      sql.push(`${col} IS NULL`)
    } else {
      sql.push(`${col} = ?`)
      params.push(norm(cond))
    }
  }
  return { sql: sql.length ? sql.join(' AND ') : '1', params }
}
function norm(v) {
  if (typeof v === 'boolean') return v ? 1 : 0
  return v
}
export function orderSql(order) {
  const o = typeof order === 'string' && order ? order : '-createdAt'
  const desc = o.startsWith('-')
  return `${jf(o.replace(/^[-+]/, ''))} ${desc ? 'DESC' : 'ASC'}, rowid ${desc ? 'DESC' : 'ASC'}`
}

export function purgeExpired() {
  db.prepare("DELETE FROM records WHERE expires_at IS NOT NULL AND expires_at < ?").run(now())
}
