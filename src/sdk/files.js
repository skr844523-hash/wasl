import { ref, get } from 'firebase/database'
import { rtdb, fauth } from './firebase'

export const files = {
  /** @returns {Promise<{bytes:number,count:number}>} what this account has uploaded */
  async totalSize() {
    const me = (fauth.currentUser && fauth.currentUser.uid) || ''
    if (!me) return { bytes: 0, count: 0 }
    const snap = await get(ref(rtdb, 'users/' + me + '/filesSummary'))
    const v = snap.val() || {}
    return { bytes: v.bytes || 0, count: v.count || 0 }
  },
}
