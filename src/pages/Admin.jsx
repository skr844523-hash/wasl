import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight, ArrowLeft, ShieldCheck, Users, MessageSquare, Flag, Loader2, Ban, Check, X, Search,
  Sparkles, KeyRound, PlugZap, Languages, Wand2, ShieldAlert, Copy, Bell, Send,
} from 'lucide-react'
import Avatar from '../components/Avatar'
import Chart from '../components/Chart'
import { rtdb, fauth } from '../sdk/firebase'
import { db } from '../sdk/db'
import { useLiveShared } from '../sdk/useLive'
import { useI18n } from '../hooks/ui'
import { useSession } from '../hooks/session'
import { useRoles, POWERS, ROLE_PRESETS } from '../hooks/roles'
import Verified from '../components/Verified'
import { searchPeople, logAudit } from '../hooks/wasl'
import { C, MODERATION_SCOPE, safe, saveAppSettings, useAppSettings } from '../hooks/wasl'
import { AI_MODEL, aiErrorKey, aiCheck } from '../hooks/gemini'
import { getAiKey, setAiKey } from '../sdk/http'
import { push } from '../sdk/push'

function Toggle({ on, onClick, disabled }) {
  return (
    <button onClick={onClick} disabled={disabled} className="p-2 tap disabled:opacity-40" aria-pressed={!!on}>
      <span
        className={'rounded-full flex items-center px-0.5 transition-colors ' + (on ? 'brand-grad' : 'bg-[var(--line)]')}
        style={{ width: 44, height: 25, justifyContent: on ? 'flex-end' : 'flex-start' }}
      >
        <span className="bg-white rounded-full shadow" style={{ width: 21, height: 21 }} />
      </span>
    </button>
  )
}

function SwitchRow({ Icon, label, sub, on, onClick, disabled }) {
  return (
    <div className={'flex items-center gap-3 px-4 py-3 ' + (disabled ? 'opacity-50' : '')}>
      <Icon size={18} className="dim shrink-0" />
      <span className="flex-1 min-w-0">
        <span className="block txt text-[14px]">{label}</span>
        {sub ? <span className="block dim text-[11px] mt-0.5 leading-snug">{sub}</span> : null}
      </span>
      <Toggle on={on} onClick={onClick} disabled={disabled} />
    </div>
  )
}

export default function Admin() {
  const { t, lang, dir } = useI18n()
  const { isOwner, user } = useSession()
  const { roles, verified, has, isStaff } = useRoles()
  const [rq, setRq] = useState('')
  const [rHits, setRHits] = useState([])
  const nav = useNavigate()
  const [stats, setStats] = useState(null)
  const [months, setMonths] = useState([])
  const [tab, setTab] = useState(isOwner ? 'reports' : 'users')
  const [q, setQ] = useState('')
  const [toast, setToast] = useState('')
  const [ai, setAi] = useState({ state: 'idle', key: '', models: 0 })
  const [annTitle, setAnnTitle] = useState('')
  const [annBody, setAnnBody] = useState('')
  const [annBusy, setAnnBusy] = useState(false)
  const [annResult, setAnnResult] = useState(null)
  const [aiKeyInput, setAiKeyInput] = useState('')
  const [aiKeySet, setAiKeySet] = useState(!!getAiKey())

  const settings = useAppSettings()

  const { data: auditRows } = useLiveShared(C.audit, { order: '-at', limit: 30, enabled: isOwner })
  const { data: reports, loading: reportsLoading } = useLiveShared(C.reports, { order: '-createdAt', limit: 100 })
  const { data: profiles } = useLiveShared(C.profiles, { order: '-createdAt', limit: 200 })
  const { data: moderation } = useLiveShared(C.moderation, { limit: 200 })

  const notify = useCallback((m) => {
    setToast(m)
    setTimeout(() => setToast(''), 1800)
  }, [])

  const runCheck = useCallback(async () => {
    setAi((cur) => ({ ...cur, state: 'checking' }))
    const res = await aiCheck()
    setAi({ state: res.ok ? 'ready' : 'fail', key: res.ok ? '' : res.key, models: res.models || 0 })
  }, [])

  useEffect(() => {
    if (!isOwner) { return }
    let alive = true
    ;(async () => {
      // shallow=true returns only the keys, so counting does not download every message
      const shallow = async (coll) => {
        const tok = await fauth.currentUser.getIdToken()
        const r = await fetch(rtdb.app.options.databaseURL + '/shared/' + coll + '.json?shallow=true&auth=' + tok)
        if (!r.ok) throw new Error('count')
        return Object.keys((await r.json()) || {}).length
      }
      const [u, m, c] = await Promise.all([
        safe(shallow(C.profiles), 0),
        safe(shallow(C.messages), 0),
        safe(shallow(C.chats), 0),
      ])
      if (alive) setStats({ users: u || 0, messages: m || 0, chats: c || 0 })
      const byMonth = await safe(db.groupByShared(C.profiles, { month: 'createdAt' }, { limit: 12 }), [])
      if (alive) setMonths(byMonth || [])
    })()
    runCheck()
    return () => { alive = false }
  }, [isOwner, runCheck])

  const statusOf = (userId) => {
    const row = (profiles || []).find((p) => p.userId === userId)
    if (row && row.suspended) return 'suspended'
    return (moderation || []).find((m) => m.userId === userId)?.status || 'active'
  }

  const sure = (key) => (typeof window === 'undefined' ? true : window.confirm(t(key)))

  const setStatus = async (userId, status) => {
    if (!sure(status === 'active' ? 'confirmReinstate' : 'confirmSuspend')) return
    try {
      await db.upsertShared(
        C.moderation,
        { userId, status, at: new Date().toISOString(), by: user.id },
        'mod_' + userId,
        { groupId: MODERATION_SCOPE, visibleTo: 'group' },
      )
      // the verdict is written onto the person's own public profile row: that is
      // the copy every device reads, so the ban actually takes effect there.
      const applied = await safe(db.updateShared(C.profiles, userId, { suspended: status !== 'active' }), null)
      if (applied) logAudit(user.id, status === 'active' ? 'reinstate' : 'suspend', userId)
      notify(applied ? t('saved') : t('error'))
    } catch (e) {
      notify(t('error'))
    }
  }

  const toggleVerified = async (userId) => {
    if (!sure(verified.has(userId) ? 'confirmUnverify' : 'confirmVerify')) return
    try {
      logAudit(user.id, verified.has(userId) ? 'unverify' : 'verify', userId)
      if (verified.has(userId)) await db.deleteShared(C.verified, userId)
      else await db.upsertShared(C.verified, { userId, by: user.id }, userId, { visibleTo: 'public' })
      notify(t('saved'))
    } catch (e) { notify(t('error')) }
  }

  const deleteReported = async (r) => {
    if (!sure('confirmDeleteMsg')) return
    logAudit(user.id, 'delete_message', r.targetId)
    const ok = await safe(db.updateShared(C.messages, r.targetId, { deletedAt: new Date().toISOString(), text: '', mediaUrl: '', mediaName: '' }), null)
    if (ok) await safe(db.updateShared(C.reports, r.id, { status: 'resolved', decidedAt: new Date().toISOString(), decidedBy: user.id }), null)
    notify(ok ? t('saved') : t('error'))
  }

  const setRole = async (userId, role, powers) => {
    if (!sure('confirmRole')) return
    try {
      logAudit(user.id, 'set_role:' + role + ':' + powers.join(','), userId)
      const map = {}; POWERS.forEach((p) => { map[p] = powers.includes(p) })
      await db.upsertShared(C.roles, { userId, role, powers: map, by: user.id, at: new Date().toISOString() }, userId, { visibleTo: 'public' })
      notify(t('saved'))
    } catch (e) { notify(t('error')) }
  }
  const removeRole = async (userId) => { if (!sure('confirmRemoveRole')) return; logAudit(user.id, 'remove_role', userId); try { await db.deleteShared(C.roles, userId); notify(t('saved')) } catch (e) { notify(t('error')) } }

  useEffect(() => {
    const allowed = [has('reports') && 'reports', (has('suspend') || has('verify')) && 'users', isOwner && 'roles', isOwner && 'push', isOwner && 'ai'].filter(Boolean)
    if (allowed.length && !allowed.includes(tab)) setTab(allowed[0])
  }, [roles, isOwner])

  useEffect(() => {
    if (tab !== 'roles') return undefined
    const term = rq.trim().replace(/^@/, '')
    if (term.length < 2) { setRHits([]); return undefined }
    let alive = true
    const id = setTimeout(async () => { const rows = await searchPeople(term, user.id, { limit: 10 }); if (alive) setRHits(rows || []) }, 260)
    return () => { alive = false; clearTimeout(id) }
  }, [rq, tab])

  const setReportStatus = async (id, status) => {
    const ok = await safe(
      db.updateShared(C.reports, id, { status, decidedAt: new Date().toISOString(), decidedBy: user.id }),
      null,
    )
    notify(ok ? t('saved') : t('error'))
  }

  const setAiSetting = async (patch) => {
    try {
      await saveAppSettings(patch)
      notify(t('aiSettingsSaved'))
    } catch (e) {
      notify(t('error'))
    }
  }

  const sendAnnouncement = async () => {
    if (!annTitle.trim() || !annBody.trim()) {
      notify(t('announceEmpty'))
      return
    }
    if (typeof window !== 'undefined' && !window.confirm(t('announceConfirm'))) return
    setAnnBusy(true)
    setAnnResult(null)
    try {
      const res = await push.broadcast({ title: annTitle.trim(), body: annBody.trim(), url: '#/chats', type: 'announce', key: 'ann_' + Date.now() })
      setAnnResult(res || { sent: 0 })
      setAnnTitle('')
      setAnnBody('')
    } catch (e) {
      notify(t('error'))
    } finally {
      setAnnBusy(false)
    }
  }

  const copySteps = async () => {
    const text = [t('aiHow1'), t('aiHow2'), t('aiHow3')].join(' — ')
    try {
      await navigator.clipboard.writeText(text)
      notify(t('copied'))
    } catch (e) {
      notify(t('error'))
    }
  }

  const openReports = useMemo(() => (reports || []).filter((r) => (r.status || 'open') === 'open'), [reports])
  const filteredUsers = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (profiles || []).filter(
      (p) => !term || String(p.displayName || '').toLowerCase().includes(term) || String(p.username || '').toLowerCase().includes(term),
    )
  }, [profiles, q])

  const Back = dir === 'rtl' ? ArrowRight : ArrowLeft

  if (!isStaff) {
    return (
      <div className="h-full flex flex-col items-center justify-center app-bg gap-3">
        <ShieldCheck size={28} className="dim" />
        <p className="txt">{t('adminPanel')}</p>
        <button onClick={() => nav('/chats')} className="text-sm brand-txt">{t('chats')}</button>
      </div>
    )
  }

  const aiLabel =
    ai.state === 'checking'
      ? t('aiTesting')
      : ai.state === 'ready'
        ? t('aiConnected')
        : ai.state === 'fail'
          ? t(ai.key || 'aiError')
          : t('aiNotConnected')

  const aiTone =
    ai.state === 'ready'
      ? 'bg-emerald-500/15 text-emerald-400'
      : ai.state === 'checking'
        ? 'bg-sky-500/15 text-sky-400'
        : 'bg-amber-500/15 text-amber-400'

  return (
    <div className="h-full flex flex-col app-bg">
      <header className="shrink-0 surface border-b border-line pt-[var(--sat)]">
        <div className="max-w-5xl mx-auto w-full px-3 pt-1">
          <div className="h-12 flex items-center gap-2">
            <button onClick={() => nav('/settings')} className="p-2 rounded-full tap hover:surface-2">
              <Back size={20} className="txt" />
            </button>
            <h1 className="font-display text-lg font-extrabold txt flex-1">{t('adminPanel')}</h1>
          </div>
          <div className="flex gap-1.5 overflow-x-auto no-bar pb-2">
            {[
              { key: 'reports', label: t('reports'), ok: has('reports') },
              { key: 'users', label: t('users'), ok: has('suspend') || has('verify') },
              { key: 'roles', label: t('rolesTab'), ok: isOwner },
              { key: 'push', label: t('notifications'), ok: isOwner },
              { key: 'ai', label: t('aiTab'), ok: isOwner },
            ].filter((x) => x.ok).map((item) => (
              <button
                key={item.key}
                onClick={() => setTab(item.key)}
                className={'shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold tap ' + (tab === item.key ? 'brand-bg text-white' : 'dim surface-2')}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-5xl mx-auto w-full px-4 py-4 space-y-4">
          {isOwner && tab !== 'ai' && tab !== 'roles' && (
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { Icon: Users, label: t('usersCount'), value: stats ? stats.users : '—' },
                { Icon: MessageSquare, label: t('messagesCount'), value: stats ? stats.messages : '—' },
                { Icon: Flag, label: t('reports'), value: openReports.length },
              ].map(({ Icon, label, value }) => (
                <div key={label} className="surface border border-line rounded-2xl p-3">
                  <Icon size={16} className="brand-txt mb-1.5" />
                  <p className="font-display text-xl font-extrabold txt leading-none">{value}</p>
                  <p className="dim text-[10.5px] mt-1">{label}</p>
                </div>
              ))}
            </div>
          )}

          {tab === 'push' ? (
            <div className="space-y-4">
              <div className="surface border border-line rounded-3xl p-4">
                <div className="flex items-center gap-3">
                  <span className="w-11 h-11 rounded-2xl brand-grad flex items-center justify-center shrink-0">
                    <Bell size={20} className="text-white" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-display font-extrabold txt">{t('announce')}</p>
                    <p className="dim text-[11.5px] leading-snug">{t('announceSub')}</p>
                  </div>
                </div>

                <input
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder={t('announceTitle')}
                  maxLength={70}
                  className="w-full surface-2 border border-line rounded-2xl px-3 py-2.5 txt text-sm outline-none mt-3"
                />
                <textarea
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  placeholder={t('announceBody')}
                  rows={3}
                  maxLength={300}
                  className="w-full surface-2 border border-line rounded-2xl px-3 py-2.5 txt text-sm outline-none mt-2"
                />
                <button
                  onClick={sendAnnouncement}
                  disabled={annBusy}
                  className="mt-2.5 w-full brand-grad text-white text-[13px] font-bold rounded-2xl py-2.5 tap disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  {annBusy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  {t('announceSend')}
                </button>
                {annResult ? (
                  <p className="text-[11.5px] mt-2 leading-snug brand-txt">
                    {t('announceSent', { n: annResult.sent || 0 })}
                  </p>
                ) : null}
                <p className="dim text-[11px] mt-2 leading-relaxed">{t('announceReach')}</p>
              </div>

              <p className="dim text-[11px] leading-relaxed text-center px-3">{t('notifHow')}</p>
            </div>
          ) : tab === 'ai' ? (
            <div className="space-y-4">
              <div className="relative overflow-hidden surface border border-line rounded-3xl p-4">
                <div className="absolute inset-0 opacity-[0.08] brand-grad" aria-hidden="true" />
                <div className="relative">
                  <div className="flex items-center gap-3">
                    <span className="w-11 h-11 rounded-2xl brand-grad flex items-center justify-center shrink-0">
                      <Sparkles size={20} className="text-white" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-display font-extrabold txt">{t('aiTitle')}</p>
                      <p className="dim text-[11.5px] leading-snug">{t('aiSub')}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 mt-3">
                    <span className={'text-[11px] font-semibold px-2.5 py-1 rounded-full ' + aiTone}>{aiLabel}</span>
                    <span className="text-[11px] dim surface-2 border border-line rounded-full px-2.5 py-1">
                      {t('aiModel')}: {AI_MODEL}
                    </span>
                    <button
                      onClick={runCheck}
                      disabled={ai.state === 'checking'}
                      className="ms-auto flex items-center gap-1.5 text-[12px] font-bold brand-txt surface-2 border border-line rounded-full px-3 py-1.5 tap disabled:opacity-50"
                    >
                      {ai.state === 'checking' ? <Loader2 size={13} className="animate-spin" /> : <PlugZap size={13} />}
                      {t('aiTest')}
                    </button>
                  </div>
                </div>
              </div>

              <div className="surface border border-line rounded-3xl p-4">
                <p className="flex items-center gap-2 txt font-bold text-sm mb-2">
                  <KeyRound size={16} className="brand-txt" /> {t('aiHowTitle')}
                </p>
                <ol className="space-y-1.5">
                  {[t('aiHow1'), t('aiHow2'), t('aiHow3')].map((step, i) => (
                    <li key={i} className="flex items-start gap-2 text-[13px] txt">
                      <span className="w-5 h-5 rounded-full brand-soft brand-txt text-[11px] font-bold flex items-center justify-center shrink-0">
                        {i + 1}
                      </span>
                      <span className="leading-snug">{step}</span>
                    </li>
                  ))}
                </ol>
                <p className="dim text-[11.5px] leading-relaxed mt-3 flex items-start gap-1.5">
                  <ShieldAlert size={13} className="mt-0.5 shrink-0" />
                  <span>{t('aiKeyNote')}</span>
                </p>
                {ai.state === 'fail' && ai.key === 'aiNeedsKey' ? (
                  <p className="text-[11.5px] text-amber-400 mt-2 leading-relaxed">
                    {t('aiNeedsKey')} — {t('aiHow1')}
                  </p>
                ) : null}
                <button
                  onClick={copySteps}
                  className="mt-3 flex items-center gap-1.5 text-[12px] font-semibold brand-txt surface-2 border border-line rounded-full px-3 py-1.5 tap"
                >
                  <Copy size={13} /> {t('copy')}
                </button>
              </div>

              <div className="surface border border-line rounded-3xl p-4">
                <p className="flex items-center gap-2 txt font-bold text-sm mb-2.5">
                  <KeyRound size={16} className="brand-txt" /> {t('aiKeyLabel')}
                </p>
                <div className="flex items-center gap-2" dir="ltr">
                  <input
                    value={aiKeyInput}
                    onChange={(e) => setAiKeyInput(e.target.value)}
                    placeholder={t('aiKeyPlaceholder')}
                    type="password"
                    autoComplete="off"
                    className="flex-1 min-w-0 surface-2 border border-line rounded-xl px-3 py-2.5 txt text-[13px] outline-none focus:border-[var(--brand)] bg-transparent"
                  />
                  <button
                    onClick={() => {
                      if (!aiKeyInput.trim()) return
                      setAiKey(aiKeyInput)
                      setAiKeyInput('')
                      setAiKeySet(true)
                      notify(t('aiKeySaved'))
                      runCheck()
                    }}
                    className="shrink-0 brand-grad text-white text-[12px] font-bold rounded-xl px-3.5 py-2.5 tap"
                  >
                    {t('aiKeySave')}
                  </button>
                  {aiKeySet ? (
                    <button
                      onClick={() => { setAiKey(''); setAiKeySet(false); notify(t('saved')); runCheck() }}
                      className="shrink-0 text-red-400 text-[12px] font-bold rounded-xl px-3 py-2.5 tap surface-2 border border-line"
                    >
                      {t('aiKeyClear')}
                    </button>
                  ) : null}
                </div>
                {aiKeySet ? <p className="text-emerald-400 text-[11.5px] mt-2">{t('aiKeySaved')}</p> : null}
              </div>

              <div className="surface border border-line rounded-3xl overflow-hidden divide-y divide-[var(--line)]">
                <p className="px-4 pt-3 pb-1 txt font-bold text-sm">{t('aiFeatures')}</p>
                <SwitchRow
                  Icon={Sparkles}
                  label={t('aiMaster')}
                  sub={settings.ai ? '' : t('aiDisabledNote')}
                  on={settings.ai}
                  onClick={() => setAiSetting({ ai: !settings.ai })}
                />
                <SwitchRow
                  Icon={Languages}
                  label={t('aiTranslateLabel')}
                  sub={t('aiTranslateSub')}
                  on={settings.aiTranslate}
                  disabled={!settings.ai}
                  onClick={() => setAiSetting({ aiTranslate: !settings.aiTranslate })}
                />
                <SwitchRow
                  Icon={Wand2}
                  label={t('aiRewriteLabel')}
                  sub={t('aiRewriteSub')}
                  on={settings.aiRewrite}
                  disabled={!settings.ai}
                  onClick={() => setAiSetting({ aiRewrite: !settings.aiRewrite })}
                />
              </div>

              <p className="dim text-[11px] leading-relaxed text-center px-3">{t('aiPrivacyNote')}</p>
            </div>
          ) : tab === 'roles' ? (
            <div className="space-y-3">
              <p className="dim text-xs">{t('rolesHelp')}</p>
              <div className="flex items-center gap-2 surface-2 border border-line rounded-2xl px-3 py-2.5">
                <Search size={16} className="dim" />
                <input value={rq} onChange={(e) => setRq(e.target.value)} placeholder={t('searchUsers')} className="bg-transparent outline-none flex-1 txt text-sm" />
              </div>
              {rHits.map((p) => (
                <RoleCard key={p.userId} p={p} cur={roles[p.userId]} onSet={setRole} onRemove={removeRole} t={t} />
              ))}
              <p className="txt font-bold pt-2">{t('staffList')}</p>
              {Object.values(roles).filter((r) => r && r.powers).map((r) => {
                const p = (profiles || []).find((x) => x.userId === (r.userId || r.id)) || { userId: r.userId || r.id, displayName: r.userId || r.id }
                return <RoleCard key={'s' + p.userId} p={p} cur={r} onSet={setRole} onRemove={removeRole} t={t} />
              })}
              {!Object.values(roles).length && <p className="dim text-sm">{t('noStaff')}</p>}
              <p className="txt font-bold pt-3">{t('auditLog')}</p>
              {!(auditRows || []).length && <p className="dim text-sm">{t('auditEmpty')}</p>}
              {(auditRows || []).map((a) => {
                const who = (profiles || []).find((x) => x.userId === a.actorId)
                const tgt = (profiles || []).find((x) => x.userId === a.targetId)
                return (
                  <p key={a.id} className="dim text-[11px]" dir="ltr">{String(a.at || '').slice(5, 16).replace('T', ' ')} · {who ? who.displayName : String(a.actorId).slice(-5)} · {a.action}{tgt ? ' → ' + tgt.displayName : a.targetId ? ' → ' + String(a.targetId).slice(-6) : ''}</p>
                )
              })}
            </div>
          ) : tab === 'reports' ? (
            <div>
              {months.length > 0 && (
                <div className="surface border border-line rounded-2xl p-3 mb-4">
                  <p className="txt text-sm font-bold mb-2">{t('registrations')}</p>
                  <Chart
                    spec={{
                      kind: 'bar',
                      labels: months.map((m) => m.key),
                      series: [{ name: t('usersCount'), data: months.map((m) => m.count) }],
                    }}
                  />
                </div>
              )}
              <p className="txt font-bold mb-2">{t('reports')}</p>
              {reportsLoading && <div className="flex justify-center py-8"><Loader2 size={18} className="animate-spin brand-txt" /></div>}
              {!reportsLoading && !(reports || []).length && <p className="dim text-sm py-4">{t('noReports')}</p>}
              <div className="space-y-2">
                {(reports || []).map((r) => (
                  <div key={r.id} className="surface border border-line rounded-2xl p-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] px-2 py-0.5 rounded-full surface-2 dim">{r.targetType || 'message'}</span>
                      <span className={'text-[10px] px-2 py-0.5 rounded-full ' + ((r.status || 'open') === 'open' ? 'bg-amber-500/15 text-amber-400' : 'bg-emerald-500/15 text-emerald-400')}>
                        {r.status || 'open'}
                      </span>
                      <span className="ms-auto dim text-[10px]">{new Date(r.createdAt).toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')}</span>
                    </div>
                    <p className="txt text-sm mt-1.5 font-semibold">{r.targetName || r.targetId}</p>
                    <p className="dim text-xs mt-0.5">
                      {t('reason')}: {r.reason || '—'} · {t('users')}: {r.reporterName || r.reporterId}
                    </p>
                    <div className="flex gap-2 mt-2 flex-wrap">
                      <button onClick={() => setReportStatus(r.id, 'resolved')} className="flex items-center gap-1 text-xs brand-txt surface-2 px-3 py-1.5 rounded-full tap">
                        <Check size={12} /> {t('resolve')}
                      </button>
                      <button onClick={() => setReportStatus(r.id, 'dismissed')} className="flex items-center gap-1 text-xs dim surface-2 px-3 py-1.5 rounded-full tap">
                        <X size={12} /> {t('dismiss')}
                      </button>
                      {r.targetType === 'message' && has('delete') && (
                        <button onClick={() => deleteReported(r)} className="flex items-center gap-1 text-xs text-red-400 surface-2 px-3 py-1.5 rounded-full tap">
                          {t('deleteMessageAdmin')}
                        </button>
                      )}
                      {r.targetType === 'user' && has('suspend') && (
                        <button
                          onClick={() => setStatus(r.targetId, 'suspended')}
                          className="flex items-center gap-1 text-xs text-red-400 surface-2 px-3 py-1.5 rounded-full tap ms-auto"
                        >
                          <Ban size={12} /> {t('suspend')}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-2 surface-2 border border-line rounded-2xl px-3 py-2.5 mb-3">
                <Search size={16} className="dim" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchUsers')} className="bg-transparent outline-none flex-1 txt text-sm" />
              </div>
              <div className="space-y-1.5">
                {filteredUsers.map((p) => {
                  const st = statusOf(p.userId)
                  return (
                    <div key={p.userId} className="surface border border-line rounded-2xl p-2.5 flex items-center gap-3">
                      <Avatar name={p.displayName} url={p.avatarUrl} size={40} />
                      <div className="min-w-0 flex-1">
                        <p className="txt text-sm font-semibold truncate">{p.displayName}<Verified id={p.userId} size={13} />{roles[p.userId] ? <span className="ms-1.5 text-[9px] px-1.5 py-0.5 rounded-full brand-soft brand-txt">{t('role_' + (roles[p.userId].role || 'custom'))}</span> : null}</p>
                        <p className="dim text-[11px] truncate">@{p.username}{st !== 'active' ? ' · ' + st : ''}</p>
                      </div>
                      {has('verify') && (
                        <button onClick={() => toggleVerified(p.userId)} className={'text-[11px] surface-2 px-2.5 py-1.5 rounded-full tap ' + (verified.has(p.userId) ? 'text-sky-400' : 'dim')}>
                          {verified.has(p.userId) ? t('unverify') : t('verifyUser')}
                        </button>
                      )}
                      {!has('suspend') ? null : st === 'active' ? (
                        <button onClick={() => setStatus(p.userId, 'suspended')} className="text-[11px] text-amber-400 surface-2 px-2.5 py-1.5 rounded-full tap">
                          {t('suspend')}
                        </button>
                      ) : (
                        <button onClick={() => setStatus(p.userId, 'active')} className="text-[11px] brand-txt surface-2 px-2.5 py-1.5 rounded-full tap">
                          {t('unsuspend')}
                        </button>
                      )}
                      <button onClick={() => nav('/u/' + p.userId)} className="text-[11px] dim surface-2 px-2.5 py-1.5 rounded-full tap">
                        {t('profile')}
                      </button>
                    </div>
                  )
                })}
                {!filteredUsers.length && <p className="dim text-sm py-6 text-center">{t('noResults')}</p>}
              </div>
            </div>
          )}
        </div>
      </div>

      {toast && (
        <div className="fixed bottom-8 inset-x-0 flex justify-center z-50 pointer-events-none">
          <div className="surface border border-line txt text-xs px-4 py-2 rounded-full shadow-lg fade">{toast}</div>
        </div>
      )}
    </div>
  )
}


function RoleCard({ p, cur, onSet, onRemove, t }) {
  const curPowers = cur && cur.powers ? POWERS.filter((x) => cur.powers[x] === true) : []
  const toggle = (pw) => onSet(p.userId, 'custom', curPowers.includes(pw) ? curPowers.filter((x) => x !== pw) : [...curPowers, pw])
  return (
    <div className="surface border border-line rounded-2xl p-3">
      <div className="flex items-center gap-3">
        <Avatar name={p.displayName} url={p.avatarUrl} size={38} />
        <div className="min-w-0 flex-1">
          <p className="txt text-sm font-semibold truncate">{p.displayName}</p>
          {p.username ? <p className="dim text-[11px]">@{p.username}</p> : null}
        </div>
        {cur ? <button onClick={() => onRemove(p.userId)} className="text-[11px] text-red-400 surface-2 px-2.5 py-1.5 rounded-full tap">{t('removeRole')}</button> : null}
      </div>
      <div className="flex gap-1.5 mt-2 flex-wrap">
        {Object.entries(ROLE_PRESETS).map(([k, pw]) => (
          <button key={k} onClick={() => onSet(p.userId, k, pw)} className={'text-[11px] px-2.5 py-1.5 rounded-full tap ' + (cur && cur.role === k ? 'brand-bg text-white' : 'surface-2 txt')}>{t('role_' + k)}</button>
        ))}
      </div>
      <div className="flex gap-1.5 mt-2 flex-wrap">
        {POWERS.map((pw) => (
          <button key={pw} onClick={() => toggle(pw)} className={'text-[11px] px-2.5 py-1 rounded-full tap border ' + (curPowers.includes(pw) ? 'border-[var(--brand)] brand-txt' : 'border-line dim')}>{curPowers.includes(pw) ? '✓ ' : ''}{t('power_' + pw)}</button>
        ))}
      </div>
    </div>
  )
}
