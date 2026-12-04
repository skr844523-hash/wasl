import StickerTray from '../components/StickerTray'
import { addToLib, loadLib } from '../hooks/stickers'
import { setBlock, unsetBlock, getBlockState, syncBlockEdge } from '../hooks/wasl'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowRight, ArrowLeft, Send, Paperclip, Smile, Mic, Image as ImageIcon, FileText, MapPin,
  MoreVertical, Search, Check, CheckCheck, X, Reply, Trash2, Pencil, Copy, Flag, ChevronDown,
  Loader2, Users, UserPlus, ShieldCheck, LogOut, Ban, Play, Pause, Clock, Lock, Pin, Star,
  Share2, Languages, Sparkles, BarChart3, Phone, Video as VideoIcon, PhoneMissed,
} from 'lucide-react'
import { shareText, withFooter } from '../hooks/invite'
import Avatar from '../components/Avatar'
import Sheet from '../components/Sheet'
import { PersonSearch } from '../components/Compose'
import { db, ensureChatIndexed } from '../sdk/db'
import { fetchLinkPreview } from '../sdk/fcm'
import { useCalls } from '../components/CallUI'
import Verified from '../components/Verified'
import { social } from '../sdk/social'
import { aiErrorKey, aiPolish, aiTranslate } from '../hooks/gemini'
import { useLive, useLiveShared } from '../sdk/useLive'
import { useI18n, countNoun } from '../hooks/ui'
import { useStickerSrc, useVideoPoster } from '../hooks/stickers'
import { useSession, usePrefs } from '../hooks/session'
import { useChatPresence, useOnline } from '../hooks/presence'
import {
  C, clockLabel, dayKey, dayLabel, deleteMessage, editMessage, filterInvitable, hideMessage, lastSeenLabel,
  castVote, markRead, pinMessage, preview, privacyOf, sendMessage, submitReport, toggleReaction, toggleStar,
  unpinMessage, uploadMedia, kindOf, safe, useAppSettings,
} from '../hooks/wasl'

const EMOJIS = ['😀','😂','🥰','😍','😎','🤔','😅','😭','😡','👍','🙏','👏','🔥','💚','🌹','☕','✨','🎉','💯','❤️','😴','🤝','📌','⚡','🌙','🕌','🍵','🕊️','💬','📷','🎧','🚀']

const WALLS = {
  aurora: 'wall-aurora',
  noir: 'wall-noir',
  dunes: 'wall-dunes',
  mint: 'wall-mint',
  plain: 'wall-plain',
}

function StickerBubble({ m }) {
  const [on, setOn] = useState(false)
  const src = useStickerSrc(m.mediaUrl || '')
  const isVid = m.mime === 'video/webm'
  const poster = useVideoPoster(isVid && src && src !== 'ERR' ? src : '')
  const play = () => {
    if (!m.mediaName || on) return
    try { const a = new Audio(m.mediaName); setOn(true); a.onended = () => setOn(false); a.onerror = () => setOn(false); a.play().catch(() => setOn(false)) } catch { setOn(false) }
  }
  if (m.mediaUrl) {
    return (
      <button onClick={play} className="relative block tap" aria-label="sticker">
        {src === 'ERR' ? <div className="w-36 h-36 surface-2 rounded-2xl flex items-center justify-center text-2xl dim">🚫</div> : isVid ? (src ? <video src={src} poster={poster && poster !== 'ERR' ? poster : undefined} muted loop autoPlay playsInline disablePictureInPicture className="w-36 h-36 object-contain pointer-events-none" /> : <div className="w-36 h-36 surface-2 rounded-2xl animate-pulse" />) : (src ? <img src={src} alt="" className="w-36 h-36 object-contain" onError={(e) => { e.currentTarget.style.opacity = 0.25 }} /> : <div className="w-36 h-36 surface-2 rounded-2xl animate-pulse" />)}
        {m.mediaName ? <span className={'absolute bottom-0 end-0 rounded-full px-1.5 py-0.5 text-[11px] text-white ' + (on ? 'bg-emerald-500' : 'bg-black/55')}>{on ? '🔊' : '▶'}</span> : null}
      </button>
    )
  }
  return <span className="block text-[64px] leading-none py-1 select-none">{m.text}</span>
}

function AudioBubble({ url, duration, mine }) {
  const ref = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  const [progress, setProgress] = useState(0)

  const toggle = () => {
    const el = ref.current
    if (!el) return
    if (playing) { el.pause(); setPlaying(false) } else { el.play().then(() => setPlaying(true)).catch(() => {}) }
  }

  return (
    <div className="flex items-center gap-2 min-w-[190px]">
      <button onClick={toggle} className={'w-9 h-9 rounded-full flex items-center justify-center shrink-0 ' + (mine ? 'bg-white/20' : 'surface-2')}>
        {playing ? <Pause size={16} className={mine ? 'text-white' : 'txt'} /> : <Play size={16} className={mine ? 'text-white' : 'txt'} />}
      </button>
      <div className="flex-1">
        <div className={'h-1.5 rounded-full overflow-hidden ' + (mine ? 'bg-white/25' : 'bg-[var(--line)]')}>
          <div className={'h-full transition-all ' + (mine ? 'bg-white' : 'brand-bg')} style={{ width: Math.round(progress * 100) + '%' }} />
        </div>
        <div className="flex items-center justify-between mt-1">
          <span className={'text-[10px] ' + (mine ? 'text-white/70' : 'dim')}>{duration ? Math.round(duration) + 's' : '—'}</span>
          <button
            onClick={() => {
              const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1
              setRate(next)
              if (ref.current) ref.current.playbackRate = next
            }}
            className={'text-[10px] font-bold px-1.5 rounded ' + (mine ? 'text-white/80' : 'dim')}
          >
            {rate}x
          </button>
        </div>
      </div>
      <audio
        ref={ref}
        src={url}
        onTimeUpdate={() => {
          const el = ref.current
          if (el && el.duration) setProgress(el.currentTime / el.duration)
        }}
        onEnded={() => { setPlaying(false); setProgress(0) }}
        preload="metadata"
      />
    </div>
  )
}

/* @username inside a message is highlighted, so a mention is visible at a glance */
function renderText(text, mine) {
  const parts = String(text || '').split(/(@[A-Za-z0-9_.]{2,24})/g)
  return parts.map((part, i) =>
    /^@[A-Za-z0-9_.]{2,24}$/.test(part) ? (
      <span key={i} className={'font-bold ' + (mine ? 'text-emerald-200' : 'brand-txt')}>{part}</span>
    ) : (
      <span key={i}>{part}</span>
    ),
  )
}

/* a photo whose URL no longer resolves says so, instead of leaving an empty gap */
function MsgImage({ url, mine, t }) {
  const [failed, setFailed] = useState(false)
  if (!url || failed) {
    return (
      <div
        className={
          'rounded-xl mb-1 px-3 py-5 text-center text-[12px] ' +
          (mine ? 'bg-white/15 text-white/80' : 'surface-2 border border-line dim')
        }
      >
        {t('imageUnavailable')}
      </div>
    )
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block mb-1">
      <img
        src={url}
        alt=""
        className="rounded-xl max-h-72 w-full object-cover"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </a>
  )
}

function openExternal(url) {
  import('@capacitor/browser').then((m) => m.Browser.open({ url })).catch(() => window.open(url, '_blank'))
}

function PollBody({ m, mine, votes, meId, onVote, t }) {
  const opts = m.pollOptions || []
  const mineVote = votes.find((v) => v.userId === meId)
  const total = votes.length
  return (
    <div className="mb-1 min-w-[200px]">
      <p className={'text-[14.5px] font-semibold mb-1 ' + (mine ? 'text-white' : 'txt')}>{m.text}</p>
      <p className={'text-[11px] mb-1 ' + (mine ? 'text-white/70' : 'dim')}>📊 {m.pollMulti ? t('pollMulti') : t('pollSingle')}</p>
      {opts.map((o, i) => {
        const n = votes.filter((v) => (v.options || []).includes(i)).length
        const pct = total ? Math.round((n / total) * 100) : 0
        const on = !!(mineVote && (mineVote.options || []).includes(i))
        return (
          <button key={i} onClick={() => onVote(m, i, mineVote)} className={'relative w-full text-start rounded-xl overflow-hidden mb-1.5 px-3 py-2 border tap ' + (on ? 'border-[var(--brand)]' : mine ? 'border-white/25' : 'border-line')}>
            <span className={'absolute inset-y-0 start-0 ' + (mine ? 'bg-white/20' : 'brand-soft')} style={{ width: pct + '%' }} />
            <span className="relative flex items-center justify-between gap-2 text-[13px]">
              <span className={mine ? 'text-white' : 'txt'}>{on ? '✓ ' : ''}{o}</span>
              <span className={'text-[11px] ' + (mine ? 'text-white/70' : 'dim')}>{n}</span>
            </span>
          </button>
        )
      })}
      <p className={'text-[10.5px] ' + (mine ? 'text-white/60' : 'dim')}>{countNoun(lang, 'votes', total)}</p>
    </div>
  )
}

function MessageBubble({ m, mine, chat, reactions, votes, meId, onVote, showRead, onAction, translation, t, lang }) {
  const myReacts = m.deletedAt ? [] : reactions.filter((r) => r.messageId === m.id)
  const pressRef = useRef(null)
  /* On a phone a right-click does not exist: a long press is the only way into the
     message menu (reply / forward / star / pin / translate / delete / report). */
  const pressStart = (e) => {
    if (e && e.pointerType === 'mouse') return
    clearTimeout(pressRef.current)
    pressRef.current = setTimeout(() => { pressRef.current = null; onAction(m) }, 420)
  }
  const pressEnd = () => clearTimeout(pressRef.current)
  const grouped = useMemo(() => {
    const map = {}
    for (const r of myReacts) map[r.emoji] = (map[r.emoji] || 0) + 1
    return map
  }, [myReacts])
  const read = showRead && m.readCheck !== false && m.readAt && m.readAt >= m.createdAt

  return (
    <div className={'flex w-full ' + (mine ? 'justify-end' : 'justify-start')}>
      <div className="max-w-[85%] md:max-w-[62%]">
        <div
          className={
            'rounded-2xl px-3 py-2 relative ' +
            (m.type === 'sticker' && !m.deletedAt ? 'bg-transparent ' : 'shadow-sm ') +
            (m.type === 'sticker' && !m.deletedAt ? '' : mine ? 'bubble-me rounded-br-md' : 'bubble-them border border-line rounded-bl-md')
          }
          onContextMenu={(e) => { e.preventDefault(); onAction(m) }}
          onPointerDown={pressStart}
          onPointerUp={pressEnd}
          onPointerMove={pressEnd}
          onPointerLeave={pressEnd}
          onPointerCancel={pressEnd}
        >
          {!mine && chat.type !== 'dm' && <p className="text-[11px] font-bold brand-txt mb-0.5">{m.senderName}<Verified id={m.senderId} size={12} /></p>}
          {m.forwardedFrom ? (
            <p className={'text-[10.5px] mb-1 flex items-center gap-1 ' + (mine ? 'text-white/70' : 'dim')}>
              <Share2 size={10} /> {t('forwarded')}
            </p>
          ) : null}

          {m.replyTo && (
            <div className={'mb-1.5 ps-2 border-s-2 rounded ' + (mine ? 'border-white/40' : 'border-[var(--brand)]')}>
              <p className={'text-[11px] font-semibold ' + (mine ? 'text-white/80' : 'brand-txt')}>{m.replyTo.name}</p>
              <p className={'text-[11px] truncate ' + (mine ? 'text-white/60' : 'dim')}>{m.replyTo.text || m.replyTo.type}</p>
            </div>
          )}

          {m.deletedAt ? (
            <p className={'text-[13px] italic ' + (mine ? 'text-white/60' : 'dim')}>🚫 {t('messageDeleted')}</p>
          ) : m.type === 'sticker' ? (
            <StickerBubble m={m} />
          ) : m.type === 'image' ? (
            <MsgImage url={m.mediaUrl} mine={mine} t={t} />
          ) : m.type === 'video' && m.mediaUrl ? (
            <video src={m.mediaUrl} controls className="rounded-xl max-h-72 w-full mb-1" preload="metadata" />
          ) : m.type === 'audio' && m.mediaUrl ? (
            <AudioBubble url={m.mediaUrl} duration={m.duration} mine={mine} />
          ) : m.type === 'file' && m.mediaUrl ? (
            <a href={m.mediaUrl} target="_blank" rel="noreferrer" className={'flex items-center gap-2 mb-1 ' + (mine ? 'text-white' : 'txt')}>
              <FileText size={20} />
              <span className="text-[13px] underline truncate">{m.mediaName || 'file'}</span>
            </a>
          ) : m.type === 'call' ? (
            <div className="flex items-center gap-2 py-1 min-w-[150px]">
              {m.call && m.call.kind === 'video' ? <VideoIcon size={18} className={m.call.status === 'done' ? '' : 'text-red-400'} /> : m.call && m.call.status === 'done' ? <Phone size={18} /> : <PhoneMissed size={18} className="text-red-400" />}
              <div>
                <p className={'text-[13.5px] font-semibold ' + (mine ? 'text-white' : 'txt')}>{m.call && m.call.kind === 'video' ? t('videoCall') : t('voiceCall')}</p>
                <p className={'text-[11px] ' + (mine ? 'text-white/70' : 'dim')}>{m.call && m.call.status === 'done' ? t('callDuration') + ' ' + String(Math.floor((m.call.secs || 0) / 60)).padStart(2, '0') + ':' + String((m.call.secs || 0) % 60).padStart(2, '0') : m.call && m.call.status === 'declined' ? t('callDeclined') : m.call && m.call.status === 'failed' ? t('callFailed') : t('callMissed')}</p>
              </div>
            </div>
          ) : m.type === 'poll' ? (
            <PollBody m={m} mine={mine} votes={votes || []} meId={meId} onVote={onVote} t={t} />
          ) : m.type === 'location' ? (
            <a
              href={'https://www.openstreetmap.org/?mlat=' + m.lat + '&mlon=' + m.lng + '#map=16/' + m.lat + '/' + m.lng}
              target="_blank"
              rel="noreferrer"
              className={'flex items-center gap-2 ' + (mine ? 'text-white' : 'brand-txt')}
            >
              <MapPin size={18} />
              <span className="text-[13px] underline">📍 {Number(m.lat).toFixed(4)}, {Number(m.lng).toFixed(4)}</span>
            </a>
          ) : null}

          {!m.deletedAt && m.text && m.type !== 'poll' ? (
            <p className={'text-[14.5px] leading-relaxed whitespace-pre-wrap break-words ' + (mine ? 'text-white' : 'txt')}>
              {renderText(m.text, mine)}
            </p>
          ) : null}
          {!m.deletedAt && m.preview && m.preview.url ? (
            <a href={m.preview.url} target="_blank" rel="noreferrer" onClick={(e) => { e.preventDefault(); openExternal(m.preview.url) }} className={'block mt-1.5 rounded-xl overflow-hidden border ' + (mine ? 'border-white/25 bg-black/10' : 'border-line surface-2')}>
              {m.preview.image ? <img src={m.preview.image} alt="" loading="lazy" className="w-full max-h-40 object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} /> : null}
              <div className="px-2.5 py-1.5">
                <p className={'text-[10px] ' + (mine ? 'text-white/60' : 'dim')}>{m.preview.site}</p>
                <p className={'text-[12.5px] font-semibold line-clamp-2 ' + (mine ? 'text-white' : 'txt')}>{m.preview.title}</p>
                {m.preview.description ? <p className={'text-[11.5px] line-clamp-2 ' + (mine ? 'text-white/75' : 'dim')}>{m.preview.description}</p> : null}
              </div>
            </a>
          ) : null}
          {translation ? (
            <div className={'mt-1.5 pt-1.5 border-t ' + (mine ? 'border-white/25' : 'border-[var(--line)]')}>
              <p className={'text-[10px] font-semibold mb-0.5 ' + (mine ? 'text-white/70' : 'brand-txt')}>{t('translation')}</p>
              <p className={'text-[13.5px] leading-relaxed ' + (mine ? 'text-white/90' : 'txt')}>{translation}</p>
            </div>
          ) : null}

          <div className={'flex items-center gap-1 justify-end mt-0.5 ' + (mine ? 'text-white/60' : 'dim')}>
            {m.editedAt && !m.deletedAt && <span className="text-[10px]">{t('edited')}</span>}
            <span className="text-[10px]">{clockLabel(m.createdAt, lang)}</span>
            {mine && (
              <span className="ms-0.5">
                {read ? <CheckCheck size={13} className="text-emerald-200" /> : <Check size={13} />}
              </span>
            )}
          </div>
        </div>

        {Object.keys(grouped).length > 0 && (
          <div className={'flex gap-1 mt-1 ' + (mine ? 'justify-end' : 'justify-start')}>
            {Object.entries(grouped).map(([emoji, n]) => (
              <span key={emoji} className="surface-2 border border-line rounded-full px-1.5 py-0.5 text-[11px] txt">
                {emoji}{n > 1 ? ' ' + n : ''}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default function ChatRoom() {
  const { id } = useParams()
  const nav = useNavigate()
  const { t, lang, dir } = useI18n()
  const { user, profile, isOwner, suspended } = useSession()
  const prefs = usePrefs()
  const online = useOnline()

  const [chat, setChat] = useState(null)
  const [notFound, setNotFound] = useState(false)
  const [text, setText] = useState('')
  const [replyTo, setReplyTo] = useState(null)
  const [editing, setEditing] = useState(null)
  const [actionMsg, setActionMsg] = useState(null)
  const [showEmoji, setShowEmoji] = useState(false)
  const [tray, setTray] = useState('emoji')
  const [attachOpen, setAttachOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQ, setSearchQ] = useState('')
  const [toast, setToast] = useState('')
  const [older, setOlder] = useState([])
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [pending, setPending] = useState([])
  const [recording, setRecording] = useState(false)
  const [recSecs, setRecSecs] = useState(0)
  const [sendingFile, setSendingFile] = useState(false)
  const [members, setMembers] = useState([])
  const [partner, setPartner] = useState(null)
  const [myPowers, setMyPowers] = useState([])
  const [blocked, setBlocked] = useState(false)
  const [blockedBy, setBlockedBy] = useState(false)
  const [addMemberOpen, setAddMemberOpen] = useState(false)
  const [showJump, setShowJump] = useState(false)
  const [forwardMsg, setForwardMsg] = useState(null)
  const [forwarding, setForwarding] = useState(false)
  const [translations, setTranslations] = useState({})
  const [translatingId, setTranslatingId] = useState('')
  const [starredIds, setStarredIds] = useState({})
  const [hiddenIds, setHiddenIds] = useState({})
  const [searchHits, setSearchHits] = useState(null)
  const [searchLoading, setSearchLoading] = useState(false)
  const [polishing, setPolishing] = useState(false)

  const scroller = useRef(null)
  const textRef = useRef(null)
  const fileRef = useRef(null)
  const imgRef = useRef(null)
  const vidRef = useRef(null)
  const [vidDraft, setVidDraft] = useState(null) // File picked for preview before sending
  const [vidErr, setVidErr] = useState(false)
  const recTimer = useRef(null)
  const typingTimer = useRef(null)
  const recorderRef = useRef(null)
  const chunksRef = useRef([])
  const recStartRef = useRef(0)
  /* my own read mark at the moment this conversation opened — it decides where the
     "unread messages" line sits, and never moves afterwards */
  const startReadRef = useRef({ chatId: '', mark: null })

  const appSettings = useAppSettings()

  const me = { id: user.id, displayName: profile?.displayName || '', avatarUrl: profile?.avatarUrl || '' }
  const wall = WALLS[prefs.prefs.wallpaper] || WALLS.aurora

  const { data: liveMessages, loading: loadingMsgs } = useLiveShared(C.messages, {
    filters: { chatId: id },
    order: '-createdAt',
    limit: 80,
  })
  const { data: reactions } = useLiveShared(C.reactions, { filters: { chatId: id }, limit: 500 })
  const { data: votes } = useLiveShared(C.votes, { filters: { chatId: id }, limit: 1000 })
  const calls = useCalls()
  const [pollOpen, setPollOpen] = useState(false)
  const [pollQ, setPollQ] = useState('')
  const [pollOpts, setPollOpts] = useState(['', ''])
  const [pollMulti, setPollMulti] = useState(false)
  const doVote = async (msg, i, cur) => { try { await castVote(chat, msg, me, i, cur) } catch (e) { showToast(t('error')) } }
  const doPoll = async () => {
    const options = pollOpts.map((x) => x.trim()).filter(Boolean)
    if (!pollQ.trim() || options.length < 2) return
    setPollOpen(false)
    try { await sendMessage(chat, me, { type: 'poll', text: pollQ.trim().slice(0, 200), pollOptions: options, pollMulti }) } catch (e) { showToast(t('error')) }
    setPollQ(''); setPollOpts(['', '']); setPollMulti(false)
  }
  const { data: reads } = useLiveShared(C.reads, { filters: { chatId: id }, limit: 20 })
  const { data: pins } = useLiveShared(C.pins, { filters: { chatId: id }, limit: 4 })
  const { data: myStars } = useLive(C.stars, { limit: 200 })
  const { data: myHidden } = useLive(C.hidden, { limit: 1000 })
  const { data: allChats } = useLiveShared(C.chats, { order: '-lastMessageAt', limit: 60 })
  const { peers, typingPeers, setTyping } = useChatPresence(id, me)
  useEffect(() => { if (id) ensureChatIndexed(id) }, [id])

  const pinnedRow = (pins || [])[0] || null
  const pinned = pinnedRow && hiddenIds[pinnedRow.messageId] ? null : pinnedRow
  const liveChat = (allChats || []).find((c) => c.id === id) || null

  useEffect(() => {
    const map = {}
    for (const s of myStars || []) if (s.messageId) map[s.messageId] = true
    setStarredIds(map)
  }, [myStars])

  /* deleted-for-me messages vanish from my screen only; everyone else keeps them */
  useEffect(() => {
    const map = {}
    for (const h of myHidden || []) if (h.messageId) map[h.messageId] = true
    setHiddenIds(map)
  }, [myHidden])

  /* the conversation row itself is live too: a member added elsewhere, a renamed
     group or a new description shows up here without reopening the screen */
  useEffect(() => {
    if (!liveChat) return
    setChat((cur) => {
      if (!cur || cur.id !== liveChat.id) return liveChat
      const changed =
        cur.title !== liveChat.title ||
        cur.avatarUrl !== liveChat.avatarUrl ||
        cur.description !== liveChat.description ||
        cur.lastMessageAt !== liveChat.lastMessageAt ||
        (cur.members || []).length !== (liveChat.members || []).length
      return changed ? { ...cur, ...liveChat } : cur
    })
  }, [liveChat])

  useEffect(() => {
    let alive = true
    ;(async () => {
      const row = await safe(db.getShared(C.chats, id))
      if (!alive) return
      if (!row) { setNotFound(true); return }
      // read my own mark BEFORE the "mark as read" write below overwrites it: it is
      // what places the unread line exactly where it belongs
      const markRow = await safe(db.getShared(C.reads, id + ':' + user.id))
      if (alive) startReadRef.current = { chatId: id, mark: markRow ? markRow.lastReadAt || '' : null }
      if (!alive) return
      setChat(row)
      if (row.type === 'dm') {
        const other = (row.members || []).find((m) => m !== user.id)
        const p = other ? await safe(db.getShared(C.profiles, other)) : null
        if (alive) setPartner(p)
      }
      if (row.type === 'group' && row.groupId) {
        const [list, powers] = await Promise.all([
          loadMembers(row.groupId),
          safe(social.getMyPowers(row.groupId), []),
        ])
        if (alive) {
          setMembers(list || [])
          setMyPowers(powers || [])
        }
      }
    })()
    return () => { alive = false }
  }, [id, user.id])

  useEffect(() => {
    let alive = true
    ;(async () => {
      const other = chat && chat.type === 'dm' ? (chat.members || []).find((m) => m !== user.id) : null
      if (!other) { setBlocked(false); setBlockedBy(false); return }
      const st = await getBlockState(user.id, other)
      if (!alive) return
      setBlocked(st.blocked)
      setBlockedBy(st.blockedBy)
      if (st.blocked) syncBlockEdge(chat, user.id, other)
    })()
    return () => { alive = false }
  }, [chat, user.id])

  const partnerRead = useMemo(() => {
    const other = reads ? reads.find((r) => r.userId !== user.id) : null
    return other ? other.lastReadAt : ''
  }, [reads, user.id])

  /* Opening a conversation marks it read a moment later — the mark itself is read
     above, before that write lands, so the unread line stays where it belongs. */
  useEffect(() => {
    startReadRef.current = { chatId: id, mark: null }
  }, [id])

  const showRead = chat?.type === 'group' ? true : privacyOf(partner).receipts !== false

  const [nowTick, setNowTick] = useState(Date.now())
  useEffect(() => { const i = setInterval(() => setNowTick(Date.now()), 15000); return () => clearInterval(i) }, [])
  const swept = useRef(new Set())
  const loadedMessages = useMemo(() => {
    const map = new Map()
    for (const m of older || []) map.set(m.id, m)
    for (const m of liveMessages || []) map.set(m.id, m)
    return [...map.values()]
      .filter((m) => !hiddenIds[m.id])
      .filter((m) => !m.expiresAt || Date.parse(m.expiresAt) > nowTick)
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
  }, [liveMessages, older, nowTick, hiddenIds])

  /* the sender's device erases its own expired messages for everyone */
  useEffect(() => {
    for (const m of [...(liveMessages || []), ...(older || [])]) {
      if (m.expiresAt && !m.deletedAt && m.senderId === user.id && Date.parse(m.expiresAt) <= nowTick && !swept.current.has(m.id)) {
        swept.current.add(m.id)
        deleteMessage(m.id).catch(() => swept.current.delete(m.id))
      }
    }
  }, [liveMessages, older, nowTick, user.id])
  const setDisappear = async (sec) => {
    try { await db.updateShared(C.chats, chat.id, { disappearAfter: sec }); setChat((c) => ({ ...c, disappearAfter: sec })); } catch (e) { showToast(t('error')) }
  }

  const messages = searchHits || loadedMessages

  /* searching asks the server for this conversation's history, not just what is
     already on screen — a match older than the first page is still found */
  useEffect(() => {
    const term = searchQ.trim()
    if (term.length < 2) { setSearchHits(null); setSearchLoading(false); return }
    let alive = true
    setSearchLoading(true)
    const timer = setTimeout(async () => {
      const rows = await safe(db.selectShared(C.messages, { chatId: id }, { order: '-createdAt', limit: 300 }), [])
      const q = term.toLowerCase()
      const hits = (rows || []).filter((m) => !m.deletedAt && !hiddenIds[m.id] && String(m.text || '').toLowerCase().includes(q))
      if (!alive) return
      setSearchHits(hits.slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))))
      setSearchLoading(false)
    }, 300)
    return () => { alive = false; clearTimeout(timer) }
  }, [searchQ, id, hiddenIds])

  const lastOthersAt = useMemo(() => {
    const others = (liveMessages || []).filter((m) => m.senderId !== user.id)
    return others.length ? others[0].createdAt : ''
  }, [liveMessages, user.id])

  useEffect(() => {
    if (!chat || !lastOthersAt) return
    if (document.visibilityState !== 'visible') return
    markRead(chat, user.id, lastOthersAt)
  }, [chat, lastOthersAt, user.id])

  useEffect(() => {
    if (!chat) return
    if (document.visibilityState !== 'visible') return
    markRead(chat, user.id, new Date().toISOString())
  }, [chat && chat.id])

  const scrollDown = (smooth = true) => {
    const el = scroller.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }

  useEffect(() => {
    const el = scroller.current
    const near = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 220
    if (near || messages.length === 0) scrollDown(true)
  }, [messages.length])

  const loadOlder = async () => {
    if (!loadedMessages.length || loadingOlder) return
    setLoadingOlder(true)
    const oldest = loadedMessages[0]
    const rows = await safe(
      db.selectShared(C.messages, { chatId: id, createdAt: { lt: oldest.createdAt } }, { order: '-createdAt', limit: 50 }),
      [],
    )
    setOlder((cur) => [...(rows || []), ...cur])
    setLoadingOlder(false)
  }

  const showToast = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 2200)
  }

  const onTextChange = (v) => {
    setText(v)
    setTyping(true)
    clearTimeout(typingTimer.current)
    typingTimer.current = setTimeout(() => setTyping(false), 2200)
  }

  const doSend = async () => {
    if (suspended) { showToast(t('accountSuspended')); return }
    if (editing) {
      try {
        await editMessage(editing.id, text.trim())
        setEditing(null)
        setText('')
      } catch (e) { showToast(t('error')) }
      return
    }
    const body = text.trim()
    if (!body || !chat) return
    const temp = {
      id: 'tmp_' + Date.now(),
      chatId: id,
      senderId: user.id,
      senderName: me.displayName,
      type: 'text',
      text: body,
      replyTo: replyTo ? { id: replyTo.id, name: replyTo.senderName, text: preview(replyTo).slice(0, 120), type: replyTo.type } : null,
      createdAt: new Date().toISOString(),
      _pending: true,
    }
    setText('')
    setReplyTo(null)
    setPending((cur) => [...cur, temp])
    setTyping(false)
    try {
      const link = (body.match(/https?:\/\/[^\s<>"']+/i) || [])[0]
      const preview = link ? await fetchLinkPreview(link) : null
      const sent = await sendMessage(chat, me, { type: 'text', text: body, replyTo, preview })
      // keep the placeholder until the real row is on screen, then drop it (no gap, no double)
      setPending((cur) => cur.map((p) => (p.id === temp.id ? { ...p, _savedId: sent && sent.id } : p)))
      setTimeout(() => setPending((cur) => cur.filter((p) => p.id !== temp.id)), 12000)
    } catch (e) {
      setPending((cur) => cur.map((p) => (p.id === temp.id ? { ...p, _failed: true, _pending: false } : p)))
    }
  }

  const retryPending = async (temp) => {
    setPending((cur) => cur.map((p) => (p.id === temp.id ? { ...p, _failed: false, _pending: true } : p)))
    try {
      const sent = await sendMessage(chat, me, { type: 'text', text: temp.text, replyTo: temp.replyTo })
      setPending((cur) => cur.map((p) => (p.id === temp.id ? { ...p, _savedId: sent && sent.id } : p)))
      setTimeout(() => setPending((cur) => cur.filter((p) => p.id !== temp.id)), 12000)
    } catch (e) {
      setPending((cur) => cur.map((p) => (p.id === temp.id ? { ...p, _failed: true, _pending: false } : p)))
    }
  }

  const sendFile = async (file) => {
    if (!file || !chat) return
    if (suspended) { showToast(t('accountSuspended')); return }
    setSendingFile(true)
    setAttachOpen(false)
    try {
      const up = await uploadMedia(file)
      const kind = kindOf(file)
      await sendMessage(chat, me, {
        type: kind === 'audio' ? 'audio' : kind,
        mediaUrl: up.url,
        mediaName: up.name,
        mime: up.mime,
      })
    } catch (e) {
      showToast(e.code === 'TOO_LARGE' ? t('tooLarge') : t('error'))
    } finally {
      setSendingFile(false)
    }
  }

  const sendSticker = async (st) => {
    if (!chat) return
    if (suspended) { showToast(t('accountSuspended')); return }
    setShowEmoji(false)
    try {
      await sendMessage(chat, me, { type: 'sticker', text: st.text || '', mediaUrl: st.mediaUrl || '', mediaName: st.mediaName || '', mime: st.mediaUrl ? (st.video ? 'video/webm' : 'image/*') : '' })
    } catch (e) { console.error('sticker send', e); showToast((t('error') || 'Error') + ' · ' + String((e && (e.code || e.message)) || '').slice(0, 40)) }
  }

  const sendLocation = () => {
    setAttachOpen(false)
    if (suspended) { showToast(t('accountSuspended')); return }
    if (!navigator.geolocation) { showToast(t('error')); return }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await sendMessage(chat, me, { type: 'location', lat: pos.coords.latitude, lng: pos.coords.longitude })
        } catch (e) { showToast(t('error')) }
      },
      () => showToast(t('error')),
      { enableHighAccuracy: false, timeout: 12000 },
    )
  }

  const startRecording = async () => {
    if (suspended) { showToast(t('accountSuspended')); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      // the browser's own container (iOS records mp4/m4a, not webm) — forcing webm
      // produced files that played for nobody else
      const mime = rec.mimeType || 'audio/webm'
      const ext = /mp4|m4a|aac/i.test(mime) ? 'm4a' : /ogg/i.test(mime) ? 'ogg' : 'webm'
      chunksRef.current = []
      rec.ondataavailable = (ev) => { if (ev.data.size) chunksRef.current.push(ev.data) }
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop())
        const secs = recStartRef.current ? Math.max(1, Math.round((Date.now() - recStartRef.current) / 1000)) : recSecs
        setRecording(false)
        setRecSecs(0)
        clearInterval(recTimer.current)
        if (!chunksRef.current.length) return
        const blob = new Blob(chunksRef.current, { type: mime })
        const file = new File([blob], 'voice.' + ext, { type: mime })
        setSendingFile(true)
        try {
          const up = await uploadMedia(file, { compress: false })
          await sendMessage(chat, me, { type: 'audio', mediaUrl: up.url, mediaName: up.name, duration: secs, mime: up.mime })
        } catch (e) {
          showToast(e.code === 'TOO_LARGE' ? t('tooLarge') : t('error'))
        } finally { setSendingFile(false) }
      }
      rec.start()
      recorderRef.current = rec
      recStartRef.current = Date.now()
      setRecording(true)
      setRecSecs(0)
      recTimer.current = setInterval(() => setRecSecs((s) => s + 1), 1000)
    } catch (e) {
      showToast(t('error'))
    }
  }

  const stopRecording = (send) => {
    const rec = recorderRef.current
    if (!rec) return
    if (!send) chunksRef.current = []
    rec.stop()
    recorderRef.current = null
    if (!send) { setRecording(false); setRecSecs(0); clearInterval(recTimer.current) }
  }

  useEffect(() => () => {
    clearInterval(recTimer.current)
    clearTimeout(typingTimer.current)
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try { recorderRef.current.stop() } catch (e) { /* ignore */ }
      if (recorderRef.current.stream) recorderRef.current.stream.getTracks().forEach((tr) => tr.stop())
    }
  }, [])

  const react = async (m, emoji) => {
    setActionMsg(null)
    await toggleReaction(chat, m, me, emoji)
  }

  const shareMsg = async (m) => {
    setActionMsg(null)
    const body = m.text || m.mediaUrl || ''
    if (!body) return
    const r = await shareText(lang, withFooter(lang, m.text ? m.text : m.mediaUrl))
    if (r === 'copied') showToast(t('copied'))
  }

  const copyText = async (m) => {
    try { await navigator.clipboard.writeText(m.text || '') } catch (e) { /* ignore */ }
    setActionMsg(null)
    showToast(t('copied'))
  }

  const doDelete = async (m) => {
    setActionMsg(null)
    try {
      // a deleted message must not survive in the pinned banner
      if (pinned && pinned.messageId === m.id) await safe(unpinMessage(chat), null)
      await deleteMessage(m.id)
    } catch (e) { showToast(t('error')) }
  }

  const doSaveSticker = (m) => {
    addToLib({ url: m.mediaUrl, sound: m.mediaName || '', video: m.mime === 'video/webm' })
    setActionMsg(null)
    showToast(t('saved'))
  }

  const doHide = async (m) => {
    setActionMsg(null)
    try {
      await hideMessage(m, chat)
      showToast(t('done'))
    } catch (e) { showToast(t('error')) }
  }

  const doStar = async (m) => {
    setActionMsg(null)
    try {
      const on = await toggleStar(m, chat)
      setStarredIds((cur) => ({ ...cur, [m.id]: on }))
      showToast(on ? t('saved') : t('done'))
    } catch (e) { showToast(t('error')) }
  }

  const doPin = async (m) => {
    setActionMsg(null)
    try {
      if (pinned && pinned.messageId === m.id) await unpinMessage(chat)
      else await pinMessage(chat, m, me)
      showToast(t('saved'))
    } catch (e) { showToast(t('error')) }
  }

  const doTranslate = async (m) => {
    const key = m.id
    setActionMsg(null)
    if (translations[key]) {
      setTranslations((cur) => {
        const next = { ...cur }
        delete next[key]
        return next
      })
      return
    }
    if (!m.text) return
    setTranslatingId(key)
    try {
      const out = await aiTranslate(m.text, lang === 'ar' ? 'Arabic' : 'English')
      setTranslations((cur) => ({ ...cur, [key]: out }))
    } catch (e) {
      showToast(t(aiErrorKey(e)))
    } finally { setTranslatingId('') }
  }

  /* the owner's own Gemini key rewrites the draft in place — one tap, one request */
  const doPolish = async () => {
    const body = text.trim()
    if (!body) return
    setPolishing(true)
    try {
      const out = await aiPolish(body, lang === 'ar' ? 'Arabic' : 'English')
      if (out) setText(out)
    } catch (e) {
      showToast(t(aiErrorKey(e)))
    } finally { setPolishing(false) }
  }

  const doForward = async (target) => {
    if (!forwardMsg) return
    setForwarding(true)
    try {
      await sendMessage(target, me, {
        type: forwardMsg.type === 'audio' ? 'audio' : forwardMsg.type,
        text: forwardMsg.text || '',
        mediaUrl: forwardMsg.mediaUrl || '',
        mediaName: forwardMsg.mediaName || '',
        mime: forwardMsg.mime || '',
        duration: forwardMsg.duration || 0,
        lat: forwardMsg.lat ?? null,
        lng: forwardMsg.lng ?? null,
        forwardedFrom: forwardMsg.senderName || '',
      })
      setForwardMsg(null)
      showToast(t('done'))
    } catch (e) {
      showToast(t('error'))
    } finally { setForwarding(false) }
  }

  const report = async (m) => {
    setActionMsg(null)
    try {
      await submitReport(me, { targetType: 'message', targetId: m.id, targetName: m.senderName, reason: 'message_report' })
      showToast(t('reportSent'))
    } catch (e) { showToast(t('error')) }
  }

  const toggleBlock = async () => {
    if (!partner) return
    if (blocked) {
      await unsetBlock(user.id, partner, chat)
      setBlocked(false)
    } else {
      await setBlock(user.id, partner, chat)
      setBlocked(true)
    }
    setInfoOpen(false)
  }

  const addMembers = async (p) => {
    if (!chat?.groupId) return
    const { allowed } = await filterInvitable([p.userId])
    if (!allowed.length) {
      setAddMemberOpen(false)
      showToast(t('inviteBlocked'))
      return
    }
    const joined = await safe(social.inviteToGroup(chat.groupId, p.userId), null)
    if (joined === null) { setAddMemberOpen(false); showToast(t('error')); return }
    const list = await loadMembers(chat.groupId)
    setMembers(list || [])
    // the chat row carries the people to alert: without this a newly added member
    // would read the group but never hear about a new message
    const nextIds = [...new Set([...(chat.members || []), p.userId])]
    await safe(db.updateShared(C.chats, chat.id, { members: nextIds }, chat.groupId), null)
    setChat((cur) => (cur ? { ...cur, members: nextIds } : cur))
    setAddMemberOpen(false)
    showToast(t('contactAdded'))
  }

  /* member rows carry only userId+role: join profiles so the sheet shows names and photos */
  const loadMembers = async (groupId) => {
    const list = (await safe(social.getGroupMembers(groupId), [])) || []
    const ids = list.map((m) => m.userId).filter(Boolean)
    if (ids.length) {
      const rows = (await safe(db.selectShared(C.profiles, { userId: { in: ids.slice(0, 50) } }, { limit: 50 }), [])) || []
      const byId = {}
      for (const p of rows) byId[p.userId] = p
      for (const m of list) {
        const p = byId[m.userId]
        if (p) { m.displayName = p.displayName || m.displayName; m.avatarUrl = p.avatarUrl || m.avatarUrl }
      }
    }
    return list
  }
  const promote = async (uid) => {
    await safe(social.appointAdmin(chat.groupId, uid), null)
    const list = await loadMembers(chat.groupId)
    setMembers(list || [])
    showToast(t('saved'))
  }

  const demote = async (uid) => {
    await safe(social.revokeAdmin(chat.groupId, uid), null)
    const list = await loadMembers(chat.groupId)
    setMembers(list || [])
    showToast(t('saved'))
  }

  const leaveGroup = async () => {
    await safe(social.leaveGroup(chat.groupId), null)
    nav('/chats')
  }

  const display = useMemo(() => {
    if (!chat) return { name: '', avatar: '' }
    if (chat.type === 'dm') {
      const otherId = (chat.members || []).find((m) => m !== user.id)
      // a photo they hid is not shown here either — the setting has to hold everywhere
      const showPhoto = privacyOf(partner).photo !== false
      return { name: partner?.displayName || chat.title || 'WASL', avatar: showPhoto ? partner?.avatarUrl : '', otherId }
    }
    return { name: chat.title || 'WASL', avatar: chat.avatarUrl, otherId: null }
  }, [chat, partner, user.id])

  const inChatOnline = display.otherId
    ? online.has(display.otherId) && privacyOf(partner).online !== false
    : peers.length > 0

  /* who may run this group is what the server reports — never a hidden button */
  const canManage = isOwner || myPowers.includes('manage')

  const statusLine = typingPeers.length
    ? (typingPeers.length > 1
        ? t('typingMany', { name: typingPeers[0].name || '' })
        : t('typingName', { name: typingPeers[0].name || '' }))
    : inChatOnline
      ? t('online')
      : chat?.type === 'dm'
        ? (privacyOf(partner).lastSeen === false ? t('offline') : lastSeenLabel(partner?.lastSeen, lang, t))
        : chat?.type === 'group'
          ? countNoun(lang, 'members', members.length || (chat.members || []).length)
          : t('channel')

  // a placeholder is hidden the moment its saved row is in the list (never shown twice)
  const isSaved = (p) => messages.some((m) => (p._savedId && m.id === p._savedId) || (!p._failed && m.senderId === user.id && !m.deletedAt && m.text === p.text && String(m.createdAt) >= new Date(Date.parse(p.createdAt) - 3000).toISOString()))
  const shownPending = pending.filter((p) => !isSaved(p))
  useEffect(() => {
    const done = pending.filter((p) => p._savedId && isSaved(p)).map((p) => p.id)
    if (done.length) setPending((cur) => cur.filter((p) => !done.includes(p.id)))
  }, [messages, pending])
  const allMessages = messages.concat(shownPending)

  /* Where the unread stretch starts: the first message from someone else that is
     newer than the read mark this device had when the conversation was opened. */
  const firstUnreadIdx = useMemo(() => {
    const slot = startReadRef.current
    if (!slot || slot.chatId !== id || slot.mark === null || slot.mark === undefined) return -1
    const mark = slot.mark
    for (let i = 0; i < allMessages.length; i++) {
      const m = allMessages[i]
      if (m.senderId === user.id || m._pending) continue
      if (String(m.createdAt || '') > mark) return i
    }
    return -1
  }, [allMessages, id, user.id])

  const Back = dir === 'rtl' ? ArrowRight : ArrowLeft

  if (notFound) {
    return (
      <div className="h-full flex flex-col items-center justify-center app-bg gap-3">
        <Lock size={28} className="dim" />
        <p className="txt">{t('noResults')}</p>
        <button onClick={() => nav('/chats')} className="text-sm brand-txt">{t('chats')}</button>
      </div>
    )
  }

  return (
    <div className={'h-full flex flex-col relative ' + wall}>
      <header className="shrink-0 surface backdrop-blur border-b border-line pt-[var(--sat)]">
        <div className="w-full px-2 h-16 flex items-center gap-2 max-w-4xl mx-auto">
          <button onClick={() => nav('/chats')} className="p-2 rounded-full tap hover:surface-2">
            <Back size={22} className="txt" />
          </button>
          <button onClick={() => setInfoOpen(true)} className="flex items-center gap-2.5 min-w-0 flex-1 text-start">
            <Avatar name={display.name} url={display.avatar} size={40} online={!!inChatOnline} />
            <span className="min-w-0">
              <span className="block txt font-bold truncate text-[15px]">{display.name}{chat?.type === 'dm' ? <Verified id={display.otherId} /> : null}</span>
              <span className={'block text-[11px] truncate ' + (typingPeers.length || inChatOnline ? 'brand-txt' : 'dim')}>
                {statusLine}
              </span>
            </span>
          </button>
          {chat?.type === 'dm' && display.otherId && !blocked ? (
            <>
              <button aria-label={t('voiceCall')} onClick={() => calls.startCall(chat, display.otherId, display.name, 'audio')} className="p-2 rounded-full tap hover:surface-2"><Phone size={20} className="txt" /></button>
              <button aria-label={t('videoCall')} onClick={() => calls.startCall(chat, display.otherId, display.name, 'video')} className="p-2 rounded-full tap hover:surface-2"><VideoIcon size={21} className="txt" /></button>
            </>
          ) : null}
          <button
            onClick={() => {
              const next = !searchOpen
              setSearchOpen(next)
              // closing the bar must show the whole conversation again, not the last hits
              if (!next) setSearchQ('')
            }}
            className="p-2 rounded-full tap hover:surface-2"
          >
            <Search size={19} className={searchOpen ? 'brand-txt' : 'dim'} />
          </button>
          <button onClick={() => setInfoOpen(true)} className="p-2 -me-1 rounded-full tap hover:surface-2">
            <MoreVertical size={19} className="dim" />
          </button>
        </div>
        <div className="h-[2px] brand-grad opacity-50" />
        {searchOpen && (
          <div className="px-3 py-2 fade border-b border-line">
            <div className="flex items-center gap-2 surface-2 rounded-2xl px-3 py-2 border border-line">
              <Search size={15} className="dim" />
              <input
                autoFocus
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={t('searchInChat')}
                className="bg-transparent outline-none flex-1 txt text-sm"
              />
              {searchQ ? <button onClick={() => setSearchQ('')}><X size={15} className="dim" /></button> : null}
            </div>
            {searchQ.trim().length >= 2 && (
              <p className="dim text-[11px] px-1 pt-1.5">
                {searchLoading ? t('loading') : t('searchHits', { n: (searchHits || []).length })}
              </p>
            )}
          </div>
        )}
        {pinned && !pinned.hidden ? (
          <button
            onClick={() => {
              const el = document.getElementById('msg-' + pinned.messageId)
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }}
            className="w-full flex items-center gap-2 px-4 py-2 border-b border-line surface-2 text-start tap"
          >
            <Pin size={13} className="brand-txt shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] brand-txt font-bold">{t('pinnedMessage')}</span>
              <span className="block text-[12px] txt truncate">{pinned.text}</span>
            </span>
            <span
              onClick={(e) => { e.stopPropagation(); unpinMessage(chat) }}
              className="p-1 rounded-full"
            >
              <X size={13} className="dim" />
            </span>
          </button>
        ) : null}
      </header>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          const near = el.scrollHeight - el.scrollTop - el.clientHeight < 90
          setShowJump(!near)
        }}
        className="flex-1 min-h-0 overflow-y-auto px-3 py-3"
      >
        <div className="max-w-3xl mx-auto w-full space-y-2">
          <div className="text-center pb-2">
            <button onClick={loadOlder} disabled={loadingOlder} className="text-[11px] dim surface border border-line rounded-full px-3 py-1 tap">
              {loadingOlder ? t('loading') : '↑ ' + (lang === 'ar' ? 'الأقدم' : 'older')}
            </button>
          </div>

          {loadingMsgs && !allMessages.length && (
            <div className="flex justify-center py-10"><Loader2 size={18} className="animate-spin brand-txt" /></div>
          )}
          {!loadingMsgs && !allMessages.length && (
            <div className="text-center py-14">
              <div className="w-14 h-14 rounded-2xl surface-2 border border-line mx-auto flex items-center justify-center mb-3">
                <Sparkles size={22} className="brand-txt" />
              </div>
              <p className="dim text-sm">{searchQ.trim().length >= 2 ? t('noSearchResults') : t('noMessages')}</p>
            </div>
          )}

          {allMessages.map((m, i) => {
            const prev = allMessages[i - 1]
            const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt)
            const mine = m.senderId === user.id
            return (
              <div key={m.id} id={'msg-' + m.id}>
                {newDay && (
                  <div className="flex justify-center my-3">
                    <span className="text-[10.5px] dim surface border border-line rounded-full px-3 py-1">
                      {dayLabel(m.createdAt, lang, t)}
                    </span>
                  </div>
                )}
                {!searchQ.trim() && firstUnreadIdx === i && (
                  <div className="flex justify-center my-2">
                    <span className="text-[10.5px] brand-txt brand-soft rounded-full px-3 py-1 font-semibold">
                      {t('unreadHere')}
                    </span>
                  </div>
                )}
                {m._failed ? (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl px-3 py-2 bubble-them border border-red-500/40">
                      <p className="text-[14px] txt whitespace-pre-wrap break-words">{m.text}</p>
                      <button onClick={() => retryPending(m)} className="flex items-center gap-1 text-[11px] text-red-400 mt-1">
                        <Clock size={11} /> {t('retry')}
                      </button>
                    </div>
                  </div>
                ) : m._pending ? (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl px-3 py-2 bubble-me opacity-70">
                      <p className="text-[14px] text-white whitespace-pre-wrap break-words">{m.text}</p>
                      <p className="text-[10px] text-white/60 text-end mt-0.5">{t('sending')}</p>
                    </div>
                  </div>
                ) : (
                  <MessageBubble
                    m={{ ...m, readAt: partnerRead }}
                    mine={mine}
                    chat={chat || {}}
                    reactions={reactions || []}
                    votes={(votes || []).filter((v) => v.messageId === m.id)}
                    meId={me.id}
                    onVote={doVote}
                    showRead={showRead}
                    onAction={setActionMsg}
                    translation={translations[m.id] || ''}
                    t={t}
                    lang={lang}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>

      {showJump && (
        <button
          onClick={() => scrollDown(true)}
          className="absolute bottom-28 end-4 w-10 h-10 rounded-full surface border border-line shadow-lg flex items-center justify-center tap z-10"
        >
          <ChevronDown size={18} className="brand-txt" />
        </button>
      )}

      {sendingFile && (
        <div className="px-4 py-1.5 surface border-t border-line flex items-center gap-2 text-[12px] dim">
          <Loader2 size={13} className="animate-spin" /> {t('loading')}
        </div>
      )}

      {recording && (
        <div className="px-4 py-2 bg-[var(--surface)]/95 border-t border-line flex items-center gap-3">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500 pulse-dot" />
          <span className="txt text-sm">{t('recording')} {recSecs}s</span>
          <button onClick={() => stopRecording(false)} className="ms-auto text-xs dim px-3 py-1.5 rounded-full surface-2 tap">{t('cancel')}</button>
          <button onClick={() => stopRecording(true)} className="text-xs font-bold text-white brand-bg px-3 py-1.5 rounded-full tap">{t('stop')}</button>
        </div>
      )}

      {suspended ? (
        <div className="shrink-0 bg-[var(--surface)] border-t border-line px-4 py-4 pb-[calc(var(--sab)+1rem)] text-center">
          <p className="text-amber-400 text-sm font-bold">{t('accountSuspended')}</p>
          <p className="dim text-[11.5px] mt-1 leading-snug">{t('accountSuspendedSub')}</p>
        </div>
      ) : blocked ? (
        <div className="shrink-0 bg-[var(--surface)] border-t border-line px-4 py-4 pb-[calc(var(--sab)+1rem)] text-center">
          <p className="dim text-sm flex items-center justify-center gap-2"><Ban size={14} /> {t('blockedNotice')}</p>
          <button onClick={toggleBlock} className="mt-2 text-xs brand-txt">{t('unblock')}</button>
        </div>
      ) : blockedBy ? (
        <div className="shrink-0 bg-[var(--surface)] border-t border-line px-4 py-4 pb-[calc(var(--sab)+1rem)] text-center">
          <p className="dim text-sm flex items-center justify-center gap-2"><Ban size={14} /> {t('blockedByNotice')}</p>
        </div>
      ) : (
        <div className="shrink-0 surface backdrop-blur border-t border-line pb-[calc(var(--sab)+0.5rem)] pt-2 px-2">
          {(replyTo || editing) && (
            <div className="flex items-center gap-2 px-2 pb-2 max-w-3xl mx-auto">
              <div className="flex-1 border-s-2 border-[var(--brand)] ps-2 min-w-0">
                <p className="text-[11px] brand-txt font-semibold truncate">
                  {editing ? t('edit') : (replyTo?.senderName || '')}
                </p>
                <p className="text-[11px] dim truncate">{editing ? editing.text : preview(replyTo)}</p>
              </div>
              <button onClick={() => { setReplyTo(null); setEditing(null); setText('') }}>
                <X size={16} className="dim" />
              </button>
            </div>
          )}

          {showEmoji && (
            <div>
              <div className="flex gap-2 mx-2 mb-1">
                <button onClick={() => setTray('emoji')} className={'text-xs px-3 py-1 rounded-full tap ' + (tray === 'emoji' ? 'brand-bg text-white' : 'surface-2 dim')}>{lang === 'ar' ? 'إيموجي' : 'Emoji'}</button>
                <button onClick={() => setTray('stickers')} className={'text-xs px-3 py-1 rounded-full tap ' + (tray === 'stickers' ? 'brand-bg text-white' : 'surface-2 dim')}>{lang === 'ar' ? 'ملصقات' : 'Stickers'}</button>
              </div>
              {tray === 'stickers' ? (
                <StickerTray onSend={sendSticker} />
              ) : (
            <div className="surface-2 border border-line rounded-2xl p-2 mb-2 mx-1 grid grid-cols-8 gap-1 max-h-40 overflow-y-auto max-w-3xl">
              {EMOJIS.map((e) => (
                <button key={e} onClick={() => onTextChange(text + e)} className="text-xl py-1 rounded-lg hover:bg-[var(--surface)]">
                  {e}
                </button>
              ))}
            </div>
              )}
            </div>
          )}

          <div className="flex items-end gap-1.5 max-w-3xl mx-auto">
            <button onClick={() => setShowEmoji((v) => !v)} className="p-2.5 rounded-full tap hover:surface-2">
              <Smile size={21} className={showEmoji ? 'brand-txt' : 'dim'} />
            </button>
            <div className="flex-1 surface-2 rounded-3xl border border-line px-3 py-2 flex items-end">
              <textarea
                ref={textRef}
                value={text}
                onChange={(e) => onTextChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 768) { e.preventDefault(); doSend() }
                }}
                rows={1}
                placeholder={t('typeMessage')}
                className="bg-transparent outline-none flex-1 txt text-[15px] max-h-28"
                onInput={(e) => {
                  e.target.style.height = 'auto'
                  e.target.style.height = Math.min(e.target.scrollHeight, 112) + 'px'
                }}
              />
            </div>
            <button onClick={() => setAttachOpen(true)} className="p-2.5 rounded-full tap hover:surface-2">
              <Paperclip size={20} className="dim" />
            </button>
            {appSettings.aiRewrite && text.trim() && !editing ? (
              <button
                onClick={doPolish}
                disabled={polishing}
                className="p-2.5 rounded-full tap hover:surface-2 disabled:opacity-50"
                aria-label={t('polish')}
                title={t('polish')}
              >
                {polishing ? <Loader2 size={19} className="animate-spin brand-txt" /> : <Sparkles size={19} className="brand-txt" />}
              </button>
            ) : null}
            {text.trim() || editing ? (
              <button onClick={doSend} className="w-11 h-11 rounded-full brand-grad flex items-center justify-center tap shrink-0">
                <Send size={18} className="text-white" />
              </button>
            ) : (
              <button
                onClick={recording ? () => stopRecording(true) : startRecording}
                className={'w-11 h-11 rounded-full flex items-center justify-center tap shrink-0 ' + (recording ? 'bg-red-500' : 'brand-grad')}
              >
                <Mic size={18} className="text-white" />
              </button>
            )}
          </div>
        </div>
      )}

      <input ref={fileRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) sendFile(f) }} />
      <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) sendFile(f) }} />
      <input ref={vidRef} type="file" accept="video/*" className="hidden" onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 25 * 1024 * 1024) { showToast(t('tooLarge')); return } setVidDraft(f); setAttachOpen(false) }} />

      <Sheet open={pollOpen} onClose={() => setPollOpen(false)} title={t('poll')}>
        <div className="space-y-2">
          <input value={pollQ} onChange={(e) => setPollQ(e.target.value)} placeholder={t('pollQuestion')} maxLength={200} className="w-full surface border border-line rounded-2xl px-4 py-3 txt outline-none bg-transparent" />
          {pollOpts.map((o, i) => (
            <input key={i} value={o} onChange={(e) => setPollOpts((c) => c.map((x, j) => (j === i ? e.target.value : x)))} placeholder={t('pollOption') + ' ' + (i + 1)} maxLength={80} className="w-full surface border border-line rounded-2xl px-4 py-2.5 txt outline-none bg-transparent" />
          ))}
          {pollOpts.length < 6 && <button onClick={() => setPollOpts((c) => [...c, ''])} className="text-sm brand-txt tap py-1">+ {t('pollAdd')}</button>}
          <label className="flex items-center gap-2 txt text-sm"><input type="checkbox" checked={pollMulti} onChange={(e) => setPollMulti(e.target.checked)} /> {t('pollMulti')}</label>
          <button onClick={doPoll} disabled={!pollQ.trim() || pollOpts.filter((x) => x.trim()).length < 2} className="w-full brand-bg text-white font-bold rounded-2xl py-3 tap disabled:opacity-40">{t('send')}</button>
        </div>
      </Sheet>

      <Sheet open={attachOpen} onClose={() => setAttachOpen(false)} title={t('attach')}>
        <div className="grid grid-cols-3 gap-3">
          {[
            { Icon: ImageIcon, label: t('photo'), on: () => imgRef.current && imgRef.current.click() },
            { Icon: VideoIcon, label: t('video'), on: () => vidRef.current && vidRef.current.click() },
            { Icon: FileText, label: t('document'), on: () => fileRef.current && fileRef.current.click() },
            { Icon: MapPin, label: t('location'), on: sendLocation },
            { Icon: BarChart3, label: t('poll'), on: () => { setAttachOpen(false); setPollOpen(true) } },
          ].map(({ Icon, label, on }) => (
            <button key={label} onClick={on} className="flex flex-col items-center gap-2 p-4 rounded-2xl surface-2 tap">
              <Icon size={22} className="brand-txt" />
              <span className="text-xs txt">{label}</span>
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet open={!!vidDraft} onClose={() => { setVidDraft(null); setVidErr(false) }} title={t('video')}>
        {vidDraft && (
          <div>
            <video src={URL.createObjectURL(vidDraft)} onLoadedMetadata={() => setVidErr(false)} onError={() => setVidErr(true)} controls playsInline className="w-full rounded-2xl max-h-72 bg-black" preload="metadata" />
            <p className="dim text-[11px] mt-2 truncate">{vidDraft.name} · {(vidDraft.size / 1048576).toFixed(1)} MB</p>
            {vidErr ? <p className="text-red-400 text-xs text-center mt-2">{t('badVideo')}</p> : null}
            <button
              disabled={sendingFile || vidErr}
              onClick={() => { const f = vidDraft; setVidDraft(null); setVidErr(false); sendFile(f) }}
              className="w-full brand-bg text-white text-sm font-bold rounded-xl py-2.5 mt-3 tap disabled:opacity-40"
            >
              {sendingFile ? t('loading') : t('send')}
            </button>
          </div>
        )}
      </Sheet>

      <Sheet open={!!actionMsg} onClose={() => setActionMsg(null)} title={t('messageActions')}>
        {actionMsg && (
          <div>
            <div className="flex flex-wrap gap-1.5 justify-center pb-4">
              {EMOJIS.slice(0, 20).map((e) => (
                <button key={e} onClick={() => react(actionMsg, e)} className="text-2xl p-1.5 rounded-xl hover:surface-2">
                  {e}
                </button>
              ))}
            </div>
            <div className="space-y-1">
              <button onClick={() => { setReplyTo(actionMsg); setActionMsg(null) }} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap txt">
                <Reply size={17} /> {t('reply')}
              </button>
              <button onClick={() => { setForwardMsg(actionMsg); setActionMsg(null) }} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap txt">
                <Share2 size={17} /> {t('forward')}
              </button>
              <button onClick={() => doStar(actionMsg)} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap txt">
                <Star size={17} className={starredIds[actionMsg.id] ? 'text-amber-400' : ''} />
                {starredIds[actionMsg.id] ? t('unstar') : t('star')}
              </button>
              <button onClick={() => doPin(actionMsg)} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap txt">
                <Pin size={17} /> {pinned && pinned.messageId === actionMsg.id ? t('unpin') : t('pinMessage')}
              </button>
              {actionMsg.text ? (
                <>
                  <button onClick={() => copyText(actionMsg)} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap txt">
                    <Copy size={17} /> {t('copy')}
                  </button>
                  <button onClick={() => shareMsg(actionMsg)} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap txt">
                    <Share2 size={17} /> {t('shareMsg')}
                  </button>
                  {appSettings.aiTranslate ? (
                    <button onClick={() => doTranslate(actionMsg)} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap txt">
                      {translatingId === actionMsg.id
                        ? <Loader2 size={17} className="animate-spin brand-txt" />
                        : <Languages size={17} />}
                      {translatingId === actionMsg.id ? t('translating') : translations[actionMsg.id] ? t('hideTranslation') : t('translate')}
                    </button>
                  ) : null}
                </>
              ) : null}
              {actionMsg.senderId === user.id && !actionMsg.deletedAt ? (
                <>
                  <button onClick={() => { setEditing(actionMsg); setText(actionMsg.text || ''); setActionMsg(null) }} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap txt">
                    <Pencil size={17} /> {t('edit')}
                  </button>
                  <button onClick={() => doDelete(actionMsg)} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap text-red-400">
                    <Trash2 size={17} /> {t('deleteForEveryone')}
                  </button>
                </>
              ) : (
                <button onClick={() => report(actionMsg)} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap text-red-400">
                  <Flag size={17} /> {t('report')}
                </button>
              )}
              {actionMsg.type === 'sticker' && actionMsg.mediaUrl && !actionMsg.deletedAt ? (
                <button onClick={() => doSaveSticker(actionMsg)} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap txt">
                  <Star size={17} /> {loadLib().some((x) => x.url === actionMsg.mediaUrl) ? t('stickerSaved') : t('saveSticker')}
                </button>
              ) : null}
              {!actionMsg.deletedAt ? (
                <button onClick={() => doHide(actionMsg)} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap txt">
                  <Trash2 size={17} /> {t('deleteForMe')}
                </button>
              ) : null}
            </div>
          </div>
        )}
      </Sheet>

      <Sheet open={!!forwardMsg} onClose={() => setForwardMsg(null)} title={t('forwardTo')}>
        {forwarding && <div className="flex justify-center py-3"><Loader2 size={16} className="animate-spin brand-txt" /></div>}
        <div className="space-y-1 max-h-[60vh] overflow-y-auto">
          {(allChats || []).filter((c) => c.type !== 'channel').map((c) => (
            <button
              key={c.id}
              onClick={() => doForward(c)}
              disabled={forwarding}
              className="w-full flex items-center gap-3 p-2.5 rounded-2xl tap hover:surface-2 text-start"
            >
              <Avatar name={c.title} url={c.avatarUrl} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block txt text-sm font-semibold truncate">{c.title || 'WASL'}</span>
                <span className="block dim text-[11px] truncate">{c.type === 'group' ? t('newGroup') : c.type === 'channel' ? t('channel') : t('chats')}</span>
              </span>
              <Send size={15} className="dim" />
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet open={infoOpen} onClose={() => setInfoOpen(false)} title={chat?.type === 'group' ? t('groupInfo') : t('chatInfo')}>
        <div className="flex flex-col items-center pb-4">
          <Avatar name={display.name} url={display.avatar} size={84} online={!!inChatOnline} />
          <p className="font-display text-lg font-bold txt mt-2">{display.name}</p>
          <p className="dim text-xs">{statusLine}</p>
          {chat?.description ? <p className="dim text-sm mt-2 text-center">{chat.description}</p> : null}
        </div>

        <div className="mb-3">
          <p className="dim text-xs mb-1.5">⏳ {t('disappearing')}</p>
          <div className="flex gap-1.5 flex-wrap">
            {[[0, t('off')], [3600, t('d1h')], [86400, t('d1d')], [604800, t('d7d')]].map(([sec, label]) => (
              <button key={sec} onClick={() => setDisappear(sec)} className={'px-3 py-1.5 rounded-full text-xs tap border ' + ((chat?.disappearAfter || 0) === sec ? 'brand-bg text-white border-transparent' : 'border-line txt')}>{label}</button>
            ))}
          </div>
        </div>

        {chat?.type === 'dm' && display.otherId && (
          <div className="space-y-1">
            <button onClick={() => { setInfoOpen(false); nav('/u/' + display.otherId) }} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap txt">
              <Users size={17} /> {t('profile')}
            </button>
            <button onClick={toggleBlock} className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl surface-2 tap text-red-400">
              <Ban size={17} /> {blocked ? t('unblock') : t('block')}
            </button>
          </div>
        )}

        {chat?.type === 'group' && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="dim text-xs">{countNoun(lang, 'members', members.length)}</p>
              {canManage ? (
                <button onClick={() => setAddMemberOpen(true)} className="flex items-center gap-1 text-xs brand-txt tap">
                  <UserPlus size={14} /> {t('addMembers')}
                </button>
              ) : null}
            </div>
            <div className="space-y-1 max-h-64 overflow-y-auto">
              {members.map((mem) => (
                <div key={mem.userId || mem.id} className="flex items-center gap-2.5 p-2 rounded-xl">
                  <Avatar name={mem.displayName || mem.name} url={mem.avatarUrl} size={34} />
                  <span className="min-w-0 flex-1">
                    <span className="block txt text-sm truncate">{mem.displayName || mem.name || mem.userId}</span>
                    <span className="block dim text-[11px]">{mem.role || 'member'}</span>
                  </span>
                  {(mem.role === 'owner' || mem.role === 'admin') && <ShieldCheck size={14} className="brand-txt" />}
                  {canManage && mem.userId !== user.id && mem.role !== 'owner' && (
                    mem.role === 'admin' ? (
                      <button onClick={() => demote(mem.userId)} className="text-[10px] dim px-2 py-1 rounded-full surface-2 tap">
                        {t('unadmin')}
                      </button>
                    ) : (
                      <button onClick={() => promote(mem.userId)} className="text-[10px] brand-txt px-2 py-1 rounded-full surface-2 tap">
                        {t('makeAdmin')}
                      </button>
                    )
                  )}
                </div>
              ))}
            </div>
            <button onClick={leaveGroup} className="w-full flex items-center gap-3 px-3 py-3 mt-3 rounded-2xl surface-2 tap text-red-400">
              <LogOut size={17} /> {t('leaveGroup')}
            </button>
          </div>
        )}
      </Sheet>

      {addMemberOpen && (
        <Sheet open={addMemberOpen} onClose={() => setAddMemberOpen(false)} title={t('addMembers')}>
          <PersonSearch onPick={addMembers} excludeIds={(chat?.members || []).concat(user.id)} />
        </Sheet>
      )}

      {toast && (
        <div className="fixed bottom-24 inset-x-0 flex justify-center z-50 pointer-events-none">
          <div className="surface border border-line txt text-xs px-4 py-2 rounded-full shadow-lg fade">{toast}</div>
        </div>
      )}
    </div>
  )
}
