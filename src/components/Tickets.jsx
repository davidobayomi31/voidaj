// Event tickets (server/tickets.js): setting them up, buying them, the codes
// you get, and checking people in at the door.
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { Avatar } from './bits.jsx'
import { SiteNote, useNotes } from './Notes.jsx'

export const naira = (kobo) => (Number(kobo) ? `₦${(Number(kobo) / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}` : 'Free')
const KINDS = [
  { id: 'regular', label: 'Regular', hint: 'One person' },
  { id: 'vip', label: 'VIP', hint: 'One person' },
  { id: 'group', label: 'Group', hint: '4 people or more' },
]
export const newTicket = (kind = 'regular') => ({ kind, name: '', price: '', quantity: '' })

// The host's list of kinds and prices.
export function TicketEditor({ value, onChange }) {
  const set = (i, patch) => onChange(value.map((t, j) => (j === i ? { ...t, ...patch } : t)))
  return (
    <div className="tk-editor">
      {value.map((t, i) => (
        <div key={t.id || i} className="tk-edit-row">
          <div className="tk-edit-top">
            <select className="job-select" value={t.kind} onChange={(e) => set(i, { kind: e.target.value })} aria-label={`Ticket ${i + 1} kind`}>
              {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label} ({k.hint.toLowerCase()})</option>)}
            </select>
            <button type="button" className="icon-btn subtle" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Remove ticket ${i + 1}`} disabled={value.length === 1}><Icon name="trash" size={15} /></button>
          </div>
          <div className="tk-edit-nums">
            <label><span>{t.kind === 'group' ? 'Price each (₦)' : 'Price (₦)'}</span><input className="job-input" inputMode="decimal" value={t.price} onChange={(e) => set(i, { price: e.target.value })} placeholder="5,000" /></label>
            <label><span>How many</span><input className="job-input" type="number" min="1" inputMode="numeric" value={t.quantity} onChange={(e) => set(i, { quantity: e.target.value })} placeholder="No limit" /></label>
          </div>
        </div>
      ))}
      {value.length < 6 && (
        <button type="button" className="link-btn" onClick={() => onChange([...value, newTicket(KINDS.find((k) => !value.some((t) => t.kind === k.id))?.id)])}><Icon name="plus" size={13} /> Another kind of ticket</button>
      )}
    </div>
  )
}

const toForm = (t) => ({ id: t.id, kind: t.kind, name: t.name, price: String(t.price / 100), quantity: t.quantity ?? '' })

function Codes({ tickets }) {
  return (
    <ul className="tk-codes">
      {tickets.map((t) => (
        <li key={t.id} className={t.usedAt ? 'used' : ''}>
          <span>{t.type}</span><b>{t.code}</b><em>{t.usedAt ? 'Used' : 'Show this at the door'}</em>
        </li>
      ))}
    </ul>
  )
}

// On the event page: buy tickets, see yours, and (for the host) set them up.
export function EventTickets({ event, onChanged }) {
  const { user } = useApp()
  const notes = useNotes('tickets.buy')
  const [params, setParams] = useSearchParams()
  const [d, setD] = useState(null)
  const [typeId, setTypeId] = useState('')
  const [n, setN] = useState(1)
  const [quote, setQuote] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [thanks, setThanks] = useState(false)
  const [form, setForm] = useState(null)

  const load = () => api.eventTickets(event.id).then(setD).catch(() => {})
  useEffect(() => { load() }, [event.id, user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const back = params.get('paystack')
  const reference = params.get('reference') || params.get('trxref')
  useEffect(() => {
    if (back !== 'ticket' || !reference) return
    api.verifyPayment(reference)
      .then((r) => { if (r.ok) { setThanks(true); onChanged?.() } else setError(r.soldOut ? 'Those places had gone by the time your payment arrived, so you haven’t been given a ticket. The VOIDAJ team will refund you.' : 'That payment didn’t go through, so you haven’t been given a ticket.') })
      .catch((e) => setError(e.message))
      .finally(() => { load(); setParams((p) => { p.delete('paystack'); p.delete('reference'); p.delete('trxref'); return p }, { replace: true }) })
  }, [back, reference]) // eslint-disable-line react-hooks/exhaustive-deps

  // A link that ends in #tickets (from the Events list) lands on this box.
  useEffect(() => { if (d && window.location.hash === '#tickets') document.getElementById('tickets')?.scrollIntoView({ block: 'center' }) }, [!!d]) // eslint-disable-line react-hooks/exhaustive-deps

  const type = d?.types.find((t) => t.id === typeId) || d?.types.find((t) => t.onSale && t.left !== 0)
  const min = type?.min || 1
  const count = Math.max(min, n)
  useEffect(() => {
    if (!user || !type?.price) { setQuote(null); return }
    let live = true
    api.ticketQuote(event.id, type.id, count).then((x) => live && setQuote(x)).catch(() => live && setQuote(null))
    return () => { live = false }
  }, [user?.id, type?.id, type?.price, count, event.id])

  if (!d || (!d.paid && !d.isHost)) return null
  const max = Math.min(20, type?.left ?? 20)

  const buy = async () => {
    setBusy(true); setError('')
    try {
      const r = await api.buyTickets(event.id, type.id, count)
      if (r.url) { window.location.assign(r.url); return }
      setD(r); setThanks(true); onChanged?.()
    } catch (e) { setError(e.message); load() }
    setBusy(false)
  }
  const save = async (types) => {
    setBusy(true); setError('')
    try { setD(await api.setEventTickets(event.id, types)); setForm(null); onChanged?.() } catch (e) { setError(e.message) }
    setBusy(false)
  }

  return (
    <section className="card evd-section tk" id="tickets">
      <h2><Icon name="ticket" size={18} /> Tickets</h2>
      {thanks && <p className="evd-funds-thanks" role="status"><Icon name="check" size={14} /> You’re going. Your ticket codes are below, and always here on this page.</p>}
      {d.mine.length > 0 && <Codes tickets={d.mine} />}
      {d.paid && !form && !d.ended && (
        <>
          <div className="tk-types" role="radiogroup" aria-label="Kind of ticket">
            {d.types.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={type?.id === t.id} className={type?.id === t.id ? 'on' : ''} disabled={!t.onSale || t.left === 0} onClick={() => setTypeId(t.id)}>
                <span><b>{t.name}</b><em>{t.left === 0 ? 'Sold out' : !t.onSale ? 'Not on sale yet' : [t.kind === 'group' && 'price for each person', t.left != null && t.left <= 20 && `${t.left} left`].filter(Boolean).join(' · ')}</em></span>
                <strong>{naira(t.price)}</strong>
              </button>
            ))}
          </div>
          {type && type.onSale && type.left !== 0 && (max < min
            ? <p className="meta-dim">Only {max} left, and group tickets are for {min} or more.</p>
            : (
              <div className="tk-buy">
                <span className="tk-count">
                  <button type="button" className="icon-btn" onClick={() => setN(Math.max(min, count - 1))} disabled={count <= min} aria-label="One fewer">−</button>
                  <b aria-live="polite">{count}</b>
                  <button type="button" className="icon-btn" onClick={() => setN(Math.min(max, count + 1))} disabled={count >= max} aria-label="One more">+</button>
                </span>
                {user
                  ? <button type="button" className="btn primary" disabled={busy || notes.blocked || (type.price > 0 && !quote)} onClick={buy}>{busy ? 'One moment…' : type.price ? `Pay ${quote ? naira(quote.total) : '…'}` : count > 1 ? `Get ${count} tickets` : 'Get ticket'}</button>
                  : <Link to="/auth" className="btn primary">Sign in to get tickets</Link>}
              </div>
            ))}
          {type?.price > 0 && <p className="meta-dim">{quote ? `Includes ${naira(quote.added)} in fees. ` : ''}Paid through Paystack, straight to the host’s bank account.</p>}
          {type && <SiteNote place="tickets.buy" />}
        </>
      )}
      {d.ended && <p className="meta-dim">This event is over, so tickets aren’t on sale.</p>}
      {d.isHost && (
        <div className="tk-host">
          {d.paid && d.types.some((t) => t.price > 0) && !d.paymentsOn && <p className="meta-dim">Paid tickets go on sale once payments are switched on for VOIDAJ.</p>}
          {d.paid && d.types.some((t) => t.price > 0) && d.paymentsOn && !d.hasPayout && <p className="meta-dim">Your paid tickets aren’t on sale yet. Add the bank account you want paid into: <Link to="/settings/payments">Settings → Payments</Link>.</p>}
          {d.paid && d.types.some((t) => t.price > 0) && d.rate?.percent > 0 && <p className="meta-dim">VOIDAJ’s commission on this event is {d.rate.percent / 100}%, {d.rate.from === 'host' ? 'taken from the ticket price before it’s paid to you' : 'added on top for the buyer. You get the full ticket price'}.</p>}
          {form
            ? (
              <>
                <TicketEditor value={form} onChange={setForm} />
                <div className="composer-foot">
                  {d.paid && <button type="button" className="btn ghost small" disabled={busy} onClick={() => save([])}>Make it free</button>}
                  <button type="button" className="btn ghost small" onClick={() => { setForm(null); setError('') }}>Cancel</button>
                  <button type="button" className="btn primary small" disabled={busy} onClick={() => save(form)}>{busy ? 'Saving…' : 'Save tickets'}</button>
                </div>
              </>
            )
            : <button type="button" className="btn ghost small" onClick={() => setForm(d.types.length ? d.types.map(toForm) : [newTicket()])}><Icon name="edit" size={13} /> {d.paid ? 'Edit tickets' : 'Sell tickets'}</button>}
        </div>
      )}
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  )
}

// On the Manage page: type a code to let someone in, and see who bought.
export function TicketDoor({ eventId }) {
  const [d, setD] = useState(null)
  const [code, setCode] = useState('')
  const [said, setSaid] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = () => api.ticketsSold(eventId).then(setD).catch(() => {})
  useEffect(() => { load() }, [eventId]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return null
  const check = async (e) => {
    e.preventDefault()
    if (!code.trim() || busy) return
    setBusy(true)
    try { const r = await api.checkInTicket(eventId, code); setSaid({ ok: true, text: `${r.user?.name || 'Guest'} is in. ${r.ticket.type} ticket.` }); setCode(''); load() } catch (err) { setSaid({ ok: false, text: err.message }) }
    setBusy(false)
  }
  return (
    <section className="card evd-section tk">
      <h2><Icon name="ticket" size={17} /> Tickets and check-in</h2>
      <p className="meta-dim">{d.total} {d.total === 1 ? 'ticket' : 'tickets'} · {d.used} checked in{d.taken ? ` · ${naira(d.taken)} paid to you` : ''}</p>
      <form className="evm-handle" onSubmit={check}>
        <input className="job-input tk-code-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Ticket code" autoCapitalize="characters" autoComplete="off" autoCorrect="off" aria-label="Ticket code" maxLength={12} />
        <button className="btn primary small" disabled={!code.trim() || busy}>Check in</button>
      </form>
      {said && <p className={said.ok ? 'evd-funds-thanks' : 'auth-error'} role="status"><Icon name={said.ok ? 'check' : 'x'} size={14} /> {said.text}</p>}
      {d.tickets.length > 0 && (
        <ul className="evd-people">
          {d.tickets.slice(0, 100).map((t) => (
            <li key={t.id}><span className="evd-person">{t.user && <Avatar user={t.user} size={34} />}<span><b>{t.user?.name || 'Former member'}</b><em>{t.type}</em></span></span>{t.usedAt && <span className="cat-tag plain">In</span>}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

// Every ticket you hold (/tickets).
export default function MyTickets() {
  const { user, loading } = useApp()
  const [list, setList] = useState(null)
  useEffect(() => { if (user) api.eventTicketsIHold().then(setList).catch(() => setList([])) }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!user) return <div className="page"><p className="meta-dim">{loading ? 'Loading…' : <><Link to="/auth">Sign in</Link> to see your tickets.</>}</p></div>
  return (
    <div className="page tk-page">
      <header className="page-head"><h1>My tickets</h1><p className="meta-dim">Show the code at the door. Each one lets one person in.</p></header>
      {list === null ? <p className="meta-dim">Loading…</p> : list.length === 0
        ? <div className="card feed-empty"><strong>No tickets yet</strong><span className="meta-dim">Tickets you get for events appear here.</span><Link to="/events" className="btn primary small">Find an event</Link></div>
        : list.map(({ event, tickets }) => (
          <section key={event.id} className="card evd-section tk">
            <h2><Link to={`/event/${event.id}`}>{event.title}</Link></h2>
            <p className="meta-dim">{new Date(`${event.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}{event.time ? ` · ${event.time}` : ''}{event.venue ? ` · ${event.venue}` : ''}</p>
            <Codes tickets={tickets} />
          </section>
        ))}
    </div>
  )
}
