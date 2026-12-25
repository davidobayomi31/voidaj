// Event analytics (Nuel, Dec 24: "Advanced event analytics"): for the people
// running an event, when its creator (or the host asking) has it in their
// plan or bought it for the month. Counts only, from sign-ups and tickets
// already kept; nothing new is recorded about anyone.
import q, { publicUser, getUserById } from './db.js'
import { requireAuth } from './auth.js'
import { eventRole } from './events-extra.js'
import { can } from './plans.js'

const DAY = 86400000
const err = (res, code, msg, extra = {}) => res.status(code).json({ error: msg, ...extra })
const pct = (n, of) => (of ? Math.round((n / of) * 100) : null)

export function eventInsightRoutes(app) {
  app.get('/api/events/:id/insights', requireAuth, async (req, res) => {
    const ev = await q.get('SELECT id, creator_id, capacity, paid, created_at FROM events WHERE id = ?', String(req.params.id).slice(0, 80))
    if (!ev) return err(res, 404, 'Event not found.')
    if (!['creator', 'cohost'].includes(await eventRole(ev, req.userId))) return err(res, 403, 'Only the event’s hosts can do that.')
    if (!(await can(req.userRow, 'eventInsights')) && !(await can(await getUserById(ev.creator_id), 'eventInsights'))) {
      return err(res, 403, 'Event analytics are an extra. See Settings → Subscription & Plans.', { code: 'plan_limit' })
    }
    const [rsvps, back, types, tickets] = await Promise.all([
      q.all('SELECT r.status, r.created_at AS at, u.* FROM event_rsvps r JOIN users u ON u.id = r.user_id WHERE r.event_id = ? AND r.user_id <> ? AND u.deleted_at IS NULL', ev.id, ev.creator_id),
      q.get(`SELECT COUNT(DISTINCT r.user_id)::int AS n FROM event_rsvps r JOIN users u ON u.id = r.user_id AND u.deleted_at IS NULL
        WHERE r.event_id = ? AND r.status = 'going' AND r.user_id <> ? AND EXISTS (
          SELECT 1 FROM event_rsvps o JOIN events e ON e.id = o.event_id WHERE o.user_id = r.user_id AND o.status = 'going' AND e.creator_id = ? AND e.id <> ?)`, ev.id, ev.creator_id, ev.creator_id, ev.id),
      q.all('SELECT id, name, price, quantity FROM event_ticket_types WHERE event_id = ? ORDER BY position', ev.id),
      q.all('SELECT type_id, used_at FROM event_tickets WHERE event_id = ?', ev.id),
    ])
    const is = (s) => rsvps.filter((r) => (r.status || 'going') === s)
    const going = is('going')
    // Sign-ups on each of the last 14 days, oldest first.
    const today = Math.floor(Date.now() / DAY)
    const days = Array.from({ length: 14 }, (_, i) => ({ day: (today - 13 + i) * DAY, n: 0 }))
    for (const r of going) { const i = Math.floor(Number(r.at) / DAY) - today + 13; if (i >= 0 && i < 14) days[i].n += 1 }
    // Where people are from, as far as each person shows it. One person on
    // their own from a place goes under Other, so nobody can be picked out.
    const places = {}
    for (const r of going) { const c = publicUser(r).city; if (c) places[c] = (places[c] || 0) + 1 }
    const cities = Object.entries(places).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, n]) => ({ name, n }))
    const other = going.length - cities.reduce((a, c) => a + c.n, 0)
    const used = tickets.filter((t) => t.used_at).length
    res.json({
      going: going.length, interested: is('interested').length, waitlist: is('waitlist').length,
      thisWeek: days.slice(7).reduce((a, d) => a + d.n, 0), weekBefore: days.slice(0, 7).reduce((a, d) => a + d.n, 0),
      full: pct(going.length, ev.capacity), returning: back.n, firstTime: Math.max(0, going.length - back.n),
      days, cities, other,
      tickets: types.length === 0 ? null : {
        sold: tickets.length, checkedIn: used, turnout: pct(used, tickets.length),
        types: types.map((t) => { const n = tickets.filter((x) => x.type_id === t.id).length; return { name: t.name, sold: n, of: t.quantity ?? null, value: n * Number(t.price) } }),
      },
    })
  })
}
