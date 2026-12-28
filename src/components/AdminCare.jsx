// Founder Dashboard: warn, limit or suspend someone, and what's waiting in
// Recently deleted.
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { Overlay } from './Overlay.jsx'
import { askConfirm } from './ConfirmHost.jsx'
import { KIND } from './AccountCare.jsx'

const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const TITLE = { warning: 'Warning', block: 'Limited', suspension: 'Suspended' }
const LONG = [['1', '24 hours (a cool-down)'], ['3', '3 days'], ['7', '7 days'], ['30', '30 days'], ['', 'Until we lift it']]
const line = (i) => [i.features.map((f) => f.label).join(', '), i.state === 'warning' ? day(i.at) : i.state === 'lifted' ? `${day(i.at)}, lifted ${day(i.liftedAt)}` : `${day(i.at)} to ${i.until ? day(i.until) : 'lifted'}${i.state === 'ended' ? ' (over)' : ''}`, i.by && `by ${i.by}`].filter(Boolean).join(' · ')

export function EnforceDialog({ user, onClose, onSuspended }) {
  const [data, setData] = useState(null)
  const [f, setF] = useState({ kind: 'warning', features: [], days: '1', reason: '', note: '' })
  const [state, setState] = useState({ busy: false, error: '', done: '' })
  useEffect(() => { api.adminStanding(user.id).then(setData).catch((e) => setState((s) => ({ ...s, error: e.message }))) }, [user.id])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const tick = (id) => setF({ ...f, features: f.features.includes(id) ? f.features.filter((x) => x !== id) : [...f.features, id] })
  const run = async (fn, done) => {
    setState({ busy: true, error: '', done: '' })
    try { const items = await fn(); if (items) setData((d) => ({ ...d, items })); setState({ busy: false, error: '', done }) } catch (e) { setState({ busy: false, error: e.message, done: '' }) }
  }
  const send = (e) => {
    e.preventDefault()
    if (f.kind === 'suspension') return run(async () => { await api.adminSuspend(user.id, f.reason.trim(), f.days, f.note.trim()); onSuspended(f.reason.trim()); onClose() })
    run(async () => { const items = await api.adminEnforce(user.id, { ...f, reason: f.reason.trim() }); setF({ ...f, reason: '', note: '', features: [] }); return items }, `${user.name} has been told.`)
  }
  const all = data?.features || []
  return (
    <Overlay className="confirm-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="card modal-card enforce" role="dialog" aria-modal="true" aria-labelledby="enforce-title">
        <header><h3 id="enforce-title">{user.name}</h3><button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" size={18} /></button></header>
        <form className="settings-form" onSubmit={send}>
          <div className="seg" role="radiogroup" aria-label="What to do">
            {[['warning', 'Warn'], ['block', 'Limit'], ['suspension', 'Suspend']].map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={f.kind === id} className={f.kind === id ? 'on' : ''} onClick={() => setF({ ...f, kind: id })}>{label}</button>)}
          </div>
          <p className="meta-dim">{f.kind === 'warning' ? 'They’re told what was wrong. Nothing is blocked.' : f.kind === 'block' ? 'They can still sign in, read, and finish jobs and payments, but can’t do what you tick.' : 'They can’t sign in, and their profile, posts, takes and open jobs are hidden until it ends.'}</p>
          {f.kind === 'block' && (
            <fieldset className="enforce-what"><legend className="settings-label">What they can’t do</legend>
              <label className="check-row"><input type="checkbox" checked={all.length > 0 && f.features.length === all.length} onChange={(e) => setF({ ...f, features: e.target.checked ? all.map((x) => x.id) : [] })} /><b>All of these</b></label>
              {all.map((x) => <label key={x.id} className="check-row"><input type="checkbox" checked={f.features.includes(x.id)} onChange={() => tick(x.id)} />{x.label}</label>)}
            </fieldset>
          )}
          {f.kind !== 'warning' && <label className="settings-field"><span className="settings-label">For how long</span><select className="job-select" value={f.days} onChange={set('days')}>{LONG.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
          <label className="settings-field"><span className="settings-label">Reason, which they’ll see</span><textarea rows={3} maxLength={200} value={f.reason} onChange={set('reason')} required /></label>
          <label className="settings-field"><span className="settings-label">Note for the team (optional, they won’t see it)</span><input value={f.note} maxLength={500} onChange={set('note')} /></label>
          <div className="settings-actions">
            <button className={`btn ${f.kind === 'suspension' ? 'danger' : 'primary'} small`} disabled={state.busy || f.reason.trim().length < 5 || (f.kind === 'block' && !f.features.length)}>{state.busy ? 'One moment…' : f.kind === 'warning' ? 'Send warning' : f.kind === 'block' ? 'Limit account' : 'Suspend account'}</button>
          </div>
          {state.done && <p className="settings-note ok" role="status">{state.done}</p>}
          {state.error && <p className="auth-error" role="alert">{state.error}</p>}
        </form>
        <h4>History</h4>
        {!data ? <p className="meta-dim">Loading…</p> : !data.items.length ? <p className="meta-dim">Nothing on this account.</p> : (
          <ul className="care-rows">{data.items.map((i) => (
            <li key={i.id}><span className="care-row-text"><b>{TITLE[i.kind]}: {i.reason || 'no reason given'}</b><em>{line(i)}</em>{i.note && <em>Team note: {i.note}</em>}</span>
              {i.kind === 'block' && i.state === 'active' && <button type="button" className="btn ghost small" disabled={state.busy} onClick={() => run(() => api.adminLift(i.id), 'Lifted.')}>Lift</button>}</li>
          ))}</ul>
        )}
      </div>
    </Overlay>
  )
}

// Safety → Suspended & banned: who has been warned or limited.
export function EnforcementLog() {
  const [items, setItems] = useState(null)
  useEffect(() => { api.adminEnforcement().then(setItems).catch(() => setItems([])) }, [])
  if (!items) return <p className="meta-dim">Loading…</p>
  if (!items.length) return <p className="meta-dim">Nobody has been warned or limited yet.</p>
  return <ul className="care-rows">{items.map((i) => <li key={i.id}><span className="care-row-text"><b>{i.who} <span className="meta-dim">{i.handle}</span></b><em>{TITLE[i.kind]}: {i.reason || 'no reason given'}</em><em>{line(i)}</em></span>{i.state === 'active' && <b className="adm-paused">Active</b>}</li>)}</ul>
}

const PERIOD = { post: 'Posts and takes', community: 'Communities', business: 'Business pages', profile: 'Extra profiles', account: 'Accounts' }
export function AdminDeleted() {
  const [d, setD] = useState(null)
  const [days, setDays] = useState(null)
  const [msg, setMsg] = useState({ ok: '', error: '' })
  const load = () => api.adminDeleted().then((x) => { setD(x); setDays(x.days) }).catch((e) => setMsg({ ok: '', error: e.message }))
  useEffect(() => { load() }, [])
  if (!d) return <p className="meta-dim">{msg.error || 'Loading…'}</p>
  const run = async (fn, ok) => { setMsg({ ok: '', error: '' }); try { await fn(); setMsg({ ok, error: '' }); load() } catch (e) { setMsg({ ok: '', error: e.message }) } }
  const name = (i) => i.title || `A ${KIND[i.kind].toLowerCase()}`
  const restore = async (i) => { if (await askConfirm({ title: `Put “${name(i)}” back?`, body: 'It comes back as it was.', confirm: 'Put it back' })) run(() => api.adminRestoreDeleted(i.id), 'Restored.') }
  const clear = async (i) => { if (await askConfirm({ title: `Delete “${name(i)}” for good?`, body: 'It’s cleared now and can’t be brought back.', confirm: 'Delete for good', danger: true })) run(() => api.adminClearDeleted(i.id), 'Deleted for good.') }
  const waiting = d.items.filter((i) => i.state === 'waiting'); const past = d.items.filter((i) => i.state !== 'waiting')
  const row = (i) => (
    <li key={i.id}>
      <span className="care-row-text"><b>{name(i)}</b><em>{KIND[i.kind]}{i.owner && ` · ${i.owner}`}{i.byTeam ? ` · deleted by ${i.by || 'the team'}` : ''} · {day(i.at)}{i.state === 'waiting' ? ` · goes on ${day(i.until)}` : ` · ${i.state === 'restored' ? 'restored' : 'cleared'}${i.closedAt ? ` ${day(i.closedAt)}` : ''}`}</em></span>
      {i.state === 'waiting' && <><button type="button" className="btn ghost small" onClick={() => restore(i)}>Restore</button><button type="button" className="link-btn danger" onClick={() => clear(i)}>Delete for good</button></>}
    </li>
  )
  return (
    <div className="fd-grid">
      <section className="card adm-panel fd-panel wide">
        <h2><Icon name="trash" size={16} /> Waiting · {waiting.length}</h2>
        {msg.ok && <p className="settings-note ok" role="status">{msg.ok}</p>}{msg.error && <p className="auth-error" role="alert">{msg.error}</p>}
        {waiting.length ? <ul className="care-rows">{waiting.map(row)}</ul> : <p className="meta-dim">Nothing is waiting to be cleared.</p>}
      </section>
      <form className="card adm-panel fd-panel" onSubmit={(e) => { e.preventDefault(); run(() => api.adminDeletedDays(Object.fromEntries(Object.entries(days).map(([k, v]) => [k, Number(v)]))), 'Saved.') }}>
        <h2><Icon name="clock" size={16} /> How long things wait</h2>
        <div className="care-days">{Object.entries(PERIOD).map(([k, label]) => <label key={k}><span>{label}</span><input type="number" min="1" max="30" required value={days[k]} disabled={!d.founder} onChange={(e) => setDays({ ...days, [k]: e.target.value })} /><span>days</span></label>)}</div>
        {d.founder ? <button className="btn primary small">Save</button> : <p className="fd-note">Only founders can change this.</p>}
        <p className="fd-note">From 1 to 30 days. A change counts for things deleted from now on.</p>
      </form>
      <section className="card adm-panel fd-panel"><h2><Icon name="file-text" size={16} /> Restored and cleared</h2>{past.length ? <ul className="care-rows">{past.map(row)}</ul> : <p className="meta-dim">Nothing yet.</p>}</section>
    </div>
  )
}
