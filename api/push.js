// WASL push sender (Vercel serverless, free). Verifies the caller's Firebase login,
// then sends an FCM message to the recipient's registered devices.
import admin from 'firebase-admin'

function init() {
  if (admin.apps.length) return
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT
  if (!raw) throw new Error('no-service-account')
  admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(raw)),
    databaseURL: 'https://wasl-5adea-default-rtdb.firebaseio.com',
  })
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
  try {
    init()
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '')
    if (!m) return res.status(401).json({ error: 'auth' })
    const caller = await admin.auth().verifyIdToken(m[1])
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}
    const to = [...new Set([].concat(body.to || []).map(String))].filter((u) => u && u !== caller.uid).slice(0, 100)
    if (!to.length) return res.status(200).json({ sent: 0 })
    const title = String(body.title || 'WASL').slice(0, 120)
    const text = String(body.body || '').slice(0, 300)
    const url = String(body.url || '').slice(0, 200)
    const icon = String(body.icon || '').slice(0, 400)
    const db = admin.database()
    let sent = 0
    for (const uid of to) {
      // recipient's own switch: notifications off means nothing is sent
      const prefSnap = await db.ref('shared/wasl_profiles/' + uid + '/notify/enabled').get()
      if (prefSnap.val() === false) { sent += 0; continue }
      const tokSnap = await db.ref('fcm/' + uid).get()
      const tokens = Object.keys(tokSnap.val() || {})
      if (!tokens.length) continue
      const r = await admin.messaging().sendEachForMulticast({
        tokens,
        notification: { title, body: text },
        data: { url, from: caller.uid },
        android: { priority: 'high', notification: { channelId: 'messages', icon: 'ic_stat_wasl', color: '#10b981', ...(icon.startsWith('https://') ? { imageUrl: icon } : {}) } },
      })
      const dead = {}
      r.responses.forEach((x, i) => {
        if (x.success) sent++
        else {
          const c = x.error && x.error.code
          if (c === 'messaging/registration-token-not-registered' || c === 'messaging/invalid-registration-token') dead[tokens[i]] = null
        }
      })
      if (Object.keys(dead).length) await db.ref('fcm/' + uid).update(dead)
    }
    return res.status(200).json({ sent })
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e).slice(0, 120), sent: 0 })
  }
}
