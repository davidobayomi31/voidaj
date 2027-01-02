// ── App state ────────────────────────────────────────────────────────
// Real authenticated user from the API (replaces the old localStorage
// profile). `user` is null when logged out; `profile` is a safe guest
// placeholder so public pages can render without an account.
import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react'
import * as api from './api.js'
import { toast } from './components/Toast.jsx'
import { setMemberCount } from './communities.js'
import { setStashOwner } from './favorites.js'

const AppContext = createContext(null)

const GUEST = {
  id: null, name: '', handle: '', title: '', city: '', area: '', color: '#D8A63A',
  bio: '', interests: [], goals: [], skills: [], privacy: 'city-only',
  onboarded: false, communities: [], moderatorOf: [], connections: [], following: [],
}

const THEMES = ['system', 'light', 'dark']
// Light unless you picked otherwise (David, Dec 3: "make light mode
// default"). Only a theme someone actually chose is kept ('voidaj-theme-choice');
// the old 'voidaj-theme' was written for everyone, so it's ignored now.
export const DEFAULT_THEME = 'light'
const keepChoice = (t) => { try { localStorage.setItem('voidaj-theme-choice', t) } catch { /* private mode */ } }
// The colour theme (buttons, selected tabs, links), on top of light or dark.
// Black and white is the usual look; the colours are in dec24.css.
export const ACCENTS = ['mono', 'blue', 'violet', 'green', 'orange', 'rose']
const keepAccent = (a) => { try { localStorage.setItem('voidaj-accent', a) } catch { /* private mode */ } }
function readAccent() {
  try { const a = localStorage.getItem('voidaj-accent'); return ACCENTS.includes(a) ? a : 'mono' } catch { return 'mono' }
}
function readTheme() {
  try { const t = localStorage.getItem('voidaj-theme-choice'); return THEMES.includes(t) ? t : DEFAULT_THEME } catch { return DEFAULT_THEME }
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [theme, setThemeState] = useState(readTheme)
  const [accent, setAccentState] = useState(readAccent)
  // The city being looked at: the member's own, until they tap another
  // one on the My City map. The ads rail and My City's lists follow it.
  // Kept for the visit, so a refresh doesn't send you home (Nuel, Dec 25).
  const [placeOverride, setPlaceState] = useState(() => { try { return sessionStorage.getItem('voidaj-place') || null } catch { return null } })
  const setPlace = (p) => { setPlaceState(p); try { p ? sessionStorage.setItem('voidaj-place', p) : sessionStorage.removeItem('voidaj-place') } catch { /* private mode */ } }
  // Ads rail: 'local' (this city's businesses) or 'universal' (everywhere).
  const [adScope, setAdScopeState] = useState(() => { try { return localStorage.getItem('voidaj-ad-scope') === 'universal' ? 'universal' : 'local' } catch { return 'local' } })
  const setAdScope = (s) => { setAdScopeState(s); try { localStorage.setItem('voidaj-ad-scope', s) } catch {} }

  useEffect(() => {
    // A signed-out visitor gets a 200 with no user, so an error here never
    // means "signed out": it's a cold start or a blip. Try a couple more
    // times before showing the guest screens, so a signed-in member isn't
    // shown the sign-in page (and told to sign in again) by a slow server.
    let cancelled = false
    const load = (triesLeft) => api.me()
      .then((u) => { if (!cancelled) { setUser(u); setLoading(false) } })
      .catch(() => {
        if (cancelled) return
        if (triesLeft > 0) setTimeout(() => load(triesLeft - 1), 1500)
        else { setUser(null); setLoading(false) }
      })
    load(2)
    return () => { cancelled = true }
  }, [])

  // The signed-in user used to be read only when the page first loaded. On a
  // phone the tab or home-screen app can sit in the background for days and
  // come back without reloading, by which time the server may have ended the
  // session (a week away, a password change, "sign out other devices"). The
  // page still looked signed in, and posting failed with "Sign in to do that."
  // Now the app checks again when the server says the session is gone, and
  // when the page comes back after a while out of sight.
  const userId = user?.id
  // Each account has its own Stash (src/favorites.js). Set before the screen
  // is drawn, so the last person's is never shown, even for a moment.
  useLayoutEffect(() => { setStashOwner(loading ? undefined : userId || null) }, [loading, userId])
  useEffect(() => {
    if (!userId) return
    let checking = false
    const recheck = (tell) => {
      if (checking) return
      checking = true
      api.me()
        .then((u) => {
          if (u) { setUser(u); return }
          setUser(null)
          if (tell) toast('You were signed out. Sign in again to keep going.', 'x')
        })
        .catch(() => { /* offline or a server hiccup: leave things as they are */ })
        .finally(() => { checking = false })
    }
    const onSignedOut = () => recheck(true)
    const AWAY_MS = 5 * 60 * 1000
    let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : 0
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return }
      if (hiddenAt && Date.now() - hiddenAt > AWAY_MS) recheck(false)
      hiddenAt = 0
    }
    // Restored from the browser's back/forward cache without a reload.
    const onPageShow = (e) => { if (e.persisted) recheck(false) }
    window.addEventListener('voidaj:signed-out', onSignedOut)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      window.removeEventListener('voidaj:signed-out', onSignedOut)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [userId])

  // Accessibility preferences from Settings apply to the whole app.
  const prefs = user?.settings
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('pref-reduce-motion', !!prefs?.reduceMotion)
    root.classList.toggle('pref-large-text', !!prefs?.largeText)
  }, [prefs?.reduceMotion, prefs?.largeText])

  // Theme: dark by default, like Nuel's mockups. 'system' follows the
  // device; 'light' and 'dark' pin it. Kept on
  // this device (so it applies before sign-in and before the first paint,
  // see index.html) and in the member's settings (so it follows them).
  const savedTheme = user?.settings?.theme
  useEffect(() => { if (THEMES.includes(savedTheme)) { setThemeState(savedTheme); keepChoice(savedTheme) } }, [savedTheme])
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'system') delete root.dataset.theme
    else root.dataset.theme = theme
    // data-mode is always the resolved look (light or dark), so newer
    // styles need one selector instead of a media query per rule.
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => { root.dataset.mode = theme === 'system' ? (mq.matches ? 'dark' : 'light') : theme }
    apply()
    if (theme !== 'system') return
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])
  const setTheme = async (t) => {
    setThemeState(t); keepChoice(t)
    if (user) { const u = await api.patchMe({ settings: { theme: t } }); setUser(u) }
  }

  const savedAccent = user?.settings?.accent
  useEffect(() => { if (ACCENTS.includes(savedAccent)) { setAccentState(savedAccent); keepAccent(savedAccent) } }, [savedAccent])
  useEffect(() => {
    const root = document.documentElement
    if (accent === 'mono') delete root.dataset.accent
    else root.dataset.accent = accent
  }, [accent])
  const setAccent = async (a) => {
    setAccentState(a); keepAccent(a)
    if (user) { const u = await api.patchMe({ settings: { accent: a } }); setUser(u) }
  }

  const register = async (data) => { const u = await api.register(data); if (u?.needsCode) return u; setUser(u); return u }
  const login = async (data) => { const u = await api.login(data); setUser(u); return u }
  // Signing out used to fail silently when offline: the menu closed and the
  // person stayed signed in with no word why.
  const logout = async () => {
    // This device stops getting notifications meant for this person.
    await import('./push.js').then((m) => m.turnOff()).catch(() => {})
    try { await api.logout() } catch (e) {
      if (e.status !== 401) { toast(e.message || 'Couldn’t sign out. Try again.', 'x'); return }
    }
    setPlace(null)
    setUser(null)
  }
  const refreshMe = async () => { const u = await api.me(); setUser(u); return u }
  const saveProfile = async (patch) => { const u = await api.patchMe(patch); setUser(u); return u }

  const joinCommunity = async (id) => { const { user: u, community } = await api.joinCommunity(id); setUser(u); setMemberCount(id, community?.memberCount) }
  const leaveCommunity = async (id) => { const { user: u, community } = await api.leaveCommunity(id); setUser(u); setMemberCount(id, community?.memberCount) }
  // `name` is for the little confirmation message (components/Toast.jsx).
  const connect = async (id, name) => {
    const was = (user?.connections || []).includes(id)
    // Someone can choose who connects with them (server/privacy.js).
    const u = await api.connect(id).catch((e) => { toast(e.message, 'x') })
    if (!u) return
    setUser(u)
    const first = String(name || '').split(' ')[0]
    if (first) toast(was ? `Removed ${first} from your connections` : `Invitation sent to ${first}`, was ? 'x' : 'send')
  }
  const follow = async (id, name) => {
    const r = await api.follow(id); setUser(r.user)
    const first = String(name || '').split(' ')[0]
    if (first) toast(r.following ? `You’re now following ${first}` : `You unfollowed ${first}`, r.following ? 'check' : 'x')
    return r
  }

  const value = {
    user, setUser,
    profile: user ?? GUEST,
    loading,
    assistantOpen, setAssistantOpen,
    theme, setTheme, accent, setAccent,
    place: placeOverride ?? user?.city ?? '', setPlace, adScope, setAdScope,
    register, login, logout, refreshMe, saveProfile,
    joinCommunity, leaveCommunity, connect, follow,
  }
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export const useApp = () => useContext(AppContext)
