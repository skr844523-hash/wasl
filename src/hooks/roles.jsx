import { createContext, useContext, useMemo } from 'react'
import { useLiveShared } from '../sdk/useLive'
import { useSession } from './session'
import { C } from './wasl'

export const POWERS = ['reports', 'delete', 'suspend', 'verify']
export const ROLE_PRESETS = {
  moderator: ['reports', 'delete'],
  senior: ['reports', 'delete', 'suspend', 'verify'],
}
const Ctx = createContext({ roles: {}, verified: new Set(), has: () => false, myPowers: [], isStaff: false })
export const useRoles = () => useContext(Ctx)

export function RolesProvider({ children }) {
  const { user, isOwner } = useSession()
  const { data: roleRows } = useLiveShared(C.roles, { limit: 500 })
  const { data: verRows } = useLiveShared(C.verified, { limit: 2000 })
  const value = useMemo(() => {
    const roles = {}
    for (const r of roleRows || []) roles[r.userId || r.id] = r
    const verified = new Set((verRows || []).map((v) => v.userId || v.id))
    const mine = user && roles[user.id] && roles[user.id].powers
    const myPowers = isOwner ? POWERS : POWERS.filter((p) => mine && mine[p] === true)
    return { roles, verified, myPowers, isStaff: isOwner || myPowers.length > 0, has: (p) => isOwner || myPowers.includes(p) }
  }, [roleRows, verRows, user, isOwner])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
