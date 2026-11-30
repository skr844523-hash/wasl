import Verified from '../components/Verified'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Search, Plus, Users, Radio, MessageCircle, Archive, Pin, BellOff, X, Loader2, CheckCheck, Bell,
} from 'lucide-react'
import Avatar from '../components/Avatar'
import Sheet from '../components/Sheet'
import { NewChatSheet, NewGroupSheet, NewChannelSheet } from '../components/Compose'
import { useLive, useLiveShared } from '../sdk/useLive'
import { db, recoverChatIndex } from '../sdk/db'
import { useI18n } from '../hooks/ui'
import { useSession, usePrefs } from '../hooks/session'
import { useOnline } from '../hooks/presence'
import { useInbox } from './Notifications'
import { C, avatarFor, preview, markRead, safe, searchPeople, timeLabel } from '../hooks/wasl'
import { enablePush, pushState, setChatMuted, syncBadge } from '../hooks/notify'

/* The search term stays visible inside a result: matched letters are tinted,
   so it is obvious WHY a row came back. */
function Highlight({ text, term }) {
  const src = String(text || '')
  const q = String(term || '').trim()
  if (!q) return <>{src}</>
  const at = src.toLowerCase().indexOf(q.toLowerCase())
  if (at < 0) return <>{src}</>
  return (
    <>
      {src.slice(0, at)}
      <span className="mark-hit">{src.slice(at, at + q.length)}</span>
      {src.slice(at + q.length)}
    </>
  )
}

const FILTERS = [
  { key: 'all', label: 'filterAll' },
  { key: 'unread', label: 'filterUnread' },
  { key: 'groups', label: 'filterGroups' },
  { key: 'channels', label: 'filterChannels' },
]

export default function Chats() {
  const { t, lang } = useI18n()
  const { user, profile, refreshProfile, suspended } = useSession()
  const prefs = usePrefs()
  const nav = useNavigate()
  const online = useOnline()
  const { unread: inboxUnread } = useInbox()

  const [q, setQ] = useState('')
  const [showSearch, setShowSearch] = useState(false)
  const [filter, setFilter] = useState('all')
  const [archivedView, setArchivedView] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)
  const [groupOpen, setGroupOpen] = useState(false)
  const [channelOpen, setChannelOpen] = useState(false)
  const [newChatOpen, setNewChatOpen] = useState(false)
  const [rowMenu, setRowMenu] = useState(null)
  const [counts, setCounts] = useState({})
  const [profiles, setProfiles] = useState({})
  const [people, setPeople] = useState([])
  const [channelHits, setChannelHits] = useState([])
  const [msgHits, setMsgHits] = useState([])
  const [searching, setSearching] = useState(false)
  const pressTimer = useRef(null)
  const searchTimer = useRef(null)
  const askedRef = useRef(new Set())
  const [diag, setDiag] = useState(() => pushState())
  const [bannerOff, setBannerOff] = useState(() => {
    try {
      return localStorage.getItem('wasl_push_banner') === 'off'
    } catch (e) {
      return false
    }
  })

  /* muting a conversation also silences its notifications on the other side */
  const doMute = async (chatId, muted) => {
    prefs.toggle('muted', chatId)
    try {
      await setChatMuted(user, profile, chatId, muted)
      await refreshProfile()
    } catch (e) {
      /* the icon keeps the person's own choice either way */
    }
  }

  const hideBanner = () => {
    setBannerOff(true)
    try { localStorage.setItem('wasl_push_banner', 'off') } catch (e) { /* ignore */ }
  }

  const doEnablePush = async () => {
    try {
      const res = await enablePush()
      setDiag(pushState())
      if (res.ok || res.permission === 'denied') hideBanner()
    } catch (e) {
      /* the settings screen reports the state */
    }
  }

  const { data: chats, loading } = useLiveShared(C.chats, { order: '-lastMessageAt', limit: 120 })
  const [diagIdx, setDiagIdx] = useState(null)
  const recoveredRef = useRef(false)
  useEffect(() => {
    if (loading || (chats || []).length || recoveredRef.current) return
    recoveredRef.current = true
    ;(async () => {
      const rows = await safe(db.selectShared(C.profiles, {}, { limit: 200 }), [])
      const r = await recoverChatIndex((rows || []).map((x) => x.userId).filter(Boolean))
      setDiagIdx(r)
      if (r.found > 0) {
        try { if (!sessionStorage.getItem('wasl_recovered')) { sessionStorage.setItem('wasl_recovered', '1'); location.reload() } } catch (e) { /* ignore */ }
      }
    })()
  }, [loading, (chats || []).length])
  const { data: reads } = useLiveShared(C.reads, { filters: { userId: user.id } })
  const { data: stories } = useLiveShared(C.stories, { order: '-createdAt', limit: 40 })
  const { data: storyViewRows } = useLiveShared(C.storyViews, { limit: 600 })
  const { data: channels } = useLiveShared(C.channels, { order: '-subscribers', limit: 80 })
  const { data: subs } = useLive(C.subs, { limit: 200 })
  const { data: requestRows } = useLiveShared(C.requests, { limit: 40 })

  /* only rows addressed to me are readable, so this is exactly my pending requests */
  const pendingRequests = useMemo(
    () => (requestRows || []).filter((r) => r.toId === user.id && (r.status || 'pending') === 'pending'),
    [requestRows, user.id],
  )

  const myChannelIds = useMemo(() => new Set((subs || []).map((s) => s.channelId)), [subs])
  const myChannels = useMemo(
    () => (channels || []).filter((c) => c.ownerId === user.id || myChannelIds.has(c.id)),
    [channels, myChannelIds, user.id],
  )
  const channelsView = filter === 'channels' && !archivedView

  const readMap = useMemo(() => {
    const m = {}
    for (const r of reads || []) m[r.chatId] = r.lastReadAt || ''
    return m
  }, [reads])

  /* keep the other person's profile fresh for each DM */
  useEffect(() => {
    const ids = []
    for (const c of chats || []) {
      if (c.type === 'dm') {
        const other = (c.members || []).find((m) => m !== user.id)
        if (other) ids.push(other)
      }
    }
    const missing = [...new Set(ids)].filter((id) => !profiles[id] && !askedRef.current.has(id))
    if (!missing.length) return
    for (const id of missing) askedRef.current.add(id)
    let alive = true
    ;(async () => {
      const rows = await safe(db.selectShared(C.profiles, { userId: { in: missing } }, { limit: 100 }), [])
      if (!alive) return
      const map = {}
      for (const r of rows || []) map[r.userId] = r
      // a profile this device may not read must not turn into a fetch loop
      if (!Object.keys(map).length) return
      setProfiles((cur) => ({ ...cur, ...map }))
    })()
    return () => { alive = false }
  }, [chats, user.id, profiles])

  const describe = (c) => {
    if (c.type === 'dm') {
      const other = (c.members || []).find((m) => m !== user.id)
      const p = other ? profiles[other] : null
      const showOnline = other ? online.has(other) && !(p && p.privacy && p.privacy.online === false) : false
      // their photo privacy is respected in the list too, not only on the profile page
      const showPhoto = !(p && p.privacy && p.privacy.photo === false)
      return {
        name: p?.displayName || c.title || 'WASL',
        avatar: showPhoto ? p?.avatarUrl || c.avatarUrl : '',
        otherId: other,
        isOnline: showOnline,
      }
    }
    return { name: c.title || 'WASL', avatar: c.avatarUrl, otherId: null, isOnline: false }
  }

  const { active, archived, unreadIds } = useMemo(() => {
    const term = q.trim().toLowerCase()
    const act = []
    const arc = []
    const unread = []
    for (const c of chats || []) {
      const info = describe(c)
      if (term && !(String(info.name).toLowerCase().includes(term) || String(c.lastMessageText || '').toLowerCase().includes(term))) continue
      if (prefs.prefs.archived[c.id]) { arc.push(c); continue }
      act.push(c)
      const last = c.lastMessageAt || c.createdAt
      if (c.lastSenderId && c.lastSenderId !== user.id && last && last > (readMap[c.id] || '')) unread.push(c)
    }
    const p = prefs.prefs.pinned
    act.sort((a, b) => {
      const pa = p[a.id] ? 1 : 0
      const pb = p[b.id] ? 1 : 0
      if (pa !== pb) return pb - pa
      return String(b.lastMessageAt || b.createdAt || '').localeCompare(String(a.lastMessageAt || a.createdAt || ''))
    })
    return { active: act, archived: arc, unreadIds: new Set(unread.map((c) => c.id)) }
  }, [chats, q, prefs.prefs, readMap, profiles, user.id, online])

  const listed = useMemo(() => {
    const base = archivedView ? archived : active
    if (archivedView) return base
    if (filter === 'unread') return base.filter((c) => unreadIds.has(c.id))
    if (filter === 'groups') return base.filter((c) => c.type === 'group')
    if (filter === 'channels') return base.filter((c) => c.type === 'channel')
    return base
  }, [archivedView, archived, active, filter, unreadIds])

  /* exact unread numbers, only for conversations that actually have unread mail */
  // the key carries each conversation's read mark, so marking a chat read recounts it
  const unreadKey = useMemo(
    () => [...unreadIds].sort().map((id) => id + '|' + (readMap[id] || '')).join(','),
    [unreadIds, readMap],
  )
  useEffect(() => {
    let alive = true
    const ids = unreadKey ? unreadKey.split(',').map((s) => s.split('|')[0]) : []
    if (!ids.length) { setCounts({}); return }
    ;(async () => {
      const next = {}
      for (const chatId of ids.slice(0, 12)) {
        const n = await safe(
          db.countShared(C.messages, {
            chatId,
            createdAt: { gt: readMap[chatId] || '1970-01-01T00:00:00Z' },
            senderId: { ne: user.id },
          }),
          0,
        )
        next[chatId] = n || 0
      }
      if (alive) setCounts(next)
    })()
    return () => { alive = false }
  }, [unreadKey, user.id])

  /* the installed app's icon carries the unread total, so a glance at the home
     screen is enough — a quiet no-op where the platform has no badge */
  useEffect(() => {
    const total = Object.keys(counts).reduce((sum, k) => sum + (counts[k] || 0), 0)
    syncBadge(total)
  }, [counts])

  /* search beyond my own chats: people + public channels + real message history.
     The message search runs on the server across every conversation this person may
     read, so an old message is found without loading any chat into the device. */
  const chatsRef = useRef([])
  chatsRef.current = chats || []
  // Message history search: each conversation is read on its own (the rules only allow a chat's
  // messages to be listed per chat), newest chats first, then matched on the device.
  const searchMyMessages = async (term) => {
    const needle = term.toLowerCase()
    const out = []
    for (const c of chatsRef.current.slice(0, 20)) {
      const rows = await safe(db.selectShared(C.messages, { chatId: c.id }, { order: '-createdAt', limit: 300 }), [])
      for (const m of rows || []) if (m && typeof m.text === 'string' && m.text.toLowerCase().includes(needle)) out.push(m)
      if (out.length >= 30) break
    }
    return out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 20)
  }

  useEffect(() => {
    clearTimeout(searchTimer.current)
    const term = q.trim()
    if (term.length < 2) { setPeople([]); setChannelHits([]); setMsgHits([]); setSearching(false); return }
    setSearching(true)
    searchTimer.current = setTimeout(async () => {
      const [found, chans, msgs] = await Promise.all([
        searchPeople(term, user.id, { limit: 6 }),
        safe(db.searchShared(C.channels, term, { fields: ['title', 'handle'], limit: 8 }), []),
        searchMyMessages(term),
      ])
      setPeople(found || [])
      setChannelHits((chans || []).filter((c) => c.isPublic || c.ownerId === user.id).slice(0, 4))
      setMsgHits((msgs || []).filter((m) => m.chatId && !m.deletedAt).slice(0, 12))
      setSearching(false)
    }, 280)
    return () => clearTimeout(searchTimer.current)
  }, [q, user.id])

  const liveStories = useMemo(() => {
    const now = Date.now()
    const muted = prefs.prefs.storyMuted || {}
    const seen = new Set()
    const out = []
    for (const s of stories || []) {
      if (s.userId === user.id) continue
      // a muted person's stories stay out of this row, exactly as on the stories screen
      if (muted[s.userId]) continue
      if (s.expiresAt && new Date(s.expiresAt).getTime() < now) continue
      if (seen.has(s.userId)) continue
      seen.add(s.userId)
      out.push(s)
    }
    const mySeen = new Set((storyViewRows || []).filter((v) => v.userId === user.id).map((v) => v.storyId))
    const unseenBy = {}
    for (const s of stories || []) {
      if (s.expiresAt && new Date(s.expiresAt).getTime() < now) continue
      if (!mySeen.has(s.id)) unseenBy[s.userId] = true
    }
    const marked = out.map((s) => ({ ...s, _unseen: !!unseenBy[s.userId] }))
    return [...marked.filter((s) => s._unseen), ...marked.filter((s) => !s._unseen)].slice(0, 12)
  }, [stories, storyViewRows, user.id, prefs.prefs.storyMuted])

  /* A long press opens the row menu — and the click that may follow the release must
     NOT also open the conversation (which would throw the menu away instantly). */
  const suppressUntil = useRef(0)
  const startPress = (c) => {
    clearTimeout(pressTimer.current)
    pressTimer.current = setTimeout(() => {
      suppressUntil.current = Date.now() + 900
      setRowMenu(c)
    }, 420)
  }
  const endPress = () => clearTimeout(pressTimer.current)
  const openChat = (c) => {
    if (Date.now() < suppressUntil.current) return
    setRowMenu(null)
    nav('/chat/' + c.id)
  }

  const searchingNow = showSearch && q.trim().length > 0
  /* nothing anywhere matched: the list itself says so instead of pretending there are
     no conversations at all */
  const noSearchHits =
    searchingNow && !people.length && !channelHits.length && !msgHits.length && !searching

  return (
    <div className="h-full flex flex-col app-bg">
      <header className="shrink-0 surface backdrop-blur border-b border-line pt-[var(--sat)]">
        <div className="max-w-3xl mx-auto w-full px-4">
          <div className="flex items-center justify-between h-14 gap-2">
            <button
              onClick={() => setArchivedView((v) => !v)}
              className={'p-2 -ms-2 rounded-full tap ' + (archivedView ? 'brand-soft brand-txt' : 'hover:surface-2')}
              aria-label={t('archived')}
            >
              <Archive size={19} className={archivedView ? 'brand-txt' : 'dim'} />
            </button>

            <div className="flex-1 min-w-0">
              {archivedView ? (
                <h1 className="font-display text-lg font-extrabold txt text-center">{t('archived')}</h1>
              ) : (
                <button onClick={() => setShowSearch(true)} className="mx-auto flex items-center gap-2 px-3 py-1.5 rounded-full surface-2 border border-line tap w-full max-w-[230px]">
                  <Search size={15} className="dim" />
                  <span className="dim text-[13px] truncate">{t('searchAll')}</span>
                </button>
              )}
            </div>

            <button onClick={() => nav('/notifications')} className="relative p-2 rounded-full tap hover:surface-2" aria-label={t('notifCenter')}>
              <Bell size={19} className="dim" />
              {inboxUnread > 0 && <span className="absolute top-0.5 end-0 min-w-[16px] h-4 px-1 rounded-full brand-bg text-white text-[10px] font-bold flex items-center justify-center">{inboxUnread > 9 ? '9+' : inboxUnread}</span>}
            </button>
            <button
              onClick={() => setComposeOpen(true)}
              className="p-2 -me-2 rounded-full tap hover:surface-2"
              aria-label={t('newChat')}
            >
              <Plus size={21} className="brand-txt" />
            </button>
          </div>

          {showSearch && (
            <div className="pb-3 fade">
              <div className="flex items-center gap-2 surface-2 rounded-2xl px-3 py-2 border border-line">
                <Search size={16} className="dim" />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t('searchHint')}
                  className="bg-transparent outline-none flex-1 txt text-sm"
                />
                <button
                  onClick={() => { setShowSearch(false); setQ('') }}
                  className="p-1 rounded-full tap"
                  aria-label={t('close')}
                >
                  <X size={16} className="dim" />
                </button>
              </div>
            </div>
          )}

          {!archivedView && (
            <div className="flex gap-2 overflow-x-auto no-bar pb-2.5">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={'chip tap ' + (filter === f.key ? 'chip-on' : '')}
                >
                  {t(f.label)}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-3xl mx-auto w-full">
          {suspended && (
            <div className="px-4 pt-3">
              <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3">
                <p className="text-[13px] font-bold text-amber-400">{t('accountSuspended')}</p>
                <p className="dim text-[11px] leading-snug mt-0.5">{t('accountSuspendedSub')}</p>
              </div>
            </div>
          )}
          {pendingRequests.length > 0 && (
            <div className="px-4 pt-3">
              <button
                onClick={() => nav('/requests')}
                className="w-full flex items-center gap-3 surface border border-line rounded-2xl p-3 tap text-start"
              >
                <span className="w-9 h-9 rounded-xl brand-grad flex items-center justify-center shrink-0">
                  <Users size={17} className="text-white" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block txt text-[13px] font-semibold">{t('messageRequests')}</span>
                  <span className="block dim text-[11px] truncate">{t('requestsSub')}</span>
                </span>
                <span className="brand-grad text-white text-[11px] font-bold rounded-full min-w-[20px] h-5 px-1.5 flex items-center justify-center shrink-0">
                  {pendingRequests.length}
                </span>
              </button>
            </div>
          )}

          {diag.supported && diag.permission !== 'granted' && diag.reason !== 'preview' && !bannerOff && (
            <div className="px-4 pt-3">
              <div className="relative overflow-hidden surface border border-line rounded-2xl p-3 flex items-center gap-3">
                <div className="absolute inset-0 opacity-[0.08] brand-grad" aria-hidden="true" />
                <Bell size={18} className="brand-txt relative shrink-0" />
                <div className="relative flex-1 min-w-0">
                  <p className="txt text-[13px] font-semibold">{t('notifications')}</p>
                  <p className="dim text-[11px] leading-snug">{t('notifSub')}</p>
                </div>
                <button
                  onClick={doEnablePush}
                  className="relative brand-bg text-white text-[11.5px] font-bold rounded-full px-3 py-1.5 tap shrink-0"
                >
                  {t('pushEnable')}
                </button>
                <button onClick={hideBanner} className="relative p-1 rounded-full tap shrink-0" aria-label={t('close')}>
                  <X size={14} className="dim" />
                </button>
              </div>
            </div>
          )}

          {!archivedView && filter === 'all' && !q && (
            <div className="px-4 pt-4">
              <div className="flex items-center gap-3 overflow-x-auto no-bar pb-1">
                <button onClick={() => nav('/stories')} className="flex flex-col items-center gap-1.5 shrink-0 tap">
                  <span className="relative">
                    <Avatar name={profile?.displayName} url={profile?.avatarUrl} size={56} />
                    <span className="absolute -bottom-0.5 -end-0.5 brand-bg rounded-full p-1 border-2" style={{ borderColor: 'var(--bg)' }}>
                      <Plus size={11} className="text-white" />
                    </span>
                  </span>
                  <span className="text-[10px] dim w-16 truncate text-center">{t('myStatus')}</span>
                </button>
                {liveStories.map((s) => (
                  <button key={s.userId} onClick={() => nav('/stories?u=' + s.userId)} className="flex flex-col items-center gap-1.5 shrink-0 tap">
                    <Avatar name={s.userName} url={s.userAvatar} size={56} ring={s._unseen ? true : 'seen'} />
                    <span className="text-[10px] dim w-16 truncate text-center">{s.userName}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="px-3 pt-3 pb-[calc(6.5rem+var(--sab))] md:pb-8">
            {searchingNow && (people.length > 0 || channelHits.length > 0 || msgHits.length > 0) && (
              <div className="mb-3 fade">
                {msgHits.length > 0 && (
                  <>
                    <p className="dim text-[11px] px-2 pb-1">{t('searchMessages')}</p>
                    <ul className="mb-2">
                      {msgHits.map((m) => (
                        <li key={m.id}>
                          <button
                            onClick={() => { setShowSearch(false); setQ(''); nav('/chat/' + m.chatId) }}
                            className="w-full flex items-start gap-3 p-2.5 rounded-2xl tap hover:surface-2 text-start"
                          >
                            <Avatar name={m.senderName} url={m.senderAvatar} size={36} />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className="block txt text-sm font-semibold truncate">{m.chatTitle || t('chats')}</span>
                                <span className="ms-auto text-[10.5px] dim shrink-0">{timeLabel(m.createdAt, lang)}</span>
                              </span>
                              <span className="block dim text-[12px] truncate">
                                {m.senderName ? m.senderName + ': ' : ''}{m.text}
                              </span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {people.length > 0 && (
                  <>
                    <p className="dim text-[11px] px-2 pb-1">{t('people')}</p>
                    <ul className="mb-2">
                      {people.map((p) => (
                        <li key={p.userId}>
                          <button onClick={() => nav('/u/' + p.userId)} className="w-full flex items-center gap-3 p-2.5 rounded-2xl tap hover:surface-2 text-start">
                            <Avatar name={p.displayName} url={avatarFor(p)} size={40} />
                            <span className="min-w-0 flex-1">
                              <span className="block txt text-sm font-semibold truncate">{p.displayName}</span>
                              <span className="block dim text-[11px] truncate">@{p.username}</span>
                            </span>
                            <MessageCircle size={16} className="brand-txt" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {channelHits.length > 0 && (
                  <>
                    <p className="dim text-[11px] px-2 pb-1">{t('channels')}</p>
                    <ul className="mb-2">
                      {channelHits.map((c) => (
                        <li key={c.id}>
                          <button onClick={() => nav('/channel/' + c.id)} className="w-full flex items-center gap-3 p-2.5 rounded-2xl tap hover:surface-2 text-start">
                            <span className="w-10 h-10 rounded-xl surface-2 border border-line flex items-center justify-center shrink-0">
                              <Radio size={17} className="brand-txt" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block txt text-sm font-semibold truncate">{c.title}</span>
                              <span className="block dim text-[11px] truncate">@{c.handle}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}

            {searching && (
              <div className="flex items-center justify-center gap-2 py-4 dim text-xs">
                <Loader2 size={13} className="animate-spin" /> {t('loading')}
              </div>
            )}

            {loading && (
              <ul className="space-y-1" aria-hidden="true">
                {[0, 1, 2, 3, 4].map((i) => (
                  <li key={i} className="flex items-center gap-3 p-2.5" style={{ opacity: 1 - i * 0.15 }}>
                    <span className="w-[52px] h-[52px] rounded-full skel shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block h-3.5 rounded-full skel mb-2" style={{ width: 40 + ((i * 13) % 30) + '%' }} />
                      <span className="block h-3 rounded-full skel" style={{ width: 60 + ((i * 7) % 25) + '%' }} />
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {!loading && filter !== 'channels' && !listed.length && (
              <div className="text-center py-16">
                <div className="w-16 h-16 rounded-3xl surface-2 mx-auto flex items-center justify-center mb-3">
                  <MessageCircle size={26} className="dim" />
                </div>
                <p className="txt font-semibold">
                  {noSearchHits
                    ? t('searchNothing')
                    : archivedView
                      ? t('archived')
                      : filter === 'unread'
                        ? t('noUnread')
                        : t('noChats')}
                </p>
                {noSearchHits && <p className="dim text-sm mt-1">{t('searchPrivacyNote')}</p>}
                {!searchingNow && !archivedView && filter === 'all' && <p className="dim text-sm mt-1">{t('noChatsSub')}</p>}
                {diagIdx && !searchingNow && filter === 'all' && <p className="dim text-[10px] mt-3 opacity-60" dir="ltr">{'ref ' + String(user.id).slice(-5) + ' idx ' + diagIdx.idx + (diagIdx.found ? ' recovered ' + diagIdx.found : '') + (diagIdx.error ? ' ' + diagIdx.error : '')}</p>}
                {!searchingNow && !archivedView && filter === 'all' && (
                  <button onClick={() => setComposeOpen(true)} className="mt-5 brand-grad text-white text-sm font-bold rounded-2xl px-5 py-2.5 tap">
                    {t('newChat')}
                  </button>
                )}
              </div>
            )}

            {channelsView && (
              <div className="space-y-1">
                {!myChannels.length && (
                  <div className="text-center py-12">
                    <div className="w-16 h-16 rounded-3xl surface-2 mx-auto flex items-center justify-center mb-3">
                      <Radio size={26} className="dim" />
                    </div>
                    <p className="txt font-semibold">{t('noChannels')}</p>
                    <p className="dim text-sm mt-1">{t('discoverSub')}</p>
                    <button onClick={() => nav('/discover')} className="mt-4 brand-grad text-white text-sm font-bold rounded-2xl px-5 py-2.5 tap">
                      {t('discover')}
                    </button>
                  </div>
                )}
                {myChannels.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => nav('/channel/' + c.id)}
                    className="w-full flex items-center gap-3 p-2.5 rounded-2xl tap hover:surface-2 text-start"
                  >
                    <span className="w-[52px] h-[52px] rounded-2xl surface-2 border border-line flex items-center justify-center shrink-0">
                      <Radio size={20} className="brand-txt" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[15px] txt font-semibold">{c.title}</span>
                        <span className="ms-auto text-[11px] dim shrink-0">
                          {c.subscribers || 0} {t('subscribers')}
                        </span>
                      </span>
                      <span className="block text-[13px] dim truncate">
                        {c.description || '@' + (c.handle || 'channel')}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}

            <ul className={'space-y-0.5 ' + (channelsView ? 'hidden' : '')}>
              {listed.map((c) => {
                const info = describe(c)
                const unread = counts[c.id] || (unreadIds.has(c.id) ? 1 : 0)
                const last = c.lastMessageAt || c.createdAt
                const mine = c.lastSenderId === user.id
                return (
                  <li key={c.id}>
                    <button
                      onClick={() => openChat(c)}
                      onContextMenu={(e) => { e.preventDefault(); setRowMenu(c) }}
                      onTouchStart={() => startPress(c)}
                      onTouchEnd={endPress}
                      onTouchMove={endPress}
                      className={
                        'w-full flex items-center gap-3 p-2.5 rounded-2xl tap text-start ' +
                        (unread ? 'surface hover:surface-2' : 'hover:surface-2')
                      }
                    >
                      <Avatar name={info.name} url={info.avatar} size={52} online={info.isOnline} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {c.type === 'group' && <Users size={12} className="dim shrink-0" />}
                          {c.type === 'channel' && <Radio size={12} className="dim shrink-0" />}
                          <p className={'truncate text-[15px] ' + (unread ? 'txt font-bold' : 'txt font-semibold')}>
                            <Highlight text={info.name} term={q} />
                          </p>
                          {c.type === 'dm' && <Verified id={info.otherId} size={13} />}
                          {prefs.prefs.pinned[c.id] && <Pin size={11} className="brand-txt shrink-0" />}
                          {prefs.prefs.muted[c.id] && <BellOff size={11} className="dim shrink-0" />}
                          <span className={'ms-auto text-[11px] shrink-0 ' + (unread ? 'brand-txt font-semibold' : 'dim')}>
                            {timeLabel(last, lang)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          {mine && <CheckCheck size={13} className="text-emerald-400 shrink-0" />}
                          <p className={'text-[13px] truncate flex-1 ' + (unread ? 'txt' : 'dim')}>
                            <Highlight
                              text={(mine ? (lang === 'ar' ? 'أنت: ' : 'You: ') : '') + (c.lastMessageText || t('noMessages'))}
                              term={q}
                            />
                          </p>
                          {unread > 0 && (
                            <span className="brand-grad text-white text-[11px] font-bold rounded-full min-w-[20px] h-5 px-1.5 flex items-center justify-center shrink-0">
                              {unread > 99 ? '99+' : unread}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      </div>

      <button
        onClick={() => setComposeOpen(true)}
        className="md:hidden fixed bottom-[calc(4.9rem+var(--sab))] end-4 z-20 brand-grad text-white w-14 h-14 rounded-2xl flex items-center justify-center tap shadow-2xl"
        style={{ boxShadow: '0 16px 36px -14px rgb(var(--glow) / 0.9)' }}
        aria-label={t('newChat')}
      >
        <Plus size={24} />
      </button>

      <button
        onClick={() => setComposeOpen(true)}
        className="hidden md:flex fixed bottom-8 end-8 z-20 brand-grad text-white rounded-2xl px-5 py-3.5 font-bold items-center gap-2 tap shadow-2xl"
      >
        <Plus size={18} /> {t('newChat')}
      </button>

      <Sheet open={!!rowMenu} onClose={() => setRowMenu(null)} title={rowMenu ? describe(rowMenu).name : ''}>
        {rowMenu && (
          <div className="space-y-1">
            {[
              { label: prefs.prefs.pinned[rowMenu.id] ? t('unpin') : t('pin'), on: () => prefs.toggle('pinned', rowMenu.id) },
              { label: prefs.prefs.muted[rowMenu.id] ? t('unmute') : t('mute'), on: () => doMute(rowMenu.id, !prefs.prefs.muted[rowMenu.id]) },
              { label: prefs.prefs.archived[rowMenu.id] ? t('unarchive') : t('archive'), on: () => prefs.toggle('archived', rowMenu.id) },
              { label: t('markAsRead'), on: () => markRead(rowMenu, user.id, new Date().toISOString()) },
            ].map((item) => (
              <button
                key={item.label}
                onClick={() => { item.on(); setRowMenu(null) }}
                className="w-full text-start px-4 py-3.5 rounded-2xl surface-2 txt tap"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </Sheet>

      <Sheet open={composeOpen} onClose={() => setComposeOpen(false)} title={t('newChat')}>
        <div className="space-y-2">
          <button
            onClick={() => { setComposeOpen(false); setNewChatOpen(true) }}
            className="w-full flex items-center gap-3 p-3 rounded-2xl surface-2 tap"
          >
            <span className="w-10 h-10 rounded-xl brand-grad flex items-center justify-center"><MessageCircle size={18} className="text-white" /></span>
            <span className="txt font-semibold">{t('newChat')}</span>
          </button>
          <button onClick={() => { setComposeOpen(false); setGroupOpen(true) }} className="w-full flex items-center gap-3 p-3 rounded-2xl surface-2 tap">
            <span className="w-10 h-10 rounded-xl surface border border-line flex items-center justify-center"><Users size={18} className="brand-txt" /></span>
            <span className="txt font-semibold">{t('newGroup')}</span>
          </button>
          <button onClick={() => { setComposeOpen(false); setChannelOpen(true) }} className="w-full flex items-center gap-3 p-3 rounded-2xl surface-2 tap">
            <span className="w-10 h-10 rounded-xl surface border border-line flex items-center justify-center"><Radio size={18} className="brand-txt" /></span>
            <span className="txt font-semibold">{t('newChannel')}</span>
          </button>
        </div>
      </Sheet>

      <NewChatSheet open={newChatOpen} onClose={() => setNewChatOpen(false)} />
      <NewGroupSheet open={groupOpen} onClose={() => setGroupOpen(false)} />
      <NewChannelSheet open={channelOpen} onClose={() => setChannelOpen(false)} />
    </div>
  )
}
