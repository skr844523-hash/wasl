// Stickers: a personal library kept on the device. Imported Telegram stickers are NEVER
// copied to our hosting: the library stores a 'tg:FILE_ID' reference and the bytes stream
// through the server proxy on demand (cached in memory). User-made stickers upload normally.
import { useEffect, useState } from 'react'
import { fauth } from '../sdk/firebase'
import { PUSH_API } from '../sdk/fcm'
import { uploadMedia } from './wasl'

export const STICKER_API = PUSH_API.replace('/push', '/sticker')
export const TELEGRAM_API = PUSH_API.replace('/push', '/telegram')
const KEY = 'wasl_stickers_v1'

export const BUILTIN = ['😂', '😍', '🥰', '😎', '🤩', '😭', '😡', '🥺', '🤔', '🙄', '😴', '🤯', '👍', '👏', '🙏', '💪', '❤️', '💚', '🔥', '🎉', '✨', '💯', '🌹', '🕌']

export function loadLib() {
  try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : [] } catch { return [] }
}
export function saveLib(list) { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 600))) } catch { /* full */ } }
export function addToLib(item) {
  const list = loadLib()
  if (list.some((x) => x.url === item.url)) return list
  const next = [{ id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), url: item.url, sound: item.sound || '', video: !!item.video }, ...list]
  saveLib(next)
  return next
}
export function removeFromLib(id) { const next = loadLib().filter((x) => x.id !== id); saveLib(next); return next }

/* redraw a still picture through a canvas: strips any hidden data and metadata. GIFs stay as they are (animated). */
export async function cleanImage(blob) {
  if (blob.type === 'image/gif') return new File([blob], 'sticker.gif', { type: 'image/gif' })
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('IMAGE')); i.src = url })
    const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale))
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    let out = await new Promise((r) => c.toBlob(r, 'image/webp', 0.92))
    if (!out || out.type !== 'image/webp') out = await new Promise((r) => c.toBlob(r, 'image/png'))
    return new File([out], 'sticker.' + (out.type === 'image/png' ? 'png' : 'webp'), { type: out.type })
  } finally { URL.revokeObjectURL(url) }
}

async function remote(url) {
  const u = fauth.currentUser
  if (!u) throw new Error('AUTH')
  const token = await u.getIdToken()
  const res = await fetch(STICKER_API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ url }) })
  if (!res.ok) throw new Error('REFUSED')
  const ct = res.headers.get('content-type') || ''
  if (/json/.test(ct)) return { list: (await res.json()).list || [] }
  return { blob: await res.blob() }
}

export async function uploadSticker(file) {
  const up = await uploadMedia(file, { compress: false })
  return up.url
}

/* one picture (+ optional sound) from the device → library */
export async function addFromFiles(image, sound) {
  const img = await cleanImage(image)
  const url = await uploadSticker(img)
  let snd = ''
  if (sound) {
    if (!/^audio\//.test(sound.type)) throw new Error('SOUND')
    snd = await uploadSticker(sound)
  }
  return addToLib({ url, sound: snd })
}

/* a link: one image, one sound, or a pack list. returns how many stickers were added */
export async function importFromUrl(link, onProgress) {
  const first = await remote(link)
  let items = []
  if (first.list) items = first.list
  else if (/^image\//.test(first.blob.type)) items = [{ prefetched: first.blob }]
  else throw new Error('NOT_IMAGE')
  let added = 0
  for (let i = 0; i < items.length && i < 100; i++) {
    try {
      const it = items[i]
      const imgBlob = it.prefetched || (await remote(it.image)).blob
      if (!/^image\//.test(imgBlob.type)) continue
      const url = await uploadSticker(await cleanImage(imgBlob))
      let sound = ''
      if (it.sound) { try { const s = (await remote(it.sound)).blob; if (/^audio\//.test(s.type)) sound = await uploadSticker(new File([s], 'sound', { type: s.type })) } catch { /* sound is optional */ } }
      addToLib({ url, sound })
      added += 1
      if (onProgress) onProgress(added, Math.min(items.length, 100))
    } catch { /* skip a bad item */ }
  }
  return added
}

/* Telegram pack link (t.me/addstickers/NAME): the server holds the bot token; only static stickers come through */
export function telegramPackName(link) {
  const m = /^(?:https?:\/\/)?(?:t|telegram)\.me\/addstickers\/([A-Za-z0-9_]{1,64})\/?(?:[?#].*)?$/i.exec(String(link).trim()) || /^tg:\/\/addstickers\?set=([A-Za-z0-9_]{1,64})/i.exec(String(link).trim())
  return m ? m[1] : ''
}

async function tgCall(payload, wantBlob) {
  const u = fauth.currentUser
  if (!u) throw new Error('AUTH')
  const token = await u.getIdToken()
  const ctl = new AbortController()
  const to = setTimeout(() => ctl.abort(), 20000)
  let res
  try {
    res = await fetch(TELEGRAM_API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(payload), signal: ctl.signal })
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('TIMEOUT')
    throw new Error('NETWORK')
  } finally { clearTimeout(to) }
  if (res.status === 501) throw new Error('NOT_CONFIGURED')
  if (res.status === 429) throw new Error('BUSY')
  if (!res.ok) throw new Error('REFUSED')
  return wantBlob ? res.blob() : res.json()
}

export async function importTelegramPack(name, onProgress) {
  const set = await tgCall({ pack: name })
  const all = set.items || []
  const items = all.filter((x) => x.ok)
  const animated = all.length - items.length
  let added = 0, failed = 0
  for (let i = 0; i < items.length; i++) {
    try {
      addToLib({ url: 'tg:' + items[i].id, sound: '', video: items[i].video })
      added += 1
    } catch (e) { failed += 1 }
    if (onProgress) onProgress(added, items.length)
  }
  return { added, skipped: animated + failed, animated, failed, total: all.length, title: set.title || name }
}

/* Resolve a sticker url for rendering. 'tg:FILE_ID' streams through the proxy (auth headers
   via fetch, then an object URL), cached in memory; anything else is used as-is. */
const tgCache = new Map()
export async function tgStickerSrc(url) {
  if (!String(url).startsWith('tg:')) return url
  const hit = tgCache.get(url)
  if (hit) return hit
  const p = tgCall({ file: url.slice(3) }, true)
    .then((blob) => { const o = URL.createObjectURL(blob); tgCache.set(url, o); return o })
    .catch((e) => { if (tgCache.get(url) === p) tgCache.delete(url); throw e })
  tgCache.set(url, p)
  return p
}

/* First-frame poster for a video sticker: WebViews show a bare grey play box for a
   <video> with no poster, so the tray tile draws the first frame to a canvas and uses
   that as an image instead. Cached per source; 'ERR' when the frame cannot be drawn. */
const posterCache = new Map()
export function videoPoster(src) {
  if (!src) return Promise.resolve('')
  if (posterCache.has(src)) return posterCache.get(src)
  const p = new Promise((resolve) => {
    let settled = false
    const done = (url) => { if (!settled) { settled = true; resolve(url) } }
    try {
      const v = document.createElement('video')
      v.muted = true
      v.playsInline = true
      v.preload = 'auto'
      v.crossOrigin = 'anonymous'
      v.src = src
      v.onloadeddata = () => { try { v.currentTime = Math.min(0.1, (v.duration || 1) / 10) } catch { /* seek best-effort */ } }
      v.onseeked = () => {
        try {
          const c = document.createElement('canvas')
          c.width = v.videoWidth || 240
          c.height = v.videoHeight || 240
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
          c.toBlob((b) => done(b ? URL.createObjectURL(b) : 'ERR'), 'image/webp', 0.8)
        } catch { done('ERR') }
      }
      v.onerror = () => done('ERR')
      setTimeout(() => done('ERR'), 9000)
    } catch { done('ERR') }
  })
  posterCache.set(src, p)
  return p
}

export function useVideoPoster(src) {
  const [poster, setPoster] = useState('')
  useEffect(() => {
    let live = true
    if (!src) { setPoster(''); return undefined }
    videoPoster(src).then((u) => { if (live) setPoster(u || 'ERR') })
    return () => { live = false }
  }, [src])
  return poster
}

export function useStickerSrc(url) {
  const [src, setSrc] = useState(String(url || '').startsWith('tg:') ? '' : url)
  useEffect(() => {
    let live = true
    if (!String(url || '').startsWith('tg:')) { setSrc(url || ''); return undefined }
    tgStickerSrc(url).then((s) => { if (live) setSrc(s) }).catch(() => { if (live) setSrc('ERR') })
    return () => { live = false }
  }, [url])
  return src
}
