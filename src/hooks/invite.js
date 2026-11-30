// Invite friends: native share sheet on Android, Web Share or clipboard elsewhere.
// No backend needed; the message carries the app link and the sender's username.
import { Share } from '@capacitor/share'

export const APK_URL = 'https://github.com/skr844523-hash/wasl/releases/latest/download/WASL.apk'
export const WEB_URL = 'https://wasl-iota-six.vercel.app'

export function inviteText(lang, username) {
  const who = username ? (lang === 'ar' ? `\nابحث عني باسم المستخدم: @${username}` : `\nFind me by username: @${username}`) : ''
  return lang === 'ar'
    ? `انضم لي على وصل WASL للمحادثات.${who}\nتطبيق أندرويد: ${APK_URL}\nأو من المتصفح: ${WEB_URL}`
    : `Join me on WASL, a chat app.${who}\nAndroid app: ${APK_URL}\nOr in your browser: ${WEB_URL}`
}

// Returns 'shared' | 'copied' | 'cancelled'.
export async function shareInvite(lang, username) {
  const text = inviteText(lang, username)
  const title = 'WASL'
  try {
    const can = await Share.canShare()
    if (can && can.value) {
      await Share.share({ title, text, dialogTitle: lang === 'ar' ? 'ادعُ أصدقاءك' : 'Invite friends' })
      return 'shared'
    }
  } catch (e) {
    if (/cancel/i.test(String((e && e.message) || e))) return 'cancelled'
  }
  try {
    if (navigator.share) { await navigator.share({ title, text }); return 'shared' }
  } catch (e) {
    if (e && e.name === 'AbortError') return 'cancelled'
  }
  try { await navigator.clipboard.writeText(text); return 'copied' } catch { /* ignore */ }
  return 'cancelled'
}
