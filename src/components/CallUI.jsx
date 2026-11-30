import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Mic, MicOff, Video, VideoOff, PhoneOff, Phone, SwitchCamera } from 'lucide-react'
import { useSession } from '../hooks/session'
import { useI18n } from '../hooks/ui'
import { sendMessage } from '../hooks/wasl'
import { placeCall, answerCall, declineCall, watchIncoming } from '../sdk/calls'
import Avatar from './Avatar'

const CallCtx = createContext({ startCall: async () => {}, active: false })
export const useCalls = () => useContext(CallCtx)

const fmt = (s) => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')

function useRingtone(on) {
  useEffect(() => {
    if (!on) return undefined
    let ctx, id
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)()
      const beep = () => {
        const o = ctx.createOscillator(); const g = ctx.createGain()
        o.frequency.value = 440; o.connect(g); g.connect(ctx.destination)
        g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.7)
        o.start(); o.stop(ctx.currentTime + 0.75)
        try { navigator.vibrate && navigator.vibrate([400, 200, 400]) } catch { /* ignore */ }
      }
      beep(); id = setInterval(beep, 2200)
    } catch { /* no audio */ }
    return () => { clearInterval(id); try { navigator.vibrate && navigator.vibrate(0) } catch { /* ignore */ } try { ctx && ctx.close() } catch { /* ignore */ } }
  }, [on])
}

export function CallProvider({ children }) {
  const { user, profile } = useSession()
  const { t } = useI18n()
  const [call, setCall] = useState(null) // {id, role, kind, peerId, peerName, chat, phase: ringing|connecting|connected}
  const [incoming, setIncoming] = useState(null)
  const [muted, setMuted] = useState(false)
  const [camOn, setCamOn] = useState(true)
  const [secs, setSecs] = useState(0)
  const [err, setErr] = useState('')
  const sess = useRef(null)
  const meta = useRef(null)
  const localV = useRef(null)
  const remoteV = useRef(null)
  const me = user ? { id: user.id, displayName: (profile && (profile.displayName || profile.username)) || user.displayName || '' } : null

  const reset = () => { sess.current = null; meta.current = null; setCall(null); setMuted(false); setCamOn(true); setSecs(0) }

  const logCall = async (info) => {
    const m = meta.current
    if (!m || m.role !== 'caller') return
    try { await sendMessage(m.chat, me, { type: 'call', text: '', call: { kind: m.kind, status: info.status === 'ended' ? 'done' : info.status === 'failed' ? 'failed' : info.status === 'declined' || info.status === 'busy' ? 'declined' : 'missed', secs: info.secs || 0 } }) } catch { /* log is best effort */ }
  }

  const callbacks = (m) => ({
    onRemote: (stream) => { if (remoteV.current) { remoteV.current.srcObject = stream; remoteV.current.play().catch(() => {}) } },
    onState: (phase) => setCall((c) => (c ? { ...c, phase } : c)),
    onEnd: async (info) => { await logCall(info); if (info.status === 'failed') setErr(t('callFailed')); reset() },
  })

  const startCall = useCallback(async (chat, peerId, peerName, kind) => {
    if (sess.current || !me) return
    setErr('')
    const m = { role: 'caller', kind, peerId, peerName, chat }
    meta.current = m
    setCall({ ...m, phase: 'ringing' })
    try {
      sess.current = await placeCall({ chat, me, peerId, peerName, kind, ...callbacks(m) })
      if (localV.current) localV.current.srcObject = sess.current.local
    } catch (e) {
      setErr(/Permission|NotAllowed|denied/i.test(String(e)) ? t('callPerm') : t('callFailed')); reset()
    }
  }, [me && me.id])

  /* incoming calls */
  useEffect(() => {
    if (!user) return undefined
    return watchIncoming(user.id, (rows) => {
      if (sess.current) { rows.forEach((r) => declineCall(r, 'busy')); return }
      setIncoming(rows[0] || null)
    })
  }, [user && user.id])

  const accept = async () => {
    const row = incoming; if (!row) return
    setIncoming(null); setErr('')
    const m = { role: 'callee', kind: row.kind, peerId: row.callerId, peerName: row.callerName, chat: { id: row.chatId } }
    meta.current = m
    setCall({ ...m, phase: 'connecting' })
    try {
      sess.current = await answerCall({ row, ...callbacks(m) })
      if (localV.current) localV.current.srcObject = sess.current.local
    } catch (e) {
      await declineCall(row); setErr(/Permission|NotAllowed|denied/i.test(String(e)) ? t('callPerm') : t('callFailed')); reset()
    }
  }
  const decline = () => { if (incoming) declineCall(incoming); setIncoming(null) }

  useEffect(() => {
    if (!call || call.phase !== 'connected') return undefined
    const i = setInterval(() => setSecs((x) => x + 1), 1000); return () => clearInterval(i)
  }, [call && call.phase])
  useEffect(() => {
    if (call && localV.current && sess.current) localV.current.srcObject = sess.current.local
  }, [call && call.kind, call && call.phase])
  useRingtone(!!incoming || (!!call && call.role === 'caller' && call.phase === 'ringing'))

  const end = () => sess.current && sess.current.hangup(call && call.phase === 'connected' ? 'ended' : 'cancel')

  return (
    <CallCtx.Provider value={{ startCall, active: !!call }}>
      {children}
      {err && !call ? (
        <div className="fixed top-[calc(var(--sat,0px)+12px)] inset-x-4 z-[120] surface border border-line rounded-2xl px-4 py-3 txt text-sm text-center" onClick={() => setErr('')}>{err}</div>
      ) : null}
      {incoming && !call ? (
        <div className="fixed inset-0 z-[110] flex flex-col items-center justify-between py-[calc(var(--sat,0px)+64px)] app-bg" data-testid="incoming-call">
          <div className="flex flex-col items-center gap-3">
            <Avatar name={incoming.callerName || '?'} size={110} />
            <p className="font-display text-2xl font-bold txt">{incoming.callerName}</p>
            <p className="dim">{incoming.kind === 'video' ? t('incomingVideo') : t('incomingVoice')}</p>
          </div>
          <div className="flex gap-16 pb-10">
            <button onClick={decline} aria-label={t('declineCall')} className="w-16 h-16 rounded-full bg-red-500 text-white flex items-center justify-center tap"><PhoneOff size={28} /></button>
            <button onClick={accept} aria-label={t('acceptCall')} className="w-16 h-16 rounded-full bg-emerald-500 text-white flex items-center justify-center tap"><Phone size={28} /></button>
          </div>
        </div>
      ) : null}
      {call ? (
        <div className="fixed inset-0 z-[110] bg-black flex flex-col" data-testid="call-screen">
          <video ref={remoteV} autoPlay playsInline className={call.kind === 'video' && call.phase === 'connected' ? 'absolute inset-0 w-full h-full object-cover' : 'absolute w-px h-px opacity-0'} />
          {call.kind === 'video' || true ? <video ref={localV} autoPlay playsInline muted className={call.kind === 'video' ? 'absolute top-[calc(var(--sat,0px)+16px)] end-4 w-28 h-40 rounded-2xl object-cover border border-white/30 z-10 ' + (camOn ? '' : 'opacity-0') : 'hidden'} style={{ transform: 'scaleX(-1)' }} /> : null}
          {!(call.kind === 'video' && call.phase === 'connected') ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-white">
              <Avatar name={call.peerName || '?'} size={120} />
              <p className="font-display text-2xl font-bold">{call.peerName}</p>
              <p className="text-white/70" data-testid="call-status">{call.phase === 'connected' ? fmt(secs) : call.phase === 'ringing' ? t('calling') : t('connecting')}</p>
            </div>
          ) : (
            <div className="relative z-10 flex-1 pt-[calc(var(--sat,0px)+20px)] ps-4 text-white drop-shadow"><p className="font-bold">{call.peerName}</p><p className="text-sm" data-testid="call-status">{fmt(secs)}</p></div>
          )}
          <div className="relative z-10 flex items-center justify-center gap-5 pb-[calc(var(--sab,0px)+36px)] pt-4">
            <button onClick={() => { const n = !muted; setMuted(n); sess.current && sess.current.setMuted(n) }} aria-label={t('mute')} className={'w-14 h-14 rounded-full flex items-center justify-center tap ' + (muted ? 'bg-white text-black' : 'bg-white/20 text-white')}>{muted ? <MicOff size={24} /> : <Mic size={24} />}</button>
            {call.kind === 'video' ? (
              <>
                <button onClick={() => { const n = !camOn; setCamOn(n); sess.current && sess.current.setCamera(n) }} aria-label={t('camera')} className={'w-14 h-14 rounded-full flex items-center justify-center tap ' + (camOn ? 'bg-white/20 text-white' : 'bg-white text-black')}>{camOn ? <Video size={24} /> : <VideoOff size={24} />}</button>
                <button onClick={async () => { if (sess.current) { const s = await sess.current.flip().catch(() => null); if (s && localV.current) { localV.current.srcObject = null; localV.current.srcObject = s } } }} aria-label={t('flipCamera')} className="w-14 h-14 rounded-full bg-white/20 text-white flex items-center justify-center tap"><SwitchCamera size={24} /></button>
              </>
            ) : null}
            <button onClick={end} aria-label={t('endCall')} className="w-16 h-16 rounded-full bg-red-500 text-white flex items-center justify-center tap"><PhoneOff size={28} /></button>
          </div>
        </div>
      ) : null}
    </CallCtx.Provider>
  )
}
