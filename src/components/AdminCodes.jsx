// Admin → Prices & Plans: discount codes, and giving someone a plan for free
// (Nuel, Dec 24 and 27; server/plan-money.js).
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { priceText } from '../countries.js'

const BLANK = { code: '', kind: 'percent', value: '', covers: ['plan'], plans: [], most: '', firstOnly: false, ends: '', note: '' }
const day = (t) => new Date(Number(t)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
export function AdminCodes() {
  const [d, setD] = useState(null)
  const [f, setF] = useState(null)
  const [g, setG] = useState({ who: '', plan: '', days: '30', reason: '' })
  const [msg, setMsg] = useState({})
  useEffect(() => { api.adminCodes().then(setD).catch((e) => setMsg({ error: e.message })) }, [])
  if (!d) return msg.error ? <p className="auth-error">{msg.error}</p> : null
  const run = async (fn, ok) => { setMsg({ busy: true }); try { setD(await fn()); setMsg({ ok }); return true } catch (e) { setMsg({ error: e.message }); return false } }
  const off = !d.founder || !!msg.busy
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const flip = (k, id) => setF({ ...f, [k]: f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id] })
  const add = async (e) => {
    e.preventDefault()
    const body = { code: f.code, [f.kind]: f.value, covers: f.covers, plans: f.plans, most: f.most || 0, firstOnly: f.firstOnly, note: f.note, ends: f.ends ? new Date(`${f.ends}T23:59:59`).getTime() : null }
    if (await run(() => api.addCode(body), 'Added. It works from now on.')) setF(null)
  }
  const planName = (id) => d.plans.find((p) => p.id === id)?.name || id
  return (
    <section className="card price-group admin-codes">
      <h3>Discount codes</h3>
      <p className="meta-dim">Each account can use a code once. There’s always at least ₦100 left to pay.</p>
      {d.codes.length > 0 && <ul className="note-list">{d.codes.map((c) => (
        <li key={c.id} className={c.on ? '' : 'off'}>
          <div className="note-row"><span><b>{c.code}</b> {c.ends && c.ends < Date.now() && <i className="plan-state off">Ended</i>}</span>
            <label className="settings-toggle"><input type="checkbox" role="switch" aria-label={`${c.code} on`} checked={c.on} disabled={off} onChange={() => run(() => api.switchCode(c.id, !c.on), c.on ? 'Switched off.' : 'Switched on.')} /><span className="switch" aria-hidden="true" /></label></div>
          <p>{c.percent ? `${c.percent}%` : priceText(c.amount, 'NGN')} off {c.covers.map((k) => d.kinds.find(([x]) => x === k)?.[1].toLowerCase()).join(', ')}{c.plans.length ? ` (${c.plans.map(planName).join(', ')})` : ''}{c.firstOnly ? ', first purchase only' : ''}{c.ends ? `, until ${day(c.ends)}` : ''}</p>
          <p className="meta-dim">Used {c.used}{c.most ? ` of ${c.most}` : ''} {c.used === 1 && !c.most ? 'time' : 'times'} · {priceText(c.given, 'NGN')} taken off{c.note ? ` · ${c.note}` : ''}</p>
        </li>))}</ul>}
      {d.founder && !f && <button type="button" className="btn ghost small" onClick={() => setF(BLANK)}>New code</button>}
      {f && (
        <form className="settings-form note-form" onSubmit={add}>
          <div className="price-row">
            <label className="price-in"><span>Code</span><input className="job-input" value={f.code} maxLength={30} placeholder="LAGOS20" autoCapitalize="characters" autoCorrect="off" onChange={set('code')} /></label>
            <label className="price-in"><span>Takes off</span><select className="job-select" value={f.kind} onChange={set('kind')}><option value="percent">A percentage</option><option value="amount">An amount in ₦</option></select></label>
            <label className="price-in"><span>{f.kind === 'percent' ? 'Percentage (1 to 90)' : 'Amount (₦)'}</span><input className="job-input" inputMode="numeric" value={f.value} onChange={set('value')} /></label>
          </div>
          <fieldset className="buy-choice"><legend>For</legend>{d.kinds.map(([k, l]) => <label key={k} className="check-row"><input type="checkbox" checked={f.covers.includes(k)} onChange={() => flip('covers', k)} /><span>{l}</span></label>)}</fieldset>
          {f.covers.includes('plan') && d.plans.length > 1 && <fieldset className="buy-choice"><legend>Only these plans (none ticked means all)</legend>{d.plans.map((p) => <label key={p.id} className="check-row"><input type="checkbox" checked={f.plans.includes(p.id)} onChange={() => flip('plans', p.id)} /><span>{p.name}</span></label>)}</fieldset>}
          <div className="price-row">
            <label className="price-in"><span>How many people (empty means no limit)</span><input className="job-input" inputMode="numeric" value={f.most} onChange={set('most')} /></label>
            <label className="price-in"><span>Last day (optional)</span><input className="job-input" type="date" value={f.ends} onChange={set('ends')} /></label>
            <label className="price-in"><span>Note for the team (optional)</span><input className="job-input" value={f.note} maxLength={160} onChange={set('note')} /></label>
          </div>
          <label className="check-row"><input type="checkbox" checked={f.firstOnly} onChange={(e) => setF({ ...f, firstOnly: e.target.checked })} /><span>Only for someone’s first purchase</span></label>
          <div className="settings-actions"><button className="btn primary small" disabled={off || !f.code.trim() || !f.value.trim() || !f.covers.length}>Add code</button><button type="button" className="btn ghost small" onClick={() => setF(null)}>Cancel</button></div>
        </form>
      )}
      <h3>Automatic renewals</h3>
      <p className="meta-dim">{d.renewals.active} {d.renewals.active === 1 ? 'person has' : 'people have'} agreed to renew{d.renewals.failing ? `, and ${d.renewals.failing} ${d.renewals.failing === 1 ? 'payment is' : 'payments are'} being tried again` : ''}. To pause them all, use Dashboard Settings → Site switches.</p>
      <h3>Give a plan</h3>
      <p className="meta-dim">Free, and it never renews. They’re told, and the reason is kept here.</p>
      {d.founder && (
        <form className="price-row" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.givePlan({ ...g, plan: g.plan || d.plans[0]?.id }), 'Given. We’ve told them.')) setG({ ...g, who: '', reason: '' }) }}>
          <label className="price-in"><span>Username</span><input className="job-input" value={g.who} placeholder="@username" autoCapitalize="none" autoCorrect="off" onChange={(e) => setG({ ...g, who: e.target.value })} /></label>
          <label className="price-in"><span>Plan</span><select className="job-select" value={g.plan || d.plans[0]?.id} onChange={(e) => setG({ ...g, plan: e.target.value })}>{d.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="price-in"><span>Days</span><input className="job-input" inputMode="numeric" value={g.days} onChange={(e) => setG({ ...g, days: e.target.value })} /></label>
          <label className="price-in"><span>Why</span><input className="job-input" value={g.reason} maxLength={200} onChange={(e) => setG({ ...g, reason: e.target.value })} /></label>
          <button className="btn primary small" disabled={off || !g.who.trim() || g.reason.trim().length < 5}>Give plan</button>
        </form>
      )}
      {d.gifts.length > 0 && <ul className="note-list">{d.gifts.map((x) => <li key={x.id}><p><b>{x.name}</b> · {planName(x.plan)}, {x.days} {x.days === 1 ? 'day' : 'days'}</p><p className="meta-dim">{day(x.at)}{x.by ? ` · ${x.by}` : ''}{x.reason ? ` · ${x.reason}` : ''}</p></li>)}</ul>}
      {msg.ok && <p className="settings-note ok" role="status">{msg.ok}</p>}{msg.error && <p className="auth-error" role="alert">{msg.error}</p>}
    </section>
  )
}
