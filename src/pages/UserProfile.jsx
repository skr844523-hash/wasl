import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { ArrowRight, ArrowLeft, MessageCircle, UserPlus, Ban, Flag, Loader2, Share2, QrCode, Copy } from 'lucide-react'
import Avatar from '../components/Avatar'
import Sheet from '../components/Sheet'
import { db } from '../sdk/db'
import { useI18n, countNoun } from '../hooks/ui'
import { useSession } from '../hooks/session'
import { useOnline } from '../hooks/presence'
import { useLiveShared } from '../sdk/useLive'
import { WEB_URL } from '../hooks/invite'
import Verified from '../components/Verified'
import {
  C, addContact as saveContact, dmErrorText, hasPendingRequest, lastSeenLabel, openDm, privacyOf, safe,
  sendMessageRequest, submitReport, followUser, unfollowUser, setBlock, unsetBlock, findDmChat,
} from '../hooks/wasl'

export default function UserProfile() {
  const { id } = useParams()
  const nav = useNavigate()
  const { t, lang, dir } = useI18n()
  const { user, profile } = useSession()
  const online = useOnline()
  const [person, setPerson] = useState(null)
  const [loading, setLoading] = useState(true)
  const [isContact, setIsContact] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [toast, setToast] = useState('')
  const [requested, setRequested] = useState(false)
  const [requestBusy, setRequestBusy] = useState(false)
  const { data: followers } = useLiveShared(C.follows, { filters: { targetId: id } })
  const { data: following } = useLiveShared(C.follows, { filters: { followerId: id } })
  const isFollowing = (followers || []).some((f) => f.followerId === user.id)
  const [followBusy, setFollowBusy] = useState(false)
  const { data: theirStories } = useLiveShared(C.stories, { filters: { userId: id } })
  const { data: myViews } = useLiveShared(C.storyViews, { filters: { userId: user.id } })
  const liveStoryRows = (theirStories || []).filter((s) => !s.expiresAt || new Date(s.expiresAt).getTime() > Date.now())
  const seenIds = new Set((myViews || []).map((v) => v.storyId))
  const hasStory = liveStoryRows.length > 0
  const storyUnseen = liveStoryRows.some((s) => !seenIds.has(s.id))
  const [listOpen, setListOpen] = useState(null)
  const [listPeople, setListPeople] = useState({})
  const followsMe = (following || []).some((f) => f.targetId === user.id)
  const { data: myFollowing } = useLiveShared(C.follows, { filters: { followerId: user.id } })
  const myFollowIds = new Set((myFollowing || []).map((f) => f.targetId))
  const mutual = (followers || []).filter((f) => myFollowIds.has(f.followerId) && f.followerId !== user.id).length
  useEffect(() => {
    if (!listOpen) return undefined
    const ids = (listOpen === 'followers' ? followers : following || []).map((f) => (listOpen === 'followers' ? f.followerId : f.targetId)).filter((x) => !listPeople[x])
    if (!ids.length) return undefined
    let alive = true
    safe(db.selectShared(C.profiles, { userId: { in: ids.slice(0, 100) } }, { limit: 100 }), []).then((rows) => {
      if (!alive) return
      const m = {}
      for (const r of rows || []) m[r.userId] = r
      setListPeople((c) => ({ ...c, ...m }))
    })
    return () => { alive = false }
  }, [listOpen, (followers || []).length, (following || []).length])
  const toggleFollow = async () => {
    setFollowBusy(true)
    try {
      if (isFollowing) await unfollowUser(user.id, id)
      else await followUser({ ...user, displayName: profile?.displayName || user.displayName, avatarUrl: profile?.avatarUrl || user.avatarUrl }, id)
    } catch (e) { /* the live list shows the real state */ }
    setFollowBusy(false)
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      const [p, contacts, blocks] = await Promise.all([
        safe(db.getShared(C.profiles, id)),
        safe(db.select(C.contacts, { userId: id }, { limit: 5 }), []),
        safe(db.select(C.blocked, { userId: id }, { limit: 5 }), []),
      ])
      if (!alive) return
      setPerson(p)
      setIsContact(!!(contacts || []).length)
      setBlocked(!!(blocks || []).length)
      setLoading(false)
      // a request already sent must still read as sent when the page is reopened
      const waiting = await safe(hasPendingRequest(user.id, id), false)
      if (alive && waiting) setRequested(true)
    })()
    return () => { alive = false }
  }, [id, user.id])

  const notify = (m) => { setToast(m); setTimeout(() => setToast(''), 2200) }

  /* their setting decides the door: an open chat, or a request they must approve */
  const needsRequest = privacyOf(person).messages === 'requests' && !isContact

  const message = async () => {
    if (needsRequest) {
      setRequestBusy(true)
      try {
        const out = await sendMessageRequest(
          { id: user.id, displayName: profile?.displayName, avatarUrl: profile?.avatarUrl },
          { userId: person.userId, displayName: person.displayName, avatarUrl: person.avatarUrl },
        )
        if (out && out.chat && out.chat.id) nav('/chat/' + out.chat.id)
        else {
          setRequested(true)
          notify(t('requestSent'))
        }
      } catch (e) {
        notify(dmErrorText(e && e.code, t))
      } finally {
        setRequestBusy(false)
      }
      return
    }
    try {
      const chat = await openDm(
        { id: user.id, displayName: profile?.displayName, avatarUrl: profile?.avatarUrl },
        { userId: person.userId, displayName: person.displayName, avatarUrl: person.avatarUrl },
      )
      nav('/chat/' + chat.id)
    } catch (e) { notify(dmErrorText(e && e.code, t)) }
  }

  const toggleContact = async () => {
    if (isContact) {
      const rows = await safe(db.select(C.contacts, { userId: id }, { limit: 5 }), [])
      for (const r of rows || []) await safe(db.delete(C.contacts, r.id), null)
      setIsContact(false)
    } else {
      await safe(saveContact(id, person.displayName), null)
      setIsContact(true)
      notify(t('contactAdded'))
    }
  }

  const toggleBlock = async () => {
    const dmChat = await findDmChat(id)
    if (blocked) {
      await unsetBlock(user.id, { userId: id, displayName: person && person.displayName }, dmChat)
      setBlocked(false)
    } else {
      await setBlock(user.id, { userId: id, displayName: person && person.displayName }, dmChat)
      setBlocked(true)
    }
  }

  const report = async () => {
    try {
      await submitReport({ id: user.id, displayName: profile?.displayName }, {
        targetType: 'user',
        targetId: id,
        targetName: person?.displayName,
        reason: 'user_report',
      })
      notify(t('reportSent'))
    } catch (e) { notify(t('error')) }
  }

  const appUrl = WEB_URL
  const profileUrl = appUrl + '/#/u/' + id

  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'WASL', text: person?.displayName || '', url: profileUrl })
      else { await navigator.clipboard.writeText(profileUrl); notify(t('copied')) }
    } catch (e) { /* dismissed */ }
  }

  const Back = dir === 'rtl' ? ArrowRight : ArrowLeft

  if (loading) {
    return <div className="h-full flex items-center justify-center app-bg"><Loader2 size={20} className="animate-spin brand-txt" /></div>
  }

  if (!person) {
    return (
      <div className="h-full flex flex-col items-center justify-center app-bg gap-3">
        <p className="txt">{t('noResults')}</p>
        <button onClick={() => nav('/contacts')} className="text-sm brand-txt">{t('contacts')}</button>
      </div>
    )
  }

  const pv = privacyOf(person)
  const canSeePhoto = pv.photo !== false
  const canSeeBio = pv.bio !== false
  const canSeeLastSeen = pv.lastSeen !== false
  const isMe = person.userId === user.id

  return (
    <div className="h-full flex flex-col app-bg chat-wall">
      <header className="shrink-0 surface backdrop-blur border-b border-line pt-[var(--sat)]">
        <div className="max-w-2xl mx-auto w-full px-3 h-14 flex items-center gap-2">
          <button onClick={() => nav(-1)} className="p-2 rounded-full tap hover:surface-2">
            <Back size={20} className="txt" />
          </button>
          <h1 className="font-display font-bold txt flex-1">{t('profile')}</h1>
          <button onClick={share} className="p-2 rounded-full tap hover:surface-2" aria-label={t('share')}>
            <Share2 size={18} className="dim" />
          </button>
          <button onClick={() => setQrOpen(true)} className="p-2 rounded-full tap hover:surface-2" aria-label={t('myQR')}>
            <QrCode size={18} className="dim" />
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-2xl mx-auto w-full px-4 py-8 flex flex-col items-center pb-[calc(var(--sab)+2rem)]">
          {canSeePhoto && person.coverUrl ? (
            <div className="w-full h-40 rounded-3xl overflow-hidden border border-line mb-[-2.75rem] rise">
              <img src={person.coverUrl} alt="" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.parentElement.style.display = 'none' }} />
            </div>
          ) : null}
          <div className={'rise' + (canSeePhoto && person.coverUrl ? ' relative z-10' : '')}>
            {hasStory ? (
              <button onClick={() => nav('/stories?u=' + id)} className="tap rounded-full" aria-label="story">
                <Avatar name={person.displayName} url={canSeePhoto ? person.avatarUrl : ''} size={104} ring={storyUnseen ? true : 'seen'} />
              </button>
            ) : (
              <Avatar name={person.displayName} url={canSeePhoto ? person.avatarUrl : ''} size={104} online={online.has(person.userId) && pv.online !== false} />
            )}
          </div>
          <h2 className="font-display text-2xl font-extrabold txt mt-3 rise">{person.displayName}<Verified id={person.userId} size={20} /></h2>
          <p className="dim text-sm">@{person.username}</p>

          {person.bio ? (
            <p className="txt text-sm text-center mt-3 max-w-sm leading-relaxed">
              {canSeeBio ? person.bio : <span className="dim italic">{t('hiddenByPrivacy')}</span>}
            </p>
          ) : null}

          <div className="flex gap-6 mt-3 txt text-sm">
            <button onClick={() => setListOpen('followers')} className="tap"><b>{(followers || []).length}</b> <span className="dim">{t('followers')}</span></button>
            <button onClick={() => setListOpen('following')} className="tap"><b>{(following || []).length}</b> <span className="dim">{t('followingN')}</span></button>
          </div>
          {!isMe && (followsMe || mutual > 0) ? (
            <div className="flex gap-2 mt-2 flex-wrap justify-center">
              {followsMe ? <span className="surface-2 txt text-[11px] px-2.5 py-1 rounded-full">{t('followsYou')}</span> : null}
              {mutual > 0 ? <span className="surface-2 dim text-[11px] px-2.5 py-1 rounded-full">{countNoun(lang, 'mutual', mutual)}</span> : null}
            </div>
          ) : null}

          <p className="dim text-[11px] mt-2">
            {online.has(person.userId) && pv.online !== false
              ? t('online')
              : canSeeLastSeen
                ? lastSeenLabel(person.lastSeen, lang, t)
                : t('offline')}
          </p>

          {!isMe && (
            <>
              <div className="flex gap-2 mt-6 w-full max-w-sm">
                <button
                  onClick={message}
                  disabled={blocked || requested || requestBusy}
                  className="flex-1 flex items-center justify-center gap-2 brand-grad text-white font-bold rounded-2xl py-3 tap disabled:opacity-50"
                >
                  {requestBusy ? <Loader2 size={17} className="animate-spin" /> : <MessageCircle size={17} />}
                  <span className="text-sm">
                    {requested ? t('requestPending') : needsRequest ? t('sendRequest') : t('startChatting')}
                  </span>
                </button>
                <button onClick={toggleFollow} disabled={followBusy} className={'flex items-center justify-center gap-2 border border-line font-bold rounded-2xl px-4 py-3 tap ' + (isFollowing ? 'surface txt' : 'surface-2 brand-txt')}>
                  <span className="text-sm">{isFollowing ? t('unfollow') : t('follow')}</span>
                </button>
                <button onClick={toggleContact} className="flex items-center justify-center gap-2 surface border border-line txt font-bold rounded-2xl px-4 py-3 tap">
                  <UserPlus size={17} className={isContact ? 'brand-txt' : ''} />
                  <span className="text-sm">{isContact ? t('removeContact') : t('addToContacts')}</span>
                </button>
              </div>

              <div className="flex gap-2 mt-3 w-full max-w-sm">
                <button onClick={toggleBlock} className="flex-1 flex items-center justify-center gap-2 surface border border-line text-red-400 text-sm font-semibold rounded-2xl py-2.5 tap">
                  <Ban size={15} /> {blocked ? t('unblock') : t('block')}
                </button>
                <button onClick={report} className="flex-1 flex items-center justify-center gap-2 surface border border-line text-red-400 text-sm font-semibold rounded-2xl py-2.5 tap">
                  <Flag size={15} /> {t('report')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <Sheet open={!!listOpen} onClose={() => setListOpen(null)} title={listOpen === 'followers' ? t('followers') : t('followingN')}>
        {(() => {
          const rows = (listOpen === 'followers' ? followers : following) || []
          const ids = rows.map((f) => (listOpen === 'followers' ? f.followerId : f.targetId))
          if (!ids.length) return <p className="dim text-sm text-center py-6">{listOpen === 'followers' ? t('noFollowers') : t('noFollowing')}</p>
          return (
            <div className="flex flex-col gap-1 max-h-[60vh] overflow-y-auto">
              {ids.map((pid) => {
                const pp = listPeople[pid]
                return (
                  <button key={pid} onClick={() => { setListOpen(null); nav('/u/' + pid) }} className="flex items-center gap-3 p-2 rounded-2xl tap hover:surface-2 text-start">
                    <Avatar name={pp ? pp.displayName : '?'} url={pp ? pp.avatarUrl : ''} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="block txt font-semibold truncate text-sm">{pp ? pp.displayName : '...'}<Verified id={pid} size={13} /></span>
                      {pp && pp.username ? <span className="block dim text-xs truncate">@{pp.username}</span> : null}
                    </span>
                  </button>
                )
              })}
            </div>
          )
        })()}
      </Sheet>

      <Sheet open={qrOpen} onClose={() => setQrOpen(false)} title={t('myQR')}>
        <div className="flex flex-col items-center">
          <div className="bg-white p-4 rounded-3xl">
            <QRCodeSVG value={profileUrl} size={190} bgColor="#ffffff" fgColor="#07130f" level="M" />
          </div>
          <p className="font-display font-bold txt mt-3 text-lg">{person.displayName}</p>
          <p className="dim text-sm">@{person.username}</p>
          <p className="dim text-[11px] mt-1 text-center">{t('scanHint')}</p>
          <div className="flex gap-2 mt-4 w-full">
            <button onClick={share} className="flex-1 flex items-center justify-center gap-2 brand-grad text-white font-bold rounded-2xl py-3 tap">
              <Share2 size={16} /> {t('share')}
            </button>
            <button
              onClick={async () => { try { await navigator.clipboard.writeText(profileUrl); notify(t('copied')) } catch (e) { /* ignore */ } }}
              className="flex-1 flex items-center justify-center gap-2 surface-2 border border-line txt font-bold rounded-2xl py-3 tap"
            >
              <Copy size={16} /> {t('copyLink')}
            </button>
          </div>
        </div>
      </Sheet>

      {toast && (
        <div className="fixed bottom-8 inset-x-0 flex justify-center z-50 pointer-events-none">
          <div className="surface border border-line txt text-xs px-4 py-2 rounded-full shadow-lg fade max-w-[85%] text-center">{toast}</div>
        </div>
      )}
    </div>
  )
}
