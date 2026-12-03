// WASL Telegram sticker import (Vercel serverless, free). Signed-in callers only.
// The bot token lives only in the Vercel env var TELEGRAM_BOT_TOKEN and never leaves the server.
// Only static WebP and WebM video stickers are passed on (checked by file signature); animated .tgs are skipped.
import { rateLimit } from './_ratelimit.js'
import dns from 'node:dns/promises'
import net from 'node:net'

const API_KEY = process.env.FIREBASE_WEB_API_KEY || 'AIzaSyDgg24OUQmYpmwTSBOBEd8mn6qjmmNRrKc'
const cors = (res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
}


const TOKEN = process.env.TELEGRAM_BOT_TOKEN || ''
const NAME = /^[A-Za-z0-9_]{1,64}$/
const FILE = /^[A-Za-z0-9_-]{10,200}$/
const MAX = 2000000

async function tg(method, params) {
  const ctl = new AbortController()
  const to = setTimeout(() => ctl.abort(), 9000)
  try {
    const r = await fetch('https://api.telegram.org/bot' + TOKEN + '/' + method + '?' + new URLSearchParams(params), { signal: ctl.signal })
    const j = await r.json()
    if (!j.ok) throw new Error('telegram')
    return j.result
  } finally { clearTimeout(to) }
}

export default async function handler(req, res) {
  cors(res)
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' })
  if (!rateLimit(req, res, 'telegram', 150)) return
  try {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '')
    if (!m) return res.status(401).json({ error: 'auth' })
    const v = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: m[1] }),
    })
    if (!v.ok) return res.status(401).json({ error: 'auth' })
    if (!TOKEN) return res.status(501).json({ error: 'notconfigured' })
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}
    if (body.pack) {
      const name = String(body.pack)
      if (!NAME.test(name)) return res.status(400).json({ error: 'name' })
      const set = await tg('getStickerSet', { name })
      const items = (set.stickers || []).slice(0, 120).map((s) => ({ id: s.file_id, emoji: s.emoji || '', ok: !s.is_animated, video: !!s.is_video }))
      return res.status(200).json({ title: String(set.title || name).slice(0, 80), items })
    }
    if (body.file) {
      const id = String(body.file)
      if (!FILE.test(id)) return res.status(400).json({ error: 'file' })
      const f = await tg('getFile', { file_id: id })
      if (!f.file_path || !/^[A-Za-z0-9_\-\/.]+$/.test(f.file_path)) return res.status(422).json({ error: 'path' })
      const r = await fetch('https://api.telegram.org/file/bot' + TOKEN + '/' + f.file_path)
      if (!r.ok) return res.status(422).json({ error: 'download' })
      const buf = Buffer.from(await r.arrayBuffer())
      const webp = buf.length >= 12 && buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP'
      const webm = buf.length >= 12 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3
      if (buf.length > MAX || (!webp && !webm)) return res.status(415).json({ error: 'type' })
      res.setHeader('Content-Type', webp ? 'image/webp' : 'video/webm')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cache-Control', 'no-store')
      return res.status(200).send(buf)
    }
    return res.status(400).json({ error: 'request' })
  } catch (e) {
    return res.status(422).json({ error: 'fail' })
  }
}
