import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { App as CapApp } from '@capacitor/app'
import { ref, onValue, onDisconnect, serverTimestamp } from 'firebase/database'
import { rtdb } from '../sdk/firebase'
import { realtime } from '../sdk/realtime'
import { touchLastSeen } from './wasl'
import { useSession } from './session'

const OnlineCtx = createContext(new Set())

export function OnlineProvider({ children }) {
  const { user } = useSession()
  const [online, setOnline] = useState(() => new Set())

  useEffect(() => {
    if (!user) { setOnline(new Set()); return }
    const room = realtime.presence('wasl_online', { uid: user.id, name: user.displayName || '' })
    const off = room.onSync((users) => {
      const next = new Set()
      for (const u of users || []) if (u && u.uid) next.add(u.uid)
      setOnline(next)
    })
    // background = offline right away; foreground = back online
    const onVis = () => {
      if (document.visibilityState === 'hidden') { room.pause(); touchLastSeen(user.id) } else room.resume()
    }
    document.addEventListener('visibilitychange', onVis)
    let appSub
    try { CapApp.addListener('appStateChange', (st) => { if (st.isActive) room.resume(); else { room.pause(); touchLastSeen(user.id) } }).then((h) => { appSub = h }).catch(() => {}) } catch { /* ignore */ }
    // when the server drops us (killed app / lost network), stamp last seen with the server's clock
    const lsRef = ref(rtdb, 'shared/wasl_profiles/' + user.id + '/lastSeen')
    const conn = onValue(ref(rtdb, '.info/connected'), (snap) => { if (snap.val()) onDisconnect(lsRef).set(serverTimestamp()).catch(() => {}) })
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      try { appSub && appSub.remove() } catch (e) { /* ignore */ }
      try { conn() } catch (e) { /* ignore */ }
      try { if (typeof off === 'function') off() } catch (e) { /* ignore */ }
      room.leave()
    }
  }, [user])

  return <OnlineCtx.Provider value={online}>{children}</OnlineCtx.Provider>
}

export function useOnline() {
  return useContext(OnlineCtx)
}

/** Live presence for one conversation: who is here now, and who is typing. */
export function useChatPresence(chatId, me) {
  const [peers, setPeers] = useState([])
  const roomRef = useRef(null)
  const meId = me && me.id

  useEffect(() => {
    if (!chatId || !meId) return
    const room = realtime.presence('wasl_chat_' + chatId, { uid: meId, name: (me && me.displayName) || '', typing: false })
    roomRef.current = room
    const off = room.onSync((users) => {
      setPeers((users || []).filter((u) => u && u.uid && u.uid !== meId))
    })
    return () => {
      try { if (typeof off === 'function') off() } catch (e) { /* ignore */ }
      room.leave()
      roomRef.current = null
      setPeers([])
    }
  }, [chatId, meId])

  const setTyping = useCallback(
    (typing) => {
      const room = roomRef.current
      if (room) room.updateInfo({ uid: meId, name: (me && me.displayName) || '', typing: !!typing })
    },
    [meId, me],
  )

  return { peers, typingPeers: peers.filter((p) => p.typing), setTyping, onlineIds: peers.map((p) => p.uid) }
}
