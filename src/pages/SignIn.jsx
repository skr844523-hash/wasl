import { useState } from 'react'
import { Loader2, MessageSquare, Zap, ShieldCheck, Mail, Lock, User, Eye, EyeOff, Download } from 'lucide-react'
import { auth } from '../sdk/auth'
import { useI18n } from '../hooks/ui'
import { LogoMark, Wordmark } from '../components/Logo'

export default function SignIn() {
  const { t, lang, setLang } = useI18n()
  const [mode, setMode] = useState('signin') // 'signin' | 'signup'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [okMsg, setOkMsg] = useState('')

  const errText = (e) => {
    const c = (e && e.code) || ''
    if (c === 'BAD_CREDENTIALS') return t('authBadCredentials')
    if (c === 'EMAIL_IN_USE') return t('authEmailInUse')
    if (c === 'BAD_EMAIL') return t('authBadEmail')
    if (c === 'WEAK_PASSWORD') return t('authWeakPassword')
    if (c === 'TOO_MANY') return t('authTooMany')
    if (c === 'NETWORK') return t('authNetwork')
    if (c === 'CANCELLED') return ''
    if (c === 'GOOGLE_FAILED') return t('authGoogleFailed') + (e.detail ? ' (' + e.detail + ')' : '')
    return t('error')
  }

  const submit = async () => {
    if (busy) return
    setErr('')
    setOkMsg('')
    if (mode === 'reset') {
      if (!email.trim()) { setErr(t('authBadEmail')); return }
      setBusy(true)
      try {
        await auth.resetPassword(email.trim())
        setOkMsg(t('authResetSent'))
      } catch (e) { setErr(errText(e)) }
      setBusy(false)
      return
    }
    if (!email.trim() || !password) { setErr(t('authFillAll')); return }
    if (mode === 'signup' && !name.trim()) { setErr(t('displayName')); return }
    setBusy(true)
    try {
      if (mode === 'signup') await auth.signUp({ email: email.trim(), password, displayName: name.trim() })
      else await auth.signIn({ email: email.trim(), password })
    } catch (e) {
      setErr(errText(e))
    } finally {
      setBusy(false)
    }
  }

  const google = async () => {
    if (busy) return
    setBusy(true)
    setErr('')
    try {
      await auth.signInWithGoogle()
    } catch (e) {
      setErr(errText(e))
    } finally {
      setBusy(false)
    }
  }

  const feats = [
    { Icon: MessageSquare, label: t('signInFeat1') },
    { Icon: Zap, label: t('signInFeat2') },
    { Icon: ShieldCheck, label: t('signInFeat3') },
  ]

  const field =
    'w-full surface border border-line rounded-2xl px-4 py-3.5 txt outline-none focus:border-[var(--brand)] bg-transparent'

  return (
    <div className="h-full overflow-y-auto app-bg chat-wall relative">
      <div className="splash-aura pointer-events-none" aria-hidden="true" />
      <div className="relative min-h-full flex flex-col max-w-md mx-auto w-full px-6 pt-[calc(var(--sat)+1.5rem)] pb-[calc(var(--sab)+1.5rem)]">
        <div className="flex justify-end">
          <button
            onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
            className="text-xs dim border border-line rounded-full px-3 py-1.5 tap"
          >
            {lang === 'ar' ? 'English' : 'العربية'}
          </button>
        </div>

        <div className="rise mt-2">
          <div className="relative w-fit">
            <div className="absolute -inset-3 rounded-[36px] blur-xl" style={{ background: 'rgb(var(--glow) / 0.28)' }} />
            <div className="relative">
              <LogoMark size={72} />
            </div>
          </div>

          <Wordmark size={44} className="block mt-4" />
          <p className="dim mt-1.5 text-[14px] leading-relaxed">{t('signInSub')}</p>

          <div className="mt-5 space-y-2">
            {feats.map(({ Icon, label }, i) => (
              <div
                key={label}
                className="flex items-center gap-3 surface border border-line rounded-2xl px-4 py-2.5 rise"
                style={{ animationDelay: 0.05 * i + 's' }}
              >
                <span className="w-8 h-8 rounded-xl surface-2 flex items-center justify-center shrink-0">
                  <Icon size={15} className="brand-txt" />
                </span>
                <span className="txt text-[13px]">{label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-6 rise" style={{ animationDelay: '0.15s' }}>
          <div className="flex surface-2 rounded-2xl p-1 mb-4">
            {['signin', 'signup'].map((m) => (
              <button
                key={m}
                onClick={() => { setMode(m); setErr(''); setOkMsg('') }}
                className={
                  'flex-1 py-2 rounded-xl text-sm font-bold tap ' +
                  (mode === m ? 'brand-grad text-white' : 'dim')
                }
              >
                {m === 'signin' ? t('authSignIn') : t('authSignUp')}
              </button>
            ))}
          </div>

          {mode === 'signup' && (
            <div className="flex items-center gap-2 surface border border-line rounded-2xl px-3.5 mb-2.5">
              <User size={16} className="dim shrink-0" />
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('displayName')}
                className="flex-1 bg-transparent outline-none txt py-3.5"
                maxLength={48}
              />
            </div>
          )}

          <div className="flex items-center gap-2 surface border border-line rounded-2xl px-3.5 mb-2.5">
            <Mail size={16} className="dim shrink-0" />
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('authEmail')}
              type="email"
              autoCapitalize="none"
              autoComplete="email"
              dir="ltr"
              className="flex-1 bg-transparent outline-none txt py-3.5 text-start"
            />
          </div>

          {mode !== 'reset' && (
            <div className="flex items-center gap-2 surface border border-line rounded-2xl px-3.5">
              <Lock size={16} className="dim shrink-0" />
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('authPassword')}
              type={showPw ? 'text' : 'password'}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              dir="ltr"
              className="flex-1 bg-transparent outline-none txt py-3.5 text-start"
              onKeyDown={(e) => { if (e.key === 'Enter') submit() }}
            />
            <button onClick={() => setShowPw(!showPw)} className="dim tap shrink-0" tabIndex={-1}>
              {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          )}

          {mode === 'signin' && (
            <button onClick={() => { setMode('reset'); setErr(''); setOkMsg('') }} className="dim text-xs mt-2.5 tap">
              {t('authForgot')}
            </button>
          )}

          {err ? <p className="text-red-400 text-xs mt-2.5 leading-relaxed">{err}</p> : null}
          {okMsg ? <p className="text-green-400 text-xs mt-2.5 leading-relaxed">{okMsg}</p> : null}

          <button
            onClick={submit}
            disabled={busy}
            className="w-full brand-grad text-white font-extrabold rounded-2xl py-3.5 mt-4 tap flex items-center justify-center gap-2 disabled:opacity-60 shadow-lg"
            style={{ boxShadow: '0 14px 40px -18px rgb(var(--glow) / 0.9)' }}
          >
            {busy && <Loader2 size={18} className="animate-spin" />}
            {mode === 'reset' ? t('authResetSend') : mode === 'signin' ? t('authSignIn') : t('authSignUp')}
          </button>

          {mode === 'reset' && (
            <button onClick={() => { setMode('signin'); setErr(''); setOkMsg('') }} className="w-full dim text-xs mt-3 tap">
              {t('authBackToSignIn')}
            </button>
          )}

          <div className="flex items-center gap-3 my-3.5">
            <span className="flex-1 h-px bg-[var(--line)]" />
            <span className="dim text-[11px]">{t('authOr')}</span>
            <span className="flex-1 h-px bg-[var(--line)]" />
          </div>

          <button
            onClick={google}
            disabled={busy}
            className="w-full surface border border-line txt font-bold rounded-2xl py-3.5 tap flex items-center justify-center gap-2.5 disabled:opacity-60"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3c-1.07.72-2.44 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.29v3.1A12 12 0 0 0 12 24z" />
              <path fill="#FBBC05" d="M5.27 14.28A7.2 7.2 0 0 1 4.89 12c0-.79.14-1.56.38-2.28v-3.1H1.29a12 12 0 0 0 0 10.76l3.98-3.1z" />
              <path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44A11.98 11.98 0 0 0 12 0 12 12 0 0 0 1.29 6.62l3.98 3.1C5.22 6.87 8.87 4.76 12 4.76z" />
            </svg>
            {t('authGoogle')}
          </button>

          <p className="dim text-[11px] text-center mt-3.5 leading-relaxed">{t('signInNote')}</p>

          <a
            href="https://github.com/skr844523-hash/wasl/releases/latest/download/WASL.apk"
            download
            className="mt-4 w-full flex items-center justify-center gap-2 surface border border-line rounded-2xl py-3 tap txt text-[13px] font-bold"
          >
            <Download size={15} className="brand-txt" />
            {t('installAndroid')}
          </a>
        </div>
      </div>
    </div>
  )
}
