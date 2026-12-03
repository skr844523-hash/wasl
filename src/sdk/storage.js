// Uploads go to the owner's Cloudinary cloud (free plan, no billing account).
// Every upload also updates a small per-user usage counter in the database so the
// settings screen can show real storage use.
import { ref, update, increment } from 'firebase/database'
import { rtdb, fauth } from './firebase'
import { CLOUD_NAME, UPLOAD_PRESET } from './media-config'

function sdkError(message, code, status) {
  return Object.assign(new Error(message || code || 'ERROR'), { code: code || 'ERROR', status: status || 0 })
}

export const storage = {
  /** Upload a File/Blob. Resolves { url, name, size, mime } where url works in <img>/<audio>/<video>. */
  async upload(file, name) {
    const me = (fauth.currentUser && fauth.currentUser.uid) || ''
    if (!me) throw sdkError('AUTH_REQUIRED', 'AUTH_REQUIRED', 401)
    if (!UPLOAD_PRESET) throw sdkError('STORAGE_NOT_CONFIGURED', 'STORAGE_NOT_CONFIGURED', 0)
    const fname = String(name || file.name || 'file').replace(/[^\w.\-ء-ي ]/g, '_').slice(-80) || 'file'

    const form = new FormData()
    form.append('file', file)
    form.append('upload_preset', UPLOAD_PRESET)
    form.append('folder', 'wasl/' + me)

    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 120000)
    let res
    try {
      res = await fetch('https://api.cloudinary.com/v1_1/' + CLOUD_NAME + '/auto/upload', {
        method: 'POST',
        body: form,
        signal: ctrl.signal,
      })
    } catch (e) {
      throw sdkError(e && e.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK', e && e.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK', 0)
    } finally {
      clearTimeout(timer)
    }
    const json = await res.json().catch(() => null)
    if (!res.ok || !json || !json.secure_url) {
      const msg = (json && json.error && json.error.message) || 'Upload failed'
      throw sdkError(msg, 'UPLOAD_FAILED', res.status || 0)
    }

    try {
      await update(ref(rtdb, 'users/' + me + '/filesSummary'), { bytes: increment(file.size || 0), count: increment(1) })
    } catch { /* cosmetic counter */ }
    return { url: json.secure_url, name: fname, size: file.size || 0, mime: file.type || '' }
  },
}

// First-frame poster for a Cloudinary video URL (so_0 + .jpg); '' for non-Cloudinary URLs.
export function videoPoster(url, w = 480, h = 640) {
  const s = String(url || '')
  const m = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\/)(.*)$/.exec(s)
  if (!m) return ''
  const rest = m[2].replace(/\.(mp4|webm|mov|m4v|ogv|avi|mkv|3gp)(\?.*)?$/i, '')
  return m[1] + 'so_0,w_' + w + ',h_' + h + ',c_fill,q_auto,f_jpg/' + rest + '.jpg'
}
