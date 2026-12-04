import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Plus, X, Trash2, Eye, Image as ImageIcon, Type, Loader2, ChevronLeft, ChevronRight, Send,
  Smile, EyeOff, BellOff, Check, Share2, Video as VideoIcon, Play,
} from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { shareText, withFooter } from '../hooks/invite'
import Avatar from '../components/Avatar'
import Sheet from '../components/Sheet'
import StoryEditor from '../components/StoryEditor'
import { db } from '../sdk/db'
import { videoPoster } from '../sdk/storage'
import { useLive, useLiveShared } from '../sdk/useLive'
import { useI18n } from '../hooks/ui'
import { useSession, usePrefs } from '../hooks/session'
import {
  C, addStory, dmErrorText, openDm, safe, sendMessage, setStoryReaction, timeLabel, uploadMedia, viewStory,
} from '../hooks/wasl'
import { notifyStoryOwner } from '../hooks/notify'

const BGS = [
  '#0f3d31', '#1e293b', '#4c1d95', '#7c2d12', '#0c4a6e', '#134e4a',
  'linear-gradient(135deg,#f97316,#ec4899)', 'linear-gradient(135deg,#06b6d4,#3b82f6)',
  'linear-gradient(135deg,#22c55e,#0f766e)', 'linear-gradient(135deg,#a855f7,#6366f1)',
  'linear-gradient(135deg,#facc15,#ef4444)', 'linear-gradient(135deg,#111827,#4b5563)',
]
const STORY_MS = 6000
const REACTS = ['❤️', '😂', '🔥', '👏', '😮', '💚', '🌹', '🙏']

export default function Stories() {
  const { t, lang, dir } = useI18n()
  const { user, profile } = useSession()
  const prefs = usePrefs()
  const [params, setParams] = useSearchParams()

  const [addOpen, setAddOpen] = useState(false)
  const [mode, setMode] = useState('text')
  const [text, setText] = useState('')
  const [caption, setCaption] = useState('')
  const [bg, setBg] = useState(BGS[0])
  const [busy, setBusy] = useState(false)
  const [viewer, setViewer] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [progress, setProgress] = useState(0)
  const [toast, setToast] = useState('')
  const [reply, setReply] = useState('')
  const [sendingReply, setSendingReply] = useState(false)
  const [reactOpen, setReactOpen] = useState(false)
  const [viewersOpen, setViewersOpen] = useState(false)
  const viewerDrag = useRef(0)
  const [storyViewers, setStoryViewers] = useState([])
  const [mutedOpen, setMutedOpen] = useState(false)
  const [people, setPeople] = useState({})
  const [now, setNow] = useState(Date.now())
  const fileRef = useRef(null)
  const vidRef = useRef(null)
  const [editFiles, setEditFiles] = useState(null)
  const [vidDraft, setVidDraft] = useState(null)
  const [vidErr, setVidErr] = useState(false) // File picked for a video story, previewed before publish

  const { data: stories, loading } = useLiveShared(C.stories, { order: '-createdAt', limit: 150 })
  const { data: views } = useLiveShared(C.storyViews, { limit: 600 })
  const { data: likes } = useLiveShared(C.storyLikes, { limit: 600 })
  const { data: myFollows } = useLiveShared(C.follows, { filters: { followerId: user.id } })
  const { data: myContacts } = useLive(C.contacts, { limit: 500 })
  const [scope, setScope] = useState('following') // following (people I follow + my contacts) | everyone

  /* a plain UI clock: lets an expired story leave the feed without polling data */
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(id)
  }, [])

  const live = useMemo(
    () => (stories || []).filter((s) => !s.expiresAt || new Date(s.expiresAt).getTime() > now),
    [stories, now],
  )

  const groups = useMemo(() => {
    const map = new Map()
    for (const s of live) {
      const arr = map.get(s.userId) || []
      arr.push(s)
      map.set(s.userId, arr)
    }
    return [...map.entries()].map(([userId, items]) => ({
      userId,
      items: items.slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))),
      user: items[0],
    }))
  }, [live])

  const mutedMap = prefs.prefs.storyMuted || {}
  const mine = groups.find((g) => g.userId === user.id)
  const known = useMemo(() => new Set([...(myFollows || []).map((f) => f.targetId), ...(myContacts || []).map((c) => c.userId)]), [myFollows, myContacts])
  const othersAll = groups.filter((g) => g.userId !== user.id && (scope === 'everyone' || known.has(g.userId)))
  const others = othersAll.filter((g) => !mutedMap[g.userId])
  const mutedGroups = othersAll.filter((g) => mutedMap[g.userId])

  /* the running order of the whole story reel: mine first, then everyone else */
  const feed = useMemo(() => (mine ? [mine, ...others] : others), [mine, others])
  const feedRef = useRef(feed)
  feedRef.current = feed
  const viewerRef = useRef(viewer)
  viewerRef.current = viewer

  /* the story on screen is looked up in the FULL set, so muting someone mid-way
     does not blank the screen; the running order still decides what comes next */
  const activeGroup = viewer ? groups.find((g) => g.userId === viewer.userId) : null
  const currentStory = activeGroup ? activeGroup.items[viewer.index] || null : null

  const viewersOf = (storyId) => (views || []).filter((v) => v.storyId === storyId)
  const likesOf = (storyId) => (likes || []).filter((l) => l.storyId === storyId)
  const myReaction = currentStory
    ? likesOf(currentStory.id).find((l) => l.userId === user.id)
    : null
  const viewCount = (storyId) => viewersOf(storyId).length
  // like WhatsApp: the viewer is immersive, so the system clock and battery never clash with the story
  useEffect(() => {
    if (!viewer) return undefined
    let StatusBar = null
    let native = false
    ;(async () => {
      try {
        const { Capacitor } = await import('@capacitor/core')
        native = Capacitor.isNativePlatform()
        if (!native) return
        ;({ StatusBar } = await import('@capacitor/status-bar'))
        await StatusBar.hide()
      } catch (e) { /* not native */ }
    })()
    return () => { try { if (StatusBar) StatusBar.show() } catch (e) { /* ignore */ } }
  }, [!!viewer])

  const seenByMe = (storyId) => viewersOf(storyId).some((v) => v.userId === user.id)
  // Arabic viewer count agrees with the number: 1 مشاهد واحد، 2 مشاهدان، 3-10 مشاهدين، 11+ مشاهدًا
  const viewersLabel = (n) => {
    if (lang === 'ar') {
      if (n === 0) return 'لا مشاهدات'
      if (n === 1) return 'مشاهد واحد'
      if (n === 2) return 'مشاهدان'
      if (n <= 10) return `${n} مشاهدين`
      return `${n} مشاهدًا`
    }
    return n === 1 ? '1 viewer' : `${n} viewers`
  }

  const notify = (m) => { setToast(m); setTimeout(() => setToast(''), 1800) }

  const publishText = async () => {
    if (!text.trim()) return
    setBusy(true)
    try {
      await addStory(profile, { type: 'text', text: text.trim(), bg })
      setAddOpen(false)
      setText('')
    } catch (e) { notify(t('error')) } finally { setBusy(false) }
  }

  const publishVideo = async () => {
    if (!vidDraft) return
    setBusy(true)
    try {
      const up = await uploadMedia(vidDraft, { compress: false })
      await addStory(profile, { type: 'video', mediaUrl: up.url, text: caption.trim() })
      setVidDraft(null)
      setCaption('')
      setAddOpen(false)
    } catch (e) {
      notify(e.code === 'TOO_LARGE' ? t('tooLarge') : t('error'))
    } finally { setBusy(false) }
  }

  const publishEdited = async (outs) => {
    try {
      for (const o of outs) {
        const file = new File([o.blob], 'story.jpg', { type: 'image/jpeg' })
        const up = await uploadMedia(file, { compress: false })
        await addStory(profile, { type: 'image', mediaUrl: up.url, text: o.caption })
      }
      setEditFiles(null)
      setAddOpen(false)
      setCaption('')
    } catch (e) {
      notify(e.code === 'TOO_LARGE' ? t('tooLarge') : t('error'))
      throw e
    }
  }

  const openViewer = (userId) => {
    const g = groups.find((x) => x.userId === userId)
    if (!g) return
    const firstUnseen = g.items.findIndex((s) => !seenByMe(s.id))
    setViewer({ userId, index: firstUnseen >= 0 ? firstUnseen : 0 })
    setProgress(0)
  }

  /* /stories?u=<id> — tapping someone's avatar in Chats opens their stories
     directly, once their stories are loaded */
  const deepLinkDone = useRef(false)
  useEffect(() => {
    if (deepLinkDone.current) return
    const target = params.get('u')
    if (!target) { deepLinkDone.current = true; return }
    if (!groups.length) return
    deepLinkDone.current = true
    if (groups.some((g) => g.userId === target)) openViewer(target)
    setParams({}, { replace: true })
  }, [params, groups])

  useEffect(() => {
    if (currentStory) viewStory(currentStory.id, user.id)
  }, [currentStory?.id, user.id])

  /* step through the reel — inside one person's stories, then across to the next */
  const step = (dirn) => {
    const f = feedRef.current
    const v = viewerRef.current
    if (!v) return
    const gi = f.findIndex((g) => g.userId === v.userId)
    if (gi < 0) { setViewer(null); return }
    const g = f[gi]
    const nextIndex = v.index + dirn
    if (nextIndex >= 0 && nextIndex < g.items.length) {
      setViewer({ userId: v.userId, index: nextIndex })
      return
    }
    const ng = gi + dirn
    if (ng < 0 || ng >= f.length) { setViewer(null); return }
    const target = f[ng]
    setViewer({ userId: target.userId, index: dirn > 0 ? 0 : target.items.length - 1 })
  }

  /* The reel pauses while it is held down, and while a reply is being typed —
     a story must not slide away mid-sentence. */
  const pausedRef = useRef(false)
  const [paused, setPausedState] = useState(false)
  const setPaused = (v) => { pausedRef.current = v; setPausedState(v) }

  useEffect(() => {
    if (!currentStory) return
    setProgress(0)
    setReply('')
    setReactOpen(false)
    pausedRef.current = false
    setPausedState(false)
    let elapsed = 0
    const tick = setInterval(() => {
      if (pausedRef.current) return
      if (currentStory.type === 'video') return // video stories advance when the video ends
      elapsed += 90
      setProgress(Math.min(1, elapsed / STORY_MS))
      if (elapsed >= STORY_MS) { clearInterval(tick); step(1) }
    }, 90)
    return () => clearInterval(tick)
  }, [currentStory?.id, viewer?.userId, viewer?.index])

  const openViewersList = async (story) => {
    setViewersOpen(true)
    setStoryViewers([])
    // the exact viewers of ONE story, read from the server — not the trimmed feed page
    const rows = await safe(db.selectShared(C.storyViews, { storyId: story.id }, { limit: 200 }), [])
    setStoryViewers(rows || [])
    const ids = [...new Set((rows || []).map((v) => v.userId))]
    const missing = ids.filter((id) => !people[id])
    if (!missing.length) return
    const prof = await safe(db.selectShared(C.profiles, { userId: { in: missing } }, { limit: 100 }), [])
    const map = {}
    for (const r of prof || []) map[r.userId] = r
    setPeople((cur) => ({ ...cur, ...map }))
  }

  const deleteStory = async (s) => {
    await safe(db.deleteShared(C.stories, s.id))
    setConfirmDelete(null)
    setViewersOpen(false)
    setViewer(null)
    notify(t('done'))
  }

  const react = async (emoji) => {
    if (!currentStory) return
    setReactOpen(false)
    try {
      const out = await setStoryReaction(currentStory, { id: user.id, displayName: profile?.displayName }, emoji)
      if (out) {
        notify(t('storyReactionSent'))
        notifyStoryOwner({
          story: currentStory,
          me: { id: user.id, displayName: profile?.displayName },
          kind: 'reaction',
          text: emoji,
        })
      }
    } catch (e) {
      notify(t('error'))
    }
  }

  /* a story reply is a real direct message — it opens (or reuses) the chat and sends there */
  const sendReply = async () => {
    const body = reply.trim()
    if (!body || !currentStory || currentStory.userId === user.id) return
    setSendingReply(true)
    try {
      const chat = await openDm(
        { id: user.id, displayName: profile?.displayName, avatarUrl: profile?.avatarUrl },
        { userId: currentStory.userId, displayName: currentStory.userName, avatarUrl: currentStory.userAvatar },
      )
      await sendMessage(
        chat,
        { id: user.id, displayName: profile?.displayName || '', avatarUrl: profile?.avatarUrl || '' },
        { type: 'text', text: '↩️ ' + (lang === 'ar' ? 'رد على حالتك' : 'Replied to your story') + ' (' + (currentStory.type === 'image' ? '📷 ' : '') + String(currentStory.text || '').slice(0, 40) + ')\n' + body },
      )
      setReply('')
      notify(t('storyReplySent'))
    } catch (e) {
      notify(dmErrorText(e && e.code, t))
    } finally { setSendingReply(false) }
  }

  const toggleMute = (userId) => {
    prefs.toggle('storyMuted', userId)
    setMutedOpen(false)
    // leaving the reel open on someone just muted would be a dead end
    if (viewer && viewer.userId === userId) setViewer(null)
  }

  const reactionTotals = (storyId) => {
    const list = likesOf(storyId)
    if (!list.length) return null
    const map = {}
    for (const l of list) map[l.emoji] = (map[l.emoji] || 0) + 1
    return map
  }

  const viewersList = storyViewers

  return (
    <div className="h-full flex flex-col app-bg">
      <header className="shrink-0 surface backdrop-blur border-b border-line pt-[var(--sat)]">
        <div className="max-w-3xl mx-auto w-full px-4 h-14 flex items-center justify-between">
          <span className="w-9" />
          <h1 className="font-display text-xl font-extrabold txt">{t('stories')}</h1>
          <button onClick={() => setAddOpen(true)} className="p-2 -me-2 rounded-full tap hover:surface-2" aria-label={t('addStatus')}>
            <Plus size={21} className="brand-txt" />
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-3xl mx-auto w-full px-4 py-4 pb-[calc(6rem+var(--sab))] md:pb-8">
          <button
            onClick={() => (mine ? openViewer(user.id) : setAddOpen(true))}
            className="w-full flex items-center gap-3 surface border border-line rounded-3xl p-3 tap text-start"
          >
            <div className="relative">
              {mine ? (
                <div className="p-0.5 rounded-full brand-grad">
                  <div className="p-0.5 rounded-full" style={{ background: 'var(--surface)' }}>
                    <Avatar name={profile?.displayName} url={profile?.avatarUrl} size={52} />
                  </div>
                </div>
              ) : (
                <Avatar name={profile?.displayName} url={profile?.avatarUrl} size={54} />
              )}
              <span className="absolute -bottom-0.5 -end-0.5 brand-bg rounded-full p-1 border-2" style={{ borderColor: 'var(--surface)' }}>
                <Plus size={11} className="text-white" />
              </span>
            </div>
            <span className="min-w-0 flex-1">
              <span className="block txt font-bold">{t('myStatus')}</span>
              <span className="block dim text-xs">
                {mine ? (lang === 'ar' ? mine.items.length + ' حالة · ' : mine.items.length + ' updates · ') + t('story24') : t('addStatus')}
              </span>
            </span>
            {mine ? (
              <span className="flex items-center gap-1 dim text-[11px] shrink-0">
                <Eye size={13} /> {viewCount(mine.items[mine.items.length - 1].id)}
              </span>
            ) : null}
          </button>
          {mine ? (
            <button onClick={() => setAddOpen(true)} className="w-full mt-2 flex items-center justify-center gap-2 surface-2 border border-line rounded-2xl py-2 tap text-xs font-semibold txt">
              <Plus size={14} className="brand-txt" /> {t('addStatus')}
            </button>
          ) : null}

          <div className="flex gap-2 mt-4 mb-2">
            {[['following', 'storiesFollowing'], ['everyone', 'storiesEveryone']].map(([k, l]) => (
              <button key={k} onClick={() => setScope(k)} className={'px-3 py-1 rounded-full text-xs font-semibold tap ' + (scope === k ? 'brand-bg text-white' : 'surface-2 dim border border-line')}>{t(l)}</button>
            ))}
          </div>
          {others.length > 0 && <p className="dim text-[11px] font-semibold px-1 mb-2">{t('stories')}</p>}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {others.map((g) => {
              const unseen = g.items.some((s) => !seenByMe(s.id))
              const rt = reactionTotals(g.items[g.items.length - 1].id)
              return (
                <button
                  key={g.userId}
                  onClick={() => openViewer(g.userId)}
                  className="relative rounded-3xl overflow-hidden border border-line surface tap text-start"
                  style={{ minHeight: 180 }}
                >
                  {g.user.type === 'video' && g.user.mediaUrl ? (
                    <video
                      src={g.user.mediaUrl}
                      poster={videoPoster(g.user.mediaUrl) || undefined}
                      muted
                      playsInline
                      preload="metadata"
                      className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                    />
                  ) : g.user.type === 'image' && g.user.mediaUrl ? (
                    <img
                      src={g.user.mediaUrl}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover"
                      loading="lazy"
                      onError={(e) => { e.currentTarget.style.display = 'none' }}
                    />
                  ) : (
                    <div className="absolute inset-0" style={{ background: g.user.bg || '#0f3d31' }} />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/20" />
                  {g.user.type === 'video' && g.user.mediaUrl ? (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <span className="w-10 h-10 rounded-full bg-black/45 backdrop-blur flex items-center justify-center border border-white/30">
                        <Play size={16} className="text-white ms-0.5" fill="currentColor" />
                      </span>
                    </div>
                  ) : null}
                  <div className="relative p-3 flex flex-col h-full justify-between" style={{ minHeight: 180 }}>
                    <div className={'p-0.5 rounded-full w-fit ' + (unseen ? 'brand-grad' : 'opacity-70')}>
                      <div className="p-0.5 rounded-full" style={{ background: 'rgba(0,0,0,0.4)' }}>
                        <Avatar name={g.user.userName} url={g.user.userAvatar} size={36} />
                      </div>
                    </div>
                    <div>
                      <p className="text-white text-sm font-bold truncate">{g.user.userName}</p>
                      <p className="text-white/70 text-[11px] flex items-center gap-1.5">
                        <span>{g.items.length} · {timeLabel(g.items[g.items.length - 1].createdAt, lang)}</span>
                        {rt ? (
                          <span className="ms-auto flex items-center gap-0.5 text-[11px]">
                            {Object.keys(rt).slice(0, 2).map((e) => <span key={e}>{e}</span>)}
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>

          {loading && <div className="flex justify-center py-10"><Loader2 size={18} className="animate-spin brand-txt" /></div>}

          {!loading && groups.length === 0 && (
            <div className="text-center py-16">
              <div className="w-16 h-16 rounded-3xl surface-2 mx-auto flex items-center justify-center mb-3">
                <ImageIcon size={24} className="dim" />
              </div>
              <p className="txt font-semibold">{t('noStories')}</p>
              <p className="dim text-sm mt-1">{t('story24')}</p>
              <button onClick={() => setAddOpen(true)} className="mt-4 brand-grad text-white text-sm font-bold rounded-2xl px-5 py-2.5 tap">
                {t('addStatus')}
              </button>
            </div>
          )}

          {mutedGroups.length > 0 && (
            <button
              onClick={() => setMutedOpen(true)}
              className="w-full mt-5 flex items-center gap-3 surface border border-line rounded-2xl p-3 tap text-start"
            >
              <BellOff size={16} className="dim" />
              <span className="min-w-0 flex-1">
                <span className="block txt text-[13px] font-semibold">{t('mutedStories')} · {mutedGroups.length}</span>
                <span className="block dim text-[11px] truncate">{t('mutedStoriesSub')}</span>
              </span>
            </button>
          )}

          <p className="dim text-[11px] text-center mt-8 leading-relaxed">{t('storyNote')}</p>
        </div>
      </div>

      {/* ───── add a story ───── */}
      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title={t('addStatus')}>
        <div className="flex gap-2 mb-3">
          <button
            onClick={() => setMode('text')}
            className={'flex-1 flex items-center justify-center gap-2 rounded-2xl py-2.5 tap ' + (mode === 'text' ? 'brand-grad text-white' : 'surface-2 txt')}
          >
            <Type size={16} /> {t('textStory')}
          </button>
          <button
            onClick={() => setMode('photo')}
            className={'flex-1 flex items-center justify-center gap-2 rounded-2xl py-2.5 tap ' + (mode === 'photo' ? 'brand-grad text-white' : 'surface-2 txt')}
          >
            <ImageIcon size={16} /> {t('photoStory')}
          </button>
          <button
            onClick={() => setMode('video')}
            className={'flex-1 flex items-center justify-center gap-2 rounded-2xl py-2.5 tap ' + (mode === 'video' ? 'brand-grad text-white' : 'surface-2 txt')}
          >
            <VideoIcon size={16} /> {t('videoStory')}
          </button>
        </div>
        <input
          ref={vidRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files && e.target.files[0]
            e.target.value = ''
            if (!f) return
            if (f.size > 25 * 1024 * 1024) { notify(t('tooLarge')); return }
            setCaption('')
            setVidDraft(f)
          }}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => { const fs = Array.from(e.target.files || []).slice(0, 10); e.target.value = ''; if (fs.length) setEditFiles(fs) }}
        />

        {mode === 'text' ? (
          <>
            <div className="rounded-3xl p-5 mb-3" style={{ background: bg, minHeight: 150 }}>
              <p className="text-white text-lg font-bold whitespace-pre-wrap break-words">{text || t('storyText')}</p>
            </div>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              placeholder={t('storyText')}
              className="w-full surface-2 border border-line rounded-2xl px-3 py-3 txt outline-none"
            />
            <div className="flex gap-2 mt-3 flex-wrap">
              {BGS.map((c) => (
                <button
                  key={c}
                  onClick={() => setBg(c)}
                  aria-label={c}
                  className={'w-8 h-8 rounded-full tap ' + (bg === c ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--surface)]' : '')}
                  style={{ background: c }}
                />
              ))}
            </div>
            <button onClick={publishText} disabled={busy || !text.trim()} className="w-full brand-grad text-white font-bold rounded-2xl py-3 mt-4 tap disabled:opacity-50">
              {busy ? t('loading') : t('publish')}
            </button>
          </>
        ) : mode === 'video' ? (
          <>
            {vidDraft ? (
              <div>
                <video src={URL.createObjectURL(vidDraft)} onLoadedMetadata={() => setVidErr(false)} onError={() => setVidErr(true)} controls playsInline className="w-full rounded-2xl max-h-64 bg-black" preload="metadata" />
                {vidErr ? <p className="text-red-400 text-xs text-center mt-2">{t('badVideo')}</p> : null}
                <p className="dim text-[11px] mt-2 truncate">{vidDraft.name} · {(vidDraft.size / 1048576).toFixed(1)} MB</p>
                <input
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder={t('addCaption')}
                  className="w-full surface-2 border border-line rounded-2xl px-3 py-2.5 mt-2 txt outline-none text-sm"
                />
                <div className="flex gap-2 mt-3">
                  <button onClick={() => { setVidDraft(null); setVidErr(false) }} disabled={busy} className="flex-1 surface-2 txt rounded-2xl py-2.5 tap text-sm font-semibold disabled:opacity-50">{t('cancel')}</button>
                  <button onClick={publishVideo} disabled={busy || vidErr} className="flex-1 brand-grad text-white font-bold rounded-2xl py-2.5 tap text-sm disabled:opacity-50">
                    {busy ? t('loading') : t('publish')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-center py-6">
                {busy ? (
                  <p className="dim text-sm flex items-center justify-center gap-2"><Loader2 size={15} className="animate-spin" /> {t('loading')}</p>
                ) : (
                  <button onClick={() => vidRef.current && vidRef.current.click()} className="brand-grad text-white text-sm font-bold rounded-2xl px-5 py-2.5 tap">
                    {t('storyVideoUpload')}
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="text-center py-6">
              {busy ? (
                <p className="dim text-sm flex items-center justify-center gap-2"><Loader2 size={15} className="animate-spin" /> {t('loading')}</p>
              ) : (
                <button onClick={() => fileRef.current && fileRef.current.click()} className="brand-grad text-white text-sm font-bold rounded-2xl px-5 py-2.5 tap">
                  {t('storyPhotoUpload')}
                </button>
              )}
            </div>
          </>
        )}
        <p className="dim text-[11px] text-center mt-3 leading-relaxed">{t('storyNote')}</p>
      </Sheet>
      {editFiles && <StoryEditor files={editFiles} onCancel={() => setEditFiles(null)} onPost={publishEdited} />}

      {/* ───── viewer ───── */}
      {viewer && currentStory && activeGroup && (
        <div
          className="fixed inset-0 z-50 bg-black flex flex-col"
          style={{ height: 'var(--visual-height, 100dvh)' }}
          onTouchStart={(e) => { viewerDrag.current = e.touches[0].clientY }}
          onTouchEnd={(e) => {
            const dy = e.changedTouches[0].clientY - (viewerDrag.current || 0)
            viewerDrag.current = 0
            if (dy > 90) setViewer(null)
          }}
        >
          <div className="flex gap-1 p-2 shrink-0" style={{ paddingTop: 'calc(max(var(--sat), 14px) + 0.5rem)' }}>
            {activeGroup.items.map((s, i) => (
              <span key={s.id} className="flex-1 h-[3px] rounded-full overflow-hidden bg-white/25">
                <span
                  className="block h-full bg-white"
                  style={{
                    width: i < viewer.index ? '100%' : i === viewer.index ? Math.round(progress * 100) + '%' : '0%',
                    transition: 'width .1s linear',
                  }}
                />
              </span>
            ))}
          </div>
          <div className="flex items-center gap-2.5 px-3 pb-2 shrink-0">
            <Avatar name={currentStory.userName} url={currentStory.userAvatar} size={34} />
            <span className="text-white text-sm font-semibold truncate">{currentStory.userName}</span>
            <span className="text-white/60 text-[11px] shrink-0">{timeLabel(currentStory.createdAt, lang)}</span>
            {paused && <span className="text-white/70 text-[10px] tracking-tighter shrink-0">❚❚</span>}
            <div className="ms-auto flex items-center gap-1">
              {currentStory.userId === user.id ? (
                <button onClick={() => setConfirmDelete(currentStory)} className="p-2" aria-label={t('deleteStory')}>
                  <Trash2 size={18} className="text-white/80" />
                </button>
              ) : (
                <button onClick={() => toggleMute(currentStory.userId)} className="p-2" aria-label={t('storyMute')}>
                  <EyeOff size={18} className="text-white/80" />
                </button>
              )}
              <button onClick={() => { setPaused(true); shareText(lang, withFooter(lang, currentStory.type === 'image' || currentStory.type === 'video' ? (currentStory.text ? currentStory.text + '\n' : '') + currentStory.mediaUrl : currentStory.text || '')).finally(() => setPaused(false)) }} className="p-2" aria-label={t('shareStory')}>
                <Share2 size={18} className="text-white/80" />
              </button>
              <button onClick={() => setViewer(null)} className="p-2" aria-label={t('close')}>
                <X size={22} className="text-white" />
              </button>
            </div>
          </div>

          <div
            className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden"
            style={{ background: currentStory.type === 'image' || currentStory.type === 'video' ? '#000' : currentStory.bg || '#0f3d31' }}
            onPointerDown={() => setPaused(true)}
            onPointerUp={() => setPaused(false)}
            onPointerCancel={() => setPaused(false)}
            onPointerLeave={() => setPaused(false)}
          >
            {currentStory.type === 'video' && currentStory.mediaUrl ? (
              <>
                <video
                  src={currentStory.mediaUrl}
                  poster={videoPoster(currentStory.mediaUrl, 720, 1280) || undefined}
                  controls
                  autoPlay
                  playsInline
                  className="relative w-full h-full object-contain"
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  onEnded={() => step(1)}
                  onTimeUpdate={(e) => { const v = e.currentTarget; if (v.duration) setProgress(Math.min(1, v.currentTime / v.duration)) }}
                />
                {currentStory.text ? (
                  <p className="absolute bottom-4 inset-x-4 text-white text-base font-semibold text-center bg-black/45 backdrop-blur rounded-2xl px-3 py-2 whitespace-pre-wrap break-words pointer-events-none">
                    {currentStory.text}
                  </p>
                ) : null}
              </>
            ) : currentStory.type === 'image' && currentStory.mediaUrl ? (
              <>
                <img
                  src={currentStory.mediaUrl}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-50 pointer-events-none"
                  onError={(e) => { e.currentTarget.style.display = 'none' }}
                />
                <img
                  src={currentStory.mediaUrl}
                  alt=""
                  className="relative w-full h-full object-contain"
                  onError={(e) => { e.currentTarget.style.display = 'none' }}
                />
                {currentStory.text ? (
                  <p className="absolute bottom-4 inset-x-4 text-white text-base font-semibold text-center bg-black/45 backdrop-blur rounded-2xl px-3 py-2 whitespace-pre-wrap break-words">
                    {currentStory.text}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="text-white text-2xl font-bold text-center px-6 whitespace-pre-wrap break-words">{currentStory.text}</p>
            )}
            <button onClick={() => step(-1)} className="absolute inset-y-0 start-0 w-1/3" aria-label="previous" />
            <button onClick={() => step(1)} className="absolute inset-y-0 end-0 w-2/3" aria-label="next" />
          </div>

          <div className="shrink-0 px-3 pb-[calc(var(--sab)+0.9rem)] pt-2">
            {currentStory.userId === user.id ? (
              <>
                <button
                  onClick={() => openViewersList(currentStory)}
                  className="w-full flex items-center gap-2 text-white/85 text-sm px-1 py-1.5 tap"
                >
                  <Eye size={15} /> {viewersLabel(viewCount(currentStory.id))}
                  <ChevronRight size={14} className={'ms-auto ' + (dir === 'rtl' ? 'rotate-180' : '')} />
                </button>
                {Object.keys(reactionTotals(currentStory.id) || {}).length ? (
                  <p className="text-white/70 text-sm px-1 pb-1">
                    {Object.entries(reactionTotals(currentStory.id))
                      .map(([e, n]) => e + (n > 1 ? ' ' + n : ''))
                      .join('  ')}
                  </p>
                ) : null}
              </>
            ) : (
              <>
                {true && (
                  <div className="flex gap-0.5 justify-between pb-2">
                    {REACTS.map((e) => (
                      <button
                        key={e}
                        onClick={() => react(e)}
                        className={'text-[22px] p-1.5 rounded-xl tap ' + (myReaction && myReaction.emoji === e ? 'bg-white/25' : 'bg-white/10')}
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <input
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') sendReply() }}
                    onFocus={() => setPaused(true)}
                    onBlur={() => setPaused(false)}
                    placeholder={t('storyReply')}
                    className="flex-1 bg-white/10 text-white placeholder-white/50 rounded-full px-4 py-2.5 text-sm outline-none border border-white/20"
                  />
                  <button
                    onClick={() => setReactOpen((v) => !v)}
                    className={'w-10 h-10 rounded-full flex items-center justify-center shrink-0 tap ' + (reactOpen ? 'bg-white/25' : 'bg-white/10')}
                    aria-label={t('storyReactTitle')}
                  >
                    <Smile size={17} className="text-white" />
                  </button>
                  <button
                    onClick={sendReply}
                    disabled={sendingReply || !reply.trim()}
                    className="w-10 h-10 rounded-full brand-grad flex items-center justify-center tap disabled:opacity-40 shrink-0"
                    aria-label={t('send')}
                  >
                    {sendingReply ? <Loader2 size={16} className="animate-spin text-white" /> : <Send size={16} className="text-white" />}
                  </button>
                </div>
                <p className="text-white/40 text-[10.5px] mt-1.5 px-1 flex items-center gap-1">
                  {dir === 'rtl' ? <ChevronLeft size={11} /> : <ChevronRight size={11} />}
                  {t('storyHintTap')}
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {/* ───── viewers of my story ───── */}
      <Sheet open={viewersOpen} onClose={() => setViewersOpen(false)} title={t('storyViewersTitle')}>
        {!viewersList.length && (
          <div className="text-center py-8">
            <Eye size={22} className="dim mx-auto mb-2" />
            <p className="dim text-sm">{t('noStoryViewers')}</p>
          </div>
        )}
        <div className="space-y-1">
          {viewersList.map((v) => (
            <div key={v.id} className="flex items-center gap-3 p-2 rounded-2xl surface-2">
              <Avatar name={people[v.userId]?.displayName} url={people[v.userId]?.avatarUrl} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block txt text-sm truncate">{people[v.userId]?.displayName || (lang === 'ar' ? 'مستخدم وصل' : 'WASL user')}</span>
                {people[v.userId]?.username ? <span className="block dim text-[11px] truncate">@{people[v.userId].username}</span> : null}
              </span>
              {(() => { const l = currentStory ? likesOf(currentStory.id).find((x) => x.userId === v.userId) : null; return l ? <span className="text-lg shrink-0">{l.emoji}</span> : null })()}
              <span className="dim text-[10.5px] shrink-0">{timeLabel(v.createdAt, lang)}</span>
            </div>
          ))}
        </div>
      </Sheet>

      {/* ───── muted stories ───── */}
      <Sheet open={mutedOpen} onClose={() => setMutedOpen(false)} title={t('mutedStories')}>
        {!mutedGroups.length && <p className="dim text-sm text-center py-6">{t('mutedStoriesNone')}</p>}
        <div className="space-y-1">
          {mutedGroups.map((g) => (
            <div key={g.userId} className="flex items-center gap-3 p-2 rounded-2xl surface-2">
              <Avatar name={g.user.userName} url={g.user.userAvatar} size={38} />
              <span className="min-w-0 flex-1 txt text-sm truncate">{g.user.userName}</span>
              <button onClick={() => toggleMute(g.userId)} className="flex items-center gap-1 text-[11.5px] brand-txt surface border border-line px-3 py-1.5 rounded-full tap">
                <Check size={12} /> {t('storyUnmute')}
              </button>
            </div>
          ))}
        </div>
      </Sheet>

      <Sheet open={!!confirmDelete} onClose={() => setConfirmDelete(null)} title={t('deleteStory')}>
        <p className="dim text-sm mb-4">{t('storyDeleteConfirm')}</p>
        <div className="flex gap-2">
          <button onClick={() => setConfirmDelete(null)} className="flex-1 surface-2 border border-line txt font-bold rounded-2xl py-3 tap">
            {t('cancel')}
          </button>
          <button onClick={() => deleteStory(confirmDelete)} className="flex-1 bg-red-500 text-white font-bold rounded-2xl py-3 tap">
            {t('delete')}
          </button>
        </div>
      </Sheet>

      {toast && (
        <div className="fixed bottom-24 inset-x-0 flex justify-center z-[60] pointer-events-none">
          <div className="surface border border-line txt text-xs px-4 py-2 rounded-full shadow-lg fade">{toast}</div>
        </div>
      )}
    </div>
  )
}
