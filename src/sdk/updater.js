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

// -> { version, url, notes } when a newer release exists, else null. Never throws.
export async function checkForUpdate() {
  try {
    if (!updaterSupported()) return null
    const info = await App.getInfo()
    const res = await fetch(LATEST, { headers: { Accept: 'application/vnd.github+json' } })
    if (!res.ok) return null
    const rel = await res.json()
    const asset = (rel.assets || []).find((x) => /\.apk$/i.test(x.name))
    if (!asset || !isNewer(rel.tag_name, info.version)) return null
    return { version: String(rel.tag_name).replace(/^v/i, ''), url: asset.browser_download_url, notes: rel.body || '', current: info.version }
  } catch {
    return null
  }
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
