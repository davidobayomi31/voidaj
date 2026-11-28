// Admin → Usernames (Nuel, Nov 27): check whether a username is free, hold
// names back from sign-up, hand one to a chosen account, and see every
// change. The rules are in server/handles.js; the routes in server/usernames.js.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'

const CATEGORY = {
  restricted: 'Restricted · never given out',
  official: 'Official · VOIDAJ and feature names',
  place: 'Place · cities and regions',
  premium: 'Premium · rare or exclusive',
}
const ACTION = { reserved: 'Reserved', unreserved: 'Released', assigned: 'Given to', changed: 'Changed by' }
const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function AdminUsernames() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [check, setCheck] = useState('')
  const [result, setResult] = useState(null)
  const [form, setForm] = useState({ handle: '', category: 'official', note: '' })
  const [assign, setAssign] = useState({ handle: '', user: '' })
  const [msg, setMsg] = useState('')
  const load = () => api.adminUsernames().then(setData).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])

  const run = (fn, done) => async (e) => {
    e?.preventDefault?.()
    setMsg('')
    try { const r = await fn(); done?.(r); load() } catch (er) { setMsg(er.message) }
  }

  if (error) return <p className="auth-error">{error}</p>
  if (!data) return <p className="meta-dim">Loading usernames…</p>

  return (
    <div className="un-admin">
      <section className="card un-card">
        <div className="side-card-head"><Icon name="search" size={15} /> Is it free?</div>
        <form className="un-row" onSubmit={run(() => api.adminCheckUsername(check), setResult)}>
          <input value={check} onChange={(e) => { setCheck(e.target.value); setResult(null) }} placeholder="@username" aria-label="Username to check" />
          <button className="btn primary small" disabled={!check.trim()}>Check</button>
        </form>
        {result && (
          <p className={`un-result ${result.status}`}>
            @{result.handle}: {result.status === 'available' ? 'free to claim'
              : result.status === 'taken' ? <>taken by <Link to={`/profile/${result.user?.id}`}>{result.user?.name}</Link></>
              : result.reason}
          </p>
        )}
      </section>

      <section className="card un-card">
        <div className="side-card-head"><Icon name="lock" size={15} /> Reserve a username</div>
        <form className="un-row wrap" onSubmit={run(() => api.adminReserveUsername(form), () => setForm({ handle: '', category: form.category, note: '' }))}>
          <input value={form.handle} onChange={(e) => setForm({ ...form, handle: e.target.value })} placeholder="@lagos" aria-label="Username" />
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} aria-label="Kind">
            {Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Note (optional)" aria-label="Note" />
          <button className="btn primary small" disabled={!form.handle.trim()}>Reserve</button>
        </form>
        <div className="side-card-head un-sub"><Icon name="user" size={15} /> Give a username to an account</div>
        <form className="un-row wrap" onSubmit={run(() => api.adminAssignUsername(assign.handle, assign.user), () => setAssign({ handle: '', user: '' }))}>
          <input value={assign.handle} onChange={(e) => setAssign({ ...assign, handle: e.target.value })} placeholder="Username to give" aria-label="Username to give" />
          <input value={assign.user} onChange={(e) => setAssign({ ...assign, user: e.target.value })} placeholder="Their current @username" aria-label="Account" />
          <button className="btn primary small" disabled={!assign.handle.trim() || !assign.user.trim()}>Give</button>
        </form>
        {msg && <p className="auth-error">{msg}</p>}
      </section>

      <section className="card un-card">
        <div className="side-card-head"><Icon name="shield" size={15} /> Reserved ({data.reserved.length})</div>
        {data.reserved.length ? (
          <ul className="un-list">
            {data.reserved.map((r) => (
              <li key={r.handle}>
                <b>@{r.handle}</b>
                <span className="meta-dim">{CATEGORY[r.category]?.split(' · ')[0] || r.category}{r.assignedTo && <> · <Link to={`/profile/${r.assignedTo.id}`}>{r.assignedTo.name}</Link></>}{r.note && ` · ${r.note}`}</span>
                <button className="link-btn danger" onClick={run(() => { if (!window.confirm(`Release @${r.handle}? Anyone could then claim it.`)) throw new Error('Kept.'); return api.adminReleaseUsername(r.handle) })}>Release</button>
              </li>
            ))}
          </ul>
        ) : <p className="meta-dim">Nothing reserved yet.</p>}
        <details className="un-builtin">
          <summary>Always blocked ({data.builtIn.length} built in)</summary>
          <p className="meta-dim">{data.builtIn.map((h) => `@${h}`).join(' · ')}</p>
          <p className="meta-dim">Usernames containing voidaj, admin, moderator, official, verified or support are also refused, including look-alikes such as v0idaj or adm1n.</p>
        </details>
      </section>

      <section className="card un-card">
        <div className="side-card-head"><Icon name="clock" size={15} /> History</div>
        {data.history.length ? (
          <ul className="un-list">
            {data.history.map((h) => (
              <li key={h.id}>
                <b>@{h.handle}</b>
                <span className="meta-dim">
                  {h.action === 'changed' ? <>from @{h.oldHandle} by {h.user?.name || 'a member'}</>
                    : h.action === 'assigned' ? <>{ACTION.assigned} {h.user?.name || 'an account'}{h.oldHandle ? ` (was @${h.oldHandle})` : ''}</>
                    : ACTION[h.action] || h.action}
                  {h.actor && h.action !== 'changed' && ` · by ${h.actor.name}`} · {when(h.at)}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="meta-dim">No changes yet.</p>}
      </section>
    </div>
  )
}
