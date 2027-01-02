// ── "Where did VOIDAJ take you this year?" (Nuel, Dec 16) ─────────────
// The year-in-review globe: the places a member's year on VOIDAJ touched
// (events they went to or hosted, communities they joined, people they
// connected with), each with a picture. The page groups them by city and
// puts a pin on a dotted globe you drag and tap.
// /api/globe is the signed-out view: cities where VOIDAJ members are,
// counts only, and only cities with at least 3 members.
import { eventOpenSql, eventArgs } from './post-access.js'
import q, { publicUser } from './db.js'
import { requireAuth } from './auth.js'

const yearRange = (y) => [Date.UTC(y, 0, 1), Date.UTC(y + 1, 0, 1)]

export default function globeRoutes(app) {
  app.get('/api/me/year', requireAuth, async (req, res) => {
    const year = Math.min(Math.max(Number(req.query.year) || new Date().getUTCFullYear(), 2024), 2100)
    const [from, to] = yearRange(year)
    const me = await q.get('SELECT city, country FROM users WHERE id = ?', req.userId)
    const events = await q.all(`SELECT DISTINCT e.id, e.title, e.cover, e.city, e.country, e.lat, e.lon, e.date, e.format
      FROM events e LEFT JOIN event_rsvps r ON r.event_id = e.id AND r.user_id = ?
      WHERE (r.user_id IS NOT NULL OR e.creator_id = ?) AND e.date >= ? AND e.date < ? AND ${eventOpenSql('e')}`,
      req.userId, req.userId, `${year}-01-01`, `${year + 1}-01-01`, ...eventArgs(req.userId))
    const communities = await q.all(`SELECT c.id, c.name, c.cover, c.city, c.country, c.scope, m.created_at FROM memberships m
      JOIN communities c ON c.id = m.community_id WHERE m.user_id = ? AND m.created_at >= ? AND m.created_at < ?`, req.userId, from, to)
    const people = await q.all(`SELECT u.*, cn.created_at AS connected_at FROM connections cn JOIN users u ON u.id = cn.other_id
      WHERE cn.user_id = ? AND cn.created_at >= ? AND cn.created_at < ?`, req.userId, from, to)
    const items = [
      ...events.filter((e) => e.format !== 'online').map((e) => ({ kind: 'event', id: e.id, title: e.title, photo: e.cover || '', city: e.city || '', country: e.country || '', lat: e.lat ?? null, lon: e.lon ?? null, link: `/event/${e.id}`, at: e.date })),
      ...communities.filter((c) => c.city).map((c) => ({ kind: 'community', id: c.id, title: c.name, photo: c.cover || '', city: c.city, country: c.country || '', link: `/community/${c.id}`, at: Number(c.created_at) })),
      ...people.map((u) => { const p = publicUser(u); return { kind: 'person', id: p.id, title: p.name, photo: p.photo || '', color: p.color, city: u.city || '', country: u.country || '', link: `/profile/${p.id}`, at: Number(u.connected_at) } }),
    ]
    res.json({ year, home: { city: me?.city || '', country: me?.country || '' }, items,
      totals: { events: events.length, communities: communities.length, people: people.length } })
  })

  app.get('/api/globe', async (_req, res) => {
    const rows = await q.all(`SELECT city, country, COUNT(*) AS n FROM users WHERE COALESCE(is_seed, 0) = 0 AND COALESCE(city, '') <> ''
      GROUP BY city, country HAVING COUNT(*) >= 3 ORDER BY COUNT(*) DESC LIMIT 20`)
    res.set('Cache-Control', 'public, max-age=600, s-maxage=3600')
    res.json({ cities: rows.map((r) => ({ city: r.city, country: r.country || '', members: Number(r.n) })) })
  })
}
