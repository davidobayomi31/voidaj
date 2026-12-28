// VOIDAJ Journey (Nuel, Dec 27): your level, who you've invited, what you can
// earn, and your rewards (server/journey.js). /invite opens the second tab.
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from '../components/Icons.jsx'
import { Avatar } from '../components/bits.jsx'
import { BadgeArt } from './Badges.jsx'
import Invite from './Invite.jsx'
import { GROUPS, FRAMES, REWARD_TYPES } from '../journeyKinds.js'

const TABS = [['journey', 'Journey'], ['invite', 'Invite & Unlock'], ['earn', 'Explore & Earn'], ['rewards', 'My Rewards']]
const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`
const num = (n) => Number(n).toLocaleString('en-GB')
export const REWARD_ICON = { frame: 'user', tool: 'sparkle', room: 'plus-circle', promo: 'megaphone', bump: 'arrow-up', keep: 'clock' }
const ABOUT = Object.fromEntries(REWARD_TYPES.map((t) => [t.id, t.about]))

// What a reward gives and for how long, in one line.
export function rewardLine(r) {
  const what = r.type === 'promo' ? `Promotes one listing for up to ${days(r.amount || 3)}.` : ABOUT[r.type]
  const long = r.uses ? `Use it ${r.uses === 1 ? 'once' : `${r.uses} times`}${r.days ? `, within ${days(r.days)} of claiming` : ''}.` : r.days ? `Lasts ${days(r.days)}.` : 'Yours for good.'
  return `${what} ${long}`
}
const howTo = (r, d) => (r.way === 'level' ? `Reach ${d.levels[r.level]?.name}` : r.way === 'achievement' ? `Earn “${d.achievements.find((a) => a.id === r.achievement)?.name || 'an achievement'}”` : r.campaign || 'For everyone, for a while')
const Art = ({ r }) => (r.type === 'frame' ? <span className={`jn-frame ring-${r.of}`} aria-hidden="true" /> : <span className="jn-icon" aria-hidden="true"><Icon name={REWARD_ICON[r.type] || 'award'} size={18} /></span>)

function Levels({ d }) {
  const now = Math.min(d.level?.level ?? -1, d.levels.length - 1)
  return (
    <ol className="jn-levels">{d.levels.map((l) => (
      <li key={l.level} className={l.level < now ? 'done' : l.level === now ? 'now' : ''} aria-current={l.level === now ? 'step' : undefined}>
        <span className="jn-dot">{l.level < now ? <Icon name="check" size={14} /> : l.level + 1}</span>
        <div>
          <b>{l.name}</b>{l.level === now && <i className="plan-state">You’re here</i>}
          <p>{l.blurb}</p>
          <p className="meta-dim">{l.level ? `${num(l.invites)} counted invites, or ${num(l.at)} points` : 'Where everyone starts'}</p>
          {l.rewards.length > 0 && <p className="jn-gives"><Icon name="award" size={13} /> {l.rewards.map((r) => r.name).join(', ')}</p>}
        </div>
      </li>
    ))}</ol>
  )
}

function Progress({ d }) {
  const { next } = d
  return (
    <section className="card jn-now">
      <div className="lv-top"><span className="lv-rank">{d.level.level + 1}</span><span className="lv-text"><b>{d.level.name}</b><em>{num(d.points)} points · {num(d.invites.counted)} counted {d.invites.counted === 1 ? 'invite' : 'invites'}</em></span></div>
      <div className="lv-bar" role="progressbar" aria-label={`Progress to ${next.name}`} aria-valuenow={d.progress} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${Math.max(4, d.progress)}%` }} /></div>
      <p className="meta-dim">{d.invitesToNext ? `${num(d.invitesToNext)} more counted ${d.invitesToNext === 1 ? 'invite' : 'invites'} or ` : ''}{num(d.toNext)} more points to {next.name}. You can get there without inviting anyone.</p>
    </section>
  )
}

function Achievements({ d }) {
  return GROUPS.map(([g, label]) => {
    const list = d.achievements.filter((a) => a.group === g)
    return list.length > 0 && (
      <section key={g} className="jn-group"><h2>{label}</h2><ul className="jn-list">{list.map((a) => {
        const reward = d.rewards.find((r) => r.way === 'achievement' && r.achievement === a.id)
        return (
          <li key={a.id} className={`card ${a.earnedAt ? 'done' : ''}`}>
            <BadgeArt badge={{ id: a.id, style: a.style }} size={44} locked={!a.earnedAt} />
            <div><b>{a.name}</b><p>{a.how}</p>
              {a.earnedAt ? <p className="meta-dim">Earned {day(a.earnedAt)} · {a.points} points</p> : <>
                {a.target > 1 && d.level && <div className="lv-bar" role="progressbar" aria-label={a.name} aria-valuenow={a.count} aria-valuemin={0} aria-valuemax={a.target}><span style={{ width: `${(100 * a.count) / a.target}%` }} /></div>}
                <p className="meta-dim">{a.target > 1 && d.level ? `${a.count} of ${a.target} · ` : ''}{a.points} points{reward ? `, and ${reward.name.replace(/^A /, 'a ')}` : ''}{a.ends ? ` · until ${day(a.ends)}` : ''}</p></>}
            </div>
          </li>
        )
      })}</ul></section>
    )
  })
}

const WHERE = { promo: ['/businesses', 'Promote a listing'], bump: ['/jobs?view=mine', 'Bump a listing up'], keep: ['/profile/me', 'Pick a post'] }
function Rewards({ d, onChange }) {
  const { setUser } = useApp()
  const [state, setState] = useState({ busy: '', error: '', ok: '' })
  const run = async (key, fn, ok) => {
    setState({ busy: key })
    try { const r = await fn(); onChange(r.journey); setUser((u) => u && { ...u, ring: r.user.ring }); setState({ ok }); api.me().then((u) => u && setUser(u)).catch(() => {}) } catch (e) { setState({ error: e.message }) }
  }
  const of = (...s) => d.grants.filter((g) => s.includes(g.status))
  const ready = of('ready'), active = of('active'), past = of('used', 'expired', 'revoked')
  const later = d.rewards.filter((r) => !d.grants.some((g) => g.rewardId === r.id))
  const frames = FRAMES.filter(([id]) => active.some((g) => g.type === 'frame' && g.of === id))
  return (
    <>
      {d.hold && <p className="unlock-note" role="note"><Icon name="info" size={15} /><span>Your rewards are paused while the team looks at your account. Reason: {d.hold}</span></p>}
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}{state.ok && <p className="settings-note ok" role="status">{state.ok}</p>}
      <section className="jn-group"><h2>Ready to claim</h2>
        {ready.length === 0 ? <p className="meta-dim">Nothing waiting right now.</p> : <ul className="jn-list">{ready.map((g) => (
          <li key={g.id} className="card"><Art r={g} /><div><b>{g.name}</b><p>{rewardLine(g)}</p>{g.reason && <p className="meta-dim">From the team: {g.reason}</p>}</div>
            <button type="button" className="btn primary small" disabled={!!state.busy || !!d.hold} aria-label={`Claim ${g.name}`} onClick={() => run(g.id, () => api.claimReward(g.id), `${g.name} is yours.`)}>{state.busy === g.id ? 'Claiming…' : 'Claim'}</button></li>
        ))}</ul>}
      </section>
      {frames.length > 0 && <section className="jn-group"><h2>Your frame</h2><div className="jn-frames" role="radiogroup" aria-label="Your frame">
        {[['', 'None'], ...frames].map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={d.frame === id} className={d.frame === id ? 'on' : ''} disabled={!!state.busy} onClick={() => run('frame', () => api.wearFrame(id), 'Saved.')}><span className={`jn-frame ${id ? `ring-${id}` : ''}`} />{label}</button>)}
      </div></section>}
      {active.length > 0 && <section className="jn-group"><h2>Yours now</h2><ul className="jn-list">{active.map((g) => (
        <li key={g.id} className="card"><Art r={g} /><div><b>{g.name}</b><p>{g.uses ? `${g.uses - g.used} of ${g.uses} left` : g.until ? `Until ${day(g.until)}` : 'Yours for good'}{g.uses && g.until ? `, until ${day(g.until)}` : ''}</p></div>
          {WHERE[g.type] && <Link className="btn ghost small" to={WHERE[g.type][0]}>{WHERE[g.type][1]}</Link>}</li>
      ))}</ul></section>}
      {later.length > 0 && <section className="jn-group"><h2>Still to earn</h2><ul className="jn-list">{later.map((r) => (
        <li key={r.id} className="card locked"><Art r={r} /><div><b>{r.name}</b><p>{howTo(r, d)}{r.ends ? ` · until ${day(r.ends)}` : ''}</p></div><Icon name="lock" size={16} /></li>
      ))}</ul></section>}
      {past.length > 0 && <section className="jn-group"><h2>History</h2><ul className="jn-past">{past.map((g) => (
        <li key={g.id}><b>{g.name}</b><span className="meta-dim">{g.status === 'used' ? `Used ${day(g.closedAt || g.at)}${g.usedOn[0]?.on ? ` on ${g.usedOn.map((u) => u.on).join(', ')}` : ''}` : g.status === 'expired' ? `Ended ${day(g.until)}` : `Taken back: ${g.reason}`}</span></li>
      ))}</ul></section>}
      <label className="settings-toggle"><span><b>Tell me about new levels and rewards</b></span><input type="checkbox" role="switch" checked={d.news} onChange={async (e) => { const on = e.target.checked; onChange({ ...d, news: on }); try { setUser(await api.updateMe({ settings: { journeyNews: on } })) } catch (x) { onChange({ ...d, news: !on }); setState({ error: x.message }) } }} /><i className="switch" aria-hidden="true" /></label>
    </>
  )
}

const STATE = { counted: 'Counts', waiting: 'Not yet', checking: 'Being checked', late: 'Didn’t join in in time', refused: 'Doesn’t count' }
function People({ d }) {
  const { people } = d.invites
  if (!people.length) return null
  return (
    <section className="card bd-section"><h2>People you invited</h2>
      <ul className="jn-people">{people.map((p) => (
        <li key={p.id}><Link to={`/profile/${encodeURIComponent(p.handle || p.id)}`}><Avatar user={p} size={34} /><span><b>{p.name}</b><em>{day(p.at)}{p.reason ? ` · ${p.reason}` : ''}</em></span></Link><i className={`plan-state ${p.state === 'counted' ? '' : 'off'}`}>{STATE[p.state]}</i></li>
      ))}</ul>
      {people.some((p) => p.state === 'checking') && <p className="meta-dim">We check some sign-ups by hand to keep this fair. You don’t need to do anything.</p>}
    </section>
  )
}

export default function Journey() {
  const { user, loading } = useApp()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = TABS.some(([t]) => t === params.get('tab')) ? params.get('tab') : 'journey'
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (loading) return
    setD(null); setError(''); (user ? api.myJourney() : api.journeyLevels()).then(setD).catch((e) => setError(e.message))
  }, [user?.id, loading])
  const waiting = d?.grants?.filter((g) => g.status === 'ready').length || 0
  return (
    <div className="page unlock-page jn-page">
      <header className="bd-hero"><span className="bd-hero-mark"><Icon name="rocket" size={30} /></span><h1>VOIDAJ Journey</h1><p className="meta-dim">Take part, bring people along, and pick up rewards on the way.</p></header>
      <div className="seg float-bar jn-tabs" role="tablist">{TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setParams(id === 'journey' ? {} : { tab: id }, { replace: true })}>{label}{id === 'rewards' && waiting > 0 && <i className="jn-count" aria-label={`${waiting} to claim`}>{waiting}</i>}</button>)}</div>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {tab === 'invite' ? <><Invite inside />{user && d?.invites && <People d={d} />}</> : !d ? !error && <p className="meta-dim">Loading…</p> : <>
        {!user && <div className="card feed-empty"><strong>Sign up to start your journey</strong><button className="btn primary small" onClick={() => navigate('/auth')}>Step in</button></div>}
        {tab === 'journey' && <>{user && d.level && <Progress d={d} />}<Levels d={d} />
          <p className="meta-dim">Your level is separate from Basic, Pro and Prime. Posting, chat, privacy and safety are the same for everyone at every level.</p></>}
        {tab === 'earn' && <Achievements d={d} />}
        {tab === 'rewards' && user && d.grants && <Rewards d={d} onChange={setD} />}
      </>}
    </div>
  )
}
