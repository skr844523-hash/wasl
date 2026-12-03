// WASL groups on the Realtime Database: groups/{id} = { name, closed, owner, members{}, admins{} }.
// Membership drives the security rules for every shared chat row.
import { ref, get, set, update, remove, push } from 'firebase/database'
import { rtdb, fauth } from './firebase'

function sdkError(message, code, status) {
  return Object.assign(new Error(message || code || 'ERROR'), { code: code || 'ERROR', status: status || 0 })
}
const uid = () => (fauth.currentUser && fauth.currentUser.uid) || ''
function needAuth() { if (!uid()) throw sdkError('AUTH_REQUIRED', 'AUTH_REQUIRED', 401) }

async function readGroup(groupId) {
  const snap = await get(ref(rtdb, 'groups/' + groupId))
  const v = snap.val()
  return v ? { id: groupId, ...v } : null
}

export const social = {
  async createGroup(opts = {}) {
    needAuth()
    const o = typeof opts === 'string' ? { name: opts } : opts
    const id = push(ref(rtdb, 'groups')).key
    const row = {
      name: String(o.name || 'WASL').slice(0, 60),
      closed: o.closed !== false,
      owner: uid(),
      createdAt: new Date().toISOString(),
      members: { [uid()]: true },
      admins: { [uid()]: true },
    }
    await set(ref(rtdb, 'groups/' + id), row)
    return { id, ...row, members: [uid()], admins: [uid()] }
  },

  async getGroups() {
    needAuth()
    const snap = await get(ref(rtdb, 'groups'))
    const all = snap.val() || {}
    return Object.keys(all)
      .filter((id) => all[id] && all[id].members && all[id].members[uid()])
      .map((id) => ({ id, ...all[id] }))
  },

  async joinGroup(groupId) {
    needAuth()
    const g = await readGroup(groupId)
    if (!g) throw sdkError('NOT_FOUND', 'NOT_FOUND', 404)
    if (g.closed && !(g.members && g.members[uid()])) throw sdkError('CLOSED_GROUP', 'CLOSED_GROUP', 403)
    await update(ref(rtdb, 'groups/' + groupId + '/members'), { [uid()]: true })
    return { joined: true }
  },

  async leaveGroup(groupId) {
    needAuth()
    // admins first: once my member row is gone the rules no longer let me touch admins
    await remove(ref(rtdb, 'groups/' + groupId + '/admins/' + uid()))
    await remove(ref(rtdb, 'groups/' + groupId + '/members/' + uid()))
    return { left: true }
  },

  async inviteToGroup(groupId, targetId) {
    needAuth()
    const g = await readGroup(groupId)
    if (!g) throw sdkError('NOT_FOUND', 'NOT_FOUND', 404)
    const me = uid()
    const mine = (g.members && g.members[me]) || (g.admins && g.admins[me]) || g.owner === me
    if (!mine) throw sdkError('NOT_MEMBER', 'NOT_MEMBER', 403)
    await update(ref(rtdb, 'groups/' + groupId + '/members'), { [targetId]: true })
    return { invited: true }
  },

  async getGroupMembers(groupId) {
    needAuth()
    const g = await readGroup(groupId)
    if (!g) return []
    const members = Object.keys(g.members || {})
    const admins = g.admins || {}
    return members.map((id) => ({ userId: id, id, role: g.owner === id ? 'owner' : admins[id] ? 'admin' : 'member' }))
  },

  async getMyPowers(groupId) {
    needAuth()
    const g = await readGroup(groupId)
    if (!g) return []
    const me = uid()
    const powers = []
    if ((g.members && g.members[me]) || g.owner === me) powers.push('member', 'read', 'write')
    if ((g.admins && g.admins[me]) || g.owner === me) powers.push('admin', 'manage', 'invite')
    return powers
  },

  async canAdmin(groupId) {
    needAuth()
    const g = await readGroup(groupId)
    if (!g) return false
    const me = uid()
    return g.owner === me || !!(g.admins && g.admins[me])
  },

  async appointAdmin(groupId, targetId) {
    needAuth()
    if (!(await this.canAdmin(groupId))) throw sdkError('FORBIDDEN', 'FORBIDDEN', 403)
    await update(ref(rtdb, 'groups/' + groupId), { ['members/' + targetId]: true, ['admins/' + targetId]: true })
    return { ok: true }
  },

  async revokeAdmin(groupId, targetId) {
    needAuth()
    if (!(await this.canAdmin(groupId))) throw sdkError('FORBIDDEN', 'FORBIDDEN', 403)
    await remove(ref(rtdb, 'groups/' + groupId + '/admins/' + targetId))
    return { ok: true }
  },
}
