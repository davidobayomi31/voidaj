// Event analytics on Manage event (server/event-insights.js). Without it,
// one line says what it is and where to get it.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { money } from './Plans.jsx'

const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export function EventInsights({ eventId }) {
  const [d, setD] = useState(null)
  const [state, setState] = useState('loading') // 'loading' | 'ok' | 'locked' | an error
  useEffect(() => {
    api.eventInsights(eventId).then((x) => { setD(x); setState('ok') }).catch((e) => setState(e.status === 403 ? 'locked' : e.message))
  }, [eventId])
  if (state === 'loading') return null
  const most = d ? Math.max(1, ...d.days.map((x) => x.n)) : 1
  return (
    <section className="card evd-section evi">
      <h2><Icon name="trending-up" size={17} /> Event analytics</h2>
      {state === 'locked' ? <p className="meta-dim">See when people signed up, where they’re from, who came back and how each ticket sold. <Link to="/settings/plan">Get event analytics</Link></p>
        : !d ? <p className="meta-dim">{state}</p> : (
          <>
            <div className="evm-stats">
              <span><b>{d.thisWeek}</b>Sign-ups this week</span>
              <span><b>{d.weekBefore}</b>The week before</span>
              <span><b>{d.firstTime}</b>New to your events</span>
              <span><b>{d.returning}</b>Came before</span>
              {d.full != null && <span><b>{d.full}%</b>Full</span>}
            </div>
            <h3 className="evm-sub">Sign-ups, last 14 days</h3>
            <div className="evi-days" role="img" aria-label={`Sign-ups each day for the last 14 days: ${d.days.map((x) => x.n).join(', ')}`}>
              {d.days.map((x) => <i key={x.day} title={`${day(x.day)}: ${x.n}`} style={{ height: `${Math.max(4, (x.n / most) * 100)}%` }} className={x.n ? 'on' : ''} />)}
            </div>
            <p className="evi-ends meta-dim"><span>{day(d.days[0].day)}</span><span>Today</span></p>
            {(d.cities.length > 0 || d.other > 0) && <>
              <h3 className="evm-sub">Where people are from</h3>
              <ul className="evi-list">{d.cities.map((c) => <li key={c.name}><span>{c.name}</span><b>{c.n}</b></li>)}{d.other > 0 && <li><span>Elsewhere or not shown</span><b>{d.other}</b></li>}</ul>
            </>}
            {d.tickets && <>
              <h3 className="evm-sub">Tickets</h3>
              <ul className="evi-list">{d.tickets.types.map((t) => <li key={t.name}><span>{t.name}<em>{t.sold}{t.of != null ? ` of ${t.of}` : ''} taken</em></span><b>{t.value ? money(t.value) : 'Free'}</b></li>)}</ul>
              <p className="meta-dim">{d.tickets.checkedIn} of {d.tickets.sold} checked in{d.tickets.turnout != null ? ` (${d.tickets.turnout}%)` : ''}. Amounts are ticket prices, before commission.</p>
            </>}
          </>
        )}
    </section>
  )
}
