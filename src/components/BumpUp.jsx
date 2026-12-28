// Bump up a job or service (Nuel, Dec 24): pay once and it goes above the
// others for 30 days. Shown to its owner, and only while a founder has set a
// price for it (server/pricing.js).
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { useApp } from '../state.jsx'
import { Icon } from './Icons.jsx'
import { money, usePaid, PaidNote } from './Plans.jsx'

const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })

export const BumpedTag = ({ on }) => (on ? <span className="bumped-tag"><Icon name="arrow-up" size={11} /> Bumped up</span> : null)

// `free` is a bump from a Journey reward (server/journey.js).
export function BumpUp({ id, kind, until, open, onDone }) {
  const { user } = useApp()
  const [used, setUsed] = useState(false)
  const free = open && !used && user?.credits?.bump > 0
  const spend = async () => {
    setBusy(true); setError('')
    try { await api.bumpListing(id, true); setUsed(true); onDone?.() } catch (e) { setError(e.message) }
    setBusy(false)
  }
  const [price, setPrice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const paid = usePaid('bump', onDone)
  useEffect(() => { api.prices().then((d) => setPrice(d.prices[`bump_${kind}`] ? { amount: d.prices[`bump_${kind}`], currency: d.currency, days: d.bumpDays?.[kind] ?? 30 } : null)).catch(() => {}) }, [kind])
  const buy = async () => {
    setBusy(true); setError('')
    try { const { url } = await api.bumpListing(id); window.location.assign(url) } catch (e) { setError(e.message); setBusy(false) }
  }
  const canBuy = open && price
  if (!canBuy && !until && !paid && !free && !used) return null
  return (
    <section className="bump-up">
      <PaidNote state={paid}>Payment received. Your {kind} is bumped up.</PaidNote>
      {used && <p className="settings-note ok" role="status">Your {kind} is bumped up.</p>}
      {free && <button type="button" className="btn primary small" disabled={busy} onClick={spend}><Icon name="award" size={14} /> Use your free bump</button>}
      {(canBuy || until) && (
        <div className="bump-row">
          <span><b>{until ? `Bumped up until ${day(until)}` : 'Bump it up'}</b>
            <em>{until ? `It shows above other ${kind}s.${canBuy ? ` Bump it again to go back to the very top and add ${price.days} days.` : ''}` : `Your ${kind} shows above the others${price ? ` for ${price.days} days` : ''}. You pay once. More people see it, but replies aren’t guaranteed.`}</em></span>
          {canBuy && <button type="button" className="btn primary small" disabled={busy} onClick={buy}><Icon name="arrow-up" size={14} /> {busy ? 'One moment…' : `${until ? 'Bump again' : 'Bump up'} for ${money(price.amount, price.currency)}`}</button>}
        </div>
      )}
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  )
}
