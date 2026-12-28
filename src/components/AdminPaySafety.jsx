// Admin → Prices & Plans: the emergency stop, and checks on unusual spending.
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { askConfirm } from './ConfirmHost.jsx'

const FIELDS = [['one', 'One purchase over', '₦'], ['day', 'In a day, over', '₦'], ['first', 'New account’s first 24 hours, over', '₦'], ['tries', 'Payment attempts', ''], ['minutes', 'Within how many minutes', ''], ['cool', 'Then wait (minutes)', ''], ['open', 'Payments open at once', ''], ['buys', 'Purchases in a day', '']]
// These apply whether or not the checks above are on.
const ALWAYS = [['pending', 'Look up an unfinished payment after (minutes)', ''], ['grace', 'Days a plan stays on while a renewal is retried', ''], ['payout', 'Hours before a new payout account is used', '']]
const WHY = { one: 'a large purchase', day: 'a lot in one day', first: 'a lot for a new account', buys: 'many purchases in one day' }
export function AdminPaySafety() {
  const [d, setD] = useState(null)
  const [v, setV] = useState({})
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const take = (x) => { setD(x); setV(Object.fromEntries([...FIELDS, ...ALWAYS].map(([k]) => [k, String(x[k])]))) }
  useEffect(() => { api.adminPaySafety().then(take).catch((e) => setError(e.message)) }, [])
  if (!d) return error ? <p className="auth-error">{error}</p> : null
  const run = async (fn, said = 'Saved.') => { setBusy(true); setError(''); setNote(''); try { take(await fn()); setNote(said) } catch (e) { setError(e.message) } setBusy(false) }
  const off = !d.founder || busy
  const flip = async () => {
    if (!d.stop && !(await askConfirm({ title: 'Stop all payments?', body: 'Nobody can start a payment anywhere on VOIDAJ, job payments and tickets included, until you switch it back. Payments already made aren’t touched.', confirm: 'Stop payments', danger: true }))) return
    run(() => api.savePaySafety({ stop: !d.stop }), d.stop ? 'Payments are open again.' : 'Payments are stopped.')
  }
  return (
    <form className="card price-group" onSubmit={(e) => { e.preventDefault(); run(() => api.savePaySafety(v)) }}>
      <h3>Payment safety</h3>
      <p>{d.stop ? 'Payments are stopped. Nobody can pay for anything right now.' : 'For emergencies only: stop every new payment on VOIDAJ.'}</p>
      <button type="button" className={`btn small ${d.stop ? 'primary' : 'danger'}`} disabled={off} onClick={flip}>{d.stop ? 'Open payments again' : 'Stop all payments'}</button>
      <label className="check-row"><input type="checkbox" checked={d.checks} disabled={off} onChange={(e) => run(() => api.savePaySafety({ checks: e.target.checked }))} /><span>Check unusual spending. A purchase over a limit waits for a founder; nobody is banned. Tickets aren’t counted.</span></label>
      <div className="price-row">{FIELDS.map(([k, label, unit]) => <label key={k} className="price-in"><span>{label}</span><span className="price-box">{unit && <i>{unit}</i>}<input inputMode="numeric" value={v[k]} disabled={off} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></span></label>)}</div>
      <h4>Always on</h4>
      <div className="price-row">{ALWAYS.map(([k, label, unit]) => <label key={k} className="price-in"><span>{label}</span><span className="price-box">{unit && <i>{unit}</i>}<input inputMode="numeric" value={v[k]} disabled={off} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></span></label>)}</div>
      {d.founder && <button className="btn ghost small" disabled={busy}>Save limits</button>}
      {d.holds.length > 0 && <><h4>Waiting for you</h4><ul className="pay-holds">{d.holds.map((h) => (
        <li key={h.id}><span><b>{h.user?.name || 'Former member'}</b> · ₦{(h.amount / 100).toLocaleString('en-GB')}<em>{h.label} · {WHY[h.reason]}</em></span>
          <button type="button" className="btn primary small" disabled={off} onClick={() => run(() => api.decidePayHold(h.id, true), 'Allowed. We’ve told them.')}>Allow</button>
          <button type="button" className="btn ghost small" disabled={off} onClick={() => run(() => api.decidePayHold(h.id, false), 'Refused. We’ve told them.')}>Refuse</button></li>
      ))}</ul></>}
      {note && <p className="settings-note ok" role="status">{note}</p>}{error && <p className="auth-error" role="alert">{error}</p>}
    </form>
  )
}
