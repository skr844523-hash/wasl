import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { Search, UserPlus, Trash2, Share2, QrCode, Copy, Loader2, MessageCircle } from 'lucide-react'
import Avatar from '../components/Avatar'
import Sheet from '../components/Sheet'
import { PersonSearch } from '../components/Compose'
import PhoneContacts from '../components/PhoneContacts'
import { db } from '../sdk/db'
import { useLive, useLiveShared } from '../sdk/useLive'
import { useI18n } from '../hooks/ui'
import { useSession } from '../hooks/session'
import { useOnline } from '../hooks/presence'
import { C, addContact as saveContact, dmErrorText, openDm, safe } from '../hooks/wasl'

export default function Contacts() {
  const { t } = useI18n()
  const { user, profile } = useSession()
  const nav = useNavigate()
  const online = useOnline()
  const [addOpen, setAddOpen] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [profiles, setProfiles] = useState({})
  const askedRef = useRef(new Set())
  const [busyId, setBusyId] = useState('')
  const [toast, setToast] = useState('')

  const { data: contacts, loading } = useLive(C.contacts, { order: '-createdAt' })
  const { data: chats } = useLiveShared(C.chats, { order: '-lastMessageAt', limit: 40 })

  const contactIds = useMemo(() => (contacts || []).map((c) => c.userId), [contacts])

  useEffect(() => {
    const missing = (contactIds || []).filter((id) => id && !profiles[id] && !askedRef.current.has(id))
    if (!missing.length) return
    for (const id of missing) askedRef.current.add(id)
    let alive = true
    ;(async () => {
      const rows = await safe(db.selectShared(C.profiles, { userId: { in: missing } }, { limit: 200 }), [])
      if (!alive) return
      const map = {}
      for (const r of rows || []) map[r.userId] = r
      // never re-ask for rows that answered nothing: that would loop forever
      if (!Object.keys(map).length) return
      setProfiles((cur) => ({ ...cur, ...map }))
    })()
    return () => { alive = false }
  }, [contactIds.join(','), profiles])

  /* a presence dot only shows for someone who did not hide their online state */
  const showOnline = (id) =>
    online.has(id) && !(profiles[id] && profiles[id].privacy && profiles[id].privacy.online === false)

  /* a hidden photo or bio stays hidden here as well */
  const showPhoto = (id) => !(profiles[id] && profiles[id].privacy && profiles[id].privacy.photo === false)
  const showBio = (id) => !(profiles[id] && profiles[id].privacy && profiles[id].privacy.bio === false)

  const recent = useMemo(() => {
    const out = []
    const seen = new Set(contactIds)
    for (const c of chats || []) {
      if (c.type !== 'dm') continue
      const other = (c.members || []).find((m) => m !== user.id)
      if (!other || seen.has(other)) continue
      seen.add(other)
      out.push({ userId: other, name: profiles[other]?.displayName || c.title, avatarUrl: profiles[other]?.avatarUrl || c.avatarUrl })
    }
    return out.slice(0, 8)
  }, [chats, contactIds.join(','), profiles, user.id])

  const notify = (m) => { setToast(m); setTimeout(() => setToast(''), 1800) }

  const addContact = async (p) => {
    setAddOpen(false)
    try {
      await saveContact(p.userId, p.displayName)
      notify(t('contactAdded'))
    } catch (e) { notify(t('error')) }
  }

  const removeContact = async (c) => {
    try { await db.delete(C.contacts, c.id) } catch (e) { notify(t('error')) }
  }

  const startChat = async (userId, name, avatarUrl) => {
    setBusyId(userId)
    try {
      const chat = await openDm({ id: user.id, displayName: profile?.displayName, avatarUrl: profile?.avatarUrl }, { userId, displayName: name, avatarUrl })
      nav('/chat/' + chat.id)
    } catch (e) {
      if (e && e.code === 'REQUEST_REQUIRED') { nav('/u/' + userId); return }
      notify(dmErrorText(e && e.code, t))
    } finally { setBusyId('') }
  }

  const appUrl = import.meta.env.VITE_APP_URL || window.location.origin
  const profileUrl = appUrl + '/#/u/' + user.id

  const shareProfile = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'WASL', text: '@' + (profile?.username || ''), url: profileUrl })
      else { await navigator.clipboard.writeText(profileUrl); notify(t('copied')) }
    } catch (e) { /* dismissed */ }
  }

  return (
    <div className="h-full flex flex-col app-bg">
      <header className="shrink-0 surface border-b border-line pt-[var(--sat)]">
        <div className="max-w-3xl mx-auto w-full px-4 h-14 flex items-center justify-between">
          <button onClick={() => setQrOpen(true)} className="p-2 -ms-2 rounded-full tap hover:bg-[var(--surface2)]">
            <QrCode size={20} className="dim" />
          </button>
          <h1 className="font-display text-xl font-extrabold txt">{t('contacts')}</h1>
          <button onClick={() => setAddOpen(true)} className="p-2 -me-2 rounded-full tap hover:bg-[var(--surface2)]">
            <UserPlus size={20} className="brand-txt" />
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-3xl mx-auto w-full px-4 py-4 pb-[calc(5.5rem+var(--sab))] md:pb-8">
          <button onClick={() => setAddOpen(true)} className="w-full flex items-center gap-2 surface-2 border border-line rounded-2xl px-3 py-3 tap">
            <Search size={17} className="dim" />
            <span className="dim text-sm">{t('searchUsers')}</span>
          </button>

          <PhoneContacts />

          <div className="mt-5">
            <p className="txt font-bold mb-2">{t('recent')}</p>
            {recent.length === 0 && <p className="dim text-sm">{t('noResults')}</p>}
            <div className="flex gap-3 overflow-x-auto pb-2">
              {recent.map((r) => (
                <button key={r.userId} onClick={() => startChat(r.userId, r.name, r.avatarUrl)} className="flex flex-col items-center gap-1.5 shrink-0">
                  <Avatar name={r.name} url={showPhoto(r.userId) ? r.avatarUrl : ''} size={54} online={showOnline(r.userId)} />
                  <span className="text-[10px] dim w-16 truncate text-center">{r.name}</span>
                </button>
              ))}
            </div>
          </div>

          <p className="txt font-bold mt-5 mb-2">{t('contacts')}</p>
          {loading && <div className="flex justify-center py-8"><Loader2 size={18} className="animate-spin brand-txt" /></div>}
          {!loading && !(contacts || []).length && <p className="dim text-sm py-6 text-center">{t('noContacts')}</p>}

          <ul className="space-y-1">
            {(contacts || []).map((c) => {
              const p = profiles[c.userId]
              const name = p?.displayName || c.name || 'WASL'
              return (
                <li key={c.id} className="flex items-center gap-3 p-2.5 rounded-2xl hover:bg-[var(--surface2)]">
                  <button onClick={() => startChat(c.userId, name, p?.avatarUrl)} className="flex items-center gap-3 flex-1 min-w-0 text-start tap">
                    <Avatar name={name} url={showPhoto(c.userId) ? p?.avatarUrl : ''} size={46} online={showOnline(c.userId)} />
                    <span className="min-w-0">
                      <span className="block txt font-semibold truncate">{name}</span>
                      <span className="block dim text-[11px] truncate">{p?.username ? '@' + p.username : (showBio(c.userId) ? p?.bio || '' : '')}</span>
                    </span>
                  </button>
                  {busyId === c.userId ? (
                    <Loader2 size={16} className="animate-spin brand-txt" />
                  ) : (
                    <button onClick={() => startChat(c.userId, name, p?.avatarUrl)} className="p-2 rounded-full tap">
                      <MessageCircle size={17} className="brand-txt" />
                    </button>
                  )}
                  <button onClick={() => removeContact(c)} className="p-2 rounded-full tap">
                    <Trash2 size={16} className="dim" />
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </div>

      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title={t('addContact')}>
        <PersonSearch onPick={addContact} excludeIds={contactIds} />
      </Sheet>

      <Sheet open={qrOpen} onClose={() => setQrOpen(false)} title={t('myQR')}>
        <div className="flex flex-col items-center">
          <div className="bg-white p-4 rounded-3xl">
            <QRCodeSVG value={profileUrl} size={190} bgColor="#ffffff" fgColor="#08130f" level="M" />
          </div>
          <p className="font-display font-bold txt mt-3 text-lg">{profile?.displayName}</p>
          <p className="dim text-sm">@{profile?.username}</p>
          <div className="flex gap-2 mt-4 w-full">
            <button onClick={shareProfile} className="flex-1 flex items-center justify-center gap-2 brand-bg text-white font-bold rounded-2xl py-3 tap">
              <Share2 size={16} /> {t('share')}
            </button>
            <button
              onClick={async () => { try { await navigator.clipboard.writeText(profileUrl); notify(t('copied')) } catch (e) { /* ignore */ } }}
              className="flex-1 flex items-center justify-center gap-2 surface-2 border border-line txt font-bold rounded-2xl py-3 tap"
            >
              <Copy size={16} /> {t('copy')}
            </button>
          </div>
        </div>
      </Sheet>

      {toast && (
        <div className="fixed bottom-24 inset-x-0 flex justify-center z-50 pointer-events-none">
          <div className="surface border border-line txt text-xs px-4 py-2 rounded-full shadow-lg fade">{toast}</div>
        </div>
      )}
    </div>
  )
}
