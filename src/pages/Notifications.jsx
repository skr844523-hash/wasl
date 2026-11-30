import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Bell, MessageCircle, UserPlus, Users, AtSign, Heart, Shield, Megaphone } from 'lucide-react'
import Avatar from '../components/Avatar'
import { db } from '../sdk/db'
import { useLiveShared } from '../sdk/useLive'
import { useI18n } from '../hooks/ui'
import { useSession } from '../hooks/session'
import { C, safe } from '../hooks/wasl'

const ICONS = { message: MessageCircle, request: Shield, follow: UserPlus, invite: Users, mention: AtSign, reaction: Heart, story: Heart, post: Megaphone }

export function useInbox() {
  const { user } = useSession()
  const { data } = useLiveShared(C.inbox, { filters: { userId: user ? user.id : '_' }, enabled: !!user })
  const rows = [...(data || [])].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 100)
  return { rows, unread: rows.filter((r) => !r.read).length }
}

function ago(at, lang) {
  const d = Date.now() - at
  if (d < 60000) return lang === 'ar' ? 'الآن' : 'now'
  if (d < 3600000) return Math.round(d / 60000) + (lang === 'ar' ? ' د' : 'm')
  if (d < 86400000) return Math.round(d / 3600000) + (lang === 'ar' ? ' س' : 'h')
  return new Date(at).toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: '2-digit', month: '2-digit' })
}

function dayKey(at) {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0)
  if (at >= d0.getTime()) return 'dayToday'
  if (at >= d0.getTime() - 86400000) return 'dayYesterday'
  return 'dayOlder'
}

export default function Notifications() {
  const nav = useNavigate()
  const { t, lang, dir } = useI18n()
  const { rows, unread } = useInbox()
  const Back = dir === 'rtl' ? ArrowRight : ArrowLeft

  const open = async (r) => {
    if (!r.read) await safe(db.updateShared(C.inbox, r.id, { read: true }), null)
    if (r.url) nav(String(r.url).replace(/^#/, ''))
  }
  const markAll = async () => { for (const r of rows.filter((x) => !x.read)) await safe(db.updateShared(C.inbox, r.id, { read: true }), null) }
  const clearAll = async () => { for (const r of rows) await safe(db.deleteShared(C.inbox, r.id), null) }

  return (
    <div className="h-full flex flex-col app-bg">
      <header className="shrink-0 surface backdrop-blur border-b border-line pt-[var(--sat)]">
        <div className="max-w-2xl mx-auto w-full px-3 h-14 flex items-center gap-2">
          <button onClick={() => nav(-1)} className="p-2 rounded-full tap hover:surface-2"><Back size={20} className="txt" /></button>
          <h1 className="font-display font-bold txt flex-1">{t('notifCenter')}</h1>
          {unread > 0 && <button onClick={markAll} className="text-xs brand-txt tap px-2">{t('markAllRead')}</button>}
          {rows.length > 0 && <button onClick={clearAll} className="text-xs dim tap px-2">{t('clearAll')}</button>}
        </div>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-2xl mx-auto w-full px-2 py-2">
          {!rows.length && (
            <div className="flex flex-col items-center py-16 dim"><Bell size={36} /><p className="mt-3 text-sm">{t('notifEmpty')}</p></div>
          )}
          {rows.map((r, i) => {
            const Ic = ICONS[r.type] || Bell
            const dk = dayKey(r.at || 0)
            const head = i === 0 || dayKey(rows[i - 1].at || 0) !== dk
            return (
              <div key={r.id}>
                {head ? <p className="dim text-[11px] font-semibold px-3 pt-3 pb-1">{t(dk)}</p> : null}
              <button onClick={() => open(r)} className={'w-full flex items-center gap-3 p-3 rounded-2xl tap text-start ' + (r.read ? '' : 'brand-soft')}>
                {r.icon ? <Avatar name={r.title} url={r.icon} size={42} /> : <span className="w-[42px] h-[42px] rounded-full surface-2 flex items-center justify-center shrink-0"><Ic size={18} className="brand-txt" /></span>}
                <span className="flex-1 min-w-0">
                  <span className="block txt font-semibold text-sm truncate">{r.title}</span>
                  <span className="block dim text-xs truncate">{r.body}</span>
                </span>
                <span className="dim text-[11px] shrink-0">{ago(r.at || 0, lang)}</span>
                {!r.read && <span className="w-2 h-2 rounded-full brand-bg shrink-0" />}
              </button>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
