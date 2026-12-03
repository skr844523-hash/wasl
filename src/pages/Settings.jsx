import Verified from '../components/Verified'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ChevronLeft, ChevronRight, Camera, Moon, Sun, Globe, Shield, Bell, HardDrive, Ban,
  LogOut, Info, FileText, ShieldCheck, UserRound, Loader2, Star, Palette, Bookmark, Check, Send, Eye, Share2, Download,
} from 'lucide-react'
import Avatar from '../components/Avatar'
import Sheet from '../components/Sheet'
import { App as CapApp } from '@capacitor/app'
import { checkDetailed, installUpdate, updaterSupported, notificationsAllowed, openNotificationSettings } from '../sdk/updater'
import { auth } from '../sdk/auth'
import { db } from '../sdk/db'
import { files } from '../sdk/files'
import { useLive } from '../sdk/useLive'
import { useI18n, useTheme } from '../hooks/ui'
import { useSession, usePrefs } from '../hooks/session'
import { useRoles } from '../hooks/roles'
import { shareInvite } from '../hooks/invite'
import { C, privacyOf, safe, updateProfile, uploadMedia } from '../hooks/wasl'
import { enablePush, notifyPrefOf, pushState, sendTestPush } from '../hooks/notify'

function Tile({ Icon, color, danger }) {
  return (
    <span
      className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-sm"
      style={{ background: danger ? '#dc2626' : color }}
    >
      <Icon size={17} className="text-white" />
    </span>
  )
}

function Row({ Icon, label, value, onClick, danger, sub, color }) {
  const { dir } = useI18n()
  const Chevron = dir === 'rtl' ? ChevronLeft : ChevronRight
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 px-4 py-3 tap text-start hover:surface-2">
      {color || danger ? <Tile Icon={Icon} color={color} danger={danger} /> : <Icon size={18} className={danger ? 'text-red-400' : 'dim'} />}
      <span className="flex-1 min-w-0">
        <span className={'block text-[14px] ' + (danger ? 'text-red-400' : 'txt')}>{label}</span>
        {sub ? <span className="block dim text-[11px] mt-0.5 leading-snug">{sub}</span> : null}
      </span>
      {value ? <span className="dim text-xs shrink-0">{value}</span> : null}
      {onClick ? <Chevron size={16} className="dim shrink-0" /> : null}
    </button>
  )
}

function Toggle({ on, onClick }) {
  return (
    <button onClick={onClick} className="p-2 tap" aria-pressed={!!on}>
      <span
        className={'rounded-full flex items-center px-0.5 transition-colors ' + (on ? 'brand-grad' : 'bg-[var(--line)]')}
        style={{ width: 44, height: 25, justifyContent: on ? 'flex-end' : 'flex-start' }}
      >
        <span className="bg-white rounded-full shadow" style={{ width: 21, height: 21 }} />
      </span>
    </button>
  )
}

function SwitchRow({ Icon, label, sub, on, onClick, color }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      {color ? <Tile Icon={Icon} color={color} /> : <Icon size={18} className="dim shrink-0" />}
      <span className="flex-1 min-w-0">
        <span className="block txt text-[14px]">{label}</span>
        {sub ? <span className="block dim text-[11px] mt-0.5 leading-snug">{sub}</span> : null}
      </span>
      <Toggle on={on} onClick={onClick} />
    </div>
  )
}

const WALLS = [
  { key: 'aurora', label: 'wallAurora', css: 'linear-gradient(135deg,#0b2a24 0%,#10b981 120%)' },
  { key: 'noir', label: 'wallNoir', css: 'linear-gradient(160deg,#05070a,#111a1c)' },
  { key: 'dunes', label: 'wallDunes', css: 'linear-gradient(135deg,#2a1f0b,#0f3d31)' },
  { key: 'mint', label: 'wallMint', css: 'linear-gradient(160deg,#0a1f1a,#1f7a63)' },
  { key: 'plain', label: 'wallPlain', css: 'linear-gradient(160deg,#101715,#101715)' },
]

export default function Settings() {
  const { t, lang, setLang } = useI18n()
  const { theme, setTheme } = useTheme()
  const { user, profile, isOwner, refreshProfile } = useSession()
  const { isStaff } = useRoles()
  const prefs = usePrefs()
  const nav = useNavigate()

  const [editOpen, setEditOpen] = useState(false)
  const [info, setInfo] = useState('')
  const [blocked, setBlocked] = useState([])
  const [usage, setUsage] = useState(null)
  const [displayName, setDisplayName] = useState('')
  const [username, setUsername] = useState('')
  const [bio, setBio] = useState('')
  const [avatarUrl, setAvatarUrl] = useState('')
  const [coverUrl, setCoverUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState('')
  const [diag, setDiag] = useState(() => pushState())
  const [pushBusy, setPushBusy] = useState(false)
  const fileRef = useRef(null)
  const coverRef = useRef(null)
  const [ver, setVer] = useState('')
  const [upChk, setUpChk] = useState(null)
  const [upBusy, setUpBusy] = useState(false)
  const [upPct, setUpPct] = useState(0)
  useEffect(() => { if (updaterSupported()) CapApp.getInfo().then((i) => setVer(i.version)).catch(() => {}) }, [])
  const runCheck = async () => {
    setUpChk({ status: 'checking' })
    setUpChk(await checkDetailed())
  }
  const runInstall = async () => {
    setUpBusy(true)
    try {
      const r = await installUpdate(upChk.update.url, setUpPct)
      if (r.needsPermission) setUpChk({ ...upChk, note: t('updPerm') })
    } catch (e) { setUpChk({ ...upChk, note: t('updFailed') + ' ' + String(e && e.message || e) }) }
    setUpBusy(false)
  }

  const { data: stars } = useLive(C.stars, { limit: 100 })
  const saved = [...(stars || [])].sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))

  const privacy = privacyOf(profile)

  useEffect(() => {
    if (!profile) return
    setDisplayName(profile.displayName || '')
    setUsername(profile.username || '')
    setBio(profile.bio || '')
    setAvatarUrl(profile.avatarUrl || '')
    setCoverUrl(profile.coverUrl || '')
  }, [profile?.userId, editOpen])

  useEffect(() => {
    let alive = true
    ;(async () => {
      const rows = await safe(db.select(C.blocked, {}, { limit: 100 }), [])
      if (alive) setBlocked(rows || [])
      const used = await safe(files.totalSize(), null)
      if (alive && used) setUsage(used)
    })()
    return () => { alive = false }
  }, [])

  const notify = (m) => { setToast(m); setTimeout(() => setToast(''), 1800) }

  const saveProfile = async () => {
    setBusy(true)
    try {
      const clean = username.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '')
      if (clean && clean !== profile.username) {
        const found = await safe(db.searchShared(C.profiles, clean, { fields: ['username'], limit: 10 }), [])
        const clash = (found || []).find((r) => r.userId !== user.id && String(r.username || '').toLowerCase() === clean)
        if (clash) { notify(t('username') + ' ✕'); setBusy(false); return }
      }
      await updateProfile(user.id, {
        displayName: displayName.trim() || profile.displayName,
        username: clean || profile.username,
        bio: bio.trim(),
        avatarUrl,
        coverUrl,
      })
      await refreshProfile()
      setEditOpen(false)
      notify(t('saved'))
    } catch (e) { notify(t('error')) } finally { setBusy(false) }
  }

  const setPrivacy = async (key, value) => {
    try {
      await updateProfile(user.id, { privacy: { ...privacy, [key]: value } })
      await refreshProfile()
    } catch (e) { notify(t('error')) }
  }

  const pickPhoto = async (e) => {
    const f = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!f) return
    try {
      const up = await uploadMedia(f)
      setAvatarUrl(up.url)
    } catch (e2) { notify(e2.code === 'TOO_LARGE' ? t('tooLarge') : t('error')) }
  }

  const pickCover = async (e) => {
    const f = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!f) return
    try {
      const up = await uploadMedia(f)
      setCoverUrl(up.url)
    } catch (e2) { notify(e2.code === 'TOO_LARGE' ? t('tooLarge') : t('error')) }
  }

  /* ── notifications ── */
  const notifyPrefs = notifyPrefOf(profile)

  const doEnablePush = async () => {
    setPushBusy(true)
    try {
      const res = await enablePush()
      setDiag(pushState())
      if (res.ok) notify(t('pushOn'))
      else if (res.permission === 'denied') notify(t('pushDenied'))
      else notify(t('pushOff'))
    } catch (e) {
      notify(t('error'))
    } finally {
      setPushBusy(false)
    }
  }

  const setNotifyType = async (type, value) => {
    try {
      await updateProfile(user.id, { notify: { ...notifyPrefs, types: { ...(notifyPrefs.types || {}), [type]: value } } })
      await refreshProfile()
    } catch (e) { notify(t('error')) }
  }
  const [sysOn, setSysOn] = useState(null)
  useEffect(() => { notificationsAllowed().then(setSysOn) }, [])

  const setNotifyPref = async (key, value) => {
    try {
      await updateProfile(user.id, { notify: { ...notifyPrefs, [key]: value } })
      await refreshProfile()
    } catch (e) {
      notify(t('error'))
    }
  }

  const doTestPush = async () => {
    setPushBusy(true)
    try {
      const r = await sendTestPush(t('pushTestTitle'), t('pushTestBody'))
      notify(r && r.sent > 0 ? t('pushSent', { n: r.sent }) : t('pushNoDevices'))
    } catch (e) {
      notify(t('pushNoDevices'))
    } finally {
      setPushBusy(false)
    }
  }

  const pushHint =
    diag.reason === 'preview'
      ? t('pushPreviewHint')
      : diag.reason === 'ios_needs_install'
        ? t('pushIosInstall')
        : diag.reason === 'denied'
          ? t('pushDenied')
          : diag.reason === 'unsupported'
            ? t('pushUnsupported')
            : diag.reason === 'works_better_installed'
              ? t('pushBetterInstalled')
              : diag.reason === 'needs_permission'
                ? t('pushNeedsPerm')
                : t('notifHow')

  const pushReady = diag.supported && diag.permission === 'granted'

  const unblock = async (row) => {
    await safe(db.delete(C.blocked, row.id), null)
    setBlocked((cur) => cur.filter((b) => b.id !== row.id))
  }

  const section = 'surface border border-line rounded-3xl overflow-hidden divide-y divide-[var(--line)]'
  const whoOptions = [
    { key: 'everyone', label: t('everyone') },
    { key: 'contacts', label: t('contactsOnly') },
    { key: 'nobody', label: t('nobody') },
  ]
  const messageOptions = [
    { key: 'everyone', label: t('everyone') },
    { key: 'requests', label: t('requestsFirst'), hint: t('requestsSub') },
    { key: 'contacts', label: t('contactsOnly') },
    { key: 'nobody', label: t('nobody') },
  ]
  const findLabel =
    privacy.discoverable === false
      ? t('searchNobody')
      : privacy.searchMode === 'handle'
        ? t('searchHandleOnly')
        : t('searchByBoth')

  /* one setting decides both whether I am findable and how search reaches me */
  const setFind = async (mode) => {
    setInfo('')
    try {
      if (mode === 'nobody') await updateProfile(user.id, { privacy: { ...privacy, discoverable: false } })
      else await updateProfile(user.id, { privacy: { ...privacy, discoverable: true, searchMode: mode } })
      await refreshProfile()
    } catch (e) { notify(t('error')) }
  }

  return (
    <div className="h-full flex flex-col app-bg">
      <header className="shrink-0 surface backdrop-blur border-b border-line pt-[var(--sat)]">
        <div className="max-w-2xl mx-auto w-full px-4 h-14 flex items-center justify-center">
          <h1 className="font-display text-xl font-extrabold txt">{t('settings')}</h1>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-2xl mx-auto w-full px-4 py-4 pb-[calc(6rem+var(--sab))] md:pb-8 space-y-4">
          <button
            onClick={() => setEditOpen(true)}
            className="relative w-full flex items-center gap-3 surface border border-line rounded-3xl p-4 tap text-start overflow-hidden"
          >
            <div className="absolute inset-0 opacity-[0.07] brand-grad" aria-hidden="true" />
            <div className="relative">
              <Avatar name={profile?.displayName} url={profile?.avatarUrl} size={62} />
            </div>
            <span className="relative min-w-0 flex-1">
              <span className="block txt font-bold truncate text-[16px]">{profile?.displayName}<Verified id={user?.id} size={16} /></span>
              <span className="block dim text-xs truncate">@{profile?.username}</span>
              <span className="block dim text-[11px] truncate mt-0.5">{profile?.bio || t('bio')}</span>
            </span>
            <Camera size={17} className="dim relative" />
          </button>

          <div>
            <p className="dim text-[11px] font-semibold px-2 pb-1.5">{t('preferences')}</p>
            <div className={section}>
              <Row
                Icon={theme === 'dark' ? Moon : Sun}
                color="#8b5cf6"
                label={t('appearance')}
                sub={theme === 'dark' ? t('themeDark') : t('themeLight')}
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              />
              <Row
                Icon={Globe}
                color="#3b82f6"
                label={t('language')}
                sub={lang === 'ar' ? t('arabic') : t('english')}
                onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              />
              <Row
                Icon={Palette}
                color="#ec4899"
                label={t('wallpaper')}
                sub={t(WALLS.find((w) => w.key === prefs.prefs.wallpaper)?.label || 'wallAurora')}
                onClick={() => setInfo('wallpaper')}
              />
            </div>
          </div>

          <div>
            <p className="dim text-[11px] font-semibold px-2 pb-1.5">{t('notifications')}</p>
            <div className={section}>
              <div className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <Tile Icon={Bell} color="#f43f5e" />
                  <span className="flex-1 min-w-0">
                    <span className="block txt text-[14px]">{pushReady ? t('pushOn') : t('pushOff')}</span>
                    <span className="block dim text-[10.5px] mt-0.5 leading-snug">{t('notifSub')}</span>
                  </span>
                  <span
                    className={
                      'text-[10px] font-bold px-2 py-1 rounded-full shrink-0 ' +
                      (pushReady ? 'bg-emerald-500/15 text-emerald-400' : 'surface-2 dim')
                    }
                  >
                    {pushReady ? 'ON' : 'OFF'}
                  </span>
                </div>
                <p className="dim text-[11px] leading-snug mt-2">{pushHint}</p>
                {diag.permission !== 'granted' && diag.supported && diag.reason !== 'preview' && (
                  <button
                    onClick={doEnablePush}
                    disabled={pushBusy}
                    className="mt-2.5 w-full brand-grad text-white text-[13px] font-bold rounded-2xl py-2.5 tap disabled:opacity-50"
                  >
                    {pushBusy ? t('loading') : t('pushEnable')}
                  </button>
                )}
              </div>
              <SwitchRow
                Icon={Bell}
                color="#f97316"
                label={t('notifyMessages')}
                sub={t('notifyMessagesSub')}
                on={notifyPrefs.enabled}
                onClick={() => setNotifyPref('enabled', !notifyPrefs.enabled)}
              />
              <SwitchRow
                Icon={Eye}
                color="#14b8a6"
                label={t('notifyPreview')}
                sub={t('notifyPreviewSub')}
                on={notifyPrefs.preview}
                onClick={() => setNotifyPref('preview', !notifyPrefs.preview)}
              />
              {[['message', 'ntMessages'], ['request', 'ntRequests'], ['follow', 'ntFollows'], ['invite', 'ntInvites'], ['mention', 'ntMentions'], ['reaction', 'ntReactions'], ['story', 'ntStories'], ['call', 'ntCalls']].map(([k, lbl]) => (
                <SwitchRow key={k} Icon={Bell} color="#64748b" label={t(lbl)} on={(notifyPrefs.types || {})[k] !== false} onClick={() => setNotifyType(k, (notifyPrefs.types || {})[k] === false)} />
              ))}
              <SwitchRow Icon={Bell} color="#f59e0b" label={t('ntSound')} on={notifyPrefs.sound} onClick={() => setNotifyPref('sound', !notifyPrefs.sound)} />
              <SwitchRow Icon={Bell} color="#f59e0b" label={t('ntVibrate')} on={notifyPrefs.vibrate} onClick={() => setNotifyPref('vibrate', !notifyPrefs.vibrate)} />
              {updaterSupported() && <Row Icon={Bell} color="#06b6d4" label={t('ntSystem')} value={sysOn === null ? '' : sysOn ? t('ntAllowed') : t('ntBlocked')} onClick={async () => { await openNotificationSettings(); setTimeout(() => notificationsAllowed().then(setSysOn), 1500) }} />}
              <Row Icon={Send} color="#06b6d4" label={t('testPush')} value={pushBusy ? t('loading') : ''} onClick={doTestPush} />
            </div>
          </div>

          <div>
            <p className="dim text-[11px] font-semibold px-2 pb-1.5">{t('privacySecurity')}</p>
            <div className={section}>
              <Row Icon={UserRound} color="#22c55e" label={t('searchFind')} sub={findLabel} onClick={() => setInfo('search')} />
              <SwitchRow
                Icon={Bell}
                color="#10b981"
                label={t('showLastSeen')}
                on={!!privacy.lastSeen}
                onClick={() => setPrivacy('lastSeen', !privacy.lastSeen)}
              />
              <SwitchRow
                Icon={Bell}
                color="#10b981"
                label={t('showOnline')}
                on={!!privacy.online}
                onClick={() => setPrivacy('online', !privacy.online)}
              />
              <SwitchRow
                Icon={Camera}
                color="#10b981"
                label={t('showPhoto')}
                on={!!privacy.photo}
                onClick={() => setPrivacy('photo', !privacy.photo)}
              />
              <SwitchRow
                Icon={FileText}
                color="#10b981"
                label={t('showBio')}
                on={!!privacy.bio}
                onClick={() => setPrivacy('bio', !privacy.bio)}
              />
              <SwitchRow
                Icon={Check}
                color="#10b981"
                label={t('receipts')}
                sub={t('receiptsSub')}
                on={!!privacy.receipts}
                onClick={() => setPrivacy('receipts', !privacy.receipts)}
              />
              <Row
                Icon={Shield}
                color="#3b82f6"
                label={t('allowInvites')}
                sub={t(privacy.invites === 'contacts' ? 'contactsOnly' : privacy.invites === 'nobody' ? 'nobody' : 'everyone')}
                onClick={() => setInfo('invites')}
              />
              <Row
                Icon={Shield}
                color="#06b6d4"
                label={t('allowMessages')}
                sub={
                  privacy.messages === 'contacts'
                    ? t('contactsOnly')
                    : privacy.messages === 'nobody'
                      ? t('nobody')
                      : privacy.messages === 'requests'
                        ? t('requestsFirst')
                        : t('everyone')
                }
                onClick={() => setInfo('messages')}
              />
              <Row Icon={Ban} color="#ef4444" label={t('blockedUsers')} sub={String(blocked.length)} onClick={() => setInfo('blocked')} />
              <Row Icon={Shield} color="#f97316" label={t('messageRequests')} sub={t('requestsSub')} onClick={() => nav('/requests')} />
            </div>
          </div>

          <div>
            <p className="dim text-[11px] font-semibold px-2 pb-1.5">{t('content')}</p>
            <div className={section}>
              <Row Icon={Star} color="#f59e0b" label={t('starred')} sub={String(saved.length)} onClick={() => setInfo('starred')} />
              <Row
                Icon={HardDrive}
                color="#3b82f6"
                label={t('dataStorage')}
                sub={usage ? Math.round((usage.bytes || 0) / 1024) + ' KB' : '—'}
                onClick={() => setInfo('storage')}
              />
            </div>
          </div>

          <div className={section}>
            <Row Icon={Share2} color="#22c55e" label={t('inviteFriends')} onClick={() => shareInvite(lang, profile && profile.username, profile && profile.userId)} />
          </div>

          <div className={section}>
            {updaterSupported() && <Row Icon={Download} color="#06b6d4" label={t('checkUpdates')} value={ver} onClick={runCheck} />}
            <Row Icon={Info} color="#64748b" label={t('about')} onClick={() => setInfo('about')} />
            <Row Icon={FileText} color="#64748b" label={t('terms')} onClick={() => setInfo('terms')} />
            <Row Icon={ShieldCheck} color="#64748b" label={t('privacyPolicy')} onClick={() => setInfo('privacy')} />
            {(isOwner || isStaff) && <Row Icon={ShieldCheck} color="#8b5cf6" label={t('adminPanel')} onClick={() => nav('/admin')} />}
          </div>

          <div className={section}>
            <Row Icon={LogOut} label={t('signOut')} danger onClick={() => auth.signOut()} />
          </div>

          <p className="dim text-[11px] text-center pt-2">{t('brand')} · {t('version')} {ver || '1.1'}</p>
      <Sheet open={!!upChk} onClose={() => !upBusy && setUpChk(null)} title={t('checkUpdates')}>
        {upChk && (<div className="txt text-sm">
          <p className="mb-1">{t('currentVer')}: <span dir="ltr" className="font-bold">{upChk.current || ver}</span></p>
          {upChk.status === 'checking' && <p className="dim">{t('loading')}</p>}
          {upChk.status === 'current' && <p>{t('upToDate')} (<span dir="ltr">{upChk.latest}</span>)</p>}
          {upChk.status === 'error' && <p className="dim">{t('updCheckFail')}: <span dir="ltr">{upChk.error}</span></p>}
          {upChk.status === 'newer' && (<>
            <p className="mb-2">{t('updBody')} <span dir="ltr" className="font-bold">{upChk.latest}</span></p>
            {upBusy && <div className="h-2 rounded-full surface-2 overflow-hidden my-3"><div className="h-full brand-bg" style={{ width: upPct + '%' }} /></div>}
            {upChk.note && <p className="dim my-2">{upChk.note}</p>}
            <button onClick={runInstall} disabled={upBusy} className="w-full brand-bg text-white font-bold rounded-2xl py-3 tap">{t('updNow')}</button>
          </>)}
          {upChk.status !== 'checking' && !upBusy && <button onClick={runCheck} className="w-full mt-3 rounded-2xl border border-line txt py-3 tap">{t('checkAgain')}</button>}
        </div>)}
      </Sheet>
        </div>
      </div>

      <Sheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={t('profile')}
        footer={
          <button onClick={saveProfile} disabled={busy} className="w-full brand-grad text-white font-bold rounded-2xl py-3 tap disabled:opacity-50">
            {busy ? t('loading') : t('save')}
          </button>
        }
      >
        <div className="mb-4">
          <label className="dim text-xs mb-1 block">{t('profileCover')}</label>
          <button onClick={() => coverRef.current && coverRef.current.click()} className="relative w-full h-24 rounded-2xl overflow-hidden surface-2 border border-line tap">
            {coverUrl ? <img src={coverUrl} alt="" className="w-full h-full object-cover" /> : null}
            <span className="absolute bottom-2 end-2 brand-bg rounded-full p-1.5">
              <Camera size={13} className="text-white" />
            </span>
          </button>
          <input ref={coverRef} type="file" accept="image/*" className="hidden" onChange={pickCover} />
        </div>
        <div className="flex justify-center mb-4">
          <button onClick={() => fileRef.current && fileRef.current.click()} className="relative tap">
            <Avatar name={displayName} url={avatarUrl} size={84} />
            <span className="absolute bottom-0 end-0 brand-bg rounded-full p-1.5 border-4" style={{ borderColor: 'var(--surface)' }}>
              <Camera size={13} className="text-white" />
            </span>
          </button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={pickPhoto} />
        </div>

        <label className="dim text-xs mb-1 block">{t('displayName')}</label>
        <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="w-full surface-2 border border-line rounded-2xl px-3 py-3 txt outline-none mb-3" maxLength={48} />

        <label className="dim text-xs mb-1 block">{t('username')}</label>
        <div className="flex items-center surface-2 border border-line rounded-2xl px-3 mb-3">
          <span className="dim">@</span>
          <input value={username} onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_.]/g, '').toLowerCase())} className="flex-1 bg-transparent outline-none txt py-3 px-1.5" maxLength={24} />
        </div>

        <label className="dim text-xs mb-1 block">{t('bio')}</label>
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} maxLength={160} className="w-full surface-2 border border-line rounded-2xl px-3 py-3 txt outline-none" />
      </Sheet>

      <Sheet open={info === 'wallpaper'} onClose={() => setInfo('')} title={t('wallpaper')}>
        <div className="grid grid-cols-2 gap-3">
          {WALLS.map((w) => (
            <button
              key={w.key}
              onClick={() => { prefs.setPref('wallpaper', w.key); setInfo('') }}
              className={'rounded-2xl overflow-hidden border tap ' + (prefs.prefs.wallpaper === w.key ? 'border-[var(--brand)]' : 'border-line')}
            >
              <span className="block h-20" style={{ background: w.css }} />
              <span className="flex items-center justify-center gap-1 py-2 text-xs txt">
                {prefs.prefs.wallpaper === w.key ? <Check size={13} className="brand-txt" /> : null}
                {t(w.label)}
              </span>
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet open={info === 'invites'} onClose={() => setInfo('')} title={t('allowInvites')}>
        <div className="space-y-1">
          {whoOptions.map((o) => (
            <button
              key={o.key}
              onClick={() => { setPrivacy('invites', o.key); setInfo('') }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-2xl surface-2 tap txt"
            >
              {o.label}
              {privacy.invites === o.key ? <Check size={16} className="brand-txt" /> : null}
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet open={info === 'messages'} onClose={() => setInfo('')} title={t('allowMessages')}>
        <div className="space-y-1">
          {messageOptions.map((o) => (
            <button
              key={o.key}
              onClick={() => { setPrivacy('messages', o.key); setInfo('') }}
              className="w-full flex items-start justify-between gap-3 px-4 py-3.5 rounded-2xl surface-2 tap text-start"
            >
              <span className="min-w-0">
                <span className="block txt text-[14px]">{o.label}</span>
                {o.hint ? <span className="block dim text-[11px] mt-0.5 leading-snug">{o.hint}</span> : null}
              </span>
              {privacy.messages === o.key ? <Check size={16} className="brand-txt shrink-0 mt-1" /> : null}
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet open={info === 'search'} onClose={() => setInfo('')} title={t('searchFind')}>
        <div className="space-y-1">
          {[
            { key: 'people', label: t('searchByBoth'), hint: '' },
            { key: 'handle', label: t('searchHandleOnly'), hint: t('handleOnlyHint') },
            { key: 'nobody', label: t('searchNobody'), hint: t('searchNobodyHint') },
          ].map((o) => {
            const current =
              o.key === 'nobody'
                ? privacy.discoverable === false
                : privacy.discoverable !== false && (privacy.searchMode || 'people') === o.key
            return (
              <button
                key={o.key}
                onClick={() => setFind(o.key)}
                className="w-full flex items-start justify-between gap-3 px-4 py-3.5 rounded-2xl surface-2 tap text-start"
              >
                <span className="min-w-0">
                  <span className="block txt text-[14px]">{o.label}</span>
                  {o.hint ? <span className="block dim text-[11px] mt-0.5 leading-snug">{o.hint}</span> : null}
                </span>
                {current ? <Check size={16} className="brand-txt shrink-0 mt-1" /> : null}
              </button>
            )
          })}
        </div>
        <p className="dim text-[11.5px] leading-relaxed mt-3">{t('searchPrivacyNote')}</p>
      </Sheet>

      <Sheet open={info === 'starred'} onClose={() => setInfo('')} title={t('starred')}>
        {!saved.length && (
          <div className="text-center py-8">
            <Bookmark size={24} className="dim mx-auto mb-2" />
            <p className="dim text-sm">{t('noStarred')}</p>
          </div>
        )}
        <div className="space-y-1.5">
          {saved.map((s) => (
            <button
              key={s.id}
              onClick={() => { setInfo(''); if (s.chatId) nav('/chat/' + s.chatId) }}
              className="w-full text-start surface-2 border border-line rounded-2xl p-3 tap"
            >
              <p className="txt text-[13.5px] whitespace-pre-wrap break-words line-clamp-3">{s.text || '—'}</p>
              <p className="dim text-[10.5px] mt-1">{s.senderName || ''} · {new Date(s.at || Date.now()).toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')}</p>
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet open={info === 'storage'} onClose={() => setInfo('')} title={t('dataStorage')}>
        <div className="space-y-2">
          {[
            { label: t('storageUsed'), value: usage ? Math.round((usage.bytes || 0) / 1024) + ' KB' : '—' },
            { label: t('storageSaved'), value: String(saved.length) },
            { label: t('blockedUsers'), value: String(blocked.length) },
          ].map((r) => (
            <div key={r.label} className="flex items-center justify-between surface-2 rounded-2xl px-3 py-3">
              <span className="txt text-sm">{r.label}</span>
              <span className="dim text-sm">{r.value}</span>
            </div>
          ))}
        </div>
        <p className="dim text-[11.5px] leading-relaxed mt-3">{t('storageNote')}</p>
      </Sheet>

      <Sheet open={info === 'blocked'} onClose={() => setInfo('')} title={t('blockedUsers')}>
        {!blocked.length && <p className="dim text-sm text-center py-6">{t('noBlocked')}</p>}
        <div className="space-y-1">
          {blocked.map((b) => (
            <div key={b.id} className="flex items-center gap-3 p-2.5 rounded-2xl surface-2">
              <Avatar name={b.name} size={38} />
              <span className="flex-1 txt text-sm truncate">{b.name || b.userId}</span>
              <button onClick={() => unblock(b)} className="text-xs brand-txt px-3 py-1.5 rounded-full surface tap">{t('unblock')}</button>
            </div>
          ))}
        </div>
      </Sheet>

      <Sheet open={info === 'about'} onClose={() => setInfo('')} title={t('about')}>
        <p className="txt text-sm leading-relaxed">{t('aboutText')}</p>
        <p className="dim text-xs mt-3 leading-relaxed">{t('callsNotice')}</p>
        <p className="dim text-xs mt-2 leading-relaxed">{t('sessionsNote')}</p>
      </Sheet>

      <Sheet open={info === 'terms'} onClose={() => setInfo('')} title={t('terms')}>
        <p className="txt text-sm leading-relaxed">
          {lang === 'ar'
            ? 'باستخدامك وصل فإنك تتعهد بعدم إرسال محتوى مخالف أو مسيء، وعدم انتحال شخصية الآخرين. نحتفظ بالحق في إيقاف أي حساب يخالف ذلك. الرسائل التي ترسلها تُخزَّن على خوادمنا لتتمكن من الوصول إليها من كل أجهزتك.'
            : 'By using WASL you agree not to send unlawful or abusive content and not to impersonate others. We may suspend accounts that violate this. Messages you send are stored on our servers so you can reach them from all your devices.'}
        </p>
      </Sheet>

      <Sheet open={info === 'privacy'} onClose={() => setInfo('')} title={t('privacyPolicy')}>
        <p className="txt text-sm leading-relaxed">
          {lang === 'ar'
            ? 'نجمع ما تحتاجه الخدمة فقط: اسمك واسم المستخدم وصورة ملفك ورسائلك ومرفقاتها. تُخزَّن المحادثات بشكل خاص بين أطرافها؛ ويصل إليها مشرف التطبيق فقط عند وجود بلاغ. لا نبيع بياناتك ولا نستخدم رقم هاتفك. الرسائل ليست مشفّرة من الطرف إلى الطرف — تُحفظ على الخادم لتصل إلى أجهزتك. يمكنك حذف حسابك من إدارة الحساب.'
            : 'We collect only what the service needs: your name, username, profile photo, messages and attachments. Conversations are readable by their participants; an app admin can read a row only when a report is filed. We do not sell your data and never use a phone number. Messages are not end-to-end encrypted — they are stored on our servers so they can reach your devices. You can delete your account from Manage account.'}
        </p>
      </Sheet>

      {toast && (
        <div className="fixed bottom-24 inset-x-0 flex justify-center z-50 pointer-events-none">
          <div className="surface border border-line txt text-xs px-4 py-2 rounded-full shadow-lg fade">{toast}</div>
        </div>
      )}
    </div>
  )
}
