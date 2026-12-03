// Release gate: fail loudly if the APK does not contain exactly the current build.
// Run AFTER `npm run build && npx cap sync android && gradlew assembleDebug`, before tagging/uploading.
//   node scripts/release-check.mjs
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { execSync } from 'child_process'

const root = new URL('..', import.meta.url).pathname
const APK = path.join(root, 'android/app/build/outputs/apk/debug/app-debug.apk')
const DIST = path.join(root, 'dist')
const PUBLIC = path.join(root, 'android/app/src/main/assets/public')
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const fail = (m) => { console.error('RELEASE-CHECK FAIL: ' + m); process.exit(1) }

// 1. version.json in dist matches build.gradle versionName
const gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8')
const vn = /versionName\s+"([^"]+)"/.exec(gradle)[1]
const vc = /versionCode\s+(\d+)/.exec(gradle)[1]
const vj = JSON.parse(fs.readFileSync(path.join(DIST, 'version.json'), 'utf8'))
if (vj.version !== vn) fail(`version.json (${vj.version}) != build.gradle versionName (${vn}) — run node scripts/write-version.mjs`)

// 2. dist index.html entry is the file cap copied into android assets
const distHtml = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8')
const entry = /src="\/(assets\/index-[^"]+\.js)"/.exec(distHtml)
if (!entry) fail('no entry script in dist/index.html')
const pubEntry = path.join(PUBLIC, entry[1])
if (!fs.existsSync(pubEntry)) fail(`${entry[1]} missing from android assets — run npx cap sync android`)
if (sha(pubEntry) !== sha(path.join(DIST, entry[1]))) fail(`${entry[1]} differs between dist and android assets — run npx cap sync android`)

// 3. the APK contains that exact entry, byte-identical
if (!fs.existsSync(APK)) fail('APK not found at ' + APK)
const listing = execSync(`unzip -Z1 "${APK}" assets/public/index.html 'assets/public/assets/index-*.js'`, { encoding: 'utf8' }).trim().split('\n')
const apkHtml = execSync(`unzip -p "${APK}" assets/public/index.html`, { encoding: 'utf8', maxBuffer: 1 << 22 })
const apkEntry = /src="\/(assets\/index-[^"]+\.js)"/.exec(apkHtml)
if (!apkEntry || apkEntry[1] !== entry[1]) fail(`APK index.html entry ${apkEntry && apkEntry[1]} != dist entry ${entry[1]} — APK was built from a stale sync`)
const tmp = execSync(`unzip -p "${APK}" "assets/public/${entry[1]}"`, { maxBuffer: 1 << 26 })
if (crypto.createHash('sha256').update(tmp).digest('hex') !== sha(path.join(DIST, entry[1]))) fail('entry bundle inside APK differs from dist')
const apkVj = JSON.parse(execSync(`unzip -p "${APK}" assets/public/version.json`, { encoding: 'utf8' }))
if (apkVj.version !== vn) fail(`version.json inside APK (${apkVj.version}) != ${vn}`)

console.log(`RELEASE-CHECK OK: v${vn} (code ${vc}), entry ${entry[1]}, APK bundle == dist, version.json ${vj.version}`)
