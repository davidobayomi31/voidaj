import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { CatchPage } from './components/Catch.jsx'
import { Canonical } from './seo.js'
import { Tour, startTour } from './components/Tour.jsx'
import { ConfirmHost, askConfirm } from './components/ConfirmHost.jsx'
import { BACK } from './components/AccountCare.jsx'
import { createPortal } from 'react-dom'
import { Snow } from './components/Snow.jsx'
import { BrowserRouter, Routes, Route, NavLink, Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { AppProvider, useApp } from './state.jsx'
import { Icon } from './components/Icons.jsx'
import { VoidajLockup } from './components/VoidajMark.jsx'
import { Eagle } from './components/Eagle.jsx'
import { Avatar } from './components/bits.jsx'
import Assistant from './components/Assistant.jsx'
import { AdsRail, AdPopup } from './components/AdsRail.jsx'
import AgeGate from './components/AgeGate.jsx'
import EmailConfirm from './components/EmailConfirm.jsx'
import Home from './pages/Home.jsx'
// Every page but Home loads when it's first opened, so a phone downloads
// one page's code instead of the whole site's before anything shows
// (the single 900 KB bundle was most of the mobile LCP; Dec 18).
const Onboarding = lazy(() => import('./pages/Onboarding.jsx'))
const Handovers = lazy(() => import('./pages/Handovers.jsx'))
const Community = lazy(() => import('./pages/Community.jsx'))
const Profile = lazy(() => import('./pages/Profile.jsx'))
const Thread = lazy(() => import('./pages/Thread.jsx'))
const Auth = lazy(() => import('./pages/Auth.jsx'))
const Moderation = lazy(() => import('./pages/Moderation.jsx'))
const Jobs = lazy(() => import('./pages/Jobs.jsx'))
const Chats = lazy(() => import('./pages/Chats.jsx'))
const ProfileVision = lazy(() => import('./pages/ProfileVision.jsx'))
const Voice = lazy(() => import('./pages/Voice.jsx'))
const VoiceBuilder = lazy(() => import('./pages/VoiceBuilder.jsx'))
const NewCommunity = lazy(() => import('./pages/NewCommunity.jsx'))
const Explore = lazy(() => import('./pages/Explore.jsx'))
const Communities = lazy(() => import('./pages/Communities.jsx'))
const Events = lazy(() => import('./pages/Events.jsx'))
const EventDetail = lazy(() => import('./pages/EventDetail.jsx'))
const EventManage = lazy(() => import('./pages/EventManage.jsx'))
const Tag = lazy(() => import('./pages/Tag.jsx'))
const Badges = lazy(() => import('./pages/Badges.jsx'))
const Journey = lazy(() => import('./pages/Journey.jsx'))
const Business = lazy(() => import('./pages/Business.jsx'))
const Businesses = lazy(() => import('./pages/Businesses.jsx'))
const BusinessNew = lazy(() => import('./pages/BusinessNew.jsx'))
const Promote = lazy(() => import('./pages/Promote.jsx'))
const AddHub = lazy(() => import('./pages/AddHub.jsx'))
const Notifications = lazy(() => import('./pages/Notifications.jsx'))
const Settings = lazy(() => import('./pages/Settings.jsx'))
const Favorites = lazy(() => import('./pages/Favorites.jsx'))
const Admin = lazy(() => import('./pages/Admin.jsx'))
const Services = lazy(() => import('./pages/Services.jsx'))
const Suggestions = lazy(() => import('./pages/Suggestions.jsx'))
const IdCard = lazy(() => import('./pages/IdCard.jsx'))
const Privacy = lazy(() => import('./pages/Privacy.jsx'))
const Terms = lazy(() => import('./pages/Terms.jsx'))
const About = lazy(() => import('./pages/About.jsx'))
const Accessibility = lazy(() => import('./pages/Accessibility.jsx'))
const Activity = lazy(() => import('./pages/Activity.jsx'))
const Year = lazy(() => import('./pages/Year.jsx'))
const Guide = lazy(() => import('./pages/Guide.jsx'))
const Report = lazy(() => import('./pages/Report.jsx'))
const NewEventPage = lazy(() => import('./pages/Create.jsx').then((m) => ({ default: m.NewEventPage })))
const NewAdvertPage = lazy(() => import('./pages/Create.jsx').then((m) => ({ default: m.NewAdvertPage })))
const NewJobPage = lazy(() => import('./pages/Create.jsx').then((m) => ({ default: m.NewJobPage })))
const ServicePage = lazy(() => import('./pages/Create.jsx').then((m) => ({ default: m.ServicePage })))
const MyTickets = lazy(() => import('./components/Tickets.jsx'))
const Drafts = lazy(() => import('./pages/Drafts.jsx'))
const MapPage = lazy(() => import('./pages/MapPage.jsx'))
const Adverts = lazy(() => import('./pages/Adverts.jsx'))
import { Toaster, toast } from './components/Toast.jsx'
import UploadProgress from './components/UploadProgress.jsx'
import { Footer } from './components/Footer.jsx'
import LoadingScreen from './components/LoadingScreen.jsx'
import * as api from './api.js'
import { FEATURES } from './features.js'
import { isQuiet } from './alertKinds.js'
import { SiteWatch, SiteBanner, MaintenanceOr } from './site.jsx'

const IMMERSIVE = ['/welcome', '/auth']

// The main places, down the left side on larger screens. Every icon sits
// in the same glass tile; the page you're on gets the glossy brand fill
// (David, Oct 28: one colour, not a different one each). Add Hub is the
// gradient button beneath them.
const PRIMARY = [
  { to: '/home', icon: 'home', tone: 'blue', label: 'Home' },
  { to: '/explore', icon: 'compass', tone: 'violet', label: 'Explore' },
  { to: '/suggestions', icon: 'sparkle', tone: 'pink', label: 'For you' },
  { to: '/events', icon: 'calendar', tone: 'pink', label: 'Events' },
  { to: '/jobs', icon: 'briefcase', tone: 'orange', label: 'Quick Jobs' },
  { to: '/communities', icon: 'users', tone: 'indigo', label: 'Communities' },
  { to: '/businesses', icon: 'store', tone: 'blue', label: 'Businesses' },
  { to: '/chats', icon: 'message-circle', tone: 'green', label: 'Chat', unread: true },
  { to: '/year', icon: 'globe', tone: 'teal', label: 'Your year' },
]

// What visitors who haven't signed up see: just the four places that
// don't depend on who you are or where you live.
const VISITOR = ['/home', '/events', '/jobs', '/communities']
const VISITOR_MOBILE = [
  { to: '/home', icon: 'home', short: 'Home' },
  { to: '/events', icon: 'calendar', short: 'Events' },
  { to: '/jobs', icon: 'briefcase', short: 'Jobs' },
  { to: '/communities', icon: 'users', short: 'Communities' },
]

// The phone's bottom bar (Nuel, Nov 11): Home · Explore · (+) · Chat ·
// Profile, with Add Hub as the raised centre button. Events, Quick Jobs
// and Communities are one tap away from Home. My City was removed (David,
// Nov 26); Explore took its place.
const MOBILE = [
  { to: '/home', icon: 'home', short: 'Home' },
  { to: '/explore', icon: 'compass', short: 'Explore' },
  { to: '/add', icon: 'plus', short: 'Hub', center: true },
  { to: '/chats', icon: 'message-circle', short: 'Chat', unread: true },
  { to: '/profile/me', icon: 'user', short: 'You', menu: true },
]

// A way back from every page (Nuel, Nov 11, on the Events back button: "I
// like this but not every one got it or how do people go back?"). It goes
// to the page you came from, or to the place a page belongs to when you
// arrived on it directly. Home is where you start, so it has none, and
// Settings sections keep their own "‹ Settings". Chats has its own back arrow in
// the thread (Nuel, Dec 19: "Two backs"), so it gets no second one.
const PARENTS = [
  [/^\/event\/[^/]+\/manage/, (p) => p.replace(/\/manage$/, ''), 'Event'],
  [/^\/event\//, '/events', 'Events'],
  [/^\/(events\/new|tickets)/, '/events', 'Events'],
  [/^\/jobs\/new/, '/jobs', 'Quick Jobs'],
  [/^\/services\/.+/, '/services', 'Services'],
  [/^\/community\//, '/communities', 'Communities'],
  [/^\/communities\/new/, '/communities', 'Communities'],
  [/^\/business\/[^/]+\/(edit|promote)/, null, 'Business'],
  [/^\/business\//, '/businesses', 'Businesses'],
]
function BackBar() {
  const location = useLocation()
  const navigate = useNavigate()
  const path = location.pathname
  if (IMMERSIVE.includes(path) || path === '/home' || path === '/' || path === '/chats' || /^\/settings\/.+/.test(path)) return null
  const [, parent, label] = PARENTS.find(([re]) => re.test(path)) || [null, '/home', 'Back']
  const canGoBack = (window.history.state?.idx ?? 0) > 0
  const back = () => (canGoBack ? navigate(-1) : navigate((typeof parent === 'function' ? parent(path) : parent) || '/home'))
  return (
    <div className="page-back">
      <button type="button" className="btn ghost small page-back-btn" onClick={back} aria-label={label === 'Back' ? 'Go back' : `Back to ${label}`}>
        <span className="back-dot" aria-hidden="true"><Icon name="chevron-left" size={18} /></span>
        <span className="back-label">{label}</span>
      </button>
    </div>
  )
}

// Unread direct messages — the number on Chat.
// The inbox, checked every 20 seconds while the page is open (and on every
// page change and when you come back to the tab), shared by the badges and the
// new-message pop-up. Before, it only refreshed when you moved page, so
// messages seemed to arrive only when you did something yourself (Nuel, Nov 28).
// `ready` is false until the first answer, so messages that were already
// waiting when the page opened don't pop up again on every refresh (Nuel, Dec 25).
const inbox = { list: [], ready: false, subs: new Set(), timer: null, userId: null, asked: 0, shown: 0 }
const pushInbox = (list) => { inbox.list = list; inbox.subs.forEach((f) => f(list)) }
function refreshInbox() {
  if (!inbox.userId) return
  // Answers can come back out of order; an older one would undo a newer one.
  const n = ++inbox.asked
  const who = inbox.userId
  api.listConversations().then((list) => {
    if (n < inbox.shown || who !== inbox.userId) return
    inbox.shown = n; inbox.ready = true; pushInbox(list)
  }).catch(() => {})
}
function useInbox() {
  const { user } = useApp()
  const location = useLocation()
  const [list, setList] = useState(inbox.list)
  useEffect(() => {
    inbox.subs.add(setList)
    return () => inbox.subs.delete(setList)
  }, [])
  useEffect(() => {
    inbox.userId = user?.id || null
    if (!user) { inbox.ready = false; pushInbox([]); return }
    refreshInbox()
    // One timer for the whole page, started once; it does nothing while signed out.
    if (inbox.timer) return
    inbox.timer = setInterval(() => { if (!document.hidden) refreshInbox() }, 20000)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshInbox() })
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (user) refreshInbox() }, [location.pathname, location.search]) // eslint-disable-line react-hooks/exhaustive-deps
  return list
}

function useUnreadMessages() {
  const list = useInbox()
  return list.reduce((n, c) => n + (c.muted ? 0 : c.unread || 0), 0)
}

// A small pop-up when a new message arrives while you're elsewhere on the
// site, and a phone/computer notification if you've turned those on and the
// tab is in the background.
// Two soft notes. Browsers keep it silent until someone has tapped the page.
function ding() {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)()
    for (const [hz, at] of [[660, 0], [880, 0.12]]) {
      const o = a.createOscillator(), g = a.createGain()
      o.frequency.value = hz; o.connect(g).connect(a.destination)
      g.gain.setValueAtTime(0.0001, a.currentTime + at); g.gain.exponentialRampToValueAtTime(0.12, a.currentTime + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + at + 0.25)
      o.start(a.currentTime + at); o.stop(a.currentTime + at + 0.3)
    }
    setTimeout(() => a.close(), 700)
  } catch { /* no sound on this device */ }
}
function MessageAlert() {
  const { user } = useApp()
  const list = useInbox()
  const location = useLocation()
  const navigate = useNavigate()
  const seen = useRef(null)
  const [alert, setAlert] = useState(null)
  useEffect(() => {
    if (!inbox.ready) { seen.current = null; return }
    const now = Object.fromEntries(list.map((c) => [c.other.id, c.unread || 0]))
    const before = seen.current
    seen.current = now
    if (!before || !user) return
    const fresh = list.find((c) => !c.muted && (c.unread || 0) > (before[c.other.id] || 0))
    if (!fresh) return
    const open = location.pathname === '/chats' && new URLSearchParams(location.search).get('dm') === fresh.other.id
    if (open) return
    // Quiet hours, or paused: the chat list still counts it.
    if (isQuiet(user.settings)) return
    setAlert(fresh)
    if (user.settings?.sound) ding()
    const notify = user.settings?.notify ?? {}
    if (document.hidden && !api.pushSaved() && notify.push && notify.messages !== false && 'Notification' in window && Notification.permission === 'granted') {
      try { new Notification(`New message from ${fresh.other.name}`, { body: fresh.lastMessage || '', tag: `dm-${fresh.other.id}` }) } catch { /* some phones only allow these from a service worker */ }
    }
  }, [list]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!alert) return
    const t = setTimeout(() => setAlert(null), 6000)
    return () => clearTimeout(t)
  }, [alert])
  if (!alert) return null
  return (
    <div className="msg-alert" role="status">
      <button type="button" className="msg-alert-body" onClick={() => { setAlert(null); navigate(`/chats?dm=${alert.other.id}`) }}>
        <Avatar user={alert.other} size={34} />
        <span><b>{alert.other.name}</b><em>{(list.find((c) => c.other.id === alert.other.id) || alert).lastMessage || 'Sent you a message'}</em></span>
      </button>
      <button type="button" className="msg-alert-x" aria-label="Dismiss" onClick={() => setAlert(null)}><Icon name="x" size={16} /></button>
    </div>
  )
}

// Shared by every bell on the page, so they ask the server once.
const notifCache = { at: 0, n: 0, p: null }
function freshNotifications(force) {
  if (!force && notifCache.p && Date.now() - notifCache.at < 30000) return notifCache.p
  notifCache.at = Date.now()
  notifCache.p = api.notificationCount().then((n) => (notifCache.n = n)).catch(() => notifCache.n)
  return notifCache.p
}

// Unread messages, new notifications, and open reports for moderators: the bell's number.
function useAttentionCount() {
  const { user } = useApp()
  const location = useLocation()
  const unread = useUnreadMessages()
  const [count, setCount] = useState(0)
  const [fresh, setFresh] = useState(0)
  useEffect(() => {
    if (!user) { setCount(0); return }
    const mod = user.moderatorOf?.length > 0
    const notify = user.settings?.notify ?? {}
    ;(mod && notify.community !== false ? api.modReports().then((d) => d.reports.filter((r) => r.status === 'open').length).catch(() => 0) : Promise.resolve(0))
      .then(setCount)
  }, [user, location.pathname])
  // New follows, sparks, takes, looms… since Notifications was last opened
  // (Nuel, Dec 5: "Notifications still not showing you got new"). Checked
  // on each page change (at most every 30 s) and every 2 minutes.
  useEffect(() => {
    if (!user) { setFresh(0); return }
    if (location.pathname === '/notifications') { setFresh(0); return }
    const check = (force) => freshNotifications(force).then(setFresh)
    check(false)
    const t = setInterval(() => check(true), 120000)
    const seen = () => { notifCache.at = Date.now(); notifCache.n = 0; notifCache.p = Promise.resolve(0); setFresh(0) }
    window.addEventListener('voidaj:notifs-seen', seen)
    return () => { clearInterval(t); window.removeEventListener('voidaj:notifs-seen', seen) }
  }, [user, location.pathname])
  const notify = user?.settings?.notify ?? {}
  return count + fresh + (notify.messages !== false ? unread : 0)
}

// `inSide` is the side nav version: the avatar sits beside the member's
// name and the menu opens upward from the foot of the nav.
function ProfileMenu({ inSide = false, inBar = false }) {
  const { user, logout } = useApp()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const sheet = useRef(null)
  const location = useLocation()
  useEffect(() => setOpen(false), [location.pathname, location.search])
  useEffect(() => {
    if (!open) return
    const away = (e) => { if (!ref.current?.contains(e.target) && !sheet.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    // The phone sheet holds the page still behind it.
    if (inBar) document.body.classList.add('sheet-open')
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); document.body.classList.remove('sheet-open') }
  }, [open, inBar])

  // Your own things, as tiles on a phone and a list on a computer. Stash,
  // Activity, Badges and VOIDAJ ID are on your profile already, so they are
  // not here too (Nuel, Dec 19: "Cuz they are here already", "Try to avoid
  // double placements").
  const mine = [
    { to: '/profile/me', icon: 'user', label: 'My Profile', short: 'Profile' },
    { to: '/communities?tab=mine', icon: 'community', label: 'My Communities', short: 'Communities' },
    { to: '/jobs?view=mine', icon: 'briefcase', label: 'My Jobs', short: 'Jobs' },
    { to: '/businesses?view=mine', icon: 'store', label: 'My Businesses', short: 'Businesses' },
    { to: '/services?view=mine', icon: 'hand-coins', label: 'My Services', short: 'Services' },
  ]
  // Phone sheet (Nuel, Dec 20): no Alerts tile (the bell is in the top bar);
  // Moderation, Admin, the tour and "Where do I find" move up into the tiles,
  // and only Settings and Sign out stay in the list below.
  const tiles = [
    ...mine.slice(1, 5).map((m) => ({ ...m, key: m.to })),
    user.moderatorOf?.length > 0 && { key: 'mod', to: '/mod', icon: 'shield', short: 'Moderation' },
    user.isAdmin && { key: 'admin', to: '/admin', icon: 'lock', short: 'Admin' },
    { key: 'guide', to: '/guide', icon: 'search', short: 'Find…' },
    { key: 'tour', icon: 'compass', short: 'Tour', onClick: () => { setOpen(false); startTour() } },
  ].filter(Boolean)
  // Sign out closes the menu before asking: on a phone the account sheet
  // stayed open on top of the "Sign out of VOIDAJ?" box, so its Sign out
  // button couldn't be tapped (found by e2e/account.spec.js, Dec 23).
  const signOut = <button key="out" type="button" role="menuitem" className="danger" onClick={async () => { setOpen(false); if (await askConfirm({ title: 'Sign out of VOIDAJ?', body: 'You’ll need your password or a sign-in code to come back.', confirm: 'Sign out', danger: true })) logout() }}><Icon name="log-out" size={16} /> Sign out</button>
  const settings = <Link key="settings" role="menuitem" to="/settings"><Icon name="settings" size={16} /> Settings</Link>
  // "Something not working?" from wherever they are (David, Jan 2). The page
  // they're on goes with the report.
  const report = <Link key="report" role="menuitem" to="/report" state={{ from: location.pathname }}><Icon name="flag" size={16} /> Report a problem</Link>
  // Computer menu (Nuel, Dec 20: "Take those out"): no My Communities / Jobs /
  // Businesses / Services / Notifications, which the side nav already has.
  const extra = [
    user.moderatorOf?.length > 0 && <Link key="mod" role="menuitem" to="/mod"><Icon name="shield" size={16} /> Moderation</Link>,
    user.isAdmin && <Link key="admin" role="menuitem" to="/admin"><Icon name="lock" size={16} /> Admin</Link>,
    <Link key="year" role="menuitem" to="/year" onClick={() => setOpen(false)}><Icon name="globe" size={16} /> Your year on VOIDAJ</Link>,
    <Link key="guide" role="menuitem" to="/guide" onClick={() => setOpen(false)}><Icon name="search" size={16} /> Where do I find…?</Link>,
    <button key="tour" type="button" role="menuitem" onClick={() => { setOpen(false); startTour() }}><Icon name="compass" size={16} /> Take the tour</button>,
    report,
    settings,
    signOut,
  ].filter(Boolean)

  return (
    <div className={`profile-menu ${inSide ? 'in-side' : ''} ${inBar ? 'in-bar' : ''}`} ref={ref}>
      <button className="me-chip" aria-label="Profile menu" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} title={user.name}>
        <Avatar user={user} size={inBar ? 24 : 32} />
        {inBar && <span className="me-chip-label">You</span>}
        {inSide && <span className="me-chip-name"><strong>{user.name}</strong><em>{user.handle}</em></span>}
      </button>
      {open && !inBar && (
        <div className="profile-menu-list" role="menu">
          <div className="profile-menu-head">
            <strong>{user.name}</strong>
            <span className="meta-dim">{user.handle}</span>
          </div>
          <Link role="menuitem" to="/profile/me"><Icon name="user" size={15} /> My Profile</Link>
          {extra}
        </div>
      )}
      {/* On a phone, a panel from the side (Nuel, Dec 23: "Can this come from
          the side instead?"), not a menu over the whole page (David, Dec 3: "clicking my profile on mobile covers the whole page"). */}
      {open && inBar && createPortal(
        <div className="me-sheet-backdrop" onClick={() => setOpen(false)}>
          <div className="me-sheet" ref={sheet} role="dialog" aria-modal="true" aria-label="Your account" onClick={(e) => e.stopPropagation()}>
            <Link to="/profile/me" className="me-sheet-head">
              <Avatar user={user} size={44} />
              <span><strong>{user.name}</strong><em>{user.handle}</em></span>
              <Icon name="chevron-right" size={18} />
            </Link>
            <nav className="me-sheet-grid" aria-label="Your things">
              {tiles.map((m) => m.to
                ? <Link key={m.key} to={m.to} className="me-tile"><span className="me-tile-icon"><Icon name={m.icon} size={19} /></span>{m.short}</Link>
                : <button key={m.key} type="button" className="me-tile" onClick={m.onClick}><span className="me-tile-icon"><Icon name={m.icon} size={19} /></span>{m.short}</button>)}
            </nav>
            <div className="me-sheet-list" role="menu">{report}{settings}{signOut}</div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

// The one search box on larger screens. On a page that has its own list to
// search (communities, jobs, businesses, Explore) it searches that page, via
// ?q= in the URL; anywhere else typing takes you to Explore. Those pages hide
// their own box on larger screens, so there is only ever one search.
const SEARCH_SCOPES = {
  '/explore': 'Search VOIDAJ',
  '/communities': 'Search communities',
  '/jobs': 'Search jobs — e.g. plumber, Yaba',
  '/services': 'Search services — e.g. cleaning, tutoring',
  '/businesses': 'Search businesses, services, offers',
}
function HeaderSearch() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const scoped = SEARCH_SCOPES[location.pathname]
  const [text, setText] = useState('')
  const value = scoped ? (params.get('q') || '') : text
  const change = (v) => {
    setText(v)
    if (scoped) setParams((p) => { v ? p.set('q', v) : p.delete('q'); return p }, { replace: true })
    else if (v) navigate(`/explore?q=${encodeURIComponent(v)}`)
  }
  const label = scoped || 'Search VOIDAJ'
  return (
    <form className="topbar-search" role="search" onSubmit={(e) => { e.preventDefault(); if (!scoped) navigate(value ? `/explore?q=${encodeURIComponent(value)}` : '/explore') }}>
      <Icon name="search" size={17} />
      <input type="search" value={value} onChange={(e) => change(e.target.value)} placeholder={label} aria-label={label} />
    </form>
  )
}

// "Welcome back" after signing in to a paused account. Google and Apple
// sign-in come back with ?back=.
function CameBack() {
  const [params, setParams] = useSearchParams()
  const back = params.get('back')
  useEffect(() => {
    const say = (e) => { if (BACK[e.detail]) toast(BACK[e.detail]) }
    window.addEventListener('voidaj:back', say)
    return () => window.removeEventListener('voidaj:back', say)
  }, [])
  useEffect(() => {
    if (!BACK[back]) return
    toast(BACK[back])
    setParams((p) => { p.delete('back'); return p }, { replace: true })
  }, [back]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

function Header() {
  const { user } = useApp()
  const location = useLocation()
  const attention = useAttentionCount()
  // Home's map, shrunk to an icon once you've scrolled past it.
  const [mapIcon, setMapIcon] = useState(false)
  useEffect(() => {
    const on = (e) => setMapIcon(!!e.detail?.hidden)
    window.addEventListener('voidaj:hero-map', on)
    return () => window.removeEventListener('voidaj:hero-map', on)
  }, [])
  const showMap = mapIcon && location.pathname === '/home'
  const openMap = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
    window.dispatchEvent(new Event('voidaj:see-map'))
  }
  if (IMMERSIVE.includes(location.pathname)) return null

  return (
    <header className="topbar">
      {/* On larger screens the brand sits at the top of the side nav. */}
      <Link to="/home" className="brand topbar-brand" aria-label="VOIDAJ home">
        <VoidajLockup size={16} />
      </Link>

      {/* Larger screens: a search bar in the middle, like a feed site's header. */}
      <HeaderSearch />

      <div className="topbar-right">
        {/* Nuel, Nov 27: only search and notifications up here. Create lives
            in the side panel (Add Hub) and on Home. */}
        {showMap && (
          <button type="button" className="icon-btn subtle bar-icon topbar-map" onClick={openMap} aria-label="Back to the map">
            <Icon name="map" size={19} />
          </button>
        )}
        {/* Home's own search bar is gone (Nuel, Dec 6), so the search icon
            shows on every page again. */}
        {/* Explore has its own search box, so no second one up here
            (Nuel, Dec 21: "Double"). */}
        {/* Nuel, Dec 22: "Remove search icon" on the signed-out landing
            page; visitors get the tiles and "Step into VOIDAJ" instead. */}
        {user && location.pathname !== '/explore' && (
          <NavLink to="/explore" className="icon-btn subtle bar-icon topbar-search-icon" aria-label="Search">
            <Icon name="search" size={19} />
          </NavLink>
        )}
        {user ? (
          <>
            <NavLink to="/notifications" className="icon-btn subtle bar-icon" aria-label={attention ? `Notifications, ${attention} new` : 'Notifications'}>
              <Icon name="bell" size={19} />
              {attention > 0 && <span className="bar-badge">{attention > 9 ? '9+' : attention}</span>}
            </NavLink>
            <span className="top-me"><ProfileMenu /></span>
          </>
        ) : (
          <Link to="/auth" className="btn primary small">Step into VOIDAJ</Link>
        )}
      </div>
    </header>
  )
}

// The main places, down the left side of the screen from top to bottom,
// with the Companion, notifications, chat and the member's own menu at its
// foot. On larger screens this replaces the top bar; phones keep the top
// bar and use the bottom bar for the main places (MobileNav).
function SideNav() {
  const { user, setAssistantOpen } = useApp()
  const location = useLocation()
  const attention = useAttentionCount()
  const unread = useUnreadMessages()
  const hidden = IMMERSIVE.includes(location.pathname)

  // Like the ads rail, the page makes room for the nav rather than sliding under it.
  useEffect(() => {
    if (hidden) return
    document.body.classList.add('has-sidenav')
    return () => document.body.classList.remove('has-sidenav')
  }, [hidden])

  if (hidden) return null
  return (
    <nav className="sidenav" aria-label="Primary">
      <Link to="/home" className="brand sidenav-brand" aria-label="VOIDAJ home" onClick={() => retap(location.pathname, '/home')}>
        <VoidajLockup size={16} />
      </Link>
      <div className="sidenav-links">
        {PRIMARY.filter((n) => user || VISITOR.includes(n.to)).map((n) => (
          <NavLink key={n.to} to={n.to} title={n.label} className={`nav-${n.tone}`} onClick={() => retap(location.pathname, n.to)}>
            <span className="sidenav-icon">
              <span className="snav-ico"><Icon name={n.icon} size={17} /></span>
              {n.unread && unread > 0 && <b className="bar-badge">{unread > 9 ? '9+' : unread}</b>}
            </span>
            <span>{n.label}</span>
          </NavLink>
        ))}
        {user && (
          <NavLink to="/add" className="sidenav-add" title="Add Hub">
            <span className="sidenav-add-plus"><Icon name="plus" size={18} /></span><span>Add Hub</span>
          </NavLink>
        )}
      </div>
      <div className="sidenav-foot">
        {FEATURES.companion && user && (
          <button className="sidenav-companion" onClick={() => setAssistantOpen(true)} title="Companion">
            <Eagle size={24} /> <span>Companion</span>
          </button>
        )}
        {user ? (
          <>
            {/* Notifications and Settings live in the profile menu (Nuel, Nov 19: "This should go away"). */}
            <ProfileMenu inSide />
          </>
        ) : (
          <Link to="/auth" className="btn primary small sidenav-join">Step into VOIDAJ</Link>
        )}
      </div>
    </nav>
  )
}

// Tapping the tab you're already on goes back to the top, and on Home also
// loads the newest posts, like Instagram and TikTok (Nuel, Dec 3).
function retap(pathname, to) {
  if (pathname !== to) return
  window.scrollTo({ top: 0, behavior: 'smooth' })
  if (to === '/home') window.dispatchEvent(new Event('voidaj:home-refresh'))
}

function MobileNav() {
  const { user } = useApp()
  const location = useLocation()
  const unread = useUnreadMessages()
  if (IMMERSIVE.includes(location.pathname)) return null
  return (
    <nav className="mobile-nav" aria-label="Primary (mobile)">
      {(user ? MOBILE : VISITOR_MOBILE).map((n) => n.menu ? (
        // Your avatar and its menu live here on phones, not twice (Nuel, Nov 28).
        <ProfileMenu key="me" inBar />
      ) : n.center ? (
        <NavLink key={n.to} to={n.to} className="mobile-nav-add" aria-label={n.short}>
          <span className="mobile-nav-plus"><Icon name="plus" size={24} /></span><span>{n.short}</span>
        </NavLink>
      ) : (
        <NavLink key={n.to} to={n.to} onClick={() => retap(location.pathname, n.to)}>
          <span className="mobile-nav-icon"><Icon name={n.icon} size={21} />{n.unread && unread > 0 && <b className="bar-badge">{unread > 9 ? '9+' : unread}</b>}</span>
          <span>{n.short}</span>
        </NavLink>
      ))}
    </nav>
  )
}


// Visitors on Home see the short landing page, without ads beside it.
function AdsForMembers() {
  const { user, loading } = useApp()
  const location = useLocation()
  if (!user && !loading && location.pathname === '/home') return null
  return <AdsRail />
}

// The page's own address for search engines (see seo.js).
function CanonicalLink() {
  const { pathname } = useLocation()
  return <Canonical pathname={pathname} />
}

function StartScreen() {
  const { loading } = useApp()
  return <LoadingScreen ready={!loading} />
}

export default function App() {
  return (
    <AppProvider>
      <Snow />
      <StartScreen />
      <SiteWatch />
      <ConfirmHost />
      <BrowserRouter>
        <MaintenanceOr>
        <div className="app-shell">
          <SideNav />
          <Header />
          <main className="main">
            <SiteBanner />
            <BackBar />
            <CanonicalLink />
            <Tour />
            <EmailConfirm />
            <CatchPage>
            <Suspense fallback={<div className="page-loading" aria-busy="true" />}>
            <Routes>
              {/* My City merged into Home; the old address lands there. */}
              <Route path="/" element={<Navigate to="/home" replace />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/welcome" element={<Onboarding />} />
              <Route path="/home" element={<Home />} />
              <Route path="/space" element={<Navigate to="/home" replace />} />
              <Route path="/explore" element={<Explore />} />
              <Route path="/drafts" element={<Drafts />} />
              <Route path="/handovers" element={<Handovers />} />
              <Route path="/map" element={<MapPage />} />
              <Route path="/suggestions" element={<Suggestions />} />
              <Route path="/communities" element={<Communities />} />
              <Route path="/events" element={<Events />} />
              <Route path="/events/new" element={<NewEventPage />} />
              <Route path="/tickets" element={<MyTickets />} />
              <Route path="/adverts" element={<Adverts />} />
              <Route path="/adverts/new" element={<NewAdvertPage />} />
              <Route path="/event/:id" element={<EventDetail />} />
              <Route path="/event/:id/manage" element={<EventManage />} />
              <Route path="/tag/:tag" element={<Tag />} />
              <Route path="/badges" element={<Badges />} />
              <Route path="/journey" element={<Journey />} />
              <Route path="/invite" element={<Navigate to="/journey?tab=invite" replace />} />
              <Route path="/unlocks" element={<Navigate to="/invite" replace />} />
              <Route path="/businesses" element={<Businesses />} />
              <Route path="/business/new" element={<BusinessNew />} />
              <Route path="/business/:id/edit" element={<BusinessNew />} />
              <Route path="/business/:id/promote" element={<Promote />} />
              <Route path="/business/:id" element={<Business />} />
              <Route path="/add" element={<AddHub />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/settings/:section" element={<Settings />} />
              <Route path="/saved" element={<Favorites />} />
              <Route path="/favorites" element={<Navigate to="/saved" replace />} />
              <Route path="/city" element={<Navigate to="/home" replace />} />
              <Route path="/admin" element={<Admin />} />
              <Route path="/communities/new" element={<NewCommunity />} />
              <Route path="/community/:id" element={<Community />} />
              <Route path="/post/:id" element={<Thread />} />
              {FEATURES.vis && <Route path="/v/:handle" element={<Voice />} />}
              {FEATURES.vis && <Route path="/voices/new" element={<VoiceBuilder />} />}
              {FEATURES.vis && <Route path="/voices/:id" element={<VoiceBuilder />} />}
              <Route path="/mod" element={<Moderation />} />
              <Route path="/profile/:id" element={<Profile />} />
              <Route path="/u/:handle" element={<Profile />} />
              <Route path="/id" element={<IdCard />} />
              <Route path="/jobs" element={<Jobs />} />
              <Route path="/jobs/new" element={<NewJobPage />} />
              <Route path="/services" element={<Services />} />
              <Route path="/services/new" element={<ServicePage />} />
              <Route path="/services/:id/edit" element={<ServicePage key="edit" />} />
              <Route path="/chats" element={<Chats />} />
              <Route path="/vision" element={<ProfileVision />} />
              {/* Public, and they must stay public: Google and Apple fetch
                  these before they will allow sign-in with them. */}
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/terms" element={<Terms />} />
              <Route path="/about" element={<About />} />
              <Route path="/accessibility" element={<Accessibility />} />
              <Route path="/activity" element={<Activity />} />
              <Route path="/year" element={<Year />} />
              <Route path="/guide" element={<Guide />} />
              <Route path="/report" element={<Report />} />
              {/* Unknown or retired paths (e.g. the old /discover) land on Home. */}
              <Route path="*" element={<Navigate to="/home" replace />} />
            </Routes>
            </Suspense>
            </CatchPage>
          </main>
          <Footer />
          <Toaster />
          <CameBack />
          <UploadProgress />
          <AdsForMembers />
          <AdPopup />
          {FEATURES.companion && <Assistant />}
          <MobileNav />
          <MessageAlert />
          <AgeGate />
        </div>
        </MaintenanceOr>
      </BrowserRouter>
    </AppProvider>
  )
}
