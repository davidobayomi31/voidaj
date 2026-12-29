// Community ratings — a trust signal members leave so newcomers can tell
// a community is real and active, not a scam or an abandoned shell.
// Shown in words, with how many people said so: a bare "4.2/5" told nobody
// anything (Nuel, Dec 26: "something better than number ratings").
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'

// The input side still needs five choices; numbered steps carry the same
// meaning as stars without the glyph.
export function RatingScale({ value, onRate, disabled }) {
  const [hover, setHover] = useState(0)
  const shown = hover || value
  return (
    <span className="rating-scale" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n} type="button"
          className={`rating-step ${n <= shown ? 'on' : ''}`}
          disabled={disabled || !onRate}
          onMouseEnter={() => onRate && setHover(n)}
          onClick={() => onRate?.(n)}
          aria-label={`Rate ${n} out of 5`}
        >
          {n}
        </button>
      ))}
    </span>
  )
}

const WORDS = ['Not what it says', 'A bit quiet', 'Okay', 'Good', 'Great']
const TRUST = [[4.5, 'Loved by members', 'heart', 'love'], [3.5, 'Trusted by members', 'badge-check', 'good'], [2.5, 'Mixed views', 'users', 'mixed'], [0, 'Members have doubts', 'info', 'low']]
const trustOf = (rating) => TRUST.find(([from]) => rating.avg >= from)

export function RatingSummary({ rating }) {
  // One person's view isn't a verdict, so it takes two before it says anything.
  if (!rating || rating.count < 2) return null
  const [, label, icon, tone] = trustOf(rating)
  return <span className={`trust-chip ${tone}`} title={`${rating.count} members said how it is`}><Icon name={icon} size={12} /> {label}</span>
}

export function RatingWidget({ community, onRated }) {
  const { user } = useApp()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const count = community.rating?.count || 0
  const rate = async (stars) => {
    if (!user) return navigate('/auth')
    setBusy(true)
    try { const { community: c } = await api.rateCommunity(community.id, stars); onRated(c) }
    finally { setBusy(false) }
  }
  return (
    <div className="card side-card">
      <div className="side-card-head"><Icon name="shield" size={15} /> What members say</div>
      <p className="rating-widget-row">
        {count > 1 ? <><RatingSummary rating={community.rating} /> <span className="meta-dim">{count} people said so</span></>
          : <span className="meta-dim">{count ? 'One person has had their say. More are needed before it shows.' : 'Nobody has said yet.'}</span>}
      </p>
      <p className="meta-dim">{community.rating?.mine ? 'You said:' : 'How is this community?'}</p>
      <div className="trust-pick" role="group" aria-label="How is this community?">
        {WORDS.map((w, i) => <button key={w} type="button" className={community.rating?.mine === i + 1 ? 'on' : ''} aria-pressed={community.rating?.mine === i + 1} disabled={busy} onClick={() => rate(i + 1)}>{w}</button>)}
      </div>
    </div>
  )
}
