import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from './Icons.jsx'

// A shared VOIDAJ link (an event, community, job, profile or post) shown as
// a card: picture, title, line and a button (Nuel, Dec 17). The details come
// from /api/link-preview (server/previews.js) and are kept for the visit.
const LINK = /https?:\/\/(?:www\.)?(?:voidaj\.com|localhost(?::\d+)?)(\/(?:event|community|u|profile|post)\/[\w.-]+|\/jobs\?job=[\w-]+)/i
const cache = new Map()
const ICON = { event: 'calendar', community: 'community', job: 'briefcase', service: 'hand-coins', profile: 'user', post: 'edit' }

export const firstVoidajLink = (text) => (LINK.exec(String(text || '')) || [])[1] || null

export function LinkCard({ text }) {
  const path = firstVoidajLink(text)
  const [p, setP] = useState(() => (path ? cache.get(path) : null))
  useEffect(() => {
    if (!path || cache.has(path)) { setP(path ? cache.get(path) : null); return }
    let live = true
    fetch(`/api/link-preview?path=${encodeURIComponent(path)}`).then((r) => r.json()).then((d) => { cache.set(path, d.preview || null); if (live) setP(d.preview || null) }).catch(() => {})
    return () => { live = false }
  }, [path])
  if (!path || !p) return null
  return (
    <Link to={p.path} className="link-card" onClick={(e) => e.stopPropagation()}>
      {p.image ? <span className="link-card-img" style={{ backgroundImage: `url(${p.image})` }} /> : <span className="link-card-img none"><Icon name={ICON[p.kind] || 'link'} size={22} /></span>}
      <span className="link-card-text">
        <em>{p.kind === 'profile' ? 'Profile' : p.kind[0].toUpperCase() + p.kind.slice(1)} on VOIDAJ</em>
        <strong>{p.title}</strong>
        {p.sub && <span>{p.sub}</span>}
      </span>
      <span className="link-card-cta">{p.cta}</span>
    </Link>
  )
}
