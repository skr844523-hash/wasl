// Writes public/version.json from android/app/build.gradle versionName so the
// in-app updater can check our own host (Vercel) instead of the GitHub API.
import fs from 'fs'
const gradle = fs.readFileSync(new URL('../android/app/build.gradle', import.meta.url), 'utf8')
const m = /versionName\s+"([^"]+)"/.exec(gradle)
if (!m) throw new Error('versionName not found in build.gradle')
const out = {
  version: m[1],
  url: 'https://github.com/skr844523-hash/wasl/releases/latest/download/WASL.apk',
}
fs.writeFileSync(new URL('../public/version.json', import.meta.url), JSON.stringify(out) + '\n')
console.log('version.json ->', out.version)
