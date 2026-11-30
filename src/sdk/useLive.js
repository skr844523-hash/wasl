import { useState, useEffect, useRef, useCallback } from 'react'
import { db } from './db'
import { auth } from './auth'
import { onChange, onResync, watchCollection, startRealtime } from './realtime'

const DEBOUNCE_MS = 250
const MAX_WAIT_MS = 2000

function make(shared) {
  return function useLiveData(collection, opts = {}) {
    const { filters, order, limit, enabled = true } = opts
    const key = JSON.stringify([collection, filters || {}, order || '', limit || 0, enabled])
    const [state, setState] = useState({ data: [], loading: true, error: null })
    const fetchRef = useRef(() => {})
    const userId = (auth.getCurrentUser() || {}).id

    useEffect(() => {
      if (!enabled || !collection) { setState({ data: [], loading: false, error: null }); return }
      let alive = true
      let seq = 0
      let debounce = null
      let maxWait = null
      let first = true
      setState((s) => ({ ...s, loading: true }))
      startRealtime()
      const run = async () => {
        clearTimeout(debounce); clearTimeout(maxWait); debounce = maxWait = null
        const my = ++seq
        try {
          const o = { order, limit }
          const rows = shared ? await db.selectShared(collection, filters || {}, o) : await db.select(collection, filters || {}, o)
          if (alive && my === seq) setState({ data: rows, loading: false, error: null })
        } catch (error) {
          if (alive && my === seq) setState((s) => ({ data: first ? [] : s.data, loading: false, error }))
        }
        first = false
      }
      const schedule = () => {
        clearTimeout(debounce)
        debounce = setTimeout(run, DEBOUNCE_MS)
        if (!maxWait) maxWait = setTimeout(run, MAX_WAIT_MS)
      }
      fetchRef.current = run
      run()
      // the database itself tells us when this collection changes — no socket needed
      const unwatch = watchCollection(collection, shared, filters || {})
      const offChange = onChange((m) => { if (m.collection === collection) schedule() })
      const offResync = onResync(schedule)
      const onVisible = () => { if (document.visibilityState === 'visible') schedule() }
      const onOnline = () => schedule()
      document.addEventListener('visibilitychange', onVisible)
      window.addEventListener('online', onOnline)
      return () => {
        alive = false
        clearTimeout(debounce); clearTimeout(maxWait)
        unwatch(); offChange(); offResync()
        document.removeEventListener('visibilitychange', onVisible)
        window.removeEventListener('online', onOnline)
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, userId])

    const refetch = useCallback(() => fetchRef.current(), [])
    return { ...state, refetch }
  }
}

export const useLive = make(false)
export const useLiveShared = make(true)
