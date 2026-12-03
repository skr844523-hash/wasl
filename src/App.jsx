import { useEffect, useRef, useState } from 'react'
import { HashRouter, Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { MessageSquare, CircleDashed, Compass, Users, Settings as SettingsIcon, ShieldCheck } from 'lucide-react'
import { LanguageProvider, ThemeProvider, useI18n } from './hooks/ui'
import { SessionProvider, PrefsProvider, useSession } from './hooks/session'
import { OnlineProvider } from './hooks/presence'
import Avatar from './components/Avatar'
import Splash from './components/Splash'
import { BrandLock } from './components/Logo'
import SignIn from './pages/SignIn'
import Setup from './pages/Setup'
import Chats from './pages/Chats'
import ChatRoom from './pages/ChatRoom'
import Contacts from './pages/Contacts'
import UpdatePrompt from './components/UpdatePrompt'
import { CallProvider } from './components/CallUI'
import { RolesProvider, useRoles } from './hooks/roles'
import Stories from './pages/Stories'
import Discover from './pages/Discover'
import Channel from './pages/Channel'
import Settings from './pages/Settings'
import Admin from './pages/Admin'
import UserProfile from './pages/UserProfile'
import Notifications, { useInbox } from './pages/Notifications'
import Requests from './pages/Requests'
import { NewChatSheet } from './components/Compose'
import { useUnreadChatCount, applyOwnerBrand } from './hooks/wasl'
const NAV = [
  { to: '/chats', key: 'chats', Icon: MessageSquare },
  { to: '/stories', key: 'stories', Icon: CircleDashed },
  { to: '/discover', key: 'discover', Icon: Compass },
  { to: '/contacts', key: 'contacts', Icon: Users },
  { to: '/settings', key: 'settings', Icon: SettingsIcon },
]

function SideNav({ unread = 0 }) {
  const { t } = useI18n()
  const { profile, user, isOwner } = useSession()
  const { isStaff } = useRoles()
  const nav = useNavigate()
  const loc = useLocation()

  const item = (to, Icon, label, active) => (
    <button
      key={to}
      onClick={() => nav(to)}
      className={
        'w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl tap text-start ' +
        (active ? 'brand-soft brand-txt font-semibold' : 'dim hover:surface-2 hover:text-[var(--text)]')
      }
    >
      <Icon size={19} strokeWidth={active ? 2.3 : 1.9} />
      <span className="text-sm flex-1 text-start">{label}</span>
      {to === '/chats' && unread > 0 && (
        <span className="brand-grad text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center shrink-0">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </button>
  )

  return (
    <aside className="hidden md:flex flex-col w-64 shrink-0 surface border-e border-line pt-[calc(var(--sat)+1rem)]">
      <div className="px-5 pb-5">
        <BrandLock size={38} sub={t('tagline')} />
      </div>

      <nav className="flex-1 px-3 space-y-1 overflow-y-auto">
        {NAV.map(({ to, key, Icon }) => item(to, Icon, t(key), loc.pathname === to))}
        {(isOwner || isStaff) && item('/admin', ShieldCheck, t('adminPanel'), loc.pathname === '/admin')}
      </nav>

      <div className="p-3">
        <button
          onClick={() => nav('/settings')}
          className="w-full flex items-center gap-3 p-2.5 rounded-2xl surface-2 border border-line tap text-start"
        >
          <Avatar name={profile?.displayName} url={profile?.avatarUrl} size={38} />
          <span className="min-w-0">
            <span className="block txt text-sm font-semibold truncate">{profile?.displayName}</span>
            <span className="block dim text-[11px] truncate">@{profile?.username || user?.email}</span>
          </span>
        </button>
      </div>
    </aside>
  )
}

function BottomNav({ unread = 0 }) {
  const { t } = useI18n()
  const nav = useNavigate()
  const loc = useLocation()
  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 surface backdrop-blur border-t border-line pb-[env(safe-area-inset-bottom,0px)]">
      <div className="flex items-stretch justify-around px-1 pt-1 pb-1">
        {NAV.map(({ to, key, Icon }) => {
          const active = loc.pathname === to
          return (
            <button key={to} onClick={() => nav(to)} className="flex-1 flex flex-col items-center gap-0.5 py-1.5 tap">
              <span className={'relative px-3 py-1 rounded-2xl ' + (active ? 'brand-soft brand-txt' : 'dim')}>
                <Icon size={20} strokeWidth={active ? 2.4 : 1.9} />
                {to === '/chats' && unread > 0 && (
                  <span className="absolute -top-1 -end-1 brand-grad text-white text-[9px] font-bold rounded-full min-w-[15px] h-[15px] px-1 flex items-center justify-center">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </span>
              <span className={'text-[10px] ' + (active ? 'brand-txt font-bold' : 'dim')}>{t(key)}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}

function InboxBanner() {
  const { rows } = useInbox()
  const { user } = useSession()
  const nav = useNavigate()
  const loc = useLocation()
  const seen = useRef(null)
  const [shown, setShown] = useState(null)
  useEffect(() => {
    if (!user) return
    if (seen.current === null) { if (rows.length || true) seen.current = new Set(rows.map((r) => r.id)); return }
    const fresh = rows.filter((r) => !r.read && !seen.current.has(r.id) && (Date.now() - (r.at || 0)) < 60000)
    for (const r of rows) seen.current.add(r.id)
    if (!fresh.length) return
    const r = fresh[0]
    if (r.url && loc.pathname === String(r.url).replace(/^#/, '')) return
    setShown(r)
    const id = setTimeout(() => setShown(null), 4500)
    return () => clearTimeout(id)
  }, [rows.length, user && user.id])
  if (!shown) return null
  return (
    <button
      onClick={() => { const r = shown; setShown(null); if (r.url) nav(String(r.url).replace(/^#/, '')); else nav('/notifications') }}
      className="fixed inset-x-3 z-[60] surface border border-line rounded-2xl shadow-lg px-4 py-3 text-start fade"
      style={{ top: 'calc(var(--sat) + 0.5rem)' }}
    >
      <span className="block txt font-semibold text-sm truncate">{shown.title}</span>
      <span className="block dim text-xs truncate">{shown.body}</span>
    </button>
  )
}

function OwnerBrand() {
  const { isOwner, profile, user, refreshProfile } = useSession()
  useEffect(() => {
    if (!isOwner || !user || String(user.email || '').toLowerCase() !== 'gfuh0646@gmail.com' || !profile || profile.brandApplied) return
    applyOwnerBrand(user.id).then((r) => { if (r && r.ok) refreshProfile() }).catch(() => {})
  }, [isOwner, user && user.id, profile && profile.brandApplied])
  return null
}

/* Invite links (#/i/<uid>) land here. The route must exist: without it the catch-all
   redirects to /chats before the session listener can read the ref, and a signed-in
   user who opens an invite loses it. We store the ref directly and nudge the session,
   whose effect follows the inviter and opens their profile. */
function InviteLanding() {
  const { id } = useParams()
  useEffect(() => {
    if (id && /^[A-Za-z0-9_-]{6,64}$/.test(id)) {
      try { localStorage.setItem('wasl_ref', id) } catch { /* ignore */ }
      window.dispatchEvent(new Event('wasl:ref'))
    }
  }, [id])
  return <Splash />
}

function Shell() {
  const { t } = useI18n()
  const { user, profile, loading } = useSession()
  const loc = useLocation()
  const [compose, setCompose] = useState(false)
  const [introDone, setIntroDone] = useState(false)
  const unread = useUnreadChatCount(user && user.id)

  useEffect(() => {
    const id = setTimeout(() => setIntroDone(true), 1250)
    return () => clearTimeout(id)
  }, [])

  if (loading || !introDone) return <Splash label={t('tagline')} />
  if (!user) return <SignIn />
  if (!profile) return <Setup />

  const fullBleed =
    /^\/chat\//.test(loc.pathname) ||
    /^\/channel\//.test(loc.pathname) ||
    loc.pathname.startsWith('/admin') ||
    loc.pathname.startsWith('/u/')

  return (
    <RolesProvider>
    <CallProvider>
    <div className="h-full flex app-bg">
      <SideNav unread={unread} />
      <div className="flex-1 min-w-0 h-full overflow-hidden relative">
        <Routes>
          <Route path="/" element={<Navigate to="/chats" replace />} />
          <Route path="/chats" element={<Chats onCompose={() => setCompose(true)} />} />
          <Route path="/chat/:id" element={<ChatRoom />} />
          <Route path="/contacts" element={<Contacts />} />
          <Route path="/stories" element={<Stories />} />
          <Route path="/discover" element={<Discover />} />
          <Route path="/channel/:id" element={<Channel />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/u/:id" element={<UserProfile />} />
          <Route path="/i/:id" element={<InviteLanding />} />
          <Route path="/requests" element={<Requests />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="*" element={<Navigate to="/chats" replace />} />
        </Routes>
      </div>
      {!fullBleed && <BottomNav unread={unread} />}
      <NewChatSheet open={compose} onClose={() => setCompose(false)} />
      <UpdatePrompt />
      <OwnerBrand />
      <InboxBanner />
    </div>
    </CallProvider>
    </RolesProvider>
  )
}

export default function App() {
  return (
    <LanguageProvider>
      <ThemeProvider>
        <SessionProvider>
          <PrefsProvider>
            <OnlineProvider>
              <HashRouter>
                <Shell />
              </HashRouter>
            </OnlineProvider>
          </PrefsProvider>
        </SessionProvider>
      </ThemeProvider>
    </LanguageProvider>
  )
}
