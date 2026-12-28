// Whether VOIDAJ is open, read-only or closed for maintenance, and any
// announcement from the team (server/site-switches.js). Asked once when the
// page opens, every two minutes while it's in view, and straight away when
// the server refuses something because of it (src/api.js).
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useApp } from './state.jsx'
import * as api from './api.js'
import { Icon } from './components/Icons.jsx'
import { VoidajLockup } from './components/VoidajMark.jsx'
import { CONTACT_EMAIL } from './contact.js'

const OPEN = { mode: 'open', note: '', off: [], say: null }
let now = OPEN
const subs = new Set()
export const refreshSite = () => api.siteStatus().then((s) => { now = { ...OPEN, ...s }; subs.forEach((f) => f(now)) }).catch(() => {})
export function useSite() {
  const [s, setS] = useState(now)
  useEffect(() => { subs.add(setS); return () => { subs.delete(setS) } }, [])
  return s
}
export function SiteWatch() {
  useEffect(() => {
    refreshSite()
    const t = setInterval(() => { if (!document.hidden) refreshSite() }, 120000)
    const again = () => refreshSite()
    window.addEventListener('voidaj:site', again)
    return () => { clearInterval(t); window.removeEventListener('voidaj:site', again) }
  }, [])
  return null
}

const seen = () => { try { return sessionStorage.getItem('voidaj-say') || '' } catch { return '' } }
export function SiteBanner() {
  const s = useSite()
  const { user } = useApp()
  const [closed, setClosed] = useState(seen)
  const close = () => { setClosed(s.say.id); try { sessionStorage.setItem('voidaj-say', s.say.id) } catch { /* private mode */ } }
  const mode = s.mode === 'readonly' ? (s.note || 'You can look around, but nothing new can be saved for a short while.')
    : s.mode === 'maintenance' && user?.isAdmin ? 'The site is closed for maintenance. Only admins can see it.' : ''
  return (
    <>
      {mode && <div className="site-bar" role="status"><Icon name="lock" size={16} /><span>{mode}</span></div>}
      {s.say && (s.say.urgent || closed !== s.say.id) && (
        <div className={`site-bar${s.say.urgent ? ' urgent' : ''}`} role={s.say.urgent ? 'alert' : 'status'}>
          <Icon name={s.say.urgent ? 'info' : 'megaphone'} size={16} /><span>{s.say.text}</span>
          {!s.say.urgent && <button type="button" className="icon-btn" aria-label="Close announcement" onClick={close}><Icon name="x" size={16} /></button>}
        </div>
      )}
    </>
  )
}

// While it's closed: signing in still works, so the team can get back in, and
// the privacy and terms pages stay up.
const STAYS = ['/auth', '/privacy', '/terms']
export function MaintenanceOr({ children }) {
  const s = useSite()
  const { user, loading } = useApp()
  const { pathname } = useLocation()
  if (s.mode !== 'maintenance' || loading || user?.isAdmin || STAYS.includes(pathname)) return children
  return (
    <div className="site-closed">
      <VoidajLockup size={22} />
      <h1>We’ll be back soon</h1>
      <p>{s.note || 'VOIDAJ is being worked on. Your account and everything you’ve made are safe.'}</p>
      <p className="meta-dim">Need something in the meantime? Write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
      <button type="button" className="btn primary" onClick={() => window.location.reload()}>Try again</button>
      {!user && <Link className="meta-dim" to="/auth?mode=login">Team sign-in</Link>}
    </div>
  )
}
