// Invite friends: native share sheet on Android, Web Share or clipboard elsewhere.
// No backend needed; the message carries the app link and the sender's username.
import { Share } from '@capacitor/share'
import { Capacitor } from '@capacitor/core'

export const APK_URL = 'https://github.com/skr844523-hash/wasl/releases/latest/download/WASL.apk'
export const WEB_URL = 'https://wasl-iota-six.vercel.app'

export const inviteLink = (uid) => WEB_URL + '/#/i/' + uid

export function inviteText(lang, username, uid) {
  const open = uid ? (lang === 'ar' ? `\nبعد التثبيت افتح هذا الرابط وهتتضاف عندي تلقائيًا: ${inviteLink(uid)}` : `\nAfter installing, open this link and you will follow me automatically: ${inviteLink(uid)}`) : ''
  const who = username ? (lang === 'ar' ? `\nابحث عني باسم المستخدم: @${username}` : `\nFind me by username: @${username}`) : ''
  return lang === 'ar'
    ? `انضم لي على وصل WASL للمحادثات.${who}\nتطبيق أندرويد: ${APK_URL}\nأو من المتصفح: ${WEB_URL}${open}`
    : `Join me on WASL, a chat app.${who}\nAndroid app: ${APK_URL}\nOr in your browser: ${WEB_URL}${open}`
}

// Returns 'shared' | 'copied' | 'cancelled'.
export async function shareInvite(lang, username, uid) {
  const text = inviteText(lang, username, uid)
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

// ---- WhatsApp hand-off (official, no bridge): opens WhatsApp with a ready message.
export function whatsappUrl(number, text) {
  const n = String(number || '').replace(/\D/g, '')
  return 'https://wa.me/' + n + '?text=' + encodeURIComponent(text || '')
}
export async function openWhatsApp(number, text) {
  const url = whatsappUrl(number, text)
  if (!Capacitor.isNativePlatform()) { window.open(url, '_blank'); return }
  try {
    const { Browser } = await import('@capacitor/browser')
    await Browser.open({ url })
  } catch { window.location.href = url }
}

// Share any text (a message, a story, a profile link) through the Android share sheet,
// where WhatsApp is one tap away. -> 'shared' | 'copied' | 'cancelled'
export async function shareText(lang, text, title = 'WASL') {
  try {
    const can = await Share.canShare()
    if (can && can.value) { await Share.share({ title, text, dialogTitle: lang === 'ar' ? 'مشاركة' : 'Share' }); return 'shared' }
  } catch (e) { if (/cancel/i.test(String((e && e.message) || e))) return 'cancelled' }
  try { if (navigator.share) { await navigator.share({ title, text }); return 'shared' } } catch (e) { if (e && e.name === 'AbortError') return 'cancelled' }
  try { await navigator.clipboard.writeText(text); return 'copied' } catch { /* ignore */ }
  return 'cancelled'
}
export const withFooter = (lang, text) => (text ? text + '\n\n' : '') + (lang === 'ar' ? 'من وصل WASL: ' : 'From WASL: ') + WEB_URL
