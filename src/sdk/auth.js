// WASL auth on Firebase Authentication (email/password + Google).
// The user object keeps the shape the app already uses: { id, email, displayName, avatarUrl, isOwner }.
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile as fbUpdateProfile,
  signOut as fbSignOut,
  deleteUser as fbDeleteUser,
  reauthenticateWithCredential,
  EmailAuthProvider,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signInWithCredential,
  getRedirectResult,
} from 'firebase/auth'
import { ref, get, set } from 'firebase/database'
import { fauth, rtdb, OWNER_EMAIL } from './firebase'
import { dropFcmToken } from './fcm'

function sdkError(message, code, status) {
  return Object.assign(new Error(message || code || 'ERROR'), { code: code || 'ERROR', status: status || 0 })
}

// Map Firebase error codes to stable codes the UI translates.
function mapAuthError(e) {
  const c = String((e && e.code) || '')
  if (c.includes('wrong-password') || c.includes('invalid-credential') || c.includes('user-not-found'))
    return sdkError('BAD_CREDENTIALS', 'BAD_CREDENTIALS', 401)
  if (c.includes('email-already-in-use')) return sdkError('EMAIL_IN_USE', 'EMAIL_IN_USE', 409)
  if (c.includes('invalid-email')) return sdkError('BAD_EMAIL', 'BAD_EMAIL', 400)
  if (c.includes('weak-password')) return sdkError('WEAK_PASSWORD', 'WEAK_PASSWORD', 400)
  if (c.includes('too-many-requests')) return sdkError('TOO_MANY', 'TOO_MANY', 429)
  if (c.includes('popup-closed-by-user') || c.includes('cancelled-popup-request'))
    return sdkError('CANCELLED', 'CANCELLED', 0)
  if (c.includes('network-request-failed')) return sdkError('NETWORK', 'NETWORK', 0)
  return sdkError((e && e.message) || 'ERROR', 'ERROR', 0)
}

const listeners = new Set()
let currentUser = null
let ready = false

const ownerEmail = OWNER_EMAIL.trim().toLowerCase()

async function isAdminUid(uid, email) {
  if (email && String(email).toLowerCase() === ownerEmail) return true
  try {
    const snap = await get(ref(rtdb, 'admins/' + uid))
    return !!snap.val()
  } catch {
    return false
  }
}

// The first account on a brand-new database claims admin once, so the owner is never
// locked out. Afterwards only an existing admin (or the owner email) grants admin.
async function claimAdminIfFirst(uid) {
  try {
    const snap = await get(ref(rtdb, 'admins'))
    if (!snap.exists()) await set(ref(rtdb, 'admins/' + uid), true)
  } catch { /* rules may refuse; the owner email still wins */ }
}

function shapeUser(fb, isOwner) {
  if (!fb) return null
  return {
    id: fb.uid,
    email: fb.email || '',
    displayName: fb.displayName || (fb.email ? fb.email.split('@')[0] : 'WASL'),
    avatarUrl: fb.photoURL || '',
    isOwner: !!isOwner,
  }
}

function emit() {
  for (const fn of [...listeners]) { try { fn(currentUser) } catch { /* ignore */ } }
}

async function resolveUser(fb) {
  if (!fb) { currentUser = null; emit(); return }
  await claimAdminIfFirst(fb.uid)
  const owner = await isAdminUid(fb.uid, fb.email)
  currentUser = shapeUser(fb, owner)
  emit()
}

let started = false
function start() {
  if (started) return
  started = true
  // Pick up a finished Google redirect sign-in (native path) before the state listener.
  getRedirectResult(fauth).catch(() => {})
  onAuthStateChanged(fauth, async (fb) => {
    try { await resolveUser(fb) } finally { ready = true }
  })
}

async function googleSignIn() {
  const provider = new GoogleAuthProvider()
  const native = typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()
  try {
    if (native) {
      // Native Google Sign-In (no browser redirect, which fails inside the WebView).
      // The id token is exchanged for a Firebase credential, so the rest of the app
      // keeps using the same Firebase session as web sign-in.
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication')
      const res = await FirebaseAuthentication.signInWithGoogle()
      const idToken = res && res.credential && res.credential.idToken
      if (!idToken) throw sdkError('GOOGLE_NO_TOKEN', 'GOOGLE_NO_TOKEN', 500)
      const cred = GoogleAuthProvider.credential(idToken)
      const userCred = await signInWithCredential(fauth, cred)
      await resolveUser(userCred.user)
      return currentUser
    }
    const res = await signInWithPopup(fauth, provider)
    await resolveUser(res.user)
    return currentUser
  } catch (e) {
    // Popups are blocked in some webviews; fall back to a full redirect once.
    const c = String((e && e.code) || '')
    if (native) {
      // Native Google sign-in fails on misconfigured devices (missing SHA-1 / OAuth client).
      // Show one clear message instead of a raw plugin error, and keep the log for support.
      console.warn('[wasl] native Google sign-in failed', e)
      if (c.includes('cancel') || c.includes('12501')) throw sdkError('CANCELLED', 'CANCELLED', 0)
      throw Object.assign(sdkError('GOOGLE_FAILED', 'GOOGLE_FAILED', 0), { detail: String((e && (e.message || e.code)) || '').slice(0, 120) })
    }
    if (!native && (c.includes('popup') || c.includes('operation-not-supported'))) {
      try { await signInWithRedirect(fauth, provider); return null } catch (e2) { throw mapAuthError(e2) }
    }
    throw mapAuthError(e)
  }
}

export const auth = {
  getCurrentUser: () => currentUser,
  isAuthenticated: () => !!currentUser,
  isAppOwner: () => !!(currentUser && currentUser.isOwner),
  getToken: () => null, // Firebase talks directly; no bearer token is needed anymore

  async signUp({ email, password, displayName } = {}) {
    start()
    try {
      const res = await createUserWithEmailAndPassword(fauth, String(email || '').trim(), password)
      if (displayName) {
        try { await fbUpdateProfile(res.user, { displayName: String(displayName).trim().slice(0, 48) }) } catch { /* cosmetic */ }
      }
      await resolveUser(fauth.currentUser)
      return currentUser
    } catch (e) {
      throw mapAuthError(e)
    }
  },

  // No argument = Google (kept for older call sites).
  async signIn({ email, password } = {}) {
    start()
    if (!email) return googleSignIn()
    try {
      await signInWithEmailAndPassword(fauth, String(email).trim(), password)
      await resolveUser(fauth.currentUser)
      return currentUser
    } catch (e) {
      throw mapAuthError(e)
    }
  },

  async signInWithGoogle() { return googleSignIn() },

  // Emails a reset link through Firebase Auth. Same errors as sign-in; user-not-found
  // is reported as BAD_CREDENTIALS (Firebase enumeration protection may hide it anyway).
  async resetPassword(email) {
    start()
    try {
      await sendPasswordResetEmail(fauth, String(email || '').trim())
      return true
    } catch (e) {
      throw mapAuthError(e)
    }
  },

  async signOut() {
    try { await dropFcmToken() } catch { /* ignore */ }
    try { await fbSignOut(fauth) } catch { /* offline: still signed out locally */ }
    currentUser = null
    emit()
  },

  async updateProfile(patch = {}) {
    const fb = fauth.currentUser
    if (!fb) throw sdkError('AUTH_REQUIRED', 'AUTH_REQUIRED', 401)
    const next = {}
    if (patch.displayName !== undefined) next.displayName = String(patch.displayName || '').trim().slice(0, 48)
    if (patch.avatarUrl !== undefined) next.photoURL = patch.avatarUrl || null
    await fbUpdateProfile(fb, next)
    await resolveUser(fauth.currentUser)
    return currentUser
  },

  async deleteAccount(password) {
    const fb = fauth.currentUser
    if (!fb) throw sdkError('AUTH_REQUIRED', 'AUTH_REQUIRED', 401)
    const isPassword = (fb.providerData || []).some((p) => p && p.providerId === 'password')
    if (isPassword && password) {
      const cred = EmailAuthProvider.credential(fb.email, password)
      await reauthenticateWithCredential(fb, cred).catch((e) => { throw mapAuthError(e) })
    }
    await fbDeleteUser(fb)
    currentUser = null
    emit()
  },

  onAuthChange(fn) {
    start()
    listeners.add(fn)
    // Only report an initial state once Firebase has restored the saved session; before that,
    // 'signed out' would be a guess and the login screen would flash for a signed-in user.
    // Otherwise resolveUser() notifies every listener when the real state is known.
    if (ready) Promise.resolve().then(() => { if (listeners.has(fn)) fn(currentUser) })
    return () => listeners.delete(fn)
  },
}

export { sdkError }
