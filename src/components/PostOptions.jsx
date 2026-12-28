// The extra choices on a post (Dec 24): where it's about, a category, and
// takes switched off. Folded away behind one button so writing a quick post
// stays quick. Shared by Home's composer, a community's, and Edit post.
import { useState } from 'react'
import { Icon } from './Icons.jsx'
import { CategorySelect, CategoryTag } from './Categories.jsx'

export const noOptions = { location: '', category: '', takesOff: false }
// How many photos a post holds, and for how long a public one stays up, come
// from the member's plan (server/plans.js), which founders can change.
export const photosFor = (user) => user?.planGives?.photos ?? 5
export const lifespanFor = (user) => { const d = user?.planGives?.postDays ?? 90; return d === 365 ? 'a year' : `${d} days` }

export function PostOptions({ value, onChange, start = false }) {
  const used = [value.location, value.category, value.takesOff].filter(Boolean).length
  const [open, setOpen] = useState(start || used > 0)
  const set = (patch) => onChange({ ...value, ...patch })
  return (
    <div className="post-opts">
      <button type="button" className="link-btn post-opts-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="filter" size={13} /> More options{used ? ` · ${used} set` : ''} <Icon name="chevron-down" size={13} className={open ? 'up' : ''} />
      </button>
      {open && (
        <div className="post-opts-body">
          <label className="field"><span>Location</span>
            <input className="job-input" value={value.location} onChange={(e) => set({ location: e.target.value })} placeholder="e.g. Tafawa Balewa Square, Lagos" maxLength={80} />
          </label>
          <div className="field"><span>Category</span>
            <CategorySelect value={value.category || ''} onChange={(category) => set({ category })} optional />
          </div>
          <label className="check-row"><input type="checkbox" checked={!value.takesOff} onChange={(e) => set({ takesOff: !e.target.checked })} /><span>Let people leave takes</span></label>
        </div>
      )}
    </div>
  )
}

// The same details, shown on a post.
export function PostDetails({ post }) {
  if (!post.location && !post.category) return null
  return (
    <div className="post-details">
      {post.location && (
        <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(post.location)}`} target="_blank" rel="noopener noreferrer"><Icon name="map-pin" size={12} /> {post.location}</a>
      )}
      {post.category && <CategoryTag id={post.category} />}
    </div>
  )
}
