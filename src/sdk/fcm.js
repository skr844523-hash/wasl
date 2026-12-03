// Background push (FCM). Registers this device's token under fcm/{uid}/{token} and
// routes taps / foreground messages. No-op on the web.
import { Capacitor } from '@capacitor/core'
import { ref, set, remove } from 'firebase/database'
import { rtdb, fauth } from './firebase'

export const PUSH_API = 'https://wasl-iota-six.vercel.app/api/push'
let plugin = null
let current = ''
let wired = false

async function load() {
  if (plugin) return plugin
  try { plugin = (await import('@capacitor/push-notifications')).PushNotifications } catch { plugin = null }
  return plugin
}

export async function initFcm(openUrl, showLocal) {
  if (!Capacitor.isNativePlatform()) return false
  const P = await load()
  if (!P) return false
  // record the last registration outcome so support can see it in RTDB
  const mark = (s, extra) => {
    try { const u = fauth.currentUser; if (u) set(ref(rtdb, 'fcm_status/' + u.uid), { s, extra: String(extra || '').slice(0, 300), at: Date.now() }).catch(() => {}) } catch { /* ignore */ }
  }
  try {
    if (!wired) {
      wired = true
      await P.addListener('registration', async (t) => {
        current = t.value
        const u = fauth.currentUser
        if (u && current) await set(ref(rtdb, 'fcm/' + u.uid + '/' + current), Date.now()).catch(() => {})
        mark('ok')
      })
      await P.addListener('registrationError', (e) => { console.warn('[wasl] fcm', e); mark('error', e && (e.error || e.message || JSON.stringify(e))) })
      await P.addListener('pushNotificationReceived', (n) => { try { showLocal && showLocal({ title: n.title, body: n.body }) } catch { /* ignore */ } })
      await P.addListener('pushNotificationActionPerformed', (a) => {
        const url = a && a.notification && a.notification.data && a.notification.data.url
        try { if (url && openUrl) openUrl(String(url)) } catch { /* ignore */ }
      })
      for (const snd of [true, false]) for (const vib of [true, false]) {
        await P.createChannel({ id: 'msg_' + (snd ? 's' : 'q') + (vib ? 'v' : 'n'), name: 'Messages' + (snd ? '' : ' (silent)') + (vib ? '' : ' (no vibration)'), importance: snd ? 5 : 3, visibility: 1, vibration: vib, ...(snd ? {} : { sound: '' }) }).catch(() => {})
      }
    }
    let perm = await P.checkPermissions()
    if (perm.receive !== 'granted') perm = await P.requestPermissions()
    if (perm.receive !== 'granted') { mark('no-permission'); return false }
    await P.register()
    mark('registered')
    return true
  } catch (e) { console.warn('[wasl] fcm init', e); mark('init-error', e && (e.message || String(e))); return false }
}

export async function dropFcmToken() {
  try {
    const u = fauth.currentUser
    if (u && current) await remove(ref(rtdb, 'fcm/' + u.uid + '/' + current))
  } catch { /* ignore */ }
}

// -> number of devices reached by the sender function (0 when none / unreachable)
export async function sendViaFcm(to, payload) {
  try {
    const u = fauth.currentUser
    if (!u) return 0
    const token = await u.getIdToken()
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 8000)
    const res = await fetch(PUSH_API, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ to, ...payload }),
    })
    clearTimeout(t)
    if (!res.ok) return 0
    return Number((await res.json()).sent) || 0
  } catch { return 0 }
}

export const PREVIEW_API = PUSH_API.replace('/push', '/preview')
export async function fetchLinkPreview(url) {
  try {
    const u = fauth.currentUser
    if (!u) return null
    const token = await u.getIdToken()
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 4000)
    const res = await fetch(PREVIEW_API, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ url }),
    })
    clearTimeout(t)
    const j = await res.json()
    return j && j.ok ? { url: j.url, title: j.title || '', description: j.description || '', image: j.image || '', site: j.site || '' } : null
  } catch { return null }
}
