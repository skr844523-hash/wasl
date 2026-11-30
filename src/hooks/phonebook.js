// Phone contacts, matched on the device. Numbers are never uploaded: each contact number is
// reduced to its last 9 digits and hashed here, then compared with the hashes people chose to
// publish on their own profile. Nobody's contact list leaves the phone.
import { Contacts } from '@capacitor-community/contacts'
import { Capacitor } from '@capacitor/core'

export const phonebookSupported = () => Capacitor.isNativePlatform()

export function tail9(raw) {
  const d = String(raw || '').replace(/\D/g, '')
  return d.length >= 7 ? d.slice(-9) : ''
}

export async function hashPhone(raw) {
  const t = tail9(raw)
  if (!t || !(globalThis.crypto && crypto.subtle)) return ''
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('wasl:' + t))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function hasContactsPermission() {
  try { return (await Contacts.checkPermissions()).contacts === 'granted' } catch { return false }
}

export async function askContactsPermission() {
  try { return (await Contacts.requestPermissions()).contacts === 'granted' } catch { return false }
}

// -> [{ id, name, phone, hash }] one row per contact number, de-duplicated by hash.
export async function readPhoneContacts() {
  const res = await Contacts.getContacts({ projection: { name: true, phones: true } })
  const seen = new Set()
  const out = []
  for (const c of res.contacts || []) {
    const name = (c.name && (c.name.display || [c.name.given, c.name.family].filter(Boolean).join(' '))) || ''
    for (const p of c.phones || []) {
      const hash = await hashPhone(p.number)
      if (!hash || seen.has(hash)) continue
      seen.add(hash)
      out.push({ id: (c.contactId || name) + ':' + hash.slice(0, 8), name: name || p.number, phone: p.number, hash })
    }
  }
  return out
}

// ---- international number for wa.me / sms ----
const CCS = ['20','212','213','216','218','249','962','961','963','964','965','966','967','968','970','971','972','973','974','44','33','49','39','34','90','91','92','1','7','81','86','61']
const CC_KEY = 'wasl_cc'
export function defaultCountryCode() {
  try { const v = localStorage.getItem(CC_KEY); if (v) return v } catch { /* ignore */ }
  return '20'
}
// learn the user's country code from their own number (given as +CC... or 00CC...)
export function rememberCountryCode(myNumber) {
  const raw = String(myNumber || '').trim()
  const d = raw.replace(/\D/g, '')
  let intl = ''
  if (raw.startsWith('+')) intl = d
  else if (d.startsWith('00')) intl = d.slice(2)
  if (!intl) return
  const cc = CCS.filter((c) => intl.startsWith(c)).sort((a, b) => b.length - a.length)[0]
  if (cc) { try { localStorage.setItem(CC_KEY, cc) } catch { /* ignore */ } }
}
// -> digits only, with country code, no "+", no leading zeros (e.g. 01012345678 -> 201012345678)
export function toInternational(raw, cc = defaultCountryCode()) {
  const text = String(raw || '').trim()
  let d = text.replace(/\D/g, '')
  if (!d) return ''
  if (text.startsWith('+')) return d.replace(/^0+/, '')
  if (d.startsWith('00')) return d.slice(2).replace(/^0+/, '')
  if (d.startsWith('0')) return cc + d.replace(/^0+/, '')
  if (d.startsWith(cc) && d.length >= cc.length + 8) return d
  return cc + d
}
