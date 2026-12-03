// WASL link preview (Vercel serverless, free). Signed-in callers only. Blocks private
// addresses, follows few redirects, caps time and size, returns title/description/image.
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

const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim()
function meta(html, keys) {
  for (const k of keys) {
    const re1 = new RegExp('<meta[^>]+(?:property|name)=["\']' + k + '["\'][^>]*content=["\']([^"\']*)["\']', 'i')
    const re2 = new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name)=["\']' + k + '["\']', 'i')
    const m = re1.exec(html) || re2.exec(html)
    if (m && m[1]) return decode(m[1])
  }
  return ''
}

async function fetchHtml(u) {
  let url = await safeUrl(u)
  for (let i = 0; i < 4; i++) {
    const ctl = new AbortController()
    const to = setTimeout(() => ctl.abort(), 5000)
    const r = await fetch(url, { redirect: 'manual', signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WASLPreview/1.0)', Accept: 'text/html' } })
    clearTimeout(to)
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { url = await safeUrl(new URL(r.headers.get('location'), url).toString()); continue }
    if (!r.ok) throw new Error('status')
    if (!/text\/html|xhtml/i.test(r.headers.get('content-type') || '')) throw new Error('type')
    const reader = r.body.getReader(); let got = 0; const chunks = []
    while (got < 300000) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length }
    try { reader.cancel() } catch {}
    return { url, html: Buffer.concat(chunks).toString('utf8') }
  }
  throw new Error('redirects')
}

export default async function handler(req, res) {
  cors(res)
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' })
  if (!rateLimit(req, res, 'preview', 60)) return
  try {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '')
    if (!m) return res.status(401).json({ error: 'auth' })
    const v = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: m[1] }),
    })
    if (!v.ok) return res.status(401).json({ error: 'auth' })
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}
    const { url, html } = await fetchHtml(String(body.url || ''))
    const title = meta(html, ['og:title', 'twitter:title']) || decode((/<title[^>]*>([^<]*)/i.exec(html) || [])[1])
    const description = meta(html, ['og:description', 'twitter:description', 'description']).slice(0, 220)
    let image = meta(html, ['og:image', 'twitter:image'])
    if (image) { try { image = new URL(image, url).toString(); if (!/^https:/.test(image)) image = '' } catch { image = '' } }
    if (!title && !description) return res.status(200).json({ ok: false })
    res.setHeader('Cache-Control', 'public, max-age=3600')
    return res.status(200).json({ ok: true, url: url.toString(), title: title.slice(0, 120), description, image, site: url.hostname.replace(/^www\./, '') })
  } catch (e) {
    return res.status(200).json({ ok: false })
  }
}
