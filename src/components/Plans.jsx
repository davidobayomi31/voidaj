// Paid plans (server/pricing.js): Settings → Subscription & Plans, and Admin → Prices &
// Plans, where a founder types what everything costs. Nothing is for sale
// until it has a price there.
import { useEffect, useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { askConfirm } from './ConfirmHost.jsx'

export const money = (kobo) => `₦${(Number(kobo) / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`
const date = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

// Coming back from Paystack to `?paystack=<kind>&reference=…`: checks the
// payment with the server, tidies the address, and says how it went.
export function usePaid(kind, onDone) {
  const [params, setParams] = useSearchParams()
  const [state, setState] = useState(null) // null | 'checking' | 'ok' | an error to show
  const reference = params.get('reference') || params.get('trxref')
  const back = params.get('paystack') === kind
  useEffect(() => {
    if (!back) return
    const tidy = () => setParams((p) => { p.delete('paystack'); p.delete('reference'); p.delete('trxref'); return p }, { replace: true })
    if (!reference) { tidy(); return }
    setState('checking')
    api.verifyPayment(reference)
      .then((r) => setState(r.ok ? 'ok' : 'That payment didn’t go through. You haven’t been charged for anything you didn’t get.'))
      .catch((e) => setState(e.message))
      .finally(() => { onDone?.(); tidy() })
  }, [back, reference]) // eslint-disable-line react-hooks/exhaustive-deps
  return state
}
export function PaidNote({ state, children }) {
  if (!state) return null
  if (state === 'checking') return <p className="meta-dim" role="status">Checking your payment…</p>
  if (state === 'ok') return <p className="evd-funds-thanks" role="status"><Icon name="check" size={14} /> {children}</p>
  return <p className="auth-error" role="alert">{state}</p>
}

// One allowance in words, for a plan's list.
const says = (e, v) => (e.kind === 'feature' ? e.label : `${e.kind === 'room' && v > 1 ? 'Up to ' : ''}${v} ${e.kind === 'room' ? (v === 1 ? e.one : e.many) : e.unit}`)
// While limits are off, how many communities or events a plan has isn't a
// reason to buy it, so it isn't shown as one.
const counts = (e, limitsOn) => e.kind !== 'room' || e.always || limitsOn

function Usage({ me, offer }) {
  return (
    <section className="card plan-usage">
      <h3>What you’re using</h3>
      {!me.limitsOn && <p className="meta-dim">Limits aren’t switched on yet, so you can go over the numbers here.</p>}
      <ul>
        {offer.entitlements.filter((e) => e.kind === 'room').map((e) => {
          const used = me.usage[e.id]; const most = me.allowances[e.id]; const left = Math.max(0, most - used)
          return (
            <li key={e.id}>
              <span><b>{e.label}</b><em>{most === 0 ? (used ? `You keep the ${used} you have` : 'Not in your plan') : `${used} of ${most}${me.extra[e.id] ? ` (${me.extra[e.id]} extra)` : ''} · ${left} left`}</em></span>
              {most > 0 && <i className="plan-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (used / most) * 100)}%` }} /></i>}
            </li>
          )
        })}
        {offer.entitlements.filter((e) => e.kind === 'amount' && me.allowances[e.id] > 0).map((e) => <li key={e.id}><span><b>{e.label}</b><em>{me.allowances[e.id]}</em></span></li>)}
      </ul>
      {me.slots.length > 0 && <p className="meta-dim">Extra room you bought: {me.slots.map((s) => { const e = offer.entitlements.find((x) => x.id === s.id); return `${s.amount} ${s.amount === 1 ? e?.one : e?.many} until ${date(s.until)}` }).join(', ')}.</p>}
    </section>
  )
}

const INSIGHTS = [['posts', 'Posts'], ['sparks', 'Sparks on your posts'], ['takes', 'Takes on your posts'], ['looms', 'Looms of your posts'], ['followers', 'New followers'], ['applications', 'People interested in your jobs']]
function Insights() {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { api.myInsights().then(setD).catch((e) => setError(e.message)) }, [])
  return (
    <section className="card plan-insights">
      <h3>Your insights</h3>
      <p className="meta-dim">The last 30 days, next to the 30 before.</p>
      {!d ? <p className="meta-dim">{error || 'Loading…'}</p> : (
        <>
          <dl>{INSIGHTS.map(([k, label]) => <div key={k}><dt>{label}</dt><dd>{d[k].now}<em>{d[k].before} before</em></dd></div>)}</dl>
          {d.topPosts.length > 0 && <><h4>Posts people answered most</h4><ul>{d.topPosts.map((p) => <li key={p.id}><Link to={`/post/${p.id}`}>{p.title}</Link><em>{p.sparks} {p.sparks === 1 ? 'spark' : 'sparks'} · {p.takes} {p.takes === 1 ? 'take' : 'takes'}</em></li>)}</ul></>}
          {d.events.length > 0 && <><h4>Your latest events</h4><ul>{d.events.map((e) => <li key={e.id}><Link to={`/event/${e.id}`}>{e.title}</Link><em>{e.going} going</em></li>)}</ul></>}
        </>
      )}
    </section>
  )
}

function ExtraRoom({ slots, buy, busy }) {
  const [pick, setPick] = useState(slots[0].id)
  const [n, setN] = useState(1)
  const [period, setPeriod] = useState('month')
  const s = slots.find((x) => x.id === pick)
  const by = s[period] ? period : s.month ? 'month' : 'year'
  return (
    <section className="card plan-extra">
      <h3>Just need a little more room?</h3>
      <p className="meta-dim">Add to what you have without changing plan.</p>
      <div className="plan-extra-row">
        <label><span>What</span><select className="job-select" value={pick} onChange={(e) => setPick(e.target.value)}>{slots.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
        <label><span>How many</span><select className="job-select" value={n} onChange={(e) => setN(Number(e.target.value))}>{[1, 2, 3, 5, 10, 20].map((x) => <option key={x}>{x}</option>)}</select></label>
        <label><span>For</span><select className="job-select" value={by} onChange={(e) => setPeriod(e.target.value)}>{s.month && <option value="month">One month</option>}{s.year && <option value="year">One year</option>}</select></label>
      </div>
      <button type="button" className="btn primary" disabled={!!busy} onClick={() => buy('slot', () => api.slotCheckout(pick, by, n))}>{busy === 'slot' ? 'One moment…' : `Add for ${money(s[by] * n)}`}</button>
    </section>
  )
}

// Extras on their own, a month at a time.
function Extras({ addons, me, buy, busy }) {
  return (
    <section className="card plan-extra">
      <h3>Just want one extra?</h3>
      <p className="meta-dim">Each lasts a month. Nothing renews by itself; buy it again to add another month.</p>
      <ul className="addon-list">
        {addons.map((a) => (
          <li key={a.id}>
            <span><b>{a.name}</b><em>{a.about}</em>{me.addons[a.id] && <em>You have it until {date(me.addons[a.id])}.</em>}</span>
            {me.planHas[a.id] ? <i className="plan-state">In your plan</i>
              : <button type="button" className="btn ghost small" disabled={!!busy} aria-label={`${a.name}: ${money(a.month)} for a month`} onClick={() => buy(`addon-${a.id}`, () => api.addonCheckout(a.id))}>{busy === `addon-${a.id}` ? 'One moment…' : `${me.addons[a.id] ? 'Add a month' : 'Get it'} · ${money(a.month)}`}</button>}
          </li>
        ))}
      </ul>
      {(me.allowances.cardStyles || me.allowances.profileStyles || me.allowances.decor) && <p><Link to="/id">Choose your card design, theme and badge</Link></p>}
    </section>
  )
}

export function PlanSettings() {
  const { setUser } = useApp()
  const [me, setMe] = useState(null)
  const [offer, setOffer] = useState(null)
  const [period, setPeriod] = useState('month')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const load = () => api.myPlan().then((d) => { setMe(d); setUser(d.user) }).catch((e) => setError(e.message))
  useEffect(() => { load(); api.prices().then(setOffer).catch((e) => setError(e.message)) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const paidPlan = usePaid('plan', load)
  const paidSlot = usePaid('slot', load)
  const paidAddon = usePaid('addon', load)
  if (!me || !offer) return <p className="meta-dim">{error || 'Loading…'}</p>
  const periods = ['month', 'year'].filter((k) => offer.compare.some((p) => p[k]))
  const by = periods.includes(period) ? period : periods[0] || 'month'
  const rank = offer.compare.find((p) => p.id === (me.plan || 'basic'))?.rank ?? 0
  const buy = async (what, start) => {
    setBusy(what); setError('')
    try { const { url } = await start(); window.location.assign(url) } catch (e) { setError(e.message); setBusy('') }
  }
  const cancel = async (off) => {
    if (off && !(await askConfirm({ title: `Cancel ${me.name}?`, body: `You keep it until ${date(me.planUntil)}, and nothing you made is deleted. After that you’re on ${me.next[0]?.name || 'Basic'}.`, confirm: 'Cancel plan', cancel: 'Keep it' }))) return
    setBusy('cancel'); setError('')
    try { await api.cancelPlan(off); await load() } catch (e) { setError(e.message) }
    setBusy('')
  }
  const end = !me.plan ? 'Free, for as long as you like.'
    : me.cancelled ? `Cancelled. You keep it until ${date(me.planUntil)}.`
      : me.next[0] ? `Until ${date(me.planUntil)}, then ${me.next[0].name} until ${date(me.next[0].until)}.`
        : `Renew by ${date(me.planUntil)} to keep it. Nothing is charged by itself; we’ll email you 3 days before.`
  return (
    <div className="plan-page">
      <PaidNote state={paidPlan || paidSlot || paidAddon}>Payment received. Thank you!</PaidNote>
      <section className="card plan-now">
        <Icon name={me.plan ? 'award' : 'user'} size={22} />
        <span><b>You’re on {me.name}{me.plan && <i className={`plan-state${me.cancelled ? ' off' : ''}`}>{me.cancelled ? 'Cancelled' : 'Active'}</i>}</b>
          <em>{me.period ? `Paid by the ${me.period}. ` : ''}{end}</em></span>
        {me.plan && <button type="button" className="btn ghost small" disabled={!!busy} onClick={() => cancel(!me.cancelled)}>{me.cancelled ? 'Keep my plan' : 'Cancel plan'}</button>}
      </section>
      <Usage me={me} offer={offer} />
      {me.allowances.insights && <Insights />}

      <h2 className="plan-h">Compare plans</h2>
      {periods.length > 1 && (
        <div className="seg plan-period" role="radiogroup" aria-label="Pay for">
          <button type="button" role="radio" aria-checked={by === 'month'} className={by === 'month' ? 'on' : ''} onClick={() => setPeriod('month')}>One month</button>
          <button type="button" role="radio" aria-checked={by === 'year'} className={by === 'year' ? 'on' : ''} onClick={() => setPeriod('year')}>One year</button>
        </div>
      )}
      <div className="plan-cards">
        {offer.compare.map((p) => {
          const mine = (me.plan || 'basic') === p.id
          const lines = offer.entitlements.filter((e) => p.gives[e.id] && counts(e, offer.limitsOn))
          return (
            <section key={p.id} className={`card plan-card${mine ? ' on' : ''}`}>
              <h3>{p.name}{mine && <i className="plan-state">Your plan</i>}</h3>
              <p className="meta-dim">{p.blurb}</p>
              <p className="plan-price">{p.id === 'basic' ? <b>Free</b> : p[by] ? <><b>{money(p[by])}</b> for one {by}</> : <span className="meta-dim">No price yet</span>}</p>
              <ul>
                {p.id === 'basic' && <li><Icon name="check" size={14} /> Posting, messages, communities, events, jobs and finding people and businesses</li>}
                {lines.map((e) => <li key={e.id}><Icon name="check" size={14} /> {says(e, p.gives[e.id])}</li>)}
              </ul>
              {p.id !== 'basic' && <button type="button" className={`btn ${p.rank >= rank ? 'primary' : 'ghost'}`} disabled={!!busy || !p[by]} onClick={() => buy(p.id, () => api.planCheckout(p.id, by))}>
                {!p[by] ? 'Not on sale yet' : busy === p.id ? 'One moment…' : mine ? `Add another ${by}` : p.rank > rank ? `Get ${p.name}` : `Move to ${p.name} after`}</button>}
            </section>
          )
        })}
      </div>
      <p className="meta-dim">Moving up starts as soon as you’ve paid, and any time left on your old plan is kept for afterwards. Moving down starts when your current plan ends. Changing plan never deletes anything you’ve made.</p>
      {offer.addons?.length > 0 && <Extras addons={offer.addons} me={me} buy={buy} busy={busy} />}
      {offer.slots.length > 0 && <ExtraRoom slots={offer.slots} buy={buy} busy={busy} />}
      {periods.length > 0 && <p className="meta-dim">You pay once through Paystack, for the time you pick. Refunds aren’t automatic: if something went wrong, write to us from Help &amp; Support.</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      <section className="card plan-receipts">
        <h3>Payment history</h3>
        {me.purchases.length === 0 ? <p className="meta-dim">Nothing yet.</p>
          : <ul>{me.purchases.map((p) => <li key={p.reference}><span>{p.label}<em>{date(p.paidAt)}</em></span><b>{money(p.total)}</b></li>)}</ul>}
      </section>
    </div>
  )
}

// Who pays VOIDAJ's ticket commission, and the organisers and events with a
// rate of their own.
const NEW_RATE = { scope: 'host', who: '', kind: 'agreed', percent: '', note: '' }
function TicketRates({ d, setD }) {
  const [f, setF] = useState(NEW_RATE)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const act = async (fn) => {
    setBusy(true); setError('')
    try { setD(await fn()); setBusy(false); return true } catch (e) { setError(e.message); setBusy(false); return false }
  }
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const managed = d.prices.ticket_percent_managed ?? d.prices.ticket_percent ?? 0
  const add = async () => { if (await act(() => api.saveTicketRate(f))) setF(NEW_RATE) }
  return (
    <section className="card price-group tk-rates">
      <h3>Who pays the ticket commission</h3>
      <div className="seg" role="radiogroup" aria-label="Who pays the ticket commission">
        {[[false, 'The buyer, on top'], [true, 'The organiser']].map(([v, label]) => <button key={label} type="button" role="radio" aria-checked={d.hostPaysShare === v} className={d.hostPaysShare === v ? 'on' : ''} disabled={!d.founder || busy} onClick={() => act(() => api.saveAdminPlans({ hostPaysShare: v }))}>{label}</button>)}
      </div>
      <p className="meta-dim">{d.hostPaysShare ? 'It comes out of the ticket price before the organiser is paid.' : 'It’s added to what the buyer pays, and the organiser gets the full ticket price.'} Free tickets never have commission.</p>
      <h3>Special rates</h3>
      <p className="meta-dim">For an organiser you’ve agreed a rate with, or one event. An event’s own rate comes before its organiser’s.</p>
      {d.ticketRates.length > 0 && (
        <ul>{d.ticketRates.map((r) => (
          <li key={`${r.scope}-${r.ref}`}><span><b>{r.name}</b><em>{[r.scope === 'host' ? r.handle || 'Organiser' : 'One event', r.kind === 'managed' ? `VOIDAJ helps run it, ${managed / 100}%` : `Agreed rate, ${r.percent / 100}%`, r.note].filter(Boolean).join(' · ')}</em></span>
            {d.founder && <button type="button" className="btn ghost small" disabled={busy} onClick={() => act(() => api.removeTicketRate(r.scope, r.ref))}>Remove</button>}</li>
        ))}</ul>
      )}
      {d.founder && (
        <div className="tk-rate-form">
          <label><span>For</span><select className="job-select" value={f.scope} onChange={set('scope')}><option value="host">An organiser</option><option value="event">One event</option></select></label>
          <label><span>{f.scope === 'host' ? 'Their @username' : 'The event’s link'}</span><input className="job-input" value={f.who} onChange={set('who')} placeholder={f.scope === 'host' ? '@username' : 'voidaj.com/event/…'} maxLength={300} autoCapitalize="none" autoCorrect="off" /></label>
          <label><span>Rate</span><select className="job-select" value={f.kind} onChange={set('kind')}><option value="agreed">Agreed rate</option><option value="managed">VOIDAJ helps run it</option></select></label>
          {f.kind === 'agreed' && <label><span>Percentage</span><input className="job-input" inputMode="decimal" value={f.percent} onChange={set('percent')} placeholder="3" maxLength={6} /></label>}
          <label><span>Note (optional)</span><input className="job-input" value={f.note} onChange={set('note')} placeholder="Why, and until when" maxLength={160} /></label>
          <button type="button" className="btn primary" disabled={busy || !f.who.trim() || (f.kind === 'agreed' && !f.percent.trim())} onClick={add}>Add rate</button>
        </div>
      )}
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  )
}

// What each plan gives, for founders to change. Nothing here is fixed in code.
function AdminPlans({ d, setD }) {
  const [edits, setEdits] = useState({})
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const off = !d.founder || busy
  const val = (p, k) => edits[p.id]?.[k] ?? p[k]
  const gives = (p, k) => edits[p.id]?.gives?.[k] ?? p.gives[k]
  const set = (p, k, v) => { setNote(''); setEdits((x) => ({ ...x, [p.id]: { ...x[p.id], [k]: v } })) }
  const setGives = (p, k, v) => { setNote(''); setEdits((x) => ({ ...x, [p.id]: { ...x[p.id], gives: { ...x[p.id]?.gives, [k]: v } } })) }
  const send = async (body, done) => {
    setBusy(true); setError(''); setNote('')
    try { setD(await api.saveAdminPlans(body)); setNote(done); setBusy(false); return true } catch (e) { setError(e.message); setBusy(false); return false }
  }
  const save = async () => { if (await send({ plans: Object.entries(edits).map(([id, e]) => ({ id, ...e })) }, 'Saved.')) setEdits({}) }
  const limits = async () => {
    const on = !d.limitsOn
    if (!(await askConfirm(on
      ? { title: 'Switch limits on?', body: 'Members won’t be able to make more than their plan allows. Everything they already have stays.', confirm: 'Switch on' }
      : { title: 'Switch limits off?', body: 'Members can go over their plan’s numbers again. Extra room stops being for sale.', confirm: 'Switch off' }))) return
    send({ limitsOn: on }, on ? 'Limits are on.' : 'Limits are off.')
  }
  return (
    <section className="card price-group plan-admin">
      <h3>What each plan gives</h3>
      <p className="meta-dim">Lowering one never deletes what people already made.</p>
      <div className="plan-switch"><span><b>Limits are {d.limitsOn ? 'on' : 'off'}</b><em>{d.limitsOn ? 'People can’t go over their plan’s numbers.' : 'People see the numbers but can go over them. Making badges is always part of paid plans.'}</em></span>
        {d.founder && <button type="button" className="btn ghost small" disabled={busy} onClick={limits}>{d.limitsOn ? 'Switch off' : 'Switch on'}</button>}</div>
      <div className="plan-admin-cards">
        {d.plans.map((p) => (
          <fieldset key={p.id} disabled={off}>
            <legend>{p.name}</legend>
            <label><span>Name</span><input value={val(p, 'name')} maxLength={30} onChange={(e) => set(p, 'name', e.target.value)} /></label>
            <label><span>Who it’s for</span><input value={val(p, 'blurb')} maxLength={160} onChange={(e) => set(p, 'blurb', e.target.value)} /></label>
            {p.id !== 'basic' && <label><span>Order (higher is a bigger plan)</span><input inputMode="numeric" value={val(p, 'rank')} onChange={(e) => set(p, 'rank', e.target.value)} /></label>}
            {d.entitlements.map((e) => (e.kind === 'feature'
              ? <label key={e.id} className="plan-tick"><input type="checkbox" checked={!!gives(p, e.id)} onChange={(x) => setGives(p, e.id, x.target.checked)} /><span>{e.label}</span></label>
              : <label key={e.id} className="plan-num"><span>{e.label}</span><input inputMode="numeric" aria-label={`${p.name}: ${e.label}`} value={gives(p, e.id)} onChange={(x) => setGives(p, e.id, x.target.value)} /></label>))}
            {p.id !== 'basic' && <label className="plan-tick"><input type="checkbox" checked={!!val(p, 'onSale')} onChange={(e) => set(p, 'onSale', e.target.checked)} /><span>Show this plan to members</span></label>}
          </fieldset>
        ))}
      </div>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {d.founder && (
        <div className="plan-admin-foot">
          <button type="button" className="btn primary" disabled={busy || !Object.keys(edits).length} onClick={save}>{busy ? 'Saving…' : 'Save plans'}</button>
          <span className="meta-dim" role="status">{note}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="New plan’s name" aria-label="New plan’s name" />
          <button type="button" className="btn ghost" disabled={busy || name.trim().length < 2} onClick={async () => { if (await send({ add: name }, 'Added. It’s hidden until you fill it in, price it and show it.')) setName('') }}>Add a plan</button>
        </div>
      )}
    </section>
  )
}

const GROUPS = [
  ['plans', 'Paid plans', 'What a member pays for one month or one year. They pay again when it ends; nothing renews by itself.'],
  ['slots', 'Extra room', 'What one more of something costs, for people who don’t want to change plan. On sale only while limits are on.'],
  ['addons', 'Monthly extras', 'One feature on its own, for one month. Paid plans include them. An empty box takes it off sale.'],
  ['ads', 'Adverts', 'One price for how long an advert runs and who sees it.'],
  ['promotions', 'Promoted listings', 'What a business pays to put a listing in front of more people.'],
  ['bumps', 'Bumped up jobs and services', 'What someone pays to move their own job or service above the others for 30 days.'],
  ['tickets', 'Event tickets', 'VOIDAJ’s commission on each paid ticket. Leave it empty to take nothing. Who pays it, and special rates, are below.'],
]
const DAYS = { 7: '7 days', 14: '14 days', 30: '30 days' }

export function AdminPrices() {
  const [d, setD] = useState(null)
  const [edits, setEdits] = useState({})
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { api.adminPrices().then(setD).catch((e) => setError(e.message)) }, [])
  if (!d) return <p className="meta-dim">{error || 'Loading…'}</p>
  const saved = (i) => (d.prices[i.id] == null ? '' : i.percent ? String(d.prices[i.id] / 100) : (d.prices[i.id] / 100).toLocaleString('en-NG'))
  const input = (i, label = i.label) => (
    <div key={i.id} className="price-in-wrap">
    <label className="price-in"><span>{label}</span>
      <span className="price-box"><i>{i.percent ? '%' : '₦'}</i>
        <input inputMode="decimal" value={edits[i.id] ?? saved(i)} disabled={!d.founder || busy} placeholder="Not set" aria-label={i.label}
          onChange={(e) => { setNote(''); setEdits((x) => ({ ...x, [i.id]: e.target.value })) }} /></span>
    </label>
    {d.founder && i.suggest && d.prices[i.id] == null && !edits[i.id] && <button type="button" className="link-btn" onClick={() => setEdits((x) => ({ ...x, [i.id]: i.suggest }))}>Use {i.percent ? `${i.suggest}%` : `₦${i.suggest}`}</button>}
    </div>
  )
  const changed = d.items.filter((i) => edits[i.id] !== undefined && edits[i.id].trim() !== saved(i))
  const save = async (e) => {
    e.preventDefault()
    setBusy(true); setError(''); setNote('')
    try { setD(await api.saveAdminPrices(Object.fromEntries(changed.map((i) => [i.id, edits[i.id]])))); setEdits({}); setNote('Saved. New prices apply from now on.') } catch (err) { setError(err.message) }
    setBusy(false)
  }
  const subs = d.plans.map((p) => `${d.subscribers[p.id] || 0} on ${p.name}`).join(' · ')
  return (
    <>
    <AdminPlans d={d} setD={setD} />
    <form className="prices" onSubmit={save}>
      <p className="meta-dim">An empty box means it isn’t for sale (adverts and promoted listings are then free). {d.founder ? 'Changes never affect something already bought.' : 'Only founders can change prices.'}{!d.enabled ? ' Paystack isn’t switched on, so nothing can be charged yet.' : ''}</p>
      {GROUPS.map(([id, title, sub]) => (
        <section key={id} className="card price-group">
          <h3>{title}</h3>
          <p className="meta-dim">{sub}{id === 'plans' ? ` Now: ${subs}.` : ''}</p>
          {id === 'ads'
            ? d.adReach.map((r) => <fieldset key={r.id}><legend>{r.label}</legend><div className="price-row">{d.adDays.map((n) => input(d.items.find((i) => i.id === `ad_${r.id}_${n}`), DAYS[n]))}</div></fieldset>)
            : <div className="price-row">{d.items.filter((i) => i.group === id).map((i) => input(i))}</div>}
        </section>
      ))}
      {error && <p className="auth-error" role="alert">{error}</p>}
      {d.founder && (
        <div className="composer-foot price-save">
          <span className="meta-dim" role="status">{note || (changed.length ? `${changed.length} ${changed.length === 1 ? 'change' : 'changes'} not saved` : '')}</span>
          <button className="btn primary" disabled={!changed.length || busy}>{busy ? 'Saving…' : 'Save prices'}</button>
        </div>
      )}
    </form>
    <TicketRates d={d} setD={setD} />
    </>
  )
}
