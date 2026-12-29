// A poll on a post: tap a choice to vote, tap another to change it.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'

export function Poll({ postId, poll: first }) {
  const { user } = useApp()
  const navigate = useNavigate()
  const [poll, setPoll] = useState(first)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const shown = poll.options.some((o) => o.votes !== null)
  const vote = async (i) => {
    if (!user) return navigate('/auth')
    if (busy || poll.mine === i) return
    setBusy(true); setError('')
    try { setPoll(await api.votePoll(postId, i)) } catch (e) { setError(e.message) }
    setBusy(false)
  }
  return (
    <div className="poll" role="group" aria-label="Poll">
      {poll.options.map((o, i) => {
        const share = shown && poll.total ? Math.round((o.votes / poll.total) * 100) : 0
        return (
          <button key={i} type="button" className={poll.mine === i ? 'mine' : ''} aria-pressed={poll.mine === i} disabled={busy} onClick={() => vote(i)}>
            {shown && <i style={{ width: `${share}%` }} aria-hidden="true" />}
            <span>{poll.mine === i && <Icon name="check" size={14} />} {o.text}</span>{shown && <b>{share}%</b>}
          </button>
        )
      })}
      <p className="meta-dim" aria-live="polite">{error || `${poll.total} ${poll.total === 1 ? 'vote' : 'votes'}${shown ? '' : ' · vote to see the results'}`}</p>
    </div>
  )
}

// Two to four choices, while writing the post.
export function PollEditor({ value, onChange }) {
  const set = (i, text) => onChange(value.map((x, n) => (n === i ? text : x)))
  return (
    <div className="poll-edit" role="group" aria-label="Poll choices">
      {value.map((x, i) => <input key={i} className="job-input" value={x} maxLength={60} placeholder={`Choice ${i + 1}`} aria-label={`Choice ${i + 1}`} onChange={(e) => set(i, e.target.value)} />)}
      <span>
        {value.length < 4 && <button type="button" className="link-btn" onClick={() => onChange([...value, ''])}><Icon name="plus" size={13} /> Another choice</button>}
        <button type="button" className="link-btn" onClick={() => onChange(null)}>Remove poll</button>
      </span>
    </div>
  )
}
