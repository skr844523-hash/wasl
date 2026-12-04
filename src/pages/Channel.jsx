import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowRight, ArrowLeft, Radio, Users, Send, Image as ImageIcon, Trash2, Loader2, Check, X, Pencil, Film, Smile } from 'lucide-react'
import StickerTray from '../components/StickerTray'
import Avatar from '../components/Avatar'
import { db } from '../sdk/db'
import { social } from '../sdk/social'
import { useLiveShared } from '../sdk/useLive'
import { useI18n, countNoun } from '../hooks/ui'
import { useSession } from '../hooks/session'
import { C, clockLabel, dayLabel, dayKey, safe, subscribeChannel, uploadMedia } from '../hooks/wasl'
import { notifyChannelPost } from '../hooks/notify'

export default function Channel() {
  const { id } = useParams()
  const nav = useNavigate()
  const { t, lang, dir } = useI18n()
  const { user } = useSession()
  const [channel, setChannel] = useState(null)
  const [canPost, setCanPost] = useState(false)
  const [subscribed, setSubscribed] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState('')
  const [failed, setFailed] = useState(false)
  const [editingPost, setEditingPost] = useState(null)
  const imgRef = useRef(null)
  const vidRef = useRef(null)
  const [tray, setTray] = useState(false)

  const { data: postsRaw, loading } = useLiveShared(C.posts, { filters: { channelId: id }, order: '-createdAt', limit: 60 })
  const posts = useMemo(() => (postsRaw || []).slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))), [postsRaw])

  useEffect(() => {
    let alive = true
    ;(async () => {
      const row = await safe(db.getShared(C.channels, id))
      if (!alive) return
      if (!row) { setFailed(true); return }
      setChannel(row)
      if (row.groupId) {
        const admin = await safe(social.canAdmin(row.groupId), false)
        if (alive) setCanPost(!!admin || row.ownerId === user.id)
      }
      /* point read, not a filtered query: private paths have no .indexOn, so an
         orderByChild query is refused and the sub state silently read as false */
      const mine = await safe(db.get(C.subs, 's_' + row.id), null)
      if (alive && mine) setSubscribed(true)
    })()
    return () => { alive = false }
  }, [id, user.id])

  const notify = (m) => { setToast(m); setTimeout(() => setToast(''), 1800) }

  const join = async () => {
    if (!channel) return
    try {
      await subscribeChannel(channel)
      setSubscribed(true)
      notify(t('subscribed'))
    } catch (e) { notify(t('error')) }
  }

  const publish = async (file) => {
    if (!channel) return
    setBusy(true)
    try {
      if (editingPost) {
        await db.updateShared(
          C.posts,
          editingPost.id,
          { text: text.trim(), editedAt: new Date().toISOString() },
          channel.groupId,
        )
        setEditingPost(null)
        setText('')
        notify(t('saved'))
        return
      }
      let mediaUrl = ''
      let mediaType = ''
      if (file && file.mediaUrl) {
        // sticker straight from the tray
        mediaUrl = file.mediaUrl
        mediaType = 'sticker'
      } else if (file) {
        mediaType = String(file.type || '').startsWith('video/') ? 'video' : 'image'
        const up = await uploadMedia(file)
        mediaUrl = up.url
      }
      if (!text.trim() && !mediaUrl) { setBusy(false); return }
      await db.insertShared(
        C.posts,
        { channelId: channel.id, text: text.trim(), mediaUrl, mediaType, authorId: user.id, authorName: channel.title },
        undefined,
        { groupId: channel.groupId, visibleTo: channel.isPublic ? 'public' : 'group' },
      )
      setText('')
      await safe(db.incrementShared(C.channels, channel.id, 'posts', 1), null)
      notifyChannelPost({ channel, text: text.trim() })
    } catch (e) {
      notify(e.code === 'TOO_LARGE' ? t('tooLarge') : t('error'))
    } finally { setBusy(false) }
  }

  /* leaving a channel is the one way out of a subscription — without it a person
     stays subscribed forever and keeps receiving its posts */
  const leave = async () => {
    if (!channel || channel.ownerId === user.id) return
    if (typeof window !== 'undefined' && !window.confirm(t('unsubscribeConfirm'))) return
    const left = await safe(social.leaveGroup(channel.groupId), null)
    if (left === null) { notify(t('error')); return }
    await safe(db.delete('wasl_subs', 's_' + channel.id), null)
    await safe(db.incrementShared(C.channels, channel.id, 'subscribers', -1), null)
    setSubscribed(false)
    notify(t('unsubscribed'))
  }

  const removePost = async (p) => {
    const ok = await safe(db.deleteShared(C.posts, p.id, channel?.groupId), false)
    if (!ok) { notify(t('error')); return }
    // the counter follows the real post list instead of drifting upward forever
    await safe(db.incrementShared(C.channels, channel.id, 'posts', -1), null)
    notify(t('done'))
  }

  const Back = dir === 'rtl' ? ArrowRight : ArrowLeft

  if (failed) {
    return (
      <div className="h-full flex flex-col items-center justify-center app-bg gap-3">
        <Radio size={28} className="dim" />
        <p className="txt">{t('noChannels')}</p>
        <button onClick={() => nav('/discover')} className="text-sm brand-txt">{t('discover')}</button>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col app-bg">
      <header className="shrink-0 surface border-b border-line pt-[var(--sat)]">
        <div className="px-2 h-16 flex items-center gap-2">
          <button onClick={() => nav('/discover')} className="p-2 rounded-full tap hover:bg-[var(--surface2)]">
            <Back size={22} className="txt" />
          </button>
          <div className="w-10 h-10 rounded-2xl surface-2 border border-line flex items-center justify-center shrink-0">
            <Radio size={18} className="brand-txt" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="txt font-bold truncate text-[15px]">{channel?.title || '…'}</p>
            <p className="dim text-[11px] truncate">
              @{channel?.handle || 'channel'} · {countNoun(lang, 'subscribers', channel?.subscribers || 0)}
            </p>
          </div>
          {channel && channel.ownerId !== user.id && !subscribed && (
            <button onClick={join} className="brand-bg text-white text-xs font-bold rounded-full px-3.5 py-2 tap">{t('subscribe')}</button>
          )}
          {subscribed && <span className="text-[11px] brand-txt flex items-center gap-1"><Check size={13} /> {t('subscribed')}</span>}
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3">
        <div className="max-w-2xl mx-auto w-full space-y-2.5">
          {channel?.description ? (
            <div className="surface border border-line rounded-2xl p-3">
              <p className="dim text-sm">{channel.description}</p>
            </div>
          ) : null}

          {loading && <div className="flex justify-center py-8"><Loader2 size={18} className="animate-spin brand-txt" /></div>}
          {!loading && !posts.length && <p className="text-center dim text-sm py-10">{t('noPosts') || t('noStories')}</p>}

          {posts.map((p, i) => {
            const prev = posts[i - 1]
            const newDay = !prev || dayKey(prev.createdAt) !== dayKey(p.createdAt)
            return (
              <div key={p.id}>
                {newDay && (
                  <div className="flex justify-center my-2">
                    <span className="text-[10.5px] dim surface border border-line rounded-full px-3 py-1">
                      {dayLabel(p.createdAt, lang, t)}
                    </span>
                  </div>
                )}
                <article className="surface border border-line rounded-2xl overflow-hidden">
                  {p.mediaUrl && p.mediaType === 'video' ? (
                    <video src={p.mediaUrl} controls preload="metadata" className="w-full max-h-80 bg-black" />
                  ) : p.mediaUrl && p.mediaType === 'sticker' ? (
                    <div className="flex justify-center py-2"><img src={p.mediaUrl} alt="" className="w-36 h-36 object-contain" onError={(e) => { e.currentTarget.style.display = 'none' }} /></div>
                  ) : p.mediaUrl ? (
                    <img
                      src={p.mediaUrl}
                      alt=""
                      className="w-full max-h-80 object-cover"
                      loading="lazy"
                      onError={(e) => { e.currentTarget.style.display = 'none' }}
                    />
                  ) : null}
                  <div className="p-3">
                    {p.text ? <p className="txt text-[14.5px] whitespace-pre-wrap break-words select-text">{p.text}</p> : null}
                    <div className="flex items-center gap-2 mt-1.5">
                      <span className="dim text-[10px]">{clockLabel(p.createdAt, lang)}</span>
                      {p.editedAt ? <span className="text-[10px] dim">{t('edited')}</span> : null}
                      {canPost && (
                        <span className="ms-auto flex items-center gap-1">
                          <button
                            onClick={() => { setEditingPost(p); setText(p.text || '') }}
                            className="p-1.5 rounded-full tap"
                            aria-label={t('edit')}
                          >
                            <Pencil size={13} className="dim" />
                          </button>
                          <button onClick={() => removePost(p)} className="p-1.5 rounded-full tap" aria-label={t('delete')}>
                            <Trash2 size={13} className="dim" />
                          </button>
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              </div>
            )
          })}
        </div>
      </div>

      {canPost ? (
        <div className="shrink-0 surface border-t border-line px-2 pt-2 pb-[calc(var(--sab)+0.5rem)]">
          {editingPost ? (
            <div className="max-w-2xl mx-auto w-full flex items-center gap-2 pb-2 px-1">
              <span className="text-[11.5px] brand-txt font-semibold flex-1 truncate">{t('edit')}</span>
              <button onClick={() => { setEditingPost(null); setText('') }} className="p-1 rounded-full tap">
                <X size={14} className="dim" />
              </button>
            </div>
          ) : null}
          <div className="max-w-2xl mx-auto w-full flex items-end gap-1.5">
            <button onClick={() => imgRef.current && imgRef.current.click()} className="p-2.5 rounded-full tap hover:bg-[var(--surface2)]">
              <ImageIcon size={20} className="dim" />
            </button>
            <button onClick={() => vidRef.current && vidRef.current.click()} className="p-2.5 rounded-full tap hover:bg-[var(--surface2)]">
              <Film size={20} className="dim" />
            </button>
            <button onClick={() => setTray((v) => !v)} className="p-2.5 rounded-full tap hover:bg-[var(--surface2)]">
              <Smile size={20} className="dim" />
            </button>
            <div className="flex-1 surface-2 rounded-3xl border border-line px-3 py-2">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={1}
                placeholder={t('newPost')}
                className="bg-transparent outline-none w-full txt text-[15px] max-h-28"
              />
            </div>
            <button
              onClick={() => publish(null)}
              disabled={busy}
              className="w-11 h-11 rounded-full brand-bg flex items-center justify-center tap shrink-0 disabled:opacity-50"
            >
              {busy ? <Loader2 size={17} className="animate-spin text-white" /> : <Send size={17} className="text-white" />}
            </button>
          </div>
          <input
            ref={imgRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) publish(f) }}
          />
          <input
            ref={vidRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) publish(f) }}
          />
          {tray ? (
            <div className="max-w-2xl mx-auto w-full">
              <StickerTray onSend={(s) => { if (s && s.text) setText((cur) => (cur + ' ' + s.text).trim()); else if (s && s.mediaUrl) publish({ mediaUrl: s.mediaUrl }); setTray(false) }} />
            </div>
          ) : null}
        </div>
      ) : (
        <div className="shrink-0 surface border-t border-line px-4 py-3 pb-[calc(var(--sab)+0.75rem)] flex items-center justify-center gap-3">
          <p className="dim text-xs flex items-center gap-2">
            <Users size={13} /> {t('posts')} · {posts.length}
          </p>
          {subscribed && channel && channel.ownerId !== user.id && (
            <button onClick={leave} className="text-[11px] text-red-400 surface-2 border border-line px-3 py-1.5 rounded-full tap">
              {t('unsubscribe')}
            </button>
          )}
        </div>
      )}

      {toast && (
        <div className="fixed bottom-24 inset-x-0 flex justify-center z-50 pointer-events-none">
          <div className="surface border border-line txt text-xs px-4 py-2 rounded-full shadow-lg fade">{toast}</div>
        </div>
      )}
    </div>
  )
}
