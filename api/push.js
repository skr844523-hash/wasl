// WASL push sender (Vercel serverless, free). Verifies the caller's Firebase login,
// then sends an FCM message to the recipient's registered devices. Plain REST, no SDK.
import { rateLimit } from './_ratelimit.js'
import crypto from 'node:crypto'

const PROJECT = 'wasl-5adea'
const DB = 'https://wasl-5adea-default-rtdb.firebaseio.com'
const API_KEY = process.env.FIREBASE_WEB_API_KEY || 'AIzaSyDgg24OUQmYpmwTSBOBEd8mn6qjmmNRrKc'

let cached = { token: '', exp: 0 }
async function accessToken() {
  if (cached.token && Date.now() < cached.exp - 60000) return cached.token
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')
  if (!sa.private_key) throw new Error('no-service-account')
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const head = b64({ alg: 'RS256', typ: 'JWT' })
  const claim = b64({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })
  const sig = crypto.createSign('RSA-SHA256').update(head + '.' + claim).sign(sa.private_key).toString('base64url')
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + claim + '.' + sig,
  })
  const j = await r.json()
  if (!j.access_token) throw new Error('oauth-failed')
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }
  return cached.token
}

async function dbGet(path, at) {
  const r = await fetch(DB + '/' + path + '.json?access_token=' + at)
  return r.ok ? r.json() : null
}

async function verify(idToken) {
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
  })
  if (!r.ok) return null
  const j = await r.json()
  return j.users && j.users[0] ? j.users[0].localId : null
}

const cors = (res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
}

export default async function handler(req, res) {
  cors(res)
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' })
  if (!rateLimit(req, res, 'push', 60)) return
  try {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '')
    if (!m) return res.status(401).json({ error: 'auth', sent: 0 })
    const caller = await verify(m[1])
    if (!caller) return res.status(401).json({ error: 'auth', sent: 0 })
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}
    const to = [...new Set([].concat(body.to || []).map(String))].filter((u) => u && u !== caller).slice(0, 100)
    if (!to.length) return res.status(200).json({ sent: 0 })
    const title = String(body.title || 'WASL').slice(0, 120)
    const text = String(body.body || '').slice(0, 300)
    const url = String(body.url || '').slice(0, 200)
    const icon = String(body.icon || '').slice(0, 400)
    const type = String(body.type || '')
    const at = await accessToken()
    let sent = 0
    for (const uid of to) {
      // a user who blocked the caller must never receive their call ring
      if (type === 'call') {
        const edge = await dbGet('shared/wasl_block_users/' + uid + '/' + caller, at)
        if (edge) continue
      }
      // recipient's own switch: notifications off means nothing is sent
      const pref = (await dbGet('shared/wasl_profiles/' + encodeURIComponent(uid) + '/notify', at)) || {}
      if (pref.enabled === false) continue
      if (type && pref.types && pref.types[type] === false) continue
      const channel = 'msg_' + (pref.sound === false ? 'q' : 's') + (pref.vibrate === false ? 'n' : 'v')
      const tokens = Object.keys((await dbGet('fcm/' + encodeURIComponent(uid), at)) || {})
      for (const token of tokens.slice(0, 10)) {
        const r = await fetch('https://fcm.googleapis.com/v1/projects/' + PROJECT + '/messages:send', {
          method: 'POST', headers: { Authorization: 'Bearer ' + at, 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: {
            token, notification: { title, body: text }, data: { url, from: caller },
            android: { priority: 'HIGH', notification: { channel_id: channel, icon: 'ic_stat_wasl', color: '#10b981', ...(icon.startsWith('https://') ? { image: icon } : {}) } },
          } }),
        })
        if (r.ok) sent++
        else if (r.status === 404 || r.status === 400) {
          const e = await r.text()
          if (/UNREGISTERED|NOT_FOUND|INVALID_ARGUMENT/.test(e)) {
            await fetch(DB + '/fcm/' + encodeURIComponent(uid) + '/' + encodeURIComponent(token) + '.json?access_token=' + at, { method: 'DELETE' })
          }
        }
      }
    }
    return res.status(200).json({ sent })
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e).slice(0, 120), sent: 0 })
  }
}
