// The last look before paying for a plan, a tool or more room: the price, a
// discount code, credit for time left, and automatic renewal, which is only
// ever on if they tick it (Nuel, Dec 27; server/plan-money.js).
import { useState } from 'react'
import { Overlay } from './Overlay.jsx'
import * as api from '../api.js'
import { priceText } from '../countries.js'
import { takesOff } from '../codeMath.js'

const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

// `item`: { kind, id, title, line, price, period, plan, credit, left, start }
export function BuySheet({ item, me, currency, onClose }) {
  const [typed, setTyped] = useState('')
  const [code, setCode] = useState(null)
  const [codeError, setCodeError] = useState('')
  const [useCredit, setUseCredit] = useState(false)
  const [renew, setRenew] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const money = (n) => priceText(n, currency)
  const credit = useCredit ? item.credit : 0
  const fits = code && code.covers.includes(item.kind) && !(item.kind === 'plan' && code.plans.length && !code.plans.includes(item.id))
  const off = fits ? takesOff(code, item.price - credit) : 0
  const total = item.price - credit - off
  const apply = async (e) => {
    e.preventDefault()
    setBusy('code'); setCodeError('')
    try {
      const { code: c } = await api.checkCode(typed)
      if (!c.covers.includes(item.kind) || (item.kind === 'plan' && c.plans.length && !c.plans.includes(item.id))) setCodeError('That code isn’t for this.')
      else setCode(c)
    } catch (x) { setCodeError(x.message) }
    setBusy('')
  }
  const pay = async () => {
    setBusy('pay'); setError('')
    try { const { url } = await item.start({ ...(off ? { code: code.code } : {}), ...(credit ? { credit: true } : {}), ...(renew ? { renew: true } : {}) }); window.location.assign(url) } catch (x) { setError(x.message); setBusy('') }
  }
  return (
    <Overlay onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="card modal buy-sheet" role="dialog" aria-modal="true" aria-label={item.title}>
        <h3>{item.title}</h3>
        <p className="meta-dim">{item.line}</p>
        {item.credit > 0 && (
          <fieldset className="buy-choice"><legend>You have {me.name} until {day(me.renewal?.paidUntil || me.planUntil)}</legend>
            <label className="check-row"><input type="radio" name="credit" checked={!useCredit} onChange={() => setUseCredit(false)} /><span>Keep that time for after {item.plan}</span></label>
            <label className="check-row"><input type="radio" name="credit" checked={useCredit} onChange={() => setUseCredit(true)} /><span>Take {money(item.credit)} off now, and give up that time</span></label>
          </fieldset>
        )}
        {me.codes && (code
          ? <p className="buy-code-on"><span><b>{code.code}</b> added</span><button type="button" className="link-btn" onClick={() => { setCode(null); setTyped('') }}>Remove</button></p>
          : <form className="buy-code" onSubmit={apply}><input className="job-input" aria-label="Discount code" placeholder="Discount code" value={typed} maxLength={30} autoCapitalize="characters" autoCorrect="off" spellCheck={false} onChange={(e) => { setTyped(e.target.value); setCodeError('') }} /><button className="btn ghost small" disabled={!typed.trim() || !!busy}>{busy === 'code' ? 'Checking…' : 'Use code'}</button></form>)}
        {codeError && <p className="auth-error" role="alert">{codeError}</p>}
        <dl className="buy-sum">
          <div><dt>Price</dt><dd>{money(item.price)}</dd></div>
          {credit > 0 && <div><dt>Time left on {me.name}</dt><dd>−{money(credit)}</dd></div>}
          {off > 0 && <div><dt>{code.code}</dt><dd>−{money(off)}</dd></div>}
          <div className="total"><dt>To pay now</dt><dd>{money(total)}</dd></div>
        </dl>
        {item.kind === 'plan' && item.canRenew && (
          <label className="check-row buy-renew"><input type="checkbox" checked={renew} onChange={(e) => setRenew(e.target.checked)} />
            <span>Renew {item.plan} by itself every {item.period} for {money(item.price)}, on this card, until I turn it off.<em>We remind you before each payment. You can turn it off any time.</em></span></label>
        )}
        {!renew && <p className="meta-dim">You pay once. Nothing is charged again.</p>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" disabled={!!busy} onClick={onClose}>Not now</button>
          <button type="button" className="btn primary" disabled={!!busy} onClick={pay}>{busy === 'pay' ? 'One moment…' : `Pay ${money(total)}`}</button>
        </div>
      </div>
    </Overlay>
  )
}

// On the plan they have: whether it renews, and turning that on or off.
export function Renewal({ me, offer, onChange }) {
  const [open, setOpen] = useState(false)
  const [period, setPeriod] = useState(me.period === 'year' ? 'year' : 'month')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const plan = offer.compare.find((p) => p.id === me.plan)
  const r = me.renewal
  const run = async (body) => { setBusy(true); setError(''); try { await api.setRenewal(body); await onChange(); setOpen(false) } catch (e) { setError(e.message); if (/price is/.test(e.message)) onChange() } setBusy(false) }
  if (!me.plan) return null
  if (r) {
    return (
      <section className="card plan-renew">
        <span><b>{r.paidUntil ? 'We couldn’t take your last payment' : 'Renews by itself'}</b>
          <em>{r.charging ? `We’re taking the payment from ${r.card} now.` : r.paidUntil ? `${r.card} was refused. You keep ${me.name} until ${day(me.planUntil)} while we try again once a day. You can also pay below.` : `${priceText(r.amount, r.currency)} every ${r.period}, on ${r.card}, up to a day before ${day(me.planUntil)}. We remind you first.`}</em></span>
        <button type="button" className="btn ghost small" disabled={busy} onClick={() => run({ on: false })}>Turn off</button>
        {error && <p className="auth-error" role="alert">{error}</p>}
      </section>
    )
  }
  if (!me.renewals || !offer.canPay || me.cancelled || !(plan?.month || plan?.year)) return null
  const by = plan[period] ? period : plan.month ? 'month' : 'year'
  return (
    <section className="card plan-renew">
      <span><b>Automatic renewal is off</b><em>Nothing is charged when {me.name} ends.</em></span>
      <button type="button" className="btn ghost small" onClick={() => setOpen(true)}>Turn on</button>
      {open && (
        <Overlay onClick={(e) => e.target === e.currentTarget && !busy && setOpen(false)}>
          <div className="card modal buy-sheet" role="dialog" aria-modal="true" aria-label="Turn on automatic renewal">
            <h3>Turn on automatic renewal</h3>
            {!me.card ? <p>Add a card in <a href="/settings/payments">Settings → Payments</a> first, then come back here.</p> : <>
              {plan.month && plan.year && <div className="seg" role="radiogroup" aria-label="Renew every">{[['month', 'Every month'], ['year', 'Every year']].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={by === k} className={by === k ? 'on' : ''} onClick={() => setPeriod(k)}>{l}</button>)}</div>}
              <p>{priceText(plan[by], offer.currency)} every {by} from {me.card}, starting about a day before {day(me.planUntil)}. Nothing is charged today.</p>
              <p className="meta-dim">We remind you before each payment. If the price goes up we don’t charge you, we ask first. You can turn this off any time.</p>
            </>}
            {error && <p className="auth-error" role="alert">{error}</p>}
            <div className="modal-actions"><button type="button" className="btn ghost" disabled={busy} onClick={() => setOpen(false)}>Not now</button>
              {me.card && <button type="button" className="btn primary" disabled={busy} onClick={() => run({ on: true, period: by, amount: plan[by] })}>{busy ? 'One moment…' : 'Renew by itself'}</button>}</div>
          </div>
        </Overlay>
      )}
    </section>
  )
}
