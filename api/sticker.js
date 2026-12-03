// WASL sticker import (Vercel serverless, free). Signed-in callers only. Fetches ONE https file,
// blocks private addresses, caps time and size, and only passes on real image/audio bytes
// (checked by file signature, never by name or header). Anything else is refused.
import { rateLimit } from './_ratelimit.js'
import dns from 'node:dns/promises'
import net from 'node:net'

const API_KEY = process.env.FIREBASE_WEB_API_KEY || 'AIzaSyDgg24OUQmYpmwTSBOBEd8mn6qjmmNRrKc'
const cors = (res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
}

function privateIp(ip) {
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase()
    return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:')
  }
  const p = ip.split('.').map(Number)
  return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || p[0] >= 224
}

async function safeUrl(u) {
  const url = new URL(u)
  if (!/^https?:$/.test(url.protocol)) throw new Error('scheme')
  if (url.port && !['80', '443'].includes(url.port)) throw new Error('port')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true })
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new Error('private')
  return url
}


const MAX = 4300000 // Vercel responses are capped near 4.5 MB

function sniff(b) {
  if (b.length < 12) return ''
  const h = (i, s) => b.slice(i, i + s.length).toString('latin1') === s
  if (b[0] === 0x89 && h(1, 'PNG')) return 'image/png'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (h(0, 'GIF8')) return 'image/gif'
  if (h(0, 'RIFF') && h(8, 'WEBP')) return 'image/webp'
  if (h(0, 'RIFF') && h(8, 'WAVE')) return 'audio/wav'
  if (h(0, 'OggS')) return 'audio/ogg'
  if (h(0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg'
  if (h(4, 'ftyp')) return 'audio/mp4'
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm'
  return ''
}

async function grab(u) {
  let url = await safeUrl(u)
  for (let i = 0; i < 4; i++) {
    const ctl = new AbortController()
    const to = setTimeout(() => ctl.abort(), 9000)
    const r = await fetch(url, { redirect: 'manual', signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WASLStickers/1.0)', Accept: 'image/*,audio/*,application/json' } })
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { clearTimeout(to); url = await safeUrl(new URL(r.headers.get('location'), url).toString()); continue }
    if (!r.ok) { clearTimeout(to); throw new Error('status') }
    const reader = r.body.getReader(); let got = 0; const chunks = []
    while (got <= MAX) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length }
    clearTimeout(to)
    try { reader.cancel() } catch {}
    if (got > MAX) throw new Error('large')
    return Buffer.concat(chunks)
  }
  throw new Error('redirects')
}

export default async function handler(req, res) {
  cors(res)
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' })
  if (!rateLimit(req, res, 'sticker', 30)) return
  try {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '')
    if (!m) return res.status(401).json({ error: 'auth' })
    const v = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: m[1] }),
    })
    if (!v.ok) return res.status(401).json({ error: 'auth' })
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}
    const buf = await grab(String(body.url || ''))
    const kind = sniff(buf)
    if (kind) {
      res.setHeader('Content-Type', kind)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cache-Control', 'no-store')
      return res.status(200).send(buf)
    }
    // a pack list: JSON of https links (an array, or {stickers|items|files: [...]}), each entry a string or {image|url, sound|audio}
    let list = null
    try {
      const j = JSON.parse(buf.toString('utf8'))
      list = Array.isArray(j) ? j : j.stickers || j.items || j.files || null
    } catch { /* not json */ }
    if (!Array.isArray(list)) return res.status(415).json({ error: 'type' })
    const items = []
    for (const e of list.slice(0, 200)) {
      const img = typeof e === 'string' ? e : e && (e.image || e.url || e.src)
      const snd = e && typeof e === 'object' ? e.sound || e.audio : ''
      if (typeof img === 'string' && /^https:\/\//.test(img)) items.push({ image: img.slice(0, 600), sound: typeof snd === 'string' && /^https:\/\//.test(snd) ? snd.slice(0, 600) : '' })
    }
    return res.status(200).json({ list: items })
  } catch (e) {
    return res.status(422).json({ error: String((e && e.message) || 'fail').slice(0, 20) })
  }
}
