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
