import { useRef, useState } from 'react'
import { Camera, Loader2, Check } from 'lucide-react'
import Avatar from '../components/Avatar'
import { LogoMark } from '../components/Logo'
import { useI18n } from '../hooks/ui'
import { useSession } from '../hooks/session'
import { C, slugifyUsername, uploadMedia, updateProfile } from '../hooks/wasl'
import { db } from '../sdk/db'

export default function Setup() {
  const { t } = useI18n()
  const { user, profile, refreshProfile } = useSession()
  const [displayName, setDisplayName] = useState(profile?.displayName || user?.displayName || '')
  const [username, setUsername] = useState(profile?.username || '')
  const [bio, setBio] = useState(profile?.bio || '')
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatarUrl || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const fileRef = useRef(null)

  const onPhoto = async (e) => {
    const f = e.target.files && e.target.files[0]
    if (!f) return
    try {
      const up = await uploadMedia(f)
      setAvatarUrl(up.url)
    } catch (e2) {
      setErr(e2.code === 'TOO_LARGE' ? t('tooLarge') : t('error'))
    }
  }

  const save = async () => {
    const clean = String(username || '').trim().toLowerCase().replace(/[^a-z0-9_.]/g, '')
    if (clean.length < 3) { setErr(t('username') + ' · 3+'); return }
    if (!displayName.trim()) { setErr(t('displayName')); return }
    setBusy(true)
    setErr('')
    try {
      const found = await db.searchShared(C.profiles, clean, { fields: ['username'], limit: 10 })
      const clash = (found || []).find(
        (r) => r.userId !== user.id && String(r.username || '').toLowerCase() === clean,
      )
      if (clash) { setErr(t('username') + ' ✕'); setBusy(false); return }
      await updateProfile(user.id, {
        displayName: displayName.trim(),
        username: clean || slugifyUsername(displayName, user.id),
        bio: bio.trim(),
        avatarUrl,
      })
      await refreshProfile()
    } catch (e) {
      setErr(t('error'))
    } finally {
      setBusy(false)
    }
  }

  const field = 'w-full surface border border-line rounded-2xl px-4 py-3.5 txt outline-none focus:border-[var(--brand)]'

  return (
    <div className="h-full overflow-y-auto app-bg chat-wall">
      <div className="min-h-full max-w-md mx-auto w-full px-6 pt-[calc(var(--sat)+1.5rem)] pb-[calc(var(--sab)+2rem)]">
        <div className="flex items-center gap-2.5 mb-6 rise">
          <LogoMark size={44} />
          <span className="font-display text-xl font-extrabold brand-txt">وصل</span>
        </div>
        <h1 className="font-display text-3xl font-extrabold txt rise">{t('setupTitle')}</h1>
        <p className="dim mt-1.5 mb-7 text-sm">{t('setupSub')}</p>

        <div className="flex justify-center mb-6">
          <button onClick={() => fileRef.current && fileRef.current.click()} className="relative tap">
            <Avatar name={displayName || 'WASL'} url={avatarUrl} size={96} />
            <span className="absolute bottom-0 end-0 brand-bg rounded-full p-2 border-4" style={{ borderColor: 'var(--bg)' }}>
              <Camera size={15} className="text-white" />
            </span>
          </button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPhoto} />
        </div>

        <label className="dim text-xs mb-1.5 block">{t('displayName')}</label>
        <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={field} maxLength={48} />

        <label className="dim text-xs mb-1.5 mt-4 block">{t('username')}</label>
        <div className="flex items-center surface border border-line rounded-2xl px-4">
          <span className="dim">@</span>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_.]/g, '').toLowerCase())}
            className="flex-1 bg-transparent outline-none txt py-3.5 px-2"
            maxLength={24}
            autoCapitalize="none"
          />
          {username.length >= 3 && <Check size={16} className="brand-txt" />}
        </div>

        <label className="dim text-xs mb-1.5 mt-4 block">{t('bio')}</label>
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} className={field} maxLength={160} />

        {err && <p className="text-red-400 text-sm mt-3">{err}</p>}

        <button
          onClick={save}
          disabled={busy}
          className="w-full brand-bg text-white font-bold rounded-2xl py-4 mt-6 tap flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {busy ? <Loader2 size={18} className="animate-spin" /> : null}
          {t('start')}
        </button>
      </div>
    </div>
  )
}
