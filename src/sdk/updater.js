// In-app updates from the project's GitHub releases (public API, no backend).
import { Capacitor, registerPlugin } from '@capacitor/core'
import { App } from '@capacitor/app'

const Native = registerPlugin('ApkUpdater')
const LATEST = 'https://api.github.com/repos/skr844523-hash/wasl/releases/latest'

export const updaterSupported = () => Capacitor.isNativePlatform()

const parts = (v) => String(v || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0)
export function isNewer(remote, local) {
  const a = parts(remote), b = parts(local)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0)
  }
  return false
}

const SOURCES = [
  'https://wasl-iota-six.vercel.app/version.json',
  'https://api.github.com/repos/skr844523-hash/wasl/releases/latest',
  'https://api.github.com/repos/skr844523-hash/wasl/releases?per_page=5',
]

async function getJson(url) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), 12000)
  try {
    const res = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', signal: ctl.signal })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    return await res.json()
  } finally { clearTimeout(t) }
}

// -> { status: 'newer'|'current'|'error', current, latest, update?, error? }. Never throws.
export async function checkDetailed() {
  let current = ''
  try {
    if (!updaterSupported()) return { status: 'error', current, error: 'not-native' }
    current = (await App.getInfo()).version
  } catch (e) { return { status: 'error', current, error: String(e && e.message || e) } }
  let lastErr = ''
  for (const src of SOURCES) {
    try {
      const data = await getJson(src)
      if (data && data.version && data.url) {
        if (isNewer(data.version, current)) return { status: 'newer', current, latest: data.version, update: { version: data.version, url: data.url, notes: data.notes || '', current } }
        return { status: 'current', current, latest: data.version }
      }
      const list = (Array.isArray(data) ? data : [data]).filter((r) => r && !r.draft && !r.prerelease)
      let best = null
      for (const rel of list) {
        const asset = (rel.assets || []).find((x) => /\.apk$/i.test(x.name))
        if (asset && (!best || isNewer(rel.tag_name, best.tag_name))) best = { ...rel, asset }
      }
      if (!best) { lastErr = 'no-release'; continue }
      const latest = String(best.tag_name).replace(/^v/i, '')
      if (isNewer(best.tag_name, current)) {
        return { status: 'newer', current, latest, update: { version: latest, url: best.asset.browser_download_url, notes: best.body || '', current } }
      }
      return { status: 'current', current, latest }
    } catch (e) { lastErr = String(e && e.message || e) }
  }
  return { status: 'error', current, error: lastErr }
}

// -> update info when a newer release exists, else null. Never throws.
export async function checkForUpdate() {
  const r = await checkDetailed()
  return r.status === 'newer' ? r.update : null
}

export async function installUpdate(url, onProgress) {
  const { allowed } = await Native.canInstall()
  if (!allowed) {
    await Native.openInstallSettings()
    return { needsPermission: true }
  }
  const sub = await Native.addListener('progress', (e) => onProgress && onProgress(e.percent))
  try {
    await Native.download({ url })
  } finally {
    sub.remove()
  }
  await Native.install()
  return { started: true }
}

export async function openNotificationSettings() { try { await Native.openNotificationSettings() } catch { /* ignore */ } }
export async function notificationsAllowed() {
  try { return (await Native.notificationsEnabled()).enabled } catch { return null }
}
