// Handing a community, business page or event to someone else (Nuel, Dec 24
// and 26; server/handover.js). HandOver is the owner's control, HandoverList
// the offers someone made or was made, and AdminHandovers the team's side.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import * as api from '../api.js'
import { useApp } from '../state.jsx'
import { Overlay } from './Overlay.jsx'
import { Icon } from './Icons.jsx'
import { askConfirm } from './ConfirmHost.jsx'

export const WORD = { community: 'community', business: 'business page', event: 'event' }
const STAY = { community: 'Stay on as an admin', event: 'Stay on as a co-host' }
const STATE = { offered: 'Waiting for an answer', review: 'With the VOIDAJ team', done: 'Handed over', declined: 'Said no', cancelled: 'Taken back', expired: 'Ran out', refused: 'Not allowed', passed: 'Passed on when an account closed' }
const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export function HandOver({ kind, id, name }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="btn ghost small" onClick={() => setOpen(true)}><Icon name="user-check" size={14} /> Hand over</button>
      {open && <Sheet kind={kind} id={id} name={name} onClose={() => setOpen(false)} />}
    </>
  )
}

function Sheet({ kind, id, name, onClose }) {
  const [d, setD] = useState(null)
  const [f, setF] = useState({ to: '', stay: kind !== 'business', note: '', password: '' })
  const [state, setState] = useState({ busy: false, error: '' })
  const load = () => api.handoversOf(kind, id).then(setD).catch((e) => setState({ busy: false, error: e.message }))
  useEffect(() => { load() }, [kind, id])
  const run = async (fn) => { setState({ busy: true, error: '' }); try { await fn(); await load(); setState({ busy: false, error: '' }) } catch (e) { setState({ busy: false, error: e.message }) } }
  const open = d?.handovers.find((h) => ['offered', 'review'].includes(h.status))
  const past = d?.handovers.filter((h) => h !== open) || []
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  return (
    <Overlay className="sheet-backdrop" onClick={onClose}>
      <div className="sheet handover-sheet" role="dialog" aria-label={`Hand over ${name}`} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><strong>Hand over {name}</strong><button type="button" className="icon-btn subtle" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button></div>
        {!d ? <p className="meta-dim">{state.error || 'Loading…'}</p> : open ? (
          <div className="handover-open">
            <p><b>Offered to {open.to?.name}</b> on {day(open.at)}. {open.status === 'review' ? `They said yes. The VOIDAJ team is looking at it because ${open.reasons.join(', and ')}.` : `It stays yours until they say yes. The offer runs out on ${day(open.expiresAt)}.`}</p>
            <button type="button" className="btn ghost small" disabled={state.busy} onClick={() => run(() => api.cancelHandover(open.id))}>Take it back</button>
          </div>
        ) : (
          <form className="settings-form" onSubmit={(e) => { e.preventDefault(); run(() => api.offerHandover({ kind, id, ...f })) }}>
            <p className="meta-dim">They become the owner of this {WORD[kind]} once they say yes. You can’t undo it after that. A blue check doesn’t move with it.</p>
            {d.checks.length > 0 && <p className="handover-check"><Icon name="info" size={15} /> The VOIDAJ team will look at this one first, because {d.checks.join(', and ')}.</p>}
            <label className="settings-field"><span>Their username</span><span className="settings-prefixed"><span>@</span><input value={f.to} onChange={(e) => setF({ ...f, to: e.target.value.replace(/^@/, '') })} placeholder="username" autoCapitalize="none" autoCorrect="off" required /></span></label>
            <label className="settings-field"><span>Message (optional)</span><input value={f.note} onChange={set('note')} maxLength={300} /></label>
            {STAY[kind] && <label className="check-row"><input type="checkbox" checked={f.stay} onChange={set('stay')} /><span>{STAY[kind]}</span></label>}
            <label className="settings-field"><span>Your password</span><input type="password" value={f.password} onChange={set('password')} autoComplete="current-password" /><span className="meta-dim">Leave this empty if you only sign in with Google or Apple.</span></label>
            <button className="btn primary" disabled={state.busy || !f.to.trim()}>{state.busy ? 'Sending…' : 'Offer it'}</button>
          </form>
        )}
        {d && state.error && <p className="auth-error" role="alert">{state.error}</p>}
        {past.length > 0 && <><h4>History</h4><ul className="care-rows">{past.map((h) => <li key={h.id}><span className="care-row-text"><b>{h.from?.name || 'Former member'} to {h.to?.name || 'Former member'}</b><em>{STATE[h.status]} · {day(h.closedAt || h.at)}</em></span></li>)}</ul></>}
      </div>
    </Overlay>
  )
}

export function HandoverList() {
  const { user, refreshMe } = useApp()
  const [list, setList] = useState(null)
  const [state, setState] = useState({ busy: false, error: '' })
  const load = () => api.myHandovers().then(setList).catch((e) => setState({ busy: false, error: e.message }))
  useEffect(() => { load() }, [])
  if (!list) return <p className="meta-dim">{state.error || 'Loading…'}</p>
  const run = async (fn) => { setState({ busy: true, error: '' }); try { await fn(); await refreshMe?.() } catch (e) { setState({ busy: false, error: e.message }); await load(); return } await load(); setState({ busy: false, error: '' }) }
  const accept = async (h) => {
    if (await askConfirm({ title: `Take over ${h.title}?`, body: `You’ll own this ${WORD[h.kind]} and be responsible for it.${h.kind === 'business' ? ' If you follow or reviewed it, that’s removed.' : ''}`, confirm: 'Take it over' })) run(() => api.answerHandover(h.id, true))
  }
  const live = list.filter((h) => ['offered', 'review'].includes(h.status)); const past = list.filter((h) => !live.includes(h))
  const mine = (h) => h.from?.id === user?.id
  return (
    <>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {live.length === 0 && <p className="meta-dim">Nothing is waiting. To hand something over, open your community, business page or event and choose Hand over.</p>}
      {live.map((h) => (
        <section key={h.id} className="card handover-card">
          <Link to={h.link}><b>{h.title}</b></Link>
          <p>{mine(h) ? `You offered this ${WORD[h.kind]} to ${h.to?.name}.` : `${h.from?.name} wants to hand you this ${WORD[h.kind]}.`} {h.status === 'review' ? `The VOIDAJ team is looking at it because ${h.reasons.join(', and ')}.` : `The offer runs out on ${day(h.expiresAt)}.`}</p>
          {h.note && <p className="handover-note">“{h.note}”</p>}
          <div className="settings-actions">
            {mine(h) ? <button type="button" className="btn ghost small" disabled={state.busy} onClick={() => run(() => api.cancelHandover(h.id))}>Take it back</button> : h.status === 'offered' && <>
              <button type="button" className="btn primary small" disabled={state.busy} onClick={() => accept(h)}>Take it over</button>
              <button type="button" className="btn ghost small" disabled={state.busy} onClick={() => run(() => api.answerHandover(h.id, false))}>No thanks</button>
            </>}
          </div>
        </section>
      ))}
      {past.length > 0 && <section className="card handover-card"><h3>History</h3><ul className="care-rows">{past.map((h) => <li key={h.id}><span className="care-row-text"><b>{h.title}</b><em>{h.from?.name || 'Former member'} to {h.to?.name || 'Former member'} · {STATE[h.status]} · {day(h.closedAt || h.at)}{h.teamNote && ` · ${h.teamNote}`}</em></span></li>)}</ul></section>}
    </>
  )
}

export function AdminHandovers() {
  const [list, setList] = useState(null)
  const [notes, setNotes] = useState({})
  const [msg, setMsg] = useState({ ok: '', error: '' })
  const load = () => api.adminHandovers().then(setList).catch((e) => setMsg({ ok: '', error: e.message }))
  useEffect(() => { load() }, [])
  if (!list) return <p className="meta-dim">{msg.error || 'Loading…'}</p>
  const decide = async (h, allow) => {
    if (allow && !(await askConfirm({ title: `Hand ${h.title} to ${h.to?.name}?`, body: 'Money already paid stays with the person it was paid to. New payments go to the new owner.', confirm: 'Allow it' }))) return
    try { await api.decideHandover(h.id, allow, notes[h.id] || ''); setMsg({ ok: allow ? 'Handed over.' : 'Refused.', error: '' }); load() } catch (e) { setMsg({ ok: '', error: e.message }) }
  }
  const waiting = list.filter((h) => h.status === 'review'); const rest = list.filter((h) => h.status !== 'review')
  const who = (h) => <><Link to={`/profile/${h.from?.id}`}>{h.from?.name || 'Former member'}</Link> to <Link to={`/profile/${h.to?.id}`}>{h.to?.name || 'Former member'}</Link></>
  return (
    <div className="fd-grid">
      <section className="card adm-panel fd-panel wide">
        <h2><Icon name="user-check" size={16} /> Waiting for the team · {waiting.length}</h2>
        {msg.ok && <p className="settings-note ok" role="status">{msg.ok}</p>}{msg.error && <p className="auth-error" role="alert">{msg.error}</p>}
        <p className="fd-note">Both people agreed, but money or a report is involved. Check that before you allow it.</p>
        {waiting.length === 0 && <p className="meta-dim">Nothing is waiting.</p>}
        {waiting.map((h) => (
          <div key={h.id} className="handover-decide">
            <p><Link to={h.link}><b>{h.title}</b></Link> · {WORD[h.kind]} · {who(h)}</p>
            <ul>{h.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            <input className="site-words" value={notes[h.id] || ''} onChange={(e) => setNotes({ ...notes, [h.id]: e.target.value })} placeholder="A note. Needed if you refuse, and both people see it" aria-label={`Note for ${h.title}`} maxLength={300} />
            <div className="settings-actions"><button type="button" className="btn primary small" onClick={() => decide(h, true)}>Allow</button><button type="button" className="btn ghost small" onClick={() => decide(h, false)}>Refuse</button></div>
          </div>
        ))}
      </section>
      <section className="card adm-panel fd-panel wide"><h2><Icon name="file-text" size={16} /> All handovers</h2>{rest.length ? <ul className="care-rows">{rest.map((h) => <li key={h.id}><span className="care-row-text"><b>{h.title}</b><em>{WORD[h.kind]} · {who(h)} · {STATE[h.status]} · {day(h.closedAt || h.at)}{h.teamNote && ` · ${h.teamNote}`}</em></span></li>)}</ul> : <p className="meta-dim">None yet.</p>}</section>
    </div>
  )
}
