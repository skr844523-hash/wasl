// WASL backend: the owner's own Firebase project (wasl-5adea).
// Auth, Realtime Database and Storage all live there; this app holds no platform keys.
import { initializeApp } from 'firebase/app'
import { getAuth, connectAuthEmulator } from 'firebase/auth'
import { getDatabase, connectDatabaseEmulator } from 'firebase/database'
import { getStorage } from 'firebase/storage'

// The app owner's account. The security rules grant this email admin rights, and the
// app shows the admin panel for it. The very first account on an empty database also
// claims admin once, so the owner is never locked out before signing up with this email.
export const OWNER_EMAIL = 'gfuh0646@gmail.com'

const firebaseConfig = {
  apiKey: 'AIzaSyDgg24OUQmYpmwTSBOBEd8mn6qjmmNRrKc',
  authDomain: 'wasl-5adea.firebaseapp.com',
  databaseURL: 'https://wasl-5adea-default-rtdb.firebaseio.com',
  projectId: 'wasl-5adea',
  storageBucket: 'wasl-5adea.firebasestorage.app',
  messagingSenderId: '354579820313',
  appId: '1:354579820313:web:885714fc38cfa1e0a91f88',
}

export const firebaseApp = initializeApp(firebaseConfig)
export const fauth = getAuth(firebaseApp)
export const rtdb = getDatabase(firebaseApp)
export const fstorage = getStorage(firebaseApp)

// Local test harness only: when run against the Firebase emulators, talk to them instead of the cloud.
if (typeof globalThis !== 'undefined' && globalThis.__WASL_EMULATOR__) {
  connectAuthEmulator(fauth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectDatabaseEmulator(rtdb, '127.0.0.1', 9000)
}
