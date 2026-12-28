// The Filters panel on Notifications (src/noticeKinds.js). "New only" and the
// words box only change what's on screen; the rest is saved and also decides
// what the bell counts.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../state.jsx'
import { Icon } from './Icons.jsx'
import { findCommunity } from '../communities.js'
import { NOTICE_FROM, NOTICE_KINDS, NO_FILTER, filterOn } from '../noticeKinds.js'

export function NoticeFilters({ view, setView }) {
  const { user, profile, saveProfile } = useApp()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const has = !!user?.planGives?.noticeFilters
  // Kept here too, so ticking two boxes quickly doesn't undo the first.
  const [f, setF] = useState(user?.settings?.noticeFilter ?? NO_FILTER)
  const save = async (patch) => {
    const was = f, next = { ...f, ...patch }
    setF(next); setError('')
    try { await saveProfile({ settings: { noticeFilter: next } }) } catch (e) { setF(was); setError(e.message) }
  }
  const toggle = (list, id, out) => (out ? [...list, id] : list.filter((x) => x !== id))
  const mine = profile.communities.map(findCommunity).filter(Boolean)
  return (
    <div className="sf nf">
      <button type="button" className="btn ghost small" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
        <Icon name="filter" size={14} /> Filters{has && (filterOn(f) || view.fresh || view.words) ? ' · on' : ''}
      </button>
      {open && !has && <p className="card sf-panel">Choose exactly what you’re told about with a paid plan. <Link to="/settings/plan">See plans</Link></p>}
      {open && has && (
        <div className="card sf-panel" role="group" aria-label="Filters">
          <div className="sf-grid">
            <label className="field"><span>Find in the list</span><input className="job-input" type="search" value={view.words} maxLength={60} placeholder="A name or a word" onChange={(e) => setView({ ...view, words: e.target.value })} /></label>
            <label className="field"><span>From</span>
              <select className="job-select" value={f.from} onChange={(e) => save({ from: e.target.value })}>{NOTICE_FROM.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
            </label>
          </div>
          <label className="check-row"><input type="checkbox" checked={view.fresh} onChange={(e) => setView({ ...view, fresh: e.target.checked })} /><span>New since your last visit only</span></label>
          <fieldset><legend>Tell me about</legend>
            {NOTICE_KINDS.map(([id, label]) => <label key={id} className="check-row"><input type="checkbox" checked={!f.off.includes(id)} onChange={(e) => save({ off: toggle(f.off, id, !e.target.checked) })} /><span>{label}</span></label>)}
          </fieldset>
          {mine.length > 0 && !f.off.includes('communityPosts') && (
            <fieldset><legend>New posts from these communities</legend>
              {mine.map((c) => <label key={c.id} className="check-row"><input type="checkbox" checked={!f.communities.includes(c.id)} onChange={(e) => save({ communities: toggle(f.communities, c.id, !e.target.checked) })} /><span>{c.name}</span></label>)}
            </fieldset>
          )}
          <p className="meta-dim">People asking to join your community, offers on your jobs, group invites and accounts whose bell you turned on always come through.</p>
          {error && <p className="auth-error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  )
}
