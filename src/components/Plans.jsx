// Paid plans (server/pricing.js): Settings → Subscription & Plans, and Admin → Prices &
// Plans, where a founder types what everything costs. Nothing is for sale
// until it has a price there.
import { AdminPaySafety } from './AdminPaySafety.jsx'
import { AdminCodes } from './AdminCodes.jsx'
import { BuySheet, Renewal } from './BuySheet.jsx'
import { useEffect, useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { COUNTRIES, priceText } from '../countries.js'
import { FEATURES } from '../features.js'
import { askConfirm } from './ConfirmHost.jsx'
import { SiteNote, useNotes } from './Notes.jsx'

// Amounts are in hundredths, in the account's own currency.
export const money = (amount, currency = 'NGN') => priceText(amount, currency)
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
// How long something bought on its own lasts.
export const LASTS = { 0: 'for good', 7: 'for a week', 30: 'for a month', 90: 'for 3 months', 180: 'for 6 months', 365: 'for a year' }
// Extra profiles (VIS) are switched off for now (src/features.js).
const shown = (e) => e.id !== 'profiles' || FEATURES.vis
const pace = (r) => `${r.per} new ${r.days === 1 ? 'a day' : `every ${r.days} days`}`

function Usage({ me, offer }) {
  return (
    <section className="card plan-usage">
      <h3>What you’re using</h3>
      <p className="meta-dim">Everyone has the same room to create, with or without a plan. If a plan ends, everything you made stays.</p>
      {!me.limitsOn && <p className="meta-dim">Limits aren’t switched on yet, so you can go over the numbers here.</p>}
      <ul>
        {offer.entitlements.filter((e) => e.kind === 'room' && shown(e)).map((e) => {
          const used = me.usage[e.id]; const most = me.allowances[e.id]; const left = Math.max(0, most - used)
          return (
            <li key={e.id}>
              <span><b>{e.label}</b><em>{most === 0 ? (used ? `You keep the ${used} you have` : 'None right now') : `${used} of ${most}${me.extra[e.id] ? ` (${me.extra[e.id]} extra)` : ''} · ${left} left`}{offer.room[e.id] && <> · {pace(offer.room[e.id])}</>}</em></span>
              {most > 0 && <i className="plan-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (used / most) * 100)}%` }} /></i>}
            </li>
          )
        })}
        {offer.entitlements.filter((e) => e.kind === 'amount' && me.allowances[e.id] > 0).map((e) => <li key={e.id}><span><b>{e.label}</b><em>{me.allowances[e.id]}</em></span></li>)}
      </ul>
      {me.slots.length > 0 && <p className="meta-dim">Extra room you bought: {me.slots.map((s) => { const e = offer.entitlements.find((x) => x.id === s.id); return `${s.amount} ${s.amount === 1 ? e?.one : e?.many} ${s.until ? `until ${date(s.until)}` : 'for good'}` }).join(', ')}.</p>}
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

function ExtraRoom({ slots, offer, me, buy, busy }) {
  const [pick, setPick] = useState(slots[0].id)
  const [n, setN] = useState(1)
  const s = slots.find((x) => x.id === pick) || slots[0]
  const left = Math.floor(Math.max(0, offer.room[s.id].max - me.allowances[s.id]) / s.qty)
  const many = [1, 2, 3, 5, 10, 20].filter((x) => x <= left && (s.again === 'any' || x === 1))
  const count = many.includes(n) ? n : many.at(-1) || 0
  const total = count * s.qty
  return (
    <section className="card plan-extra">
      <h3>Just need a little more room?</h3>
      <p className="meta-dim">Add to what you have. You don’t need a plan for this, and it stays yours if a plan ends.</p>
      <div className="plan-extra-row">
        <label><span>What</span><select className="job-select" value={s.id} onChange={(e) => setPick(e.target.value)}>{slots.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
        <label><span>How many</span><select className="job-select" value={count} disabled={!count} onChange={(e) => setN(Number(e.target.value))}>{many.map((x) => <option key={x} value={x}>{x * s.qty}</option>)}</select></label>
      </div>
      {!count ? <p className="meta-dim">You have the most anyone can have.</p>
        : <>
          <p className="meta-dim">{total} more {total === 1 ? s.one : s.many}, {LASTS[s.days]}.{s.days ? ' It doesn’t renew by itself.' : ''}</p>
          {!offer.canPay ? <p className="plan-price"><b>{money(s.price * count, offer.currency)}</b></p>
            : <button type="button" className="btn primary" disabled={!!busy} onClick={() => buy({ kind: 'slot', id: s.id, title: `${total} more ${total === 1 ? s.one : s.many}`, line: `Yours ${LASTS[s.days]}.`, price: s.price * count, start: (x) => api.slotCheckout(s.id, count, x) })}>Add for {money(s.price * count, offer.currency)}</button>}
        </>}
    </section>
  )
}

// One tool on its own, without a plan.
const FOREVER = Date.UTC(9000, 0, 1)
function Extras({ addons, offer, me, buy, busy }) {
  // What they already have is kept away from what's for sale (Nuel, Dec 28).
  const has = (a) => !!(me.planHas[a.id] || me.addons[a.id])
  const groups = [['Yours', addons.filter(has)], ['You can add', addons.filter((a) => !has(a))]].filter(([, list]) => list.length)
  return (
    <section className="card plan-extra">
      <h3>Just want one extra?</h3>
      <p className="meta-dim">You don’t need a plan for these. These don’t renew by themselves.</p>
      {groups.map(([name, list]) => <div key={name} className="addon-group">
      {(groups.length > 1 || name === 'Yours') && <h4>{name}</h4>}
      <ul className="addon-list">
        {list.map((a) => {
          const until = me.addons[a.id]
          const done = until >= FOREVER || (until && a.again !== 'any')
          return (
            <li key={a.id}>
              <span><b>{a.name}</b><em>{a.about}</em>{until && <em>{until >= FOREVER ? 'Yours for good.' : `You have it until ${date(until)}.`}</em>}</span>
              {me.planHas[a.id] ? <i className="plan-state">In your plan</i>
                : done ? <i className="plan-state">You have this</i>
                  : !offer.canPay ? <b>{money(a.price, offer.currency)} {LASTS[a.days]}</b>
                    : <button type="button" className="btn ghost small" disabled={!!busy} aria-label={`${a.name}: ${money(a.price, offer.currency)} ${LASTS[a.days]}`} onClick={() => buy({ kind: 'addon', id: a.id, title: a.name, line: `${a.about} Yours ${LASTS[a.days]}.`, price: a.price, start: (x) => api.addonCheckout(a.id, x) })}>{`${until ? 'Add more time' : 'Get it'} · ${money(a.price, offer.currency)} ${LASTS[a.days]}`}</button>}
            </li>
          )
        })}
      </ul>
      </div>)}
      {(me.allowances.cardStyles || me.allowances.profileStyles || me.allowances.decor || me.allowances.chatStyles) && <p><Link to="/id">Choose your card design, theme, badge and chat background</Link></p>}
    </section>
  )
}

export function PlanSettings() {
  const { setUser } = useApp()
  const notes = useNotes('plans.buy')
  const [me, setMe] = useState(null)
  const [offer, setOffer] = useState(null)
  const [period, setPeriod] = useState('month')
  const [busy, setBusy] = useState('')
  const [item, setItem] = useState(null) // what they're about to buy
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
  const buy = (item) => {
    if (notes.blocked) { setError('Read the notice above the prices and tick the box first.'); return }
    setError(''); setItem(item)
  }
  const planItem = (p, mine) => ({ kind: 'plan', id: p.id, plan: p.name, period: by, title: `${p.name}, one ${by}`, price: p[by], credit: me.credits?.[`${p.id}_${by}`] || 0,
    line: mine ? `Added to the end of what you have.` : p.rank > rank ? 'Starts as soon as you’ve paid.' : `Starts when ${me.name} ends.`,
    // Renewing is for the plan they'll be on, so not for one that waits.
    canRenew: me.renewals && p.rank >= rank && !(me.renewal && mine), start: (x) => api.planCheckout(p.id, by, x) })
  const cancel = async (off) => {
    if (off && !(await askConfirm({ title: `Cancel ${me.name}?`, body: `You keep it until ${date(me.renewal?.paidUntil || me.planUntil)}, and nothing you made is deleted. After that you’re on ${me.next[0]?.name || 'Basic'}.`, confirm: 'Cancel plan', cancel: 'Keep it' }))) return
    setBusy('cancel'); setError('')
    try { await api.cancelPlan(off); await load() } catch (e) { setError(e.message) }
    setBusy('')
  }
  const end = !me.plan ? 'Free, for as long as you like.'
    : me.cancelled ? `Cancelled. You keep it until ${date(me.planUntil)}.`
      : me.next[0] ? `Until ${date(me.planUntil)}, then ${me.next[0].name} until ${date(me.next[0].until)}.`
        : me.renewal ? (me.renewal.paidUntil ? `Paid until ${date(me.renewal.paidUntil)}.` : `Until ${date(me.planUntil)}, then it renews.`)
        : `Until ${date(me.planUntil)}. We’ll email you 3 days before it ends.`
  return (
    <div className="plan-page">
      <PaidNote state={paidPlan || paidSlot || paidAddon}>Payment received. Thank you!</PaidNote>
      <section className="card plan-now">
        <Icon name={me.plan ? 'award' : 'user'} size={22} />
        <span><b>You’re on {me.name}{me.plan && <i className={`plan-state${me.cancelled ? ' off' : ''}`}>{me.cancelled ? 'Cancelled' : 'Active'}</i>}</b>
          <em>{me.period ? `Paid by the ${me.period}. ` : ''}{end}</em></span>
        {me.plan && <button type="button" className="btn ghost small" disabled={!!busy} onClick={() => cancel(!me.cancelled)}>{me.cancelled ? 'Keep my plan' : 'Cancel plan'}</button>}
      </section>
      <Renewal me={me} offer={offer} onChange={load} />
      <Usage me={me} offer={offer} />
      {me.allowances.insights && <Insights />}

      {offer.compare.length > 1 && <h2 className="plan-h">Compare plans</h2>}
      {!offer.canPay && <p className="meta-dim plan-nopay" role="note">These are the prices for your country. Paying isn’t open here yet, so nothing can be bought for now.</p>}
      {offer.canPay && <SiteNote place="plans.buy" />}
      {periods.length > 1 && (
        <div className="seg plan-period" role="radiogroup" aria-label="Pay for">
          <button type="button" role="radio" aria-checked={by === 'month'} className={by === 'month' ? 'on' : ''} onClick={() => setPeriod('month')}>One month</button>
          <button type="button" role="radio" aria-checked={by === 'year'} className={by === 'year' ? 'on' : ''} onClick={() => setPeriod('year')}>One year</button>
        </div>
      )}
      {offer.compare.length > 1 && <div className="plan-cards">
        {offer.compare.map((p) => {
          const mine = (me.plan || 'basic') === p.id
          const lines = offer.entitlements.filter((e) => e.kind !== 'room' && p.gives[e.id])
          return (
            <section key={p.id} className={`card plan-card${mine ? ' on' : ''}`}>
              <h3>{p.name}{mine && <i className="plan-state">Your plan</i>}</h3>
              <p className="meta-dim">{p.blurb}</p>
              <p className="plan-price">{p.id === 'basic' ? <b>Free</b> : p[by] ? <><b>{money(p[by], offer.currency)}</b> for one {by}</> : <span className="meta-dim">No price yet</span>}</p>
              <ul>
                {p.id === 'basic' && <li><Icon name="check" size={14} /> Posting, messages, communities, events, jobs and finding people and businesses</li>}
                {lines.map((e) => <li key={e.id}><Icon name="check" size={14} /> {says(e, p.gives[e.id])}</li>)}
              </ul>
              {p.id !== 'basic' && offer.canPay && <button type="button" className={`btn ${p.rank >= rank ? 'primary' : 'ghost'}`} disabled={!!busy || !p[by]} onClick={() => buy(planItem(p, mine))}>
                {!p[by] ? 'Not on sale yet' : mine ? `Add another ${by}` : p.rank > rank ? `Get ${p.name}` : `Move to ${p.name} after`}</button>}
            </section>
          )
        })}
      </div>}
      {offer.compare.length > 1 && <p className="meta-dim">Moving up starts as soon as you’ve paid, and you choose whether time left on your old plan is kept for afterwards or taken off the price. Moving down starts when your current plan ends. When a plan ends you only lose its tools: your communities, businesses, events, listings and anything you bought on its own stay.</p>}
      {offer.addons?.length > 0 && <Extras addons={offer.addons} offer={offer} me={me} buy={buy} busy={busy} />}
      {offer.slots.some(shown) && <ExtraRoom slots={offer.slots.filter(shown)} offer={offer} me={me} buy={buy} busy={busy} />}
      {error && <p className="auth-error" role="alert">{error}</p>}
      {item && <BuySheet item={item} me={me} currency={offer.currency} onClose={() => setItem(null)} />}
      <section className="card plan-receipts">
        <h3>Payment history</h3>
        {me.purchases.length === 0 ? <p className="meta-dim">Nothing yet.</p>
          : <ul>{me.purchases.map((p) => <li key={p.reference}><span>{p.label}<em>{date(p.paidAt)}</em></span><b>{money(p.total, p.currency)}</b></li>)}</ul>}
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

const GROUPS = [
  ['ads', 'Adverts', 'One price for how long an advert runs and who sees it.'],
  ['promotions', 'Promoted listings', 'What a business pays to put a listing in front of more people.'],
  ['tickets', 'Event tickets', 'VOIDAJ’s commission on each paid ticket. Leave it empty to take nothing. Who pays it, and special rates, are below.'],
]
const DAYS = { 7: '7 days', 14: '14 days', 30: '30 days' }

const AGAIN = { any: 'Any time', ended: 'After it ends', once: 'Never' }
// Subscriptions, creation limits and single purchases, then the other prices.
// The first three don't depend on each other, and each has its own switch
// (Nuel, Dec 27).
export function AdminPrices() {
  const [d, setD] = useState(null)
  const [edits, setEdits] = useState({}) // prices
  const [plans, setPlans] = useState({})
  const [room, setRoom] = useState({})
  const [buys, setBuys] = useState({})
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [cur, setCur] = useState('NGN')
  useEffect(() => { api.adminPrices(cur).then((x) => { setD(x); setEdits({}); setNote('') }).catch((e) => setError(e.message)) }, [cur])
  if (!d) return <p className="meta-dim">{error || 'Loading…'}</p>
  const off = !d.founder || busy
  const amount = (v) => (v / 100).toLocaleString('en', { minimumFractionDigits: v % 100 ? 2 : 0 })
  // What's charged now: saved, or VOIDAJ's own price for that country. 0 was
  // taken off sale.
  const saved = (i) => { const v = d.prices[i.id] ?? i.listed; return !v && !(i.percent && v === 0) ? '' : i.percent ? String(v / 100) : amount(v) }
  const symbol = priceText(0, d.currency).replace(/[\d.,\s]/g, '')
  const input = (i, label = i.label) => (
    <div key={i.id} className="price-in-wrap">
    <label className="price-in"><span>{label}</span>
      <span className="price-box"><i>{i.percent ? '%' : symbol}</i>
        <input inputMode="decimal" value={edits[i.id] ?? saved(i)} disabled={off} placeholder="Not set" aria-label={i.label}
          onChange={(e) => { setNote(''); setEdits((x) => ({ ...x, [i.id]: e.target.value })) }} /></span>
    </label>
    {d.founder && i.suggest && d.prices[i.id] == null && !edits[i.id] && <button type="button" className="link-btn" onClick={() => setEdits((x) => ({ ...x, [i.id]: i.percent ? String(i.suggest / 100) : amount(i.suggest) }))}>Use {i.percent ? `${i.suggest / 100}%` : priceText(i.suggest, d.currency)}</button>}
    </div>
  )
  const price = (id, label) => { const i = d.items.find((x) => x.id === id); return i && input(i, label) }
  const val = (p, k) => plans[p.id]?.[k] ?? p[k]
  const gives = (p, k) => plans[p.id]?.gives?.[k] ?? p.gives[k]
  const set = (p, k, v) => { setNote(''); setPlans((x) => ({ ...x, [p.id]: { ...x[p.id], [k]: v } })) }
  const setGives = (p, k, v) => { setNote(''); setPlans((x) => ({ ...x, [p.id]: { ...x[p.id], gives: { ...x[p.id]?.gives, [k]: v } } })) }
  const roomVal = (id, k) => room[id]?.[k] ?? d.room[id][k]
  const buyVal = (b, k) => buys[b.id]?.[k] ?? b[k]
  const setBuy = (b, k, v) => { setNote(''); setBuys((x) => ({ ...x, [b.id]: { ...x[b.id], [k]: v } })) }
  const changed = d.items.filter((i) => edits[i.id] !== undefined && edits[i.id].trim() !== saved(i))
  const count = changed.length + Object.keys(plans).length + Object.keys(room).length + Object.keys(buys).length
  const send = async (fn, done) => {
    setBusy(true); setError(''); setNote('')
    let ok = true
    try { await fn(); setNote(done) } catch (e) { setError(e.message); ok = false }
    setBusy(false)
    return ok
  }
  const save = (e) => {
    e.preventDefault()
    send(async () => {
      if (Object.keys(plans).length + Object.keys(room).length + Object.keys(buys).length) {
        // Prices in the answer are in the currency on screen.
        setD(await api.saveAdminPlans({ currency: d.currency, plans: Object.entries(plans).map(([id, x]) => ({ id, ...x })), ...(Object.keys(room).length ? { room } : {}), ...(Object.keys(buys).length ? { buys } : {}) }))
        setPlans({}); setRoom({}); setBuys({})
      }
      if (changed.length) { setD(await api.saveAdminPrices(Object.fromEntries(changed.map((i) => [i.id, edits[i.id]])), d.currency)); setEdits({}) }
    }, 'Saved. Changes apply from now on.')
  }
  const flip = async (key, on, title, body) => {
    if (!(await askConfirm({ title, body, confirm: on ? 'Switch on' : 'Switch off' }))) return
    send(async () => setD(await api.saveAdminPlans({ currency: d.currency, [key]: on })), on ? 'Switched on.' : 'Switched off.')
  }
  const top = (label, key, about, ask) => (
    <div className="plan-switch"><span><b>{label} {d[key] ? 'on' : 'off'}</b><em>{about}</em></span>
      {d.founder && <button type="button" className="btn ghost small" disabled={busy} aria-label={`${label}: switch ${d[key] ? 'off' : 'on'}`} onClick={() => flip(key, !d[key], `Switch ${ask[0]} ${d[key] ? 'off' : 'on'}?`, d[key] ? ask[2] : ask[1])}>{d[key] ? 'Switch off' : 'Switch on'}</button>}</div>
  )
  // Puts back what VOIDAJ comes with, to look over before saving.
  const fresh = () => {
    setPlans(Object.fromEntries(d.defaults.map((p) => [p.id, { name: p.name, blurb: p.blurb, gives: { ...p.gives } }])))
    setRoom(structuredClone(d.roomDefaults))
    setNote('Filled in. Look them over, then save.')
  }
  const tools = d.entitlements.filter((e) => e.kind !== 'room')
  const subs = d.plans.filter((p) => p.id !== 'basic').map((p) => `${d.subscribers[p.id] || 0} on ${p.name}`).join(' · ')
  return (
    <>
    <form className="prices" onSubmit={save}>
      <label className="price-currency"><span>Prices in</span>
        <select className="job-select" value={d.currency} disabled={busy} onChange={(e) => setCur(e.target.value)}>{d.currencies.map((c) => <option key={c} value={c}>{c} · {COUNTRIES.filter((x) => x.currency === c).map((x) => x.name).join(', ')}</option>)}</select></label>
      <p className="meta-dim">Members see the prices for their own country. {d.canPay ? '' : `VOIDAJ can’t take payments in ${d.currency} yet, so these show without a Buy button. `}An empty price means it isn’t for sale (adverts and promoted listings are then free). {d.founder ? 'Changes never affect something already bought.' : 'Only founders can change prices.'}{!d.enabled && d.currency === 'NGN' ? ' Paystack isn’t connected yet, so nothing can be sold.' : ''}</p>

      <section className="card price-group plan-admin">
        <h3>1. Subscriptions</h3>
        <p className="meta-dim">Plans add tools and looks. When one ends, only its tools stop. Now: {subs}.</p>
        {top('Subscriptions are', 'plansOn', d.plansOn ? 'Members can see plans and buy them.' : 'Plans are hidden. People who already have one keep it until it ends.', ['subscriptions', 'Members will see the plans you show below.', 'Plans will be hidden and can’t be bought. People who have one keep it until it ends.'])}
        <div className="plan-admin-cards">
          {d.plans.map((p) => (
            <fieldset key={p.id} disabled={off}>
              <legend>{p.name}{p.id !== 'basic' && <i className={`plan-state${val(p, 'onSale') ? '' : ' off'}`}>{val(p, 'onSale') ? 'Active' : 'Hidden'}</i>}</legend>
              <label><span>Plan name</span><input value={val(p, 'name')} maxLength={30} onChange={(e) => set(p, 'name', e.target.value)} /></label>
              <label><span>Who it’s for</span><textarea rows={2} value={val(p, 'blurb')} maxLength={160} onChange={(e) => set(p, 'blurb', e.target.value)} /></label>
              {p.id !== 'basic' && <>
                <label><span>Display order (higher is a bigger plan)</span><input inputMode="numeric" value={val(p, 'rank')} onChange={(e) => set(p, 'rank', e.target.value)} /></label>
                {price(`plan_${p.id}_month`, `Monthly price (${d.currency})`)}
                {price(`plan_${p.id}_year`, `Annual price (${d.currency})`)}
                <label className="plan-tick"><input type="checkbox" checked={!!val(p, 'onSale')} onChange={(e) => set(p, 'onSale', e.target.checked)} /><span>Show this plan to members</span></label>
              </>}
              {d.groups.map(([g, title]) => (
                <div key={g} className="plan-tools"><h4>{title}</h4>
                  {tools.filter((e) => e.group === g).map((e) => (e.kind === 'feature'
                    ? <label key={e.id} className="plan-tick"><input type="checkbox" checked={!!gives(p, e.id)} onChange={(x) => setGives(p, e.id, x.target.checked)} /><span>{e.label}{e.soon && <i className="plan-state off">Not built yet</i>}</span></label>
                    : <label key={e.id} className="plan-num"><span>{e.label}</span><input inputMode="numeric" aria-label={`${p.name}: ${e.label}`} value={gives(p, e.id)} onChange={(x) => setGives(p, e.id, x.target.value)} /></label>))}
                </div>
              ))}
            </fieldset>
          ))}
        </div>
        <p className="meta-dim">Tools marked “Not built yet” can be planned here. Members don’t see them until they’re ready.</p>
        {d.founder && (
          <div className="plan-admin-foot">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="New plan’s name" aria-label="New plan’s name" />
            <button type="button" className="btn ghost" disabled={busy || name.trim().length < 2} onClick={async () => { if (await send(async () => setD(await api.saveAdminPlans({ currency: d.currency, add: name })), 'Added. It’s hidden until you fill it in, price it and show it.')) setName('') }}>Add a plan</button>
          </div>
        )}
      </section>

      <section className="card price-group plan-admin">
        <h3>2. Creation limits</h3>
        <p className="meta-dim">The same for everyone, with or without a plan. Lowering one never deletes what people already made.</p>
        {top('Limits are', 'limitsOn', d.limitsOn ? 'People can’t go over these numbers without buying more room.' : 'People see the numbers but can go over them. Only the badge limit always applies.', ['limits', 'Members won’t be able to make more than these numbers. Everything they already have stays.', 'Members can go over the numbers again. More room stops being for sale.'])}
        <div className="room-rows">
          {d.entitlements.filter((e) => d.room[e.id]).map((e) => (
            <fieldset key={e.id} disabled={off}>
              <legend>{e.label}</legend>
              {[['base', 'Everyone gets'], ['max', 'Most with extras'], ['per', 'New ones'], ['days', 'Every (days)']].map(([k, label]) => (
                <label key={k}><span>{label}</span><input inputMode="numeric" aria-label={`${e.label}: ${label}`} value={roomVal(e.id, k)} onChange={(x) => { setNote(''); setRoom((r) => ({ ...r, [e.id]: { ...r[e.id], [k]: x.target.value } })) }} /></label>
              ))}
            </fieldset>
          ))}
        </div>
        {d.founder && <div className="plan-admin-foot"><button type="button" className="btn ghost" disabled={busy} onClick={fresh}>Fill in the starting plans and limits</button></div>}
      </section>

      <section className="card price-group plan-admin">
        <h3>3. Single purchases</h3>
        <p className="meta-dim">What anyone can buy without a plan. It stays theirs if a plan ends. More room is only for sale while limits are on.</p>
        {top('Single purchases are', 'buysOn', d.buysOn ? 'Everything ticked below with a price is for sale.' : 'Nothing below is for sale. People keep what they bought.', ['single purchases', 'Everything ticked below with a price will be for sale.', 'Nothing below will be for sale. People keep what they already bought.'])}
        <div className="buy-rows">
          {d.buys.map((b) => (
            <fieldset key={b.id} disabled={off} className={buyVal(b, 'on') ? '' : 'off'}>
              <legend><label className="plan-tick"><input type="checkbox" checked={!!buyVal(b, 'on')} onChange={(e) => setBuy(b, 'on', e.target.checked)} /><span>{b.name}</span></label></legend>
              {price(b.price, `Price (${d.currency})`)}
              <label><span>Lasts</span><select className="job-select" aria-label={`${b.name}: lasts`} value={buyVal(b, 'days')} onChange={(e) => setBuy(b, 'days', Number(e.target.value))}>{d.buyDays.filter((n) => n || b.kind !== 'bump').map((n) => <option key={n} value={n}>{LASTS[n].replace(/^for (?!good)/, '').replace(/^./, (c) => c.toUpperCase())}</option>)}</select></label>
              {b.kind === 'slot' && <label><span>How many it adds</span><input inputMode="numeric" aria-label={`${b.name}: how many it adds`} value={buyVal(b, 'qty')} onChange={(e) => setBuy(b, 'qty', e.target.value)} /></label>}
              <label><span>Can buy again</span><select className="job-select" aria-label={`${b.name}: can buy again`} value={buyVal(b, 'again')} onChange={(e) => setBuy(b, 'again', e.target.value)}>{d.buyAgain.map((x) => <option key={x} value={x}>{AGAIN[x]}</option>)}</select></label>
            </fieldset>
          ))}
        </div>
      </section>

      {GROUPS.filter(([id]) => d.items.some((i) => i.group === id)).map(([id, title, sub]) => (
        <section key={id} className="card price-group">
          <h3>{title}</h3>
          <p className="meta-dim">{sub}</p>
          {id === 'ads'
            ? d.adReach.map((r) => <fieldset key={r.id}><legend>{r.label}</legend><div className="price-row">{d.adDays.map((n) => input(d.items.find((i) => i.id === `ad_${r.id}_${n}`), DAYS[n]))}</div></fieldset>)
            : <div className="price-row">{d.items.filter((i) => i.group === id).map((i) => input(i))}</div>}
        </section>
      ))}
      {d.founder && (
        <div className="composer-foot price-save">
          <span className={error ? 'auth-error' : 'meta-dim'} role={error ? 'alert' : 'status'}>{error || note || (count ? `${count} ${count === 1 ? 'change' : 'changes'} not saved` : '')}</span>
          <button className="btn primary" disabled={!count || busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      )}
    </form>
    <AdSizes key={JSON.stringify(d.adSettings)} d={d} setD={setD} />
    <AdminCodes />
    <AdminPaySafety />
    <TicketRates d={d} setD={setD} />
    </>
  )
}

// The three advert sizes, and the pop-up the biggest one gets.
function AdSizes({ d, setD }) {
  const [v, setV] = useState(() => ({ names: { ...d.adSettings.names }, times: { standard: d.adSettings.times.standard ?? '', premium: d.adSettings.times.premium ?? '' }, popup: { ...d.adSettings.popup } }))
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const set = (part, k, x) => { setNote(''); setV((o) => ({ ...o, [part]: { ...o[part], [k]: x } })) }
  const save = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try { setD(await api.saveAdSettings(v, d.currency)); setNote('Saved.') } catch (x) { setError(x.message) }
    setBusy(false)
  }
  const off = !d.founder || busy
  return (
    <form className="card price-group ad-sizes" onSubmit={save}>
      <h3>Advert sizes and the pop-up</h3>
      <p className="meta-dim">The prices under Adverts are for the smallest size. Say how many times that price each bigger one costs, like 2 or 3.5. Leave both empty and there’s only one size. Bigger sizes are only sold where an advert has a price and VOIDAJ can take the payment.</p>
      {d.adSizes.map((s) => (
        <fieldset key={s.id}><legend>{s.gets}</legend>
          <div className="price-row">
            <label className="price-in"><span>Name</span><span className="price-box"><input value={v.names[s.id] ?? ''} maxLength={24} placeholder={s.name} disabled={off} aria-label={`${s.name}: name`} onChange={(e) => set('names', s.id, e.target.value)} /></span></label>
            {s.id !== 'basic' && <label className="price-in"><span>How many times the price</span><span className="price-box"><i>×</i><input inputMode="decimal" value={v.times[s.id]} placeholder="Not on sale" disabled={off} aria-label={`${s.name}: times the basic price`} onChange={(e) => set('times', s.id, e.target.value)} /></span></label>}
          </div>
        </fieldset>
      ))}
      <fieldset><legend>Pop-up</legend>
        <label className="check-row"><input type="checkbox" checked={v.popup.on} disabled={off} onChange={(e) => set('popup', 'on', e.target.checked)} /><span>Show pop-ups. Members on a paid plan never get them.</span></label>
        <div className="price-row">
          {[['seconds', 'Seconds on screen'], ['wait', 'Seconds before it shows'], ['perDay', 'Times a day, per person']].map(([k, label]) => (
            <label key={k} className="price-in"><span>{label}</span><span className="price-box"><input inputMode="numeric" value={v.popup[k]} disabled={off || !v.popup.on} aria-label={label} onChange={(e) => set('popup', k, e.target.value)} /></span></label>
          ))}
        </div>
      </fieldset>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {d.founder && <div className="composer-foot"><span className="meta-dim" role="status">{note}</span><button className="btn primary small" disabled={busy}>Save advert sizes</button></div>}
    </form>
  )
}
