// Notifications seam. A "push" is a row under notifications/{uid}; the receiving
// device shows it (native local notification on Android, web Notification elsewhere).
// True device push while the app is closed (FCM) is a follow-up: it needs the
// project's google-services.json wired into the Android build. All calls are safe no-ops offline.
import { ref, get, push as rpush, set } from 'firebase/database'
import { rtdb, fauth } from './firebase'
import { onNotify, startRealtime } from './realtime'
import { sendViaFcm } from './fcm'

const uid = () => (fauth.currentUser && fauth.currentUser.uid) || ''
const isNative = () => typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()

let started = false
let localPlugin = null
async function localNotifications() {
  if (localPlugin !== null) return localPlugin || undefined
  try {
    const mod = await import('@capacitor/local-notifications')
    localPlugin = mod.LocalNotifications
  } catch { localPlugin = undefined }
  return localPlugin
}

let notifId = 1
async function show(n) {
  try {
    if (document.visibilityState === 'visible' && !isNative()) return
    if (isNative()) {
      const ln = await localNotifications()
      if (ln) {
        await ln.schedule({
          notifications: [{ id: (Date.now() % 100000) + notifId++, title: n.title || 'WASL', body: n.body || '' }],
        }).catch(() => {})
        return
      }
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
      const x = new Notification(n.title || 'WASL', { body: n.body || '', icon: n.icon })
      x.onclick = () => { try { window.focus(); if (n.url) location.hash = String(n.url).replace(/^#/, '') } catch { /* ignore */ } }
    }
  } catch { /* ignore */ }
}

const clean = (x) => String(x || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80)
// The notification center keeps a row per event (one per chat for messages, latest wins).
async function writeInbox(target, payload) {
  if (!payload.type) return
  try {
    const id = payload.key ? 'k_' + clean(payload.key) + '_' + clean(target) : rpush(ref(rtdb, 'shared/wasl_inbox')).key
    await set(ref(rtdb, 'shared/wasl_inbox/' + id), {
      userId: target, type: String(payload.type), title: String(payload.title || 'WASL').slice(0, 120),
      body: String(payload.body || '').slice(0, 300), url: String(payload.url || '').slice(0, 200),
      icon: String(payload.icon || '').slice(0, 400), from: uid(), at: Date.now(), read: false,
    })
  } catch { /* the center is best effort */ }
}

async function deliver(to, payload) {
  const target = to || uid()
  if (!target) return { sent: 0 }
  // real background push first; the in-database row is the fallback when no device is reachable
  await writeInbox(target, payload)
  const p = { type: String(payload.type || ''), title: String(payload.title || 'WASL'), body: String(payload.body || ''), url: String(payload.url || ''), icon: String(payload.icon || '') }
  if (target !== uid() && (await sendViaFcm(target, p)) > 0) return { sent: 1 }
  const nref = rpush(ref(rtdb, 'notifications/' + target))
  await set(nref, {
    title: String(payload.title || 'WASL').slice(0, 120),
    body: String(payload.body || '').slice(0, 300),
    url: String(payload.url || '').slice(0, 200),
    icon: String(payload.icon || '').slice(0, 400),
    from: uid(),
    at: Date.now(),
  })
  return { sent: 1 }
}

export const showLocal = (n) => show(n)

export const push = {
  async send(to, payload = {}) {
    try { return await deliver(to, payload) } catch { return { sent: 0 } }
  },
  async sendToGroup(groupId, payload = {}) {
    try {
      const snap = await get(ref(rtdb, 'groups/' + groupId + '/members'))
      const members = Object.keys(snap.val() || {}).filter((m) => m !== uid())
      let sent = 0
      for (const m of members.slice(0, 100)) { try { await deliver(m, payload); sent++ } catch { /* skip */ } }
      return { sent }
    } catch { return { sent: 0 } }
  },
  async broadcast(payload = {}) {
    try {
      const snap = await get(ref(rtdb, 'shared/wasl_profiles'))
      const all = snap.val() || {}
      const ids = [...new Set(Object.values(all).map((p) => p && p.userId).filter(Boolean))]
      let sent = 0
      for (const id of ids.slice(0, 500)) { try { await deliver(id, payload); sent++ } catch { /* skip */ } }
      return { sent }
    } catch { return { sent: 0 } }
  },
  async requestPermission() {
    if (isNative()) {
      const ln = await localNotifications()
      if (ln) {
        const res = await ln.requestPermissions().catch(() => null)
        return res && res.display === 'granted' ? 'granted' : 'denied'
      }
    }
    if (typeof Notification === 'undefined') return 'denied'
    return Notification.permission === 'default' ? Notification.requestPermission() : Notification.permission
  },
  async subscribe() {
    startRealtime()
    if (!started) { started = true; onNotify(show) }
    return true
  },
  diagnose() {
    const native = isNative()
    const supported = native || typeof Notification !== 'undefined'
    return {
      supported,
      installed: true,
      permission: native ? 'granted' : (typeof Notification !== 'undefined' ? Notification.permission : 'denied'),
      canSchedule: false,
      reason: supported ? '' : 'unsupported',
      hint: '',
    }
  },
  async setBadge(n) { try { await navigator.setAppBadge?.(n) } catch { /* ignore */ } },
  async clearBadge() { try { await navigator.clearAppBadge?.() } catch { /* ignore */ } },
}
