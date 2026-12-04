import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Plus, Radio, Loader2, Check, MessageCircle, UserPlus, Users } from 'lucide-react'
import Avatar from '../components/Avatar'
import { NewChannelSheet } from '../components/Compose'
import { db } from '../sdk/db'
import { useLive, useLiveShared } from '../sdk/useLive'
import { useI18n, countNoun } from '../hooks/ui'
import { useSession } from '../hooks/session'
import {
  C, avatarFor, dmErrorText, openDm, safe, searchPeople, subscribeChannel, addContact as saveContact,
} from '../hooks/wasl'

export default function Discover() {
  const { t, lang } = useI18n()
  const { user, profile } = useSession()
  const nav = useNavigate()
  const [tab, setTab] = useState('channels')
  const [q, setQ] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [toast, setToast] = useState('')

  const { data: channels, loading } = useLiveShared(C.channels, { order: '-subscribers', limit: 80 })
  const { data: subs } = useLive(C.subs, { limit: 200 })
  const [people, setPeople] = useState([])
  const [peopleLoading, setPeopleLoading] = useState(true)

  /* A search is required: there is no browsable directory of everyone on WASL, and
     each result is checked against its owner's own privacy setting on the server. */
  useEffect(() => {
    let alive = true
    const term = q.trim()
    if (term.replace(/^@/, '').length < 2) {
      setPeople([])
      setPeopleLoading(false)
      return
    }
    setPeopleLoading(true)
    const timer = setTimeout(async () => {
      const rows = await searchPeople(term, user.id, { limit: 30 })
      if (!alive) return
      setPeople(rows)
      setPeopleLoading(false)
    }, 260)
    return () => { alive = false; clearTimeout(timer) }
  }, [q, user.id])

  const subscribedIds = useMemo(() => new Set((subs || []).map((s) => s.channelId)), [subs])

  /* private channels I subscribed to are not in the public list: fetch them by id */
  const [extra, setExtra] = useState([])
  useEffect(() => {
    let alive = true
    const have = new Set((channels || []).map((c) => c.id))
    const need = [...subscribedIds].filter((id) => id && !have.has(id))
    if (!need.length) { setExtra([]); return undefined }
    Promise.all(need.slice(0, 40).map((id) => db.getShared(C.channels, id).catch(() => null))).then((rows) => { if (alive) setExtra(rows.filter(Boolean)) })
    return () => { alive = false }
  }, [channels, subscribedIds])

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase()
    const byId = new Map()
    for (const c of [...(channels || []), ...extra]) byId.set(c.id, c)
    return [...byId.values()]
      .filter((c) => c.isPublic || c.ownerId === user.id || subscribedIds.has(c.id))
      .filter((c) => !term || String(c.title || '').toLowerCase().includes(term) || String(c.handle || '').toLowerCase().includes(term))
      .sort((a, b) => (b.subscribers || 0) - (a.subscribers || 0))
  }, [channels, extra, q, subscribedIds, user.id])

  const mine = visible.filter((c) => c.ownerId === user.id || subscribedIds.has(c.id))
  const publicOnes = visible.filter((c) => c.ownerId !== user.id && !subscribedIds.has(c.id))

  /* the server already applied each person's privacy block — nothing to re-filter */
  const peopleList = useMemo(
    () => (people || []).filter((p) => p.userId && p.userId !== user.id).slice(0, 30),
    [people, user.id],
  )
  const canSearch = q.trim().replace(/^@/, '').length >= 2

  const notify = (m) => { setToast(m); setTimeout(() => setToast(''), 1600) }

  const join = async (c) => {
    setBusyId(c.id)
    try {
      await subscribeChannel(c)
      notify(t('subscribed'))
    } catch (e) {
      notify(t('error'))
    } finally { setBusyId('') }
  }

  const startChat = async (p) => {
    setBusyId(p.userId)
    try {
      const chat = await openDm(
        { id: user.id, displayName: profile?.displayName, avatarUrl: profile?.avatarUrl },
        { userId: p.userId, displayName: p.displayName, avatarUrl: avatarFor(p) },
      )
      nav('/chat/' + chat.id)
    } catch (e) {
      // they want approval first — open their profile, where the request button lives
      if (e && e.code === 'REQUEST_REQUIRED') { nav('/u/' + p.userId); return }
      notify(dmErrorText(e && e.code, t))
    } finally { setBusyId('') }
  }

  const addContact = async (p) => {
    try {
      await saveContact(p.userId, p.displayName)
      notify(t('contactAdded'))
    } catch (e) { notify(t('error')) }
  }

  const Card = ({ c }) => (
    <div className="surface border border-line rounded-3xl p-3 flex items-center gap-3">
      <button onClick={() => nav('/channel/' + c.id)} className="flex items-center gap-3 flex-1 min-w-0 text-start tap">
        <div className="w-12 h-12 rounded-2xl surface-2 border border-line flex items-center justify-center shrink-0">
          <Radio size={20} className="brand-txt" />
        </div>
        <div className="min-w-0">
          <p className="txt font-bold truncate">{c.title}</p>
          <p className="dim text-[11px] truncate">
            @{c.handle || 'channel'} · {countNoun(lang, 'subscribers', c.subscribers || 0)}
          </p>
          {c.description ? <p className="dim text-[11px] truncate">{c.description}</p> : null}
        </div>
      </button>
      {c.ownerId === user.id || subscribedIds.has(c.id) ? (
        <span className="flex items-center gap-1 text-[11px] brand-txt shrink-0">
          <Check size={13} /> {t('subscribed')}
        </span>
      ) : (
        <button
          onClick={() => join(c)}
          disabled={busyId === c.id}
          className="shrink-0 brand-grad text-white text-xs font-bold rounded-full px-3.5 py-2 tap disabled:opacity-50"
        >
          {busyId === c.id ? <Loader2 size={13} className="animate-spin" /> : t('subscribe')}
        </button>
      )}
    </div>
  )

  return (
    <div className="h-full flex flex-col app-bg">
      <header className="shrink-0 surface backdrop-blur border-b border-line pt-[var(--sat)]">
        <div className="max-w-3xl mx-auto w-full px-4 h-14 flex items-center justify-between">
          <span className="w-9" />
          <h1 className="font-display text-xl font-extrabold txt">{t('discover')}</h1>
          <button onClick={() => (tab === 'channels' ? setCreateOpen(true) : nav('/contacts'))} className="p-2 -me-2 rounded-full tap hover:surface-2">
            {tab === 'channels' ? <Plus size={21} className="brand-txt" /> : <Users size={20} className="brand-txt" />}
          </button>
        </div>

        <div className="max-w-3xl mx-auto w-full px-4 pb-2.5">
          <div className="flex gap-2 mb-2.5">
            <button onClick={() => setTab('channels')} className={'chip tap ' + (tab === 'channels' ? 'chip-on' : '')}>
              <Radio size={13} /> {t('channels')}
            </button>
            <button onClick={() => setTab('people')} className={'chip tap ' + (tab === 'people' ? 'chip-on' : '')}>
              <Users size={13} /> {t('people')}
            </button>
          </div>
          <div className="flex items-center gap-2 surface-2 rounded-2xl px-3 py-2.5 border border-line">
            <Search size={17} className="dim" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={tab === 'channels' ? t('discoverChannels') : t('findPeople')}
              className="bg-transparent outline-none flex-1 txt text-sm"
            />
          </div>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-3xl mx-auto w-full px-4 py-4 pb-[calc(6rem+var(--sab))] md:pb-8 space-y-5">
          {tab === 'channels' ? (
            <>
              <div className="rounded-3xl p-5 chat-wall border border-line">
                <p className="font-display text-lg font-extrabold txt">{t('discoverChannels')}</p>
                <p className="dim text-sm mt-1">{t('discoverSub')}</p>
                <button onClick={() => setCreateOpen(true)} className="mt-3 brand-grad text-white text-sm font-bold rounded-2xl px-4 py-2.5 tap flex items-center gap-2">
                  <Plus size={15} /> {t('createChannel')}
                </button>
              </div>

              {mine.length > 0 && (
                <div>
                  <p className="txt font-bold mb-2">{t('subscribed')}</p>
                  <div className="space-y-2">{mine.map((c) => <Card key={c.id} c={c} />)}</div>
                </div>
              )}

              {(loading || publicOnes.length > 0) && (
                <div>
                  <p className="txt font-bold mb-2">{t('publicCh')}</p>
                  {loading && <div className="flex justify-center py-8"><Loader2 size={18} className="animate-spin brand-txt" /></div>}
                  <div className="space-y-2">{publicOnes.map((c) => <Card key={c.id} c={c} />)}</div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="rounded-3xl p-5 chat-wall border border-line">
                <p className="font-display text-lg font-extrabold txt">{t('findTitle')}</p>
                <p className="dim text-sm mt-1">{t('findSub')}</p>
                <button onClick={() => nav('/contacts')} className="mt-3 brand-grad text-white text-sm font-bold rounded-2xl px-4 py-2.5 tap flex items-center gap-2">
                  <Search size={15} /> {t('myQR')}
                </button>
              </div>

              {peopleLoading && <div className="flex justify-center py-8"><Loader2 size={18} className="animate-spin brand-txt" /></div>}
              {!peopleLoading && !peopleList.length && (
                <p className="dim text-sm py-4 text-center leading-relaxed">
                  {canSearch ? t('noResults') : t('typeToSearch')}
                </p>
              )}
              {!canSearch && <p className="dim text-[11px] leading-relaxed text-center px-2">{t('searchPrivacyNote')}</p>}

              <div className="space-y-2">
                {peopleList.map((p) => (
                  <div key={p.userId} className="surface border border-line rounded-3xl p-3 flex items-center gap-3">
                    <button onClick={() => nav('/u/' + p.userId)} className="flex items-center gap-3 flex-1 min-w-0 text-start tap">
                      <Avatar name={p.displayName} url={avatarFor(p)} size={44} />
                      <span className="min-w-0">
                        <span className="block txt font-bold truncate">{p.displayName}</span>
                        <span className="block dim text-[11px] truncate">@{p.username}</span>
                      </span>
                    </button>
                    <button onClick={() => addContact(p)} className="p-2 rounded-full surface-2 tap" aria-label={t('addToContacts')}>
                      <UserPlus size={15} className="brand-txt" />
                    </button>
                    <button
                      onClick={() => startChat(p)}
                      disabled={busyId === p.userId}
                      className="p-2 rounded-full brand-grad tap"
                      aria-label={t('startChatting')}
                    >
                      {busyId === p.userId
                        ? <Loader2 size={15} className="animate-spin text-white" />
                        : <MessageCircle size={15} className="text-white" />}
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <NewChannelSheet open={createOpen} onClose={() => setCreateOpen(false)} />

      {toast && (
        <div className="fixed bottom-24 inset-x-0 flex justify-center z-50 pointer-events-none">
          <div className="surface border border-line txt text-xs px-4 py-2 rounded-full shadow-lg fade">{toast}</div>
        </div>
      )}
    </div>
  )
}
