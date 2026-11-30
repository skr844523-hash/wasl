import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, ArrowLeft, Check, X, Loader2, ShieldCheck, Inbox } from 'lucide-react'
import Avatar from '../components/Avatar'
import { useLiveShared } from '../sdk/useLive'
import { useI18n } from '../hooks/ui'
import { useSession } from '../hooks/session'
import { C, acceptRequest, declineRequest, dmErrorText, safe, timeLabel } from '../hooks/wasl'

/**
 * Message requests: rows written with `visibleTo: 'user:<me>'`, so only the person
 * being asked can read them. Accepting creates the real conversation; declining
 * removes the row. Nobody can write into a chat before that decision.
 */
export default function Requests() {
  const nav = useNavigate()
  const { t, lang, dir } = useI18n()
  const { user, profile } = useSession()
  const { data: rows, loading } = useLiveShared(C.requests, { order: '-at', limit: 60 })
  const [busyId, setBusyId] = useState('')
  const [toast, setToast] = useState('')

  const list = useMemo(
    () =>
      (rows || []).filter(
        (r) => r.toId === user.id && (r.status || 'pending') === 'pending' && r.fromId,
      ),
    [rows, user.id],
  )

  const notify = (m) => { setToast(m); setTimeout(() => setToast(''), 2000) }

  const accept = async (req) => {
    setBusyId(req.id)
    try {
      const chat = await acceptRequest(req, {
        id: user.id,
        displayName: profile?.displayName || '',
        avatarUrl: profile?.avatarUrl || '',
      })
      notify(t('requestAccepted'))
      if (chat && chat.id) nav('/chat/' + chat.id)
    } catch (e) {
      notify(dmErrorText(e && e.code, t))
    } finally { setBusyId('') }
  }

  const decline = async (req) => {
    setBusyId(req.id)
    try {
      await declineRequest(req)
      notify(t('requestDeclined'))
    } catch (e) {
      notify(t('error'))
    } finally { setBusyId('') }
  }

  const openProfile = (req) => nav('/u/' + (req.fromId || ''))

  const Back = dir === 'rtl' ? ArrowRight : ArrowLeft

  return (
    <div className="h-full flex flex-col app-bg">
      <header className="shrink-0 surface backdrop-blur border-b border-line pt-[var(--sat)]">
        <div className="max-w-2xl mx-auto w-full px-3 h-14 flex items-center gap-2">
          <button onClick={() => nav('/chats')} className="p-2 rounded-full tap hover:surface-2">
            <Back size={20} className="txt" />
          </button>
          <h1 className="font-display text-lg font-extrabold txt flex-1">{t('messageRequests')}</h1>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-2xl mx-auto w-full px-4 py-4 pb-[calc(6rem+var(--sab))] md:pb-8">
          <div className="rounded-3xl surface border border-line p-4 flex items-start gap-3 mb-4">
            <ShieldCheck size={18} className="brand-txt shrink-0 mt-0.5" />
            <p className="dim text-[12px] leading-relaxed">{t('requestsSub')}</p>
          </div>

          {loading && (
            <div className="flex justify-center py-10">
              <Loader2 size={18} className="animate-spin brand-txt" />
            </div>
          )}

          {!loading && !list.length && (
            <div className="text-center py-14">
              <div className="w-16 h-16 rounded-3xl surface-2 border border-line mx-auto flex items-center justify-center mb-3">
                <Inbox size={26} className="dim" />
              </div>
              <p className="txt font-semibold">{t('noRequests')}</p>
              <p className="dim text-sm mt-1 max-w-xs mx-auto leading-relaxed">{t('noRequestsSub')}</p>
            </div>
          )}

          <ul className="space-y-2">
            {list.map((req) => (
              <li key={req.id} className="surface border border-line rounded-3xl p-3">
                <button
                  onClick={() => openProfile(req)}
                  className="w-full flex items-center gap-3 text-start tap"
                >
                  <Avatar name={req.fromName} url={req.fromAvatar} size={46} />
                  <span className="min-w-0 flex-1">
                    <span className="block txt font-bold truncate">{req.fromName || req.fromId}</span>
                    <span className="block dim text-[11px]">{timeLabel(req.at, lang)}</span>
                  </span>
                </button>
                {req.note ? (
                  <p className="txt text-[13px] leading-relaxed whitespace-pre-wrap break-words mt-2 px-1">
                    {req.note}
                  </p>
                ) : null}
                <div className="flex gap-2 mt-3">
                  <button
                    onClick={() => accept(req)}
                    disabled={busyId === req.id}
                    className="flex-1 flex items-center justify-center gap-1.5 brand-grad text-white text-[13px] font-bold rounded-2xl py-2.5 tap disabled:opacity-50"
                  >
                    {busyId === req.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={15} />}
                    {t('requestAccept')}
                  </button>
                  <button
                    onClick={() => decline(req)}
                    disabled={busyId === req.id}
                    className="flex-1 flex items-center justify-center gap-1.5 surface-2 border border-line dim text-[13px] font-semibold rounded-2xl py-2.5 tap disabled:opacity-50"
                  >
                    <X size={15} />
                    {t('requestDecline')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {toast && (
        <div className="fixed bottom-24 inset-x-0 flex justify-center z-50 pointer-events-none">
          <div className="surface border border-line txt text-xs px-4 py-2 rounded-full shadow-lg fade max-w-[85%] text-center">{toast}</div>
        </div>
      )}
    </div>
  )
}
