// Bump up a job or service (Nuel, Dec 24): pay once and it goes above the
// others for 30 days. Shown to its owner, and only while a founder has set a
// price for it (server/pricing.js).
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { money, usePaid, PaidNote } from './Plans.jsx'

const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })

export const BumpedTag = ({ on }) => (on ? <span className="bumped-tag"><Icon name="arrow-up" size={11} /> Bumped up</span> : null)

export function BumpUp({ id, kind, until, open, onDone }) {
  const [price, setPrice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const paid = usePaid('bump', onDone)
  useEffect(() => { api.prices().then((d) => setPrice(d.prices[`bump_${kind}`] || null)).catch(() => {}) }, [kind])
  const buy = async () => {
    setBusy(true); setError('')
    try { const { url } = await api.bumpListing(id); window.location.assign(url) } catch (e) { setError(e.message); setBusy(false) }
  }
  const canBuy = open && price
  if (!canBuy && !until && !paid) return null
  return (
    <section className="bump-up">
      <PaidNote state={paid}>Payment received. Your {kind} is bumped up.</PaidNote>
      {(canBuy || until) && (
        <div className="bump-row">
          <span><b>{until ? `Bumped up until ${day(until)}` : 'Bump it up'}</b>
            <em>{until ? `It shows above other ${kind}s.${canBuy ? ' Bump it again to go back to the very top and add 30 days.' : ''}` : `Your ${kind} shows above the others for 30 days. You pay once.`}</em></span>
          {canBuy && <button type="button" className="btn primary small" disabled={busy} onClick={buy}><Icon name="arrow-up" size={14} /> {busy ? 'One moment…' : `${until ? 'Bump again' : 'Bump up'} for ${money(price)}`}</button>}
        </div>
      )}
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  )
}
