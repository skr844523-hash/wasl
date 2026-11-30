import { initFcm } from '../sdk/fcm'
import { showLocal } from '../sdk/push'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { auth } from '../sdk/auth'
import { db } from '../sdk/db'
import { C, ensureProfile, safe, syncContactIndex, touchLastSeen } from './wasl'

const SessionCtx = createContext(null)
const PrefsCtx = createContext(null)

export function SessionProvider({ children }) {
  const [user, setUser] = useState(() => auth.getCurrentUser())
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [isOwner, setIsOwner] = useState(false)

  useEffect(() => {
    let alive = true
    const unsub = auth.onAuthChange(async (u) => {
      if (!alive) return
      setUser(u)
      setIsOwner(!!auth.isAppOwner())
      if (!u) {
        setProfile(null)
        setLoading(false)
        return
      }
      setLoading(true)
      const p = await safe(ensureProfile(u))
      if (!alive) return
      setProfile(p || null)
      setLoading(false)
    })
    return () => {
      alive = false
      try { if (unsub) unsub() } catch (e) { /* ignore */ }
    }
  }, [])

  // background push: register this device once signed in (native only)
  useEffect(() => {
    if (!user) return
    initFcm((u) => { location.hash = String(u).replace(/^#/, '') }, showLocal)
  }, [user && user.id])

  useEffect(() => { if (user) syncContactIndex(user.id) }, [user && user.id])

  // keep "last seen" honest: written from a live session, never invented
  useEffect(() => {
    if (!user) return
    const tick = () => { if (document.visibilityState === 'visible') touchLastSeen(user.id) }
    tick()
    const id = setInterval(tick, 60000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [user])

  const refreshProfile = useCallback(async () => {
    if (!user) return null
    const p = await safe(db.getShared(C.profiles, user.id))
    if (p) setProfile(p)
    return p
  }, [user])

  const value = useMemo(
    () => ({
      user,
      profile,
      loading,
      isOwner,
      refreshProfile,
      setProfile,
      // suspension is written by an admin onto the person's own public profile row,
      // so every device reads the same state instead of trusting local storage
      suspended: !!(profile && profile.suspended),
      me: profile || user,
    }),
    [user, profile, loading, isOwner, refreshProfile],
  )

  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>
}

export function useSession() {
  return useContext(SessionCtx)
}

/* per-device-per-login chat preferences: pinned / archived / muted */
const EMPTY_PREFS = { pinned: {}, archived: {}, muted: {}, wallpaper: 'aurora' }

export function PrefsProvider({ children }) {
  const { user } = useSession()
  const [prefs, setPrefs] = useState(EMPTY_PREFS)

  useEffect(() => {
    let alive = true
    if (!user) return
    ;(async () => {
      const row = await safe(db.get(C.prefs, 'settings'))
      if (alive && row) {
        // keep every bucket (pinned / archived / muted / storyMuted / wallpaper):
        // spreading the stored row means a new preference never silently resets
        setPrefs({
          ...EMPTY_PREFS,
          ...row,
          pinned: row.pinned || {},
          archived: row.archived || {},
          muted: row.muted || {},
          storyMuted: row.storyMuted || {},
        })
      }
    })()
    return () => { alive = false }
  }, [user])

  const persist = useCallback(async (next) => {
    setPrefs(next)
    await safe(db.upsert(C.prefs, next, 'settings'), null)
  }, [])

  const setPref = useCallback((key, value) => {
    setPrefs((cur) => {
      const next = { ...cur, [key]: value }
      safe(db.upsert(C.prefs, next, 'settings'), null)
      return next
    })
  }, [])

  const toggle = useCallback(
    (bucket, chatId) => {
      setPrefs((cur) => {
        const map = { ...(cur[bucket] || {}) }
        if (map[chatId]) delete map[chatId]
        else map[chatId] = true
        const next = { ...cur, [bucket]: map }
        safe(db.upsert(C.prefs, next, 'settings'), null)
        return next
      })
    },
    [],
  )

  const value = useMemo(() => ({ prefs, toggle, persist, setPref }), [prefs, toggle, persist, setPref])
  return <PrefsCtx.Provider value={value}>{children}</PrefsCtx.Provider>
}

export function usePrefs() {
  return useContext(PrefsCtx) || { prefs: EMPTY_PREFS, toggle: () => {}, persist: () => {}, setPref: () => {} }
}
