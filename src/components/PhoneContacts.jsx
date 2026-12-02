import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Smartphone, Loader2, MessageCircle, Send, ShieldCheck, Search } from 'lucide-react'
import Avatar from './Avatar'
import Sheet from './Sheet'
import { db } from '../sdk/db'
import { useI18n } from '../hooks/ui'
import { useSession } from '../hooks/session'
import { useLiveShared } from '../sdk/useLive'
import { C, followUser, unfollowUser, dmErrorText, openDm, safe, updateProfile, privacyOf } from '../hooks/wasl'
import { Browser } from '@capacitor/browser'
import { askContactsPermission, hashPhone, phonebookSupported, readPhoneContacts, rememberCountryCode, toInternational } from '../hooks/phonebook'
import { inviteText, shareInvite } from '../hooks/invite'

export default function PhoneContacts() {
  const { t, lang } = useI18n()
  const { user, profile, refreshProfile } = useSession()
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [rows, setRows] = useState(null) // { onApp: [{contact, profile}], others: [contact] }
  const [q, setQ] = useState('')
  const [opening, setOpening] = useState('')
  const [inv, setInv] = useState(null)

  if (!phonebookSupported()) return null

  const run = async () => {
    setBusy(true)
    setErr('')
    try {
      const ok = await askContactsPermission()
      if (!ok) { setErr(t('pcDenied')); return }
      if (phone.trim()) {
        const h = await hashPhone(phone)
        if (!h) { setErr(t('pcBadPhone')); return }
        rememberCountryCode(phone)
        await updateProfile(user.id, { phoneHash: h })
        if (refreshProfile) await safe(refreshProfile(), null)
      }
      const contacts = await readPhoneContacts()
      const all = (await safe(db.selectShared(C.profiles, {}, { limit: 5000 }), [])) || []
      const byHash = new Map()
      for (const p of all) {
        if (!p || !p.phoneHash || p.userId === user.id || p.suspended) continue
        if (privacyOf(p).discoverable === false) continue
        byHash.set(p.phoneHash, p)
      }
      const onApp = []
      const others = []
      for (const c of contacts) {
        const p = byHash.get(c.hash)
        if (p) onApp.push({ contact: c, profile: p })
        else others.push(c)
      }
      onApp.sort((a, b) => a.contact.name.localeCompare(b.contact.name))
      others.sort((a, b) => a.name.localeCompare(b.name))
      setRows({ onApp, others })
      setOpen(false)
    } catch (e) {
      console.warn('[wasl] phone contacts failed', e)
      setErr(t('error'))
    } finally {
      setBusy(false)
    }
  }

  const chat = async (p) => {
    setOpening(p.userId)
    try {
      const c = await openDm({ ...user, displayName: profile?.displayName || user?.displayName }, p)
      nav('/chat/' + c.id)
    } catch (e) {
      if (e && e.code === 'REQUEST_REQUIRED') nav('/u/' + p.userId)
      else setErr(dmErrorText(e && e.code, t))
    } finally {
      setOpening('')
    }
  }

  const { data: myFollowing } = useLiveShared(C.follows, { filters: { followerId: user ? user.id : '' } })
  const followed = new Set((myFollowing || []).map((f) => f.targetId))
  const toggleFollow = async (uid) => { try { if (followed.has(uid)) await unfollowUser(user.id, uid); else await followUser({ ...user, displayName: profile?.displayName || user.displayName }, uid) } catch { setErr(t('error')) } }

  const invite = (c) => setInv(c)
  const sendInvite = async (how) => {
    const c = inv
    if (!c) return
    const num = toInternational(c.phone)
    const text = inviteText(lang, profile && profile.username, profile && profile.userId)
    setInv(null)
    if (how === 'wa') {
      try { await Browser.open({ url: 'https://wa.me/' + num + '?text=' + encodeURIComponent(text) }) } catch { window.open('https://wa.me/' + num + '?text=' + encodeURIComponent(text), '_blank') }
    } else {
      window.location.href = 'sms:+' + num + '?body=' + encodeURIComponent(text)
    }
  }

  const term = q.trim().toLowerCase()
  const match = (c) => !term || c.name.toLowerCase().includes(term) || c.phone.replace(/\D/g, '').includes(term.replace(/\D/g, '') || '\u0000')
  const onApp = useMemo(() => (rows ? rows.onApp.filter((r) => match(r.contact)) : []), [rows, term])
  const others = useMemo(() => (rows ? rows.others.filter(match).slice(0, 150) : []), [rows, term])

  return (
    <div className="mt-5">
      {!rows && (
        <button onClick={() => setOpen(true)} className="w-full flex items-center gap-3 surface-2 border border-line rounded-2xl px-3 py-3 tap text-start">
          <Smartphone size={20} className="brand-txt" />
          <span className="flex-1">
            <span className="block txt font-semibold text-sm">{t('pcTitle')}</span>
            <span className="block dim text-xs">{t('pcSub')}</span>
          </span>
        </button>
      )}

      {rows && (
        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="txt font-bold">{t('pcTitle')}</p>
            <button onClick={() => setOpen(true)} className="text-xs brand-txt tap">{t('pcRefresh')}</button>
          </div>
          <div className="flex items-center gap-2 surface-2 border border-line rounded-2xl px-3 py-2 mb-3">
            <Search size={15} className="dim" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('pcSearch')} className="flex-1 bg-transparent outline-none txt text-sm" />
          </div>
          {err && <p className="text-red-400 text-sm mb-2">{err}</p>}
          <p className="dim text-xs mb-1">{t('pcOnApp')} ({rows.onApp.length})</p>
          {!onApp.length && <p className="dim text-sm py-2">{t('pcNoneOnApp')}</p>}
          <ul className="space-y-1">
            {onApp.map(({ contact, profile: p }) => (
              <li key={p.userId} className="flex items-center gap-3 p-2 rounded-2xl">
                <button onClick={() => chat(p)} className="flex items-center gap-3 flex-1 min-w-0 text-start tap">
                  <Avatar name={contact.name} url={p.privacy && p.privacy.photo === false ? '' : p.avatarUrl} size={42} />
                  <span className="min-w-0">
                    <span className="block txt font-semibold truncate">{contact.name}</span>
                    <span className="block dim text-[11px] truncate">@{p.username}</span>
                  </span>
                </button>
                <button onClick={() => toggleFollow(p.userId)} aria-label="follow" className={'text-xs font-bold rounded-full px-3 py-1.5 tap ' + (followed.has(p.userId) ? 'surface-2 txt border border-line' : 'brand-bg text-white')}>{followed.has(p.userId) ? (lang === 'ar' ? 'تتابعه' : 'Following') : (lang === 'ar' ? 'متابعة' : 'Follow')}</button>
                {opening === p.userId ? <Loader2 size={16} className="animate-spin brand-txt" /> : <button onClick={() => chat(p)} className="p-2 tap"><MessageCircle size={17} className="brand-txt" /></button>}
              </li>
            ))}
          </ul>
          <p className="dim text-xs mt-4 mb-1">{t('pcInvite')}</p>
          <ul className="space-y-1">
            {others.map((c) => (
              <li key={c.id} className="flex items-center gap-3 p-2 rounded-2xl">
                <Avatar name={c.name} url="" size={42} />
                <span className="flex-1 min-w-0">
                  <span className="block txt truncate">{c.name}</span>
                  <span className="block dim text-[11px] truncate" dir="ltr">{c.phone}</span>
                </span>
                <button onClick={() => invite(c)} className="flex items-center gap-1 text-xs font-bold brand-bg text-white rounded-full px-3 py-1.5 tap">
                  <Send size={13} /> {t('pcInviteBtn')}
                </button>
              </li>
            ))}
          </ul>
          <button onClick={() => shareInvite(lang, profile && profile.username, profile && profile.userId)} className="w-full mt-3 text-sm brand-txt tap py-2">{t('inviteFriends')}</button>
        </div>
      )}

      <Sheet open={!!inv} onClose={() => setInv(null)} title={t('pcInviteVia')}>
        {inv && (
          <div className="space-y-2">
            <p className="txt text-sm"><span className="font-semibold">{inv.name}</span> <span className="dim" dir="ltr">+{toInternational(inv.phone)}</span></p>
            <button onClick={() => sendInvite('wa')} className="w-full brand-bg text-white font-bold rounded-2xl py-3 tap">WhatsApp</button>
            <button onClick={() => sendInvite('sms')} className="w-full rounded-2xl border border-line txt py-3 tap">SMS</button>
          </div>
        )}
      </Sheet>

      <Sheet open={open} onClose={() => setOpen(false)} title={t('pcTitle')}>
        <div className="space-y-3">
          <div className="flex gap-3 items-start">
            <ShieldCheck size={20} className="brand-txt shrink-0 mt-0.5" />
            <p className="txt text-sm leading-relaxed">{t('pcWhy')}</p>
          </div>
          <div>
            <p className="dim text-xs mb-1">{t('pcMyPhone')}</p>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              inputMode="tel"
              dir="ltr"
              placeholder="+20 10 1234 5678"
              className="w-full surface border border-line rounded-2xl px-4 py-3 txt outline-none bg-transparent"
            />
          </div>
          {err && <p className="text-red-400 text-sm">{err}</p>}
          <button onClick={run} disabled={busy} className="w-full brand-bg text-white font-bold rounded-2xl py-3 tap flex items-center justify-center gap-2">
            {busy && <Loader2 size={16} className="animate-spin" />} {t('pcAllow')}
          </button>
        </div>
      </Sheet>
    </div>
  )
}
