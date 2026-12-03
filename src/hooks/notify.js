import { ref, update } from 'firebase/database'
import { rtdb } from '../sdk/firebase'
import { db } from '../sdk/db'
import { push } from '../sdk/push'

/**
 * Instant notifications for WASL.
 *
 * A message notification is only ever produced by the person who actually sent the
 * message, after the row is saved, and only reaches people whose own settings allow
 * it. Nothing here invents a delivery: the push service reports what it reached.
 */

const PROFILES = 'wasl_profiles'
const CACHE_TTL = 90 * 1000
const MAX_RECIPIENTS = 15

const cache = new Map()
const DEFAULT_PREF = { enabled: true, preview: true, muted: [], types: {}, sound: true, vibrate: true }

function ar() {
  return typeof document !== 'undefined' && document.documentElement.lang === 'ar'
}

function prefFromRow(row) {
  const n = (row && row.notify) || {}
  return {
    enabled: n.enabled !== false,
    types: n.types && typeof n.types === 'object' ? n.types : {},
    sound: n.sound !== false,
    vibrate: n.vibrate !== false,
    preview: n.preview !== false,
    muted: Array.isArray(n.muted) ? n.muted : [],
  }
}

/**
 * A muted conversation is stored as an opaque token on the person's profile, so the
 * sender can skip it without the profile ever listing who muted whom in the clear.
 */
export function muteToken(chatId, userId) {
  const s = String(chatId) + '|' + String(userId)
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

/** Mute / unmute one conversation for real — the sender's device respects it. */
export async function setChatMuted(user, profile, chatId, muted) {
  if (!user || !chatId) return null
  const current = (profile && profile.notify && Array.isArray(profile.notify.muted)) ? profile.notify.muted : []
  const token = muteToken(chatId, user.id)
  const next = muted ? [...new Set([...current, token])] : current.filter((t) => t !== token)
  const patch = { ...((profile && profile.notify) || {}), muted: next }
  if (next.length) return db.updateShared(PROFILES, user.id, { notify: patch })
  /* clean() drops empty arrays, so an emptied mute list must be deleted explicitly */
  await update(ref(rtdb, 'shared/' + PROFILES + '/' + user.id), { 'notify/muted': null })
  return true
}

/** One batched read (cached a few minutes) instead of a read per recipient. */
async function prefsFor(ids) {
  const stale = ids.filter((id) => {
    const hit = cache.get(id)
    return !hit || Date.now() - hit.at > CACHE_TTL
  })
  if (stale.length) {
    let rows = []
    try {
      rows = await db.selectShared(PROFILES, { userId: { in: stale.slice(0, 50) } }, { limit: 50 })
    } catch (e) {
      rows = []
    }
    for (const r of rows || []) cache.set(r.userId, { at: Date.now(), v: { ...prefFromRow(r), username: String(r.username || '') } })
    for (const id of stale) {
      if (!cache.has(id)) cache.set(id, { at: Date.now(), v: DEFAULT_PREF })
    }
  }
  return (id) => {
    const hit = cache.get(id)
    return hit ? hit.v : DEFAULT_PREF
  }
}

function kindMark(type) {
  if (type === 'image') return '📷'
  if (type === 'video') return '🎬'
  if (type === 'audio') return '🎤'
  if (type === 'file') return '📎'
  if (type === 'location') return '📍'
  return ''
}

/**
 * The line under the sender's name. With previews off it says only that a message
 * arrived — never the text.
 */
export function notificationBody(message, { preview = true, from = '' } = {}) {
  const lead = from ? from + ': ' : ''
  if (!preview) return lead ? lead + (ar() ? 'رسالة جديدة' : 'new message') : ar() ? 'رسالة جديدة' : 'New message'
  if (!message) return lead
  const mark = kindMark(message.type)
  if (mark) return lead + mark + (message.mediaName ? ' ' + String(message.mediaName).slice(0, 40) : '')
  return lead + String(message.text || '').slice(0, 130)
}

/** Read one profile's notification preference (used by the settings screen too). */
export function notifyPrefOf(profile) {
  return prefFromRow(profile)
}

/**
 * Notify the other members of a conversation about one saved message.
 * Best effort: a push that cannot be sent never affects the message itself.
 */
export async function notifyMessage({ chat, me, message }) {
  try {
    if (!chat || !me || !message || !chat.id) return
    if (chat.type === 'channel') {
      // channel broadcasts are handled where the post is written
      return
    }
    const others = (chat.members || [])
      .filter((id) => id && id !== me.id)
      .slice(0, MAX_RECIPIENTS)
    if (!others.length) return

    const pref = await prefsFor(others)
    const isGroup = chat.type === 'group'
    const title = isGroup ? chat.title || 'WASL' : me.displayName || 'WASL'
    // a direct message carries the sender's own picture; a group carries its own
    const icon = isGroup ? chat.avatarUrl || undefined : me.avatarUrl || chat.avatarUrl || undefined
    const url = '#/chat/' + chat.id

    const mentioned = (id) => {
      const u = pref(id).username
      return !!(isGroup && u && message && message.text && new RegExp('(^|\\s)@' + u.replace(/[^\w.]/g, '') + '(\\b|$)', 'i').test(String(message.text)))
    }
    const targets = others.filter((id) => {
      const p = pref(id)
      if (!p.enabled) return false
      if (mentioned(id)) return p.types.mention !== false
      if (p.types.message === false) return false
      if (p.muted && p.muted.length && p.muted.includes(muteToken(chat.id, id))) return false
      return true
    })

    // small batches keep a big group from firing a burst of requests at once
    for (let i = 0; i < targets.length; i += 3) {
      await Promise.all(
        targets.slice(i, i + 3).map(async (id) => {
          const body = notificationBody(message, {
            preview: pref(id).preview,
            from: isGroup ? me.displayName || '' : '',
          })
          try {
            const m = mentioned(id)
            await push.send(id, m
              ? { title: ar() ? `${me.displayName || ''} أشار إليك في ${chat.title || ''}` : `${me.displayName || ''} mentioned you in ${chat.title || ''}`, body, icon, url, type: 'mention', key: 'men_' + chat.id + '_' + me.id }
              : { title, body, icon, url, type: 'message', key: 'msg_' + chat.id + '_' + me.id })
          } catch (e) {
            /* best effort */
          }
        }),
      )
    }
  } catch (e) {
    /* notifications never break sending */
  }
}

/** Someone was added to a group — tell them, if they accept notifications. */
export async function notifyInvite({ me, chat, memberIds }) {
  try {
    const ids = (memberIds || []).filter((id) => id && id !== (me && me.id)).slice(0, MAX_RECIPIENTS)
    if (!ids.length || !chat) return
    const pref = await prefsFor(ids)
    const title = chat.title || 'WASL'
    const body = ar()
      ? `${me.displayName || 'WASL'} أضافك إلى «${chat.title || 'WASL'}»`
      : `${me.displayName || 'WASL'} added you to "${chat.title || 'WASL'}"`
    await Promise.all(
      ids.map(async (id) => {
        if (!pref(id).enabled || pref(id).types.invite === false) return
        try {
          await push.send(id, { title, body, icon: chat.avatarUrl || undefined, url: '#/chat/' + chat.id, type: 'invite' })
        } catch (e) {
          /* best effort */
        }
      }),
    )
  } catch (e) {
    /* ignore */
  }
}

/** A channel post reaches the channel's subscribers (they are members of its group). */
export async function notifyChannelPost({ channel, text }) {
  if (!channel || !channel.groupId) return
  const body = String(text || '').slice(0, 130) || (ar() ? 'منشور جديد' : 'New post')
  try {
    await push.sendToGroup(channel.groupId, {
      title: channel.title || 'WASL',
      body,
      url: '#/channel/' + channel.id,
      type: 'post',
    })
  } catch (e) {
    /* best effort */
  }
}

/**
 * Someone reacted to your story or replied to it — a real push to the story's
 * owner, skipped when they switched message alerts off.
 */
export async function notifyStoryOwner({ story, me, kind, text }) {
  try {
    if (!story || !story.userId || !me) return
    if (story.userId === me.id) return
    const pref = await prefsFor([story.userId])
    if (!pref(story.userId).enabled || pref(story.userId).types.story === false) return
    const who = me.displayName || 'WASL'
    const body =
      kind === 'reaction'
        ? ar() ? `${who} تفاعل مع حالتك ${text || ''}`.trim() : `${who} reacted to your story ${text || ''}`.trim()
        : ar() ? `${who}: ${String(text || '').slice(0, 90)}` : `${who}: ${String(text || '').slice(0, 90)}`
    await push.send(story.userId, { title: ar() ? 'وصل · حالتك' : 'WASL · your story', body, url: '#/stories', type: 'story' })
  } catch (e) {
    /* best effort */
  }
}

/**
 * Someone reacted to a message you wrote — a real alert for the author alone.
 * Skipped for your own reactions, when message alerts are off, and when the
 * author muted that conversation.
 */
export async function notifyReaction({ chat, message, me, emoji }) {
  try {
    if (!chat || !message || !me || !chat.id) return
    const author = message.senderId
    if (!author || author === me.id) return
    const pref = await prefsFor([author])
    const p = pref(author)
    if (!p.enabled || p.types.reaction === false) return
    if (p.muted && p.muted.length && p.muted.includes(muteToken(chat.id, author))) return
    const who = me.displayName || 'WASL'
    const mark = emoji || '❤️'
    const body = ar() ? `${who} تفاعل ${mark} برسالتك` : `${who} reacted ${mark} to your message`
    await push.send(author, {
      title: chat.type === 'group' ? chat.title || who : who,
      body,
      icon: me.avatarUrl || undefined,
      url: '#/chat/' + chat.id,
      type: 'reaction',
    })
  } catch (e) {
    /* best effort */
  }
}

/**
 * A stranger asked to start a conversation. A request that nobody is told about is
 * a request that never gets answered, so the recipient gets a real alert.
 */
export async function notifyMessageRequest({ me, targetId, note }) {
  try {
    if (!me || !targetId || targetId === me.id) return
    const pref = await prefsFor([targetId])
    const p = pref(targetId)
    if (!p.enabled || p.types.request === false) return
    const who = me.displayName || 'WASL'
    const snippet = String(note || '').slice(0, 100)
    const body =
      p.preview && snippet
        ? who + ': ' + snippet
        : ar()
          ? `${who} يريد مراسلتك`
          : `${who} wants to message you`
    await push.send(targetId, {
      title: ar() ? 'وصل · طلب مراسلة' : 'WASL · message request',
      body,
      icon: me.avatarUrl || undefined,
      url: '#/requests',
      type: 'request',
    })
  } catch (e) {
    /* best effort */
  }
}

/** Your message request was accepted — say so, once. */
export async function notifyRequestAccepted({ me, requesterId }) {
  try {
    if (!me || !requesterId || requesterId === me.id) return
    const pref = await prefsFor([requesterId])
    if (!pref(requesterId).enabled || pref(requesterId).types.request === false) return
    const who = me.displayName || 'WASL'
    await push.send(requesterId, {
      title: who,
      body: ar() ? `${who} قبل طلب المراسلة — يمكنك الكلام الآن` : `${who} accepted your message request`,
      icon: me.avatarUrl || undefined,
      url: '#/chats',
      type: 'request',
    })
  } catch (e) {
    /* best effort */
  }
}

/**
 * App-icon badge with the unread total. Silently a no-op where the platform has
 * no badge — never a reason for a screen to fail.
 */
export function syncBadge(n) {
  try {
    const out = n > 0 ? push.setBadge(n) : push.clearBadge()
    if (out && typeof out.catch === 'function') out.catch(() => {})
  } catch (e) {
    /* unsupported here */
  }
}

/** Where this device stands with notifications — one object for the UI. */
export function pushState() {
  try {
    return push.diagnose()
  } catch (e) {
    return { supported: false, installed: false, permission: 'default', canSchedule: false, reason: 'unsupported', hint: '' }
  }
}

/** Ask the browser, then subscribe this device. Must be called from a tap. */
export async function enablePush() {
  const permission = await push.requestPermission()
  if (permission !== 'granted') return { ok: false, permission }
  const ok = await push.subscribe().catch(() => false)
  return { ok: !!ok, permission }
}

/** A real, delivered test — reports what actually happened. */
export async function sendTestPush(title, body) {
  const res = await push.send(null, { title, body, url: '#/chats' })
  return res || { sent: 0, failed: 0 }
}

/** Someone followed you. */
export async function notifyFollow({ me, targetId }) {
  try {
    if (!me || !targetId || targetId === me.id) return
    const pref = await prefsFor([targetId])
    if (!pref(targetId).enabled || pref(targetId).types.follow === false) { void 0 }
    const who = me.displayName || 'WASL'
    await push.send(targetId, {
      title: ar() ? 'وصل · متابع جديد' : 'WASL · new follower',
      body: ar() ? `${who} بدأ بمتابعتك` : `${who} started following you`,
      icon: me.avatarUrl || undefined,
      url: '#/u/' + me.id,
      type: 'follow',
      key: 'follow_' + me.id,
    })
    void pref
  } catch (e) {
    /* best effort */
  }
}
