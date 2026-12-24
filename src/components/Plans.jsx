// Paid plans (server/pricing.js): Settings → Plan, and Admin → Prices &
// Plans, where a founder types what everything costs. Nothing is for sale
// until it has a price there.
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'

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

export function PlanSettings() {
  const { setUser } = useApp()
  const [me, setMe] = useState(null)
  const [offer, setOffer] = useState(null)
  const [period, setPeriod] = useState('month')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const load = () => api.myPlan().then((d) => { setMe(d); setUser(d.user) }).catch((e) => setError(e.message))
  useEffect(() => { load(); api.prices().then(setOffer).catch(() => setOffer({ plans: [] })) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const paid = usePaid('plan', load)
  if (!me || !offer) return <p className="meta-dim">{error || 'Loading…'}</p>
  const plans = offer.plans
  const periods = ['month', 'year'].filter((k) => plans.some((p) => p[k]))
  const by = periods.includes(period) ? period : periods[0]
  const buy = async (id) => {
    setBusy(id); setError('')
    try { const { url } = await api.planCheckout(id, by); window.location.assign(url) } catch (e) { setError(e.message); setBusy('') }
  }
  const names = { pro: 'Pro', business: 'Business Pro' }
  return (
    <div className="plan-page">
      <PaidNote state={paid}>Payment received. Thank you!</PaidNote>
      <section className="card plan-now">
        <Icon name={me.plan ? 'award' : 'user'} size={22} />
        <span><b>{me.plan ? `You’re on ${names[me.plan]}` : 'You’re on the free plan'}</b>
          <em>{me.plan ? `Until ${date(me.planUntil)}. It doesn’t renew by itself; we’ll email you 3 days before.` : 'Everything on VOIDAJ works without paying. A plan adds more room.'}</em></span>
      </section>
      {plans.length === 0 ? (!me.plan && <p className="meta-dim">Paid plans aren’t on sale yet.</p>) : (
        <>
          {periods.length > 1 && (
            <div className="seg plan-period" role="radiogroup" aria-label="Pay for">
              <button type="button" role="radio" aria-checked={by === 'month'} className={by === 'month' ? 'on' : ''} onClick={() => setPeriod('month')}>One month</button>
              <button type="button" role="radio" aria-checked={by === 'year'} className={by === 'year' ? 'on' : ''} onClick={() => setPeriod('year')}>One year</button>
            </div>
          )}
          <div className="plan-cards">
            {plans.filter((p) => p[by]).map((p) => {
              const covered = me.plan === 'business' && p.id === 'pro'
              return (
                <section key={p.id} className={`card plan-card${me.plan === p.id ? ' on' : ''}`}>
                  <h3>{p.name}</h3>
                  <p className="meta-dim">{p.blurb}</p>
                  <p className="plan-price"><b>{money(p[by])}</b> for one {by}</p>
                  <ul>{p.benefits.map((b) => <li key={b}><Icon name="check" size={14} /> {b}</li>)}</ul>
                  <button type="button" className="btn primary" disabled={!!busy || covered} onClick={() => buy(p.id)}>{covered ? 'Included in your plan' : busy === p.id ? 'One moment…' : me.plan === p.id ? `Add another ${by}` : `Get ${p.name}`}</button>
                </section>
              )
            })}
          </div>
          <p className="meta-dim">You pay once through Paystack, for the time you pick. Nothing is taken again by itself. Refunds aren’t automatic: if something went wrong, write to us from Help &amp; Support.</p>
        </>
      )}
      {error && <p className="auth-error" role="alert">{error}</p>}
      {me.purchases.length > 0 && (
        <section className="card plan-receipts">
          <h3>What you’ve paid for</h3>
          <ul>{me.purchases.map((p) => <li key={p.reference}><span>{p.label}<em>{date(p.paidAt)}</em></span><b>{money(p.total)}</b></li>)}</ul>
        </section>
      )}
    </div>
  )
}

const GROUPS = [
  ['plans', 'Paid plans', 'What a member pays for one month or one year. They pay again when it ends; nothing renews by itself.'],
  ['ads', 'Adverts', 'One price for how long an advert runs and who sees it.'],
  ['promotions', 'Promoted listings', 'What a business pays to put a listing in front of more people.'],
  ['tickets', 'Event tickets', 'VOIDAJ’s share of each paid ticket, added on top for the buyer. Leave it empty to take nothing.'],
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
    <label key={i.id} className="price-in"><span>{label}</span>
      <span className="price-box"><i>{i.percent ? '%' : '₦'}</i>
        <input inputMode="decimal" value={edits[i.id] ?? saved(i)} disabled={!d.founder || busy} placeholder="Not set" aria-label={i.label}
          onChange={(e) => { setNote(''); setEdits((x) => ({ ...x, [i.id]: e.target.value })) }} /></span>
    </label>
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
  )
}
