// ── App state ────────────────────────────────────────────────────────
// Real authenticated user from the API (replaces the old localStorage
// profile). `user` is null when logged out; `profile` is a safe guest
// placeholder so public pages can render without an account.
import { createContext, useContext, useEffect, useState } from 'react'
import * as api from './api.js'
import { toast } from './components/Toast.jsx'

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
function readTheme() {
  try { const t = localStorage.getItem('voidaj-theme-choice'); return THEMES.includes(t) ? t : DEFAULT_THEME } catch { return DEFAULT_THEME }
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [theme, setThemeState] = useState(readTheme)
  // The city being looked at: the member's own, until they tap another
  // one on the My City map. The ads rail and My City's lists follow it.
  const [placeOverride, setPlace] = useState(null)
  // Ads rail: 'local' (this city's businesses) or 'universal' (everywhere).
  const [adScope, setAdScopeState] = useState(() => { try { return localStorage.getItem('voidaj-ad-scope') === 'universal' ? 'universal' : 'local' } catch { return 'local' } })
  const setAdScope = (s) => { setAdScopeState(s); try { localStorage.setItem('voidaj-ad-scope', s) } catch {} }

  useEffect(() => {
    api.me().then(setUser).catch(() => setUser(null)).finally(() => setLoading(false))
  }, [])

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

  const register = async (data) => { const u = await api.register(data); if (u?.needsCode) return u; setUser(u); return u }
  const login = async (data) => { const u = await api.login(data); setUser(u); return u }
  const logout = async () => { await api.logout(); setUser(null) }
  const refreshMe = async () => { const u = await api.me(); setUser(u); return u }
  const saveProfile = async (patch) => { const u = await api.patchMe(patch); setUser(u); return u }

  const joinCommunity = async (id) => { const { user: u } = await api.joinCommunity(id); setUser(u) }
  const leaveCommunity = async (id) => { const { user: u } = await api.leaveCommunity(id); setUser(u) }
  // `name` is for the little confirmation message (components/Toast.jsx).
  const connect = async (id, name) => {
    const was = (user?.connections || []).includes(id)
    const u = await api.connect(id); setUser(u)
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
    theme, setTheme,
    place: placeOverride ?? user?.city ?? '', setPlace, adScope, setAdScope,
    register, login, logout, refreshMe, saveProfile,
    joinCommunity, leaveCommunity, connect, follow,
  }
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export const useApp = () => useContext(AppContext)
