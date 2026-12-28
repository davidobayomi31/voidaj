// Invite & Unlock (David, Dec 23): what bringing friends to VOIDAJ unlocks,
// where you stand, and what's next. The second tab of VOIDAJ Journey, where
// each tier is a level (server/unlocks.js).
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from '../components/Icons.jsx'
import { InviteCard } from './Badges.jsx'
import { useUnlocks, refreshUnlocks, nextStepText } from '../unlocks.jsx'

const UNLOCK_ICON = {
  'photo-filters': 'image', 'custom-title': 'edit', 'disappearing-messages': 'clock', 'status-extras': 'sparkle',
  'start-community': 'community', 'free-promotion': 'megaphone', 'live-first': 'radio', 'gold-ring': 'award',
}

// A tier's line on the ladder: unlocked, how many to go, or locked.
export function tierState(tier, d) {
  if (!d) return { label: `${tier.friends} friends`, on: false }
  if (tier.unlocked) return { label: tier.byFriends || !tier.byLevel ? 'Unlocked' : 'Unlocked by level', on: true }
  const togo = Math.max(0, tier.friends - d.friends)
  return { label: `${togo} to go`, on: false }
}

// `anyLocked` false means an admin has every lock switched off (the
// default while VOIDAJ is new): nothing shows as locked.
function Ladder({ tiers, d, anyLocked }) {
  return (
    <ol className="unlock-ladder">
      {tiers.map((t) => {
        const st = anyLocked ? tierState(t, d) : { label: 'Open to everyone', on: true }
        const isNext = d?.next?.tier === t.tier
        return (
          <li key={t.tier} className={`card unlock-tier ${st.on ? 'on' : ''} ${isNext ? 'next' : ''}`}>
            <div className="unlock-tier-head">
              <span className="unlock-tier-num">{st.on ? <Icon name="check" size={16} /> : t.tier}</span>
              <span className="unlock-tier-name">
                <b>{t.name}</b>
                <em>{t.friends} active friends, or reach {t.name} by taking part</em>
              </span>
              <span className={`bd-chip ${st.on ? 'on' : ''}`}>{st.on ? <Icon name="check" size={12} /> : <Icon name="lock" size={12} />} {st.label}</span>
            </div>
            <ul className="unlock-list">
              {t.unlocks.map((u) => (
                <li key={u.id}>
                  <Icon name={UNLOCK_ICON[u.id] || 'star'} size={16} />
                  <span><b>{u.name}</b><em>{u.blurb}</em>{anyLocked && u.open && <em className="unlock-open">Open to everyone for now</em>}</span>
                </li>
              ))}
            </ul>
          </li>
        )
      })}
    </ol>
  )
}

function Progress({ d }) {
  return (
    <section className="card unlock-progress">
      <div className="unlock-count">
        <b>{d.friends}</b>
        <span>active {d.friends === 1 ? 'friend' : 'friends'}<em>{d.tier ? `You’re at ${d.tiers[d.tier - 1].name}` : 'No tier unlocked yet'}</em></span>
      </div>
      {d.next && (
        <>
          <div className="lv-bar" role="progressbar" aria-label={`Progress to ${d.next.name}`} aria-valuenow={d.next.progress} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${Math.max(4, d.next.progress)}%` }} />
          </div>
          <p className="unlock-next"><b>{nextStepText(d)}.</b> Or reach {d.next.name} by taking part. <Link to="/journey">Your level</Link></p>
        </>
      )}
      {!d.next && <p className="unlock-next"><b>{nextStepText(d)}</b></p>}
      {d.waiting > 0 && (
        <p className="meta-dim unlock-waiting">
          <Icon name="clock" size={13} /> {d.waiting} {d.waiting === 1 ? 'person has' : 'people have'} joined from your link but {d.waiting === 1 ? 'doesn’t' : 'don’t'} count yet.
          A friend counts once they confirm their email and join in, like posting or joining a community, in their first {d.activeDays} days.
        </p>
      )}
      {d.everything && <p className="meta-dim"><Icon name="shield" size={13} /> As a VOIDAJ admin you have every unlock, so you can try each one.</p>}
    </section>
  )
}

function CustomTitle({ d }) {
  const [title, setTitle] = useState(d.customTitle || '')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const { refreshMe } = useApp()
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setMsg('')
    try {
      const r = await api.setCustomTitle(title)
      setTitle(r.customTitle)
      refreshMe?.().catch(() => {})
      refreshUnlocks()
      setMsg(r.customTitle ? 'Saved. It shows under your name.' : 'Removed.')
    } catch (err) { setMsg(err.message) }
    setBusy(false)
  }
  return (
    <section className="card bd-section">
      <div className="row-head"><h2>Your custom title</h2><span className="bd-chip on"><Icon name="check" size={12} /> Unlocked</span></div>
      <form className="unlock-title-form" onSubmit={save}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={32} placeholder="e.g. Yaba’s best jollof" aria-label="Custom title" />
        <button className="btn primary small" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
      {msg && <p className="meta-dim">{msg}</p>}
    </section>
  )
}

export default function Invite({ inside = false }) {
  const { user, loading } = useApp()
  const navigate = useNavigate()
  const { data: d } = useUnlocks()
  const [table, setTable] = useState(null)
  useEffect(() => { if (!user) api.unlockTiers().then(setTable).catch(() => {}) }, [user?.id])
  const tiers = d?.tiers || table?.tiers
  const anyLocked = d ? d.anyLocked : !!table?.anyLocked

  return (
    <div className={inside ? 'jn-inside' : 'page unlock-page'}>
      {!inside && <header className="bd-hero">
        <span className="bd-hero-mark"><Icon name="user-plus" size={30} /></span>
        <h1>Invite friends, unlock more</h1>
        <p className="meta-dim">Bring friends to VOIDAJ to unlock extras. Posting, chat, jobs, events and joining communities are always open to everyone.</p>
      </header>}

      {(d || table) && !anyLocked && (
        <div className="unlock-note" role="note">
          <Icon name="check" size={15} />
          <span><b>Everything is open to everyone right now</b> while VOIDAJ is new. Your active friends still count, so you keep your place on the ladder, and Connectors still get the gold ring.</span>
        </div>
      )}
      {loading && <p className="meta-dim">Loading…</p>}
      {!loading && !user && (
        <div className="card feed-empty">
          <strong>Sign up to get your invite link</strong>
          <button className="btn primary small" onClick={() => navigate('/auth')}>Step in</button>
        </div>
      )}
      {user && !d && <p className="meta-dim">Loading…</p>}
      {user && d && (
        <>
          <Progress d={d} />
          <InviteCard user={user} count={d.joined} />
          {d.unlocked.includes('custom-title') && <CustomTitle d={d} />}
        </>
      )}

      {tiers && (
        <section className="bd-section">
          <h2 className="unlock-h">What you unlock</h2>
          <Ladder tiers={tiers} d={d} anyLocked={anyLocked} />
        </section>
      )}

      <section className="card bd-section unlock-how">
        <h2>How a friend counts</h2>
        <ul>
          <li><Icon name="link" size={15} /> They sign up from your invite link.</li>
          <li><Icon name="mail" size={15} /> They confirm their email.</li>
          <li><Icon name="community" size={15} /> They join in within their first {tiers ? (d || table).activeDays : 7} days, like posting or joining a community.</li>
        </ul>
        <p className="meta-dim">Each one also opens when you reach that level by taking part. <Link to="/journey?tab=earn">What you can do</Link></p>
      </section>
    </div>
  )
}
