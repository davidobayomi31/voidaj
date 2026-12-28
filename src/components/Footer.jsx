// ── The footer (Nuel, Dec 27) ────────────────────────────────────────
// Visitors get the whole thing on public pages. Signed in, information pages
// have the whole one and other pages a small one. Feeds, messages, the map
// and other pages you work in have none, so nothing sits under them.
// What's in it is src/footer.js, and founders can change it.
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { COMPANY, COMPANY_COUNTRY } from '../company.js'
import { FOOTER, footerFor } from '../footer.js'
import { VoidajLockup } from './VoidajMark.jsx'

const under = (list, path) => list.some((p) => path === p || path.startsWith(`${p}/`))
const NEVER = ['/auth', '/welcome', '/chats', '/map', '/admin', '/mod']
const FEEDS = ['/community', '/post', '/tag', '/activity', '/notifications']
const READING = ['/about', '/terms', '/privacy', '/guide', '/accessibility']
export function footerKind(path, signedIn) {
  if (under(NEVER, path)) return null
  if (under(READING, path)) return 'full'
  if (signedIn) return path === '/home' || under(FEEDS, path) ? null : 'small'
  return under(FEEDS, path) ? 'small' : 'full'
}

function useWide() {
  const ask = '(min-width: 760px)'
  const [wide, setWide] = useState(() => window.matchMedia?.(ask).matches ?? true)
  useEffect(() => {
    const m = window.matchMedia?.(ask)
    if (!m) return
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}

function Go({ to, children }) {
  if (to.startsWith('mailto:')) return <a href={to}>{children}</a>
  if (to.startsWith('https:')) return <a href={to} target="_blank" rel="noopener noreferrer">{children}</a>
  // From the bottom of one page to the top of the next. Straight there: the
  // site's usual glide is dropped by iPhones when the page changes under it.
  return <Link to={to} onClick={() => { if (!to.includes('#')) window.scrollTo({ top: 0, behavior: 'instant' }) }}>{children}</Link>
}

export function Footer() {
  const { user, loading } = useApp()
  const { pathname } = useLocation()
  const wide = useWide()
  const signedIn = !!user
  const [content, setContent] = useState(null)
  const kind = loading ? null : footerKind(pathname, signedIn)
  useEffect(() => {
    if (loading) return
    // If it can't be fetched, the one VOIDAJ came with is still right.
    api.footer().then((f) => { if (f?.sections) setContent(f) }).catch(() => {})
  }, [loading, signedIn])
  if (!kind) return null
  const { text, social, sections } = content || footerFor(FOOTER, signedIn)
  const line = <p className="footer-copy">© {new Date().getFullYear()} {COMPANY}. All rights reserved.</p>
  if (kind === 'small') {
    const all = sections.flatMap((s) => s.links)
    const few = ['/about', '/about#help', '/terms#charter', '/terms', '/privacy'].map((to) => all.find((l) => l.to === to)).filter(Boolean)
    return (
      <footer className="footer footer-small">
        <nav aria-label="About VOIDAJ">{few.map((l) => <Go key={l.to} to={l.to}>{l.label}</Go>)}</nav>
        {line}
      </footer>
    )
  }
  return (
    <footer className="footer footer-full">
      <div className="footer-top">
        <div className="footer-who">
          <VoidajLockup size={18} />
          {text.tagline && <p className="footer-tag">{text.tagline}</p>}
          {text.about && <p>{text.about}</p>}
          {social.length > 0 && <nav className="footer-social" aria-label="VOIDAJ elsewhere">{social.map((s) => <Go key={s.label} to={s.url}>{s.label}</Go>)}</nav>}
        </div>
        <div className="footer-cols">
          {sections.map((s) => {
            const list = <ul>{s.links.map((l) => <li key={l.label + l.to}><Go to={l.to}>{l.label}</Go></li>)}</ul>
            return wide
              ? <nav key={s.id} aria-label={s.title}><h2>{s.title}</h2>{list}</nav>
              : <details key={s.id}><summary>{s.title}</summary>{list}</details>
          })}
        </div>
      </div>
      <div className="footer-end">
        {text.motto && <p className="footer-motto">{text.motto}</p>}
        <p>VOIDAJ is operated by {COMPANY}, a company registered in {COMPANY_COUNTRY}{text.cac ? ` (CAC registration number ${text.cac})` : ''}.</p>
        {text.trademark && <p>{text.trademark}</p>}
        {line}
      </div>
    </footer>
  )
}
