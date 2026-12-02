import Verified from './Verified'
import { useEffect, useRef, useState } from 'react'
import { Search, Check, X, Camera, Share2, ScanLine } from 'lucide-react'
import QrScan, { parseProfileLink } from './QrScan'
import { useLiveShared } from '../sdk/useLive'
import { shareInvite, inviteText, openWhatsApp } from '../hooks/invite'
import { toInternational } from '../hooks/phonebook'
import Avatar from './Avatar'
import Sheet from './Sheet'
import { db } from '../sdk/db'
import { social } from '../sdk/social'
import { C, avatarFor, createGroupChat, createChannel, dmErrorText, openDm, safe, searchPeople, uploadMedia } from '../hooks/wasl'
import { useI18n } from '../hooks/ui'
import { useSession } from '../hooks/session'
import { useNavigate } from 'react-router-dom'

export function PersonSearch({ onPick, excludeIds = [], placeholder }) {
  const { t } = useI18n()
  const { user } = useSession()
  const [q, setQ] = useState('')
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)
  const timer = useRef(null)
  const [scan, setScan] = useState(false)
  const [recent, setRecent] = useState([])
  const [suggest, setSuggest] = useState([])
  const { data: myFollows } = useLiveShared(C.follows, { filters: { followerId: user ? user.id : '_' }, enabled: !!user })

  // idle state: recent people + suggestions (people I follow, and people my follows follow)
  useEffect(() => {
    let alive = true
    ;(async () => {
      let ids = []
      try { ids = JSON.parse(localStorage.getItem('wasl_recent') || '[]') } catch { ids = [] }
      const rec = (await Promise.all(ids.slice(0, 8).map((id) => safe(db.getShared(C.profiles, id), null)))).filter(Boolean)
      if (alive) setRecent(rec.filter((r) => r.userId !== user?.id && !r.suspended))
      const mine = (myFollows || []).map((f) => f.targetId)
      const score = new Map()
      for (const id of mine.slice(0, 8)) {
        const theirs = (await safe(db.selectShared(C.follows, { followerId: id }, { limit: 30 }), [])) || []
        for (const f of theirs) if (f.targetId !== user?.id && !mine.includes(f.targetId)) score.set(f.targetId, (score.get(f.targetId) || 0) + 1)
      }
      const top = [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map((e) => e[0])
      const profs = (await Promise.all(top.map((id) => safe(db.getShared(C.profiles, id), null)))).filter((p) => p && !p.suspended && p.privacy?.discoverable !== false)
      if (alive) setSuggest(profs)
    })()
    return () => { alive = false }
  }, [user?.id, (myFollows || []).length])

  const pick = (r) => {
    try {
      const cur = JSON.parse(localStorage.getItem('wasl_recent') || '[]').filter((x) => x !== r.userId)
      localStorage.setItem('wasl_recent', JSON.stringify([r.userId, ...cur].slice(0, 12)))
    } catch { /* ignore */ }
    onPick(r)
  }

  useEffect(() => {
    clearTimeout(timer.current)
    const term = q.trim()
    const linkId = parseProfileLink(term)
    if (linkId) {
      setBusy(true)
      safe(db.getShared(C.profiles, linkId), null).then((p) => { setRows(p && p.userId !== user?.id ? [p] : []); setBusy(false) })
      return
    }
    if (term.length < 1) { setRows([]); return }
    if (term.replace(/^@/, '').length < 2) { setRows([]); return }
    setBusy(true)
    timer.current = setTimeout(async () => {
      // the same privacy-aware search every other screen uses: someone who hid
      // themselves, or who allows only their exact @username, is never listed here
      const found = await searchPeople(term, user?.id, { limit: 20 })
      setRows((found || []).filter((r) => r.userId && !excludeIds.includes(r.userId)))
      setBusy(false)
    }, 260)
    return () => clearTimeout(timer.current)
  }, [q, excludeIds.join(','), user?.id])

  return (
    <div>
      <div className="flex items-center gap-2 surface-2 rounded-2xl px-3 py-2.5 border border-line">
        <Search size={18} className="dim" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder || t('searchUsers')}
          className="bg-transparent outline-none flex-1 txt text-[15px]"
          autoComplete="off"
        />
      </div>
      <button onClick={() => setScan(true)} className="w-full mt-2 flex items-center justify-center gap-2 rounded-2xl border border-line py-2.5 txt text-sm tap">
        <ScanLine size={16} /> {t('scanQR')}
      </button>
      <QrScan open={scan} onClose={() => setScan(false)} />
      <div className="mt-2">
        {!q.trim() && recent.length > 0 && <p className="dim text-[11px] font-semibold px-1 pt-2 pb-1">{t('recentPeople')}</p>}
        {!q.trim() && recent.filter((r) => !excludeIds.includes(r.userId)).map((r) => (
          <button key={'r' + r.userId} onClick={() => pick(r)} className="w-full flex items-center gap-3 p-2.5 rounded-2xl tap text-start">
            <Avatar name={r.displayName} url={avatarFor(r)} size={38} />
            <span className="min-w-0 flex-1"><span className="block txt font-semibold truncate text-sm">{r.displayName}<Verified id={r.userId} size={13} /></span>{r.username ? <span className="block dim text-xs truncate">@{r.username}</span> : null}</span>
          </button>
        ))}
        {!q.trim() && suggest.length > 0 && <p className="dim text-[11px] font-semibold px-1 pt-3 pb-1">{t('suggestedPeople')}</p>}
        {!q.trim() && suggest.filter((r) => !excludeIds.includes(r.userId)).map((r) => (
          <button key={'s' + r.userId} onClick={() => pick(r)} className="w-full flex items-center gap-3 p-2.5 rounded-2xl tap text-start">
            <Avatar name={r.displayName} url={avatarFor(r)} size={38} />
            <span className="min-w-0 flex-1"><span className="block txt font-semibold truncate text-sm">{r.displayName}<Verified id={r.userId} size={13} /></span>{r.username ? <span className="block dim text-xs truncate">@{r.username}</span> : null}</span>
          </button>
        ))}
        {busy && <p className="dim text-sm py-3 text-center">{t('loading')}</p>}
        {!busy && q.trim().replace(/^@/, '').length >= 2 && !rows.length && (
          <p className="dim text-sm py-3 text-center">{t('noResults')}</p>
        )}
        {!busy && q.trim().length > 0 && q.trim().replace(/^@/, '').length < 2 && (
          <p className="dim text-xs py-3 text-center">{t('typeToSearch')}</p>
        )}
        {rows.map((r) => (
          <button
            key={r.userId}
            onClick={() => pick(r)}
            className="w-full flex items-center gap-3 p-2.5 rounded-2xl tap hover:bg-[var(--surface2)] text-start"
          >
            <Avatar name={r.displayName} url={avatarFor(r)} size={42} />
            <span className="min-w-0 flex-1">
              <span className="block txt font-semibold truncate">{r.displayName}<Verified id={r.userId} size={14} /></span>
              {r.username ? <span className="block dim text-xs truncate">@{r.username}</span> : null}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function NewChatSheet({ open, onClose }) {
  const { t, lang } = useI18n()
  const [note, setNote] = useState('')
  const [waNum, setWaNum] = useState('')
  const { user, profile } = useSession()
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const start = async (person) => {
    setBusy(true)
    setErr('')
    try {
      const chat = await openDm({ ...user, displayName: profile?.displayName || user?.displayName }, person)
      onClose()
      nav('/chat/' + chat.id)
    } catch (e) {
      // they take new messages as requests — their profile holds the request button
      if (e && e.code === 'REQUEST_REQUIRED') {
        onClose()
        nav('/u/' + (person.userId || person.id))
        return
      }
      setErr(dmErrorText(e && e.code, t))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={t('newChat')}>
      <PersonSearch onPick={start} />
      <button
        type="button"
        onClick={async () => { const r = await shareInvite(lang, profile && profile.username, profile && profile.userId); if (r === 'copied') setErr(''); if (r === 'copied') setNote(t('inviteCopied')) }}
        className="w-full mt-4 flex items-center justify-center gap-2 rounded-2xl border border-line py-3 txt"
      >
        <Share2 size={18} /> {t('inviteFriends')}
      </button>
      <div className="mt-3 surface-2 border border-line rounded-2xl p-3">
        <p className="txt text-sm font-semibold mb-2">{t('waInviteTitle')}</p>
        <div className="flex gap-2">
          <input value={waNum} onChange={(e) => setWaNum(e.target.value)} inputMode="tel" dir="ltr" placeholder={t('waNumber')} className="flex-1 min-w-0 bg-transparent border border-line rounded-xl px-3 py-2 txt outline-none text-sm" />
          <button type="button" disabled={waNum.replace(/\D/g, '').length < 7} onClick={() => openWhatsApp(toInternational(waNum), inviteText(lang, profile && profile.username, profile && profile.userId))} className="brand-bg text-white font-bold rounded-xl px-3 text-sm tap disabled:opacity-40">{t('waInviteBtn')}</button>
        </div>
      </div>
      {note && <p className="text-center dim text-sm mt-2">{note}</p>}
      {busy && <p className="text-center dim text-sm mt-3">{t('loading')}</p>}
      {err && <p className="text-center text-red-400 text-sm mt-3">{err}</p>}
    </Sheet>
  )
}

export function NewGroupSheet({ open, onClose }) {
  const { t } = useI18n()
  const { user, profile } = useSession()
  const nav = useNavigate()
  const [name, setName] = useState('')
  const [members, setMembers] = useState([])
  const [photo, setPhoto] = useState('')
  const [desc, setDesc] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const fileRef = useRef(null)

  useEffect(() => {
    if (!open) { setName(''); setMembers([]); setPhoto(''); setDesc(''); setErr('') }
  }, [open])
  const pick = (person) => {
    setMembers((cur) => (cur.find((m) => m.userId === person.userId) ? cur : [...cur, person]))
  }

  const create = async () => {
    if (!name.trim()) { setErr(t('groupName') || 'name'); return }
    if (!members.length) { setErr(t('pickMembers')); return }
    setBusy(true)
    setErr('')
    try {
      const chat = await createGroupChat({ ...user, displayName: profile?.displayName || user?.displayName, avatarUrl: profile?.avatarUrl }, {
        name: name.trim(),
        description: desc.trim(),
        avatarUrl: photo,
        memberIds: members.map((m) => m.userId),
      })
      onClose()
      nav('/chat/' + chat.id)
    } catch (e) {
      setErr(t('error'))
    } finally {
      setBusy(false)
    }
  }

  const onPhoto = async (e) => {
    const f = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!f) return
    try {
      const up = await uploadMedia(f)
      setPhoto(up.url)
    } catch (e2) {
      setErr(e2.code === 'TOO_LARGE' ? t('tooLarge') : t('error'))
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('newGroup')}
      footer={
        <button
          onClick={create}
          disabled={busy}
          className="w-full brand-bg text-white font-bold rounded-2xl py-3 tap disabled:opacity-50"
        >
          {busy ? t('loading') : t('create')}
        </button>
      }
    >
      <div className="flex items-center gap-3 mb-4">
        <button onClick={() => fileRef.current && fileRef.current.click()} className="relative tap">
          <Avatar name={name || 'WASL'} url={photo} size={60} />
          <span className="absolute -bottom-1 -end-1 brand-bg rounded-full p-1.5 border-2" style={{ borderColor: 'var(--surface)' }}>
            <Camera size={12} className="text-white" />
          </span>
        </button>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPhoto} />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('groupName') || t('newGroup')}
          className="flex-1 surface-2 border border-line rounded-2xl px-3 py-3 txt outline-none"
        />
      </div>

      {members.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          {members.map((m) => (
            <span key={m.userId} className="flex items-center gap-1.5 surface-2 border border-line rounded-full ps-1 pe-2 py-1">
              <Avatar name={m.displayName} url={m.avatarUrl} size={22} />
              <span className="txt text-xs">{m.displayName}</span>
              <button onClick={() => setMembers((c) => c.filter((x) => x.userId !== m.userId))}>
                <X size={13} className="dim" />
              </button>
            </span>
          ))}
        </div>
      )}

      <textarea
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        rows={2}
        maxLength={160}
        placeholder={t('groupDesc')}
        className="w-full surface-2 border border-line rounded-2xl px-3 py-2.5 txt text-sm outline-none mb-3"
      />

      <p className="dim text-xs mb-1">{t('addMembers')}</p>
      <PersonSearch onPick={pick} excludeIds={members.map((m) => m.userId)} />
      {err && <p className="text-red-400 text-sm mt-3">{err}</p>}
    </Sheet>
  )
}

export function NewChannelSheet({ open, onClose }) {
  const { t } = useI18n()
  const { user } = useSession()
  const nav = useNavigate()
  const [name, setName] = useState('')
  const [handle, setHandle] = useState('')
  const [desc, setDesc] = useState('')
  const [isPublic, setIsPublic] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!open) { setName(''); setHandle(''); setDesc(''); setIsPublic(true); setErr('') }
  }, [open])

  const create = async () => {
    if (!name.trim()) { setErr(t('channelName')); return }
    setBusy(true)
    setErr('')
    try {
      const ch = await createChannel({ id: user.id }, {
        name: name.trim(),
        handle: handle || name,
        description: desc,
        isPublic,
      })
      onClose()
      nav('/channel/' + ch.id)
    } catch (e) {
      setErr(t('error'))
    } finally {
      setBusy(false)
    }
  }

  const field = 'w-full surface-2 border border-line rounded-2xl px-3 py-3 txt outline-none mb-3'

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('newChannel')}
      footer={
        <button onClick={create} disabled={busy} className="w-full brand-bg text-white font-bold rounded-2xl py-3 tap disabled:opacity-50">
          {busy ? t('loading') : t('create')}
        </button>
      }
    >
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('channelName')} className={field} />
      <div className="flex items-center surface-2 border border-line rounded-2xl px-3 mb-3">
        <span className="dim">@</span>
        <input
          value={handle}
          onChange={(e) => setHandle(e.target.value.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase())}
          placeholder={t('channelHandle')}
          className="flex-1 bg-transparent outline-none txt py-3 px-1"
        />
      </div>
      <textarea
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        placeholder={t('channelDesc')}
        rows={2}
        className={field}
      />
      <button
        onClick={() => setIsPublic((v) => !v)}
        className="flex items-center justify-between w-full surface-2 border border-line rounded-2xl px-3 py-3 tap"
      >
        <span className="txt">{isPublic ? t('publicCh') : t('privateCh')}</span>
        <span
          className={'rounded-full flex items-center px-1 transition-colors ' + (isPublic ? 'brand-bg' : 'bg-[var(--line)]')}
          style={{ width: 46, height: 26, justifyContent: isPublic ? 'flex-end' : 'flex-start' }}
        >
          <span className="bg-white rounded-full" style={{ width: 22, height: 22 }} />
        </span>
      </button>
      {err && <p className="text-red-400 text-sm mt-3">{err}</p>}
    </Sheet>
  )
}

export function PickMembersSheet({ open, onClose, picked, onToggle }) {
  const { t } = useI18n()
  return (
    <Sheet open={open} onClose={onClose} title={t('addMembers')} footer={
      <button onClick={onClose} className="w-full brand-bg text-white font-bold rounded-2xl py-3 tap">{t('done')}</button>
    }>
      <PersonSearch
        onPick={(p) => onToggle(p)}
        excludeIds={[]}
      />
      {picked.length > 0 && (
        <p className="dim text-xs mt-3 flex items-center gap-1">
          <Check size={13} /> {picked.map((p) => p.displayName).join(' · ')}
        </p>
      )}
    </Sheet>
  )
}
