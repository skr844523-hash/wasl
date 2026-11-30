// Uploads go to the owner's Firebase Storage; every upload also updates a small
// per-user usage counter so the settings screen can show real storage use.
import { ref as sref, uploadBytes, getDownloadURL } from 'firebase/storage'
import { ref, update, increment } from 'firebase/database'
import { fstorage, rtdb, fauth } from './firebase'

export const storage = {
  /** Upload a File/Blob. Resolves { url, name, size, mime } where url works in <img>/<audio>/<video>. */
  async upload(file, name) {
    const me = (fauth.currentUser && fauth.currentUser.uid) || ''
    if (!me) throw Object.assign(new Error('AUTH_REQUIRED'), { code: 'AUTH_REQUIRED', status: 401 })
    const fname = String(name || file.name || 'file').replace(/[^\w.\-ء-ي ]/g, '_').slice(-80) || 'file'
    const path = 'uploads/' + me + '/' + Date.now() + '_' + fname
    const r = sref(fstorage, path)
    await uploadBytes(r, file, { contentType: file.type || 'application/octet-stream' })
    const url = await getDownloadURL(r)
    try {
      await update(ref(rtdb, 'users/' + me + '/filesSummary'), { bytes: increment(file.size || 0), count: increment(1) })
    } catch { /* cosmetic counter */ }
    return { url, name: fname, size: file.size || 0, mime: file.type || '' }
  },
}
