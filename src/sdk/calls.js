// 1:1 voice/video calls over WebRTC. Signaling lives in the Realtime Database
// (calls/{id} and callice/{id}/{n}); media goes peer to peer. Free STUN, plus a free
// public TURN relay as a best-effort fallback (set TURN_URLS below to use your own).
import { ref, set, update, remove, onValue, push as rpush, query, orderByChild, equalTo, onChildAdded } from 'firebase/database'
import { rtdb, fauth } from './firebase'
import { sendViaFcm } from './fcm'

export const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' },
]
export const RING_MS = 45000

const uid = () => (fauth.currentUser ? fauth.currentUser.uid : '')
export const callId = () => 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

export async function getMedia(kind, facing = 'user') {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: kind === 'video' ? { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } } : false,
  })
}

/** One live call session (either side). Callbacks: onRemote(stream), onState(state), onEnd(info). */
export class CallSession {
  constructor({ id, role, kind, onRemote, onState, onEnd }) {
    this.id = id; this.role = role; this.kind = kind
    this.onRemote = onRemote; this.onState = onState; this.onEnd = onEnd
    this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    this.local = null; this.facing = 'user'; this.unsubs = []; this.ended = false; this.startedAt = 0
    this.remote = new MediaStream()
    this.pc.ontrack = (e) => { e.streams[0] ? e.streams[0].getTracks().forEach((t) => this.remote.addTrack(t)) : this.remote.addTrack(e.track); this.onRemote && this.onRemote(this.remote) }
    this.pc.onicecandidate = (e) => {
      if (e.candidate) set(rpush(ref(rtdb, 'callice/' + id)), { from: uid(), c: JSON.stringify(e.candidate) }).catch(() => {})
    }
    this.pc.onconnectionstatechange = () => {
      const s = this.pc.connectionState
      if (s === 'connected' && !this.startedAt) { this.startedAt = Date.now(); this.onState && this.onState('connected') }
      if (s === 'failed') this.hangup('failed')
      if (s === 'disconnected') { clearTimeout(this._dc); this._dc = setTimeout(() => { if (this.pc.connectionState === 'disconnected') this.hangup('failed') }, 8000) }
    }
  }

  attach(stream) { this.local = stream; stream.getTracks().forEach((t) => this.pc.addTrack(t, stream)) }

  listenIce() {
    const r = ref(rtdb, 'callice/' + this.id)
    const un = onChildAdded(r, (snap) => {
      const v = snap.val()
      if (!v || v.from === uid()) return
      try { this.pc.addIceCandidate(JSON.parse(v.c)).catch(() => {}) } catch { /* ignore */ }
    })
    this.unsubs.push(un)
  }

  watchRow() {
    const un = onValue(ref(rtdb, 'calls/' + this.id), async (snap) => {
      const v = snap.val()
      if (!v || this.ended) { if (!v && !this.ended) this.finish('ended'); return }
      if (this.role === 'caller' && v.answer && !this.pc.currentRemoteDescription) {
        try { await this.pc.setRemoteDescription(JSON.parse(v.answer)) } catch { this.hangup('failed') }
      }
      if (v.state === 'accepted') this.onState && this.onState('connecting')
      if (['declined', 'ended', 'missed', 'busy'].includes(v.state)) this.finish(v.state)
    })
    this.unsubs.push(un)
  }

  finish(status) {
    if (this.ended) return
    this.ended = true
    clearTimeout(this._ring); clearTimeout(this._dc)
    this.unsubs.forEach((u) => { try { u() } catch { /* ignore */ } })
    try { this.local && this.local.getTracks().forEach((t) => t.stop()) } catch { /* ignore */ }
    try { this.pc.close() } catch { /* ignore */ }
    const secs = this.startedAt ? Math.round((Date.now() - this.startedAt) / 1000) : 0
    this.onEnd && this.onEnd({ status, secs })
  }

  async hangup(status) {
    if (this.ended) return
    const connected = !!this.startedAt
    const final = status === 'failed' ? 'ended' : connected ? 'ended' : this.role === 'caller' ? 'missed' : 'declined'
    try { await update(ref(rtdb, 'calls/' + this.id), { state: status === 'declined' ? 'declined' : status === 'busy' ? 'busy' : status === 'missed' ? 'missed' : final, endedAt: Date.now() }) } catch { /* ignore */ }
    this.finish(status === 'failed' ? 'failed' : status === 'declined' ? 'declined' : status === 'missed' ? 'missed' : connected ? 'ended' : this.role === 'caller' ? 'cancelled' : 'declined')
    if (this.role === 'caller') setTimeout(() => { remove(ref(rtdb, 'callice/' + this.id)).catch(() => {}); remove(ref(rtdb, 'calls/' + this.id)).catch(() => {}) }, 6000)
  }

  setMuted(m) { this.local && this.local.getAudioTracks().forEach((t) => { t.enabled = !m }) }
  setCamera(on) { this.local && this.local.getVideoTracks().forEach((t) => { t.enabled = on }) }
  async flip() {
    if (this.kind !== 'video' || !this.local) return this.local
    this.facing = this.facing === 'user' ? 'environment' : 'user'
    const old = this.local.getVideoTracks()[0]
    const ns = await getMedia('video', this.facing)
    const nt = ns.getVideoTracks()[0]
    const sender = this.pc.getSenders().find((s) => s.track && s.track.kind === 'video')
    if (sender) await sender.replaceTrack(nt)
    if (old) { this.local.removeTrack(old); old.stop() }
    this.local.addTrack(nt)
    ns.getAudioTracks().forEach((t) => t.stop())
    return this.local
  }
}

export async function placeCall({ chat, me, peerId, peerName, kind, onRemote, onState, onEnd }) {
  const id = callId()
  const s = new CallSession({ id, role: 'caller', kind, onRemote, onState, onEnd })
  const media = await getMedia(kind)
  s.attach(media)
  s.listenIce()
  const offer = await s.pc.createOffer()
  await s.pc.setLocalDescription(offer)
  await set(ref(rtdb, 'calls/' + id), {
    chatId: chat.id, callerId: me.id, calleeId: peerId, callerName: me.displayName || '', kind,
    state: 'ringing', createdAt: Date.now(), offer: JSON.stringify(s.pc.localDescription),
  })
  s.watchRow()
  s._ring = setTimeout(() => { if (!s.startedAt) s.hangup('missed') }, RING_MS)
  sendViaFcm(peerId, { type: 'call', title: '📞 ' + (me.displayName || 'WASL'), body: kind === 'video' ? 'مكالمة فيديو واردة' : 'مكالمة صوتية واردة', url: '/chat/' + chat.id, icon: '' }).catch(() => {})
  return s
}

export async function answerCall({ row, onRemote, onState, onEnd }) {
  const s = new CallSession({ id: row.id, role: 'callee', kind: row.kind, onRemote, onState, onEnd })
  const media = await getMedia(row.kind)
  s.attach(media)
  s.listenIce()
  await s.pc.setRemoteDescription(JSON.parse(row.offer))
  const ans = await s.pc.createAnswer()
  await s.pc.setLocalDescription(ans)
  await update(ref(rtdb, 'calls/' + row.id), { state: 'accepted', answer: JSON.stringify(s.pc.localDescription) })
  s.watchRow()
  return s
}

export async function declineCall(row, state = 'declined') {
  try { await update(ref(rtdb, 'calls/' + row.id), { state, endedAt: Date.now() }) } catch { /* ignore */ }
}

/** Listen for calls ringing for me. cb(rowsRinging[]) */
export function watchIncoming(userId, cb) {
  const q = query(ref(rtdb, 'calls'), orderByChild('calleeId'), equalTo(userId))
  return onValue(q, (snap) => {
    const out = []
    snap.forEach((c) => { const v = c.val(); if (v && v.state === 'ringing' && Date.now() - (v.createdAt || 0) < RING_MS + 5000) out.push({ ...v, id: c.key }) })
    cb(out)
  }, () => cb([]))
}
