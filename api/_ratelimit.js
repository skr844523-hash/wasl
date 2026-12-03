// Shared per-caller fixed-window rate limit for the Vercel functions (best-effort per instance).
// 429 JSON on excess; returns false so the handler stops.
const buckets = new Map()
export function rateLimit(req, res, bucket, limit = 60, windowMs = 60000) {
  const now = Date.now()
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || (req.socket && req.socket.remoteAddress) || 'unknown'
  const k = bucket + '|' + ip
  let b = buckets.get(k)
  if (!b || now - b.start > windowMs) { b = { start: now, n: 0 }; buckets.set(k, b) }
  b.n += 1
  if (buckets.size > 5000) { for (const [kk, v] of buckets) { if (now - v.start > windowMs) buckets.delete(kk) } }
  if (b.n > limit) { res.status(429).json({ error: 'rate_limited' }); return false }
  return true
}
