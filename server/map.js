// ── The map (Nuel, Dec 25) ─────────────────────────────────────────────
// What's on, around a place: events, communities, jobs, services and
// businesses, from what's already on VOIDAJ. Phase 1 only: temporary pins,
// Pulse Zones, drops, challenges and the paid extras aren't built, so there is
// nothing to reach.
//
// Where things are shown:
//   • An event with a venue is pinned at the venue its host typed.
//   • Everything else is shown by its area ("Yaba"), rounded to about a
//     kilometre, or by its city. Nobody's address, and never where someone is.
// Invite-only events and communities that approve their members stay off it.
import q from './db.js'
import { requireAuth } from './auth.js'
import { isFounder, audit } from './founder.js'
import { realUser, notBySample, realCommunity } from './samples.js'
import { lookup, placeLater } from './geocode.js'
import { KNOWN_CITIES, findCity } from './cities.js'
import { findCountry } from './countries.js'
import * as guard from './guard.js'

const err = (res, code, msg) => res.status(code).json({ error: msg })
export const MAP_KINDS = ['event', 'community', 'job', 'service', 'business']
const MAX_EACH = 120
const DAY = /^\d{4}-\d{2}-\d{2}$/

export async function mapSettings() {
  const row = await q.get("SELECT value FROM site_settings WHERE id = 'map'")
  const v = row ? JSON.parse(row.value) : {}
  return { on: v.on !== false, kinds: Object.fromEntries(MAP_KINDS.map((k) => [k, v.kinds?.[k] !== false])) }
}

// ── Places ──
const low = (v) => String(v || '').trim().toLowerCase()
export const spotKey = (area, city, country) => `${low(area)}|${low(city)}|${country || 'NG'}`
const round = (n) => Math.round(n * 100) / 100
const apart = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 111 * Math.cos((a.lat * Math.PI) / 180))
let seeded = null
const seedCities = () => (seeded ??= q.run(`INSERT INTO geo_spots (key, lat, lon, at) VALUES ${KNOWN_CITIES.map(() => '(?, ?, ?, 0)').join(', ')} ON CONFLICT DO NOTHING`,
  ...KNOWN_CITIES.flatMap((c) => [spotKey('', c.name, c.country), c.lat, c.lon])).catch((e) => { seeded = null; throw e }))

// Look up a couple of towns and areas we haven't placed yet, so the map fills
// in over time (the geocoder allows one a second). An area that comes back
// far from its city is some other place with the same name, so it's dropped.
async function placeSome() {
  if (process.env.VITEST) return
  const rows = await q.all(`SELECT DISTINCT p.area, p.city, p.country FROM (
      SELECT TRIM(COALESCE(area, '')) AS area, TRIM(city) AS city, COALESCE(country, 'NG') AS country FROM jobs WHERE status = 'open' AND COALESCE(city, '') <> ''
      UNION SELECT TRIM(COALESCE(area, '')), TRIM(city), COALESCE(country, 'NG') FROM businesses WHERE COALESCE(city, '') <> ''
      UNION SELECT '', TRIM(city), COALESCE(country, 'NG') FROM jobs WHERE status = 'open' AND COALESCE(city, '') <> ''
      UNION SELECT '', TRIM(city), COALESCE(country, 'NG') FROM businesses WHERE COALESCE(city, '') <> ''
      UNION SELECT '', TRIM(city), COALESCE(country, 'NG') FROM communities WHERE COALESCE(city, '') <> '' AND scope <> 'global'
    ) p WHERE NOT EXISTS (SELECT 1 FROM geo_spots g WHERE g.key = LOWER(p.area) || '|' || LOWER(p.city) || '|' || p.country) LIMIT 2`)
  for (const p of rows) {
    const near = p.area ? await q.get('SELECT lat, lon FROM geo_spots WHERE key = ?', spotKey('', p.city, p.country)) : null
    const typo = !p.area && findCity(p.city, p.country)
    let spot = typo && typo.country === p.country ? typo : await lookup([p.area, p.city, findCountry(p.country)?.name].filter(Boolean).join(', ')).catch(() => null)
    if (spot && near?.lat != null && apart(spot, near) > 80) spot = null
    await q.run('INSERT INTO geo_spots (key, lat, lon, at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', spotKey(p.area, p.city, p.country), spot ? round(spot.lat) : null, spot ? round(spot.lon) : null, Date.now())
  }
}

const joinSpots = (t, area) => `${area ? `LEFT JOIN geo_spots ga ON TRIM(COALESCE(${t}.area, '')) <> '' AND ga.key = LOWER(TRIM(${t}.area)) || '|' || LOWER(TRIM(COALESCE(${t}.city, ''))) || '|' || COALESCE(${t}.country, 'NG')` : ''}
  LEFT JOIN geo_spots gc ON gc.key = '|' || LOWER(TRIM(COALESCE(${t}.city, ''))) || '|' || COALESCE(${t}.country, 'NG')`
const notBlocked = (col) => `NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blocker_id = ? AND ub.blocked_id = ${col}) OR (ub.blocker_id = ${col} AND ub.blocked_id = ?))`
const active = (col) => `EXISTS (SELECT 1 FROM users u WHERE u.id = ${col} AND u.deleted_at IS NULL AND u.suspended_at IS NULL AND ${realUser('u')})`
// Pictures kept inside the row would make the map heavy, so only links.
const pic = (v) => (String(v || '').startsWith('data:') ? '' : v || '')

export function mapRoutes(app, { requireAdmin }) {
  app.get('/api/map', async (req, res) => {
    const set = await mapSettings()
    if (!set.on) return err(res, 404, 'The map isn’t open right now.')
    const [w, s, e, n] = ['w', 's', 'e', 'n'].map((k) => Number(req.query[k]))
    if (![w, s, e, n].every(Number.isFinite) || s >= n) return err(res, 400, 'Move the map and try again.')
    await seedCities()
    placeLater('areas', placeSome)
    const asked = String(req.query.kinds || '').split(',').filter(Boolean)
    const kinds = MAP_KINDS.filter((k) => set.kinds[k] && (!asked.length || asked.includes(k)))
    const words = low(req.query.q).slice(0, 60)
    const today = new Date().toISOString().slice(0, 10)
    const from = DAY.test(req.query.from) && req.query.from > today ? req.query.from : today
    const to = DAY.test(req.query.to) ? req.query.to : '9999-12-31'
    const me = req.userId || ''
    const wide = e - w >= 360
    // Across the date line, west is a bigger number than east.
    const turn = (x) => ((((x + 180) % 360) + 360) % 360) - 180
    const [west, east] = wide ? [-180, 180] : [turn(w), turn(e)]
    const within = (lat, lon) => `${lat} BETWEEN ? AND ? AND ${west <= east ? `${lon} BETWEEN ? AND ?` : `(${lon} >= ? OR ${lon} <= ?)`}`
    const box = [s, n, west, east]
    const like = (cols) => (words ? ` AND (${cols.map((c) => `LOWER(COALESCE(${c}, '')) LIKE ?`).join(' OR ')})` : '')
    const likes = (k) => (words ? Array(k).fill(`%${words.replace(/[%_\\]/g, '')}%`) : [])
    const now = Date.now()

    const FIND = {
      event: async () => (await q.all(`SELECT x.*, COALESCE(x.lat, gc.lat) AS mlat, COALESCE(x.lon, gc.lon) AS mlon, c.name AS cname FROM events x ${joinSpots('x', false)} LEFT JOIN communities c ON c.id = x.community_id
        WHERE ${within('COALESCE(x.lat, gc.lat)', 'COALESCE(x.lon, gc.lon)')} AND x.date BETWEEN ? AND ? AND COALESCE(x.invite_only, 0) = 0 AND COALESCE(x.format, 'in-person') <> 'online'
          AND x.suspended_at IS NULL AND x.removed_at IS NULL AND (x.expires_at IS NULL OR x.expires_at > ?) AND (c.id IS NULL OR (c.suspended_at IS NULL AND COALESCE(c.needs_approval, 0) = 0))
          AND ${active('x.creator_id')} AND ${notBlocked('x.creator_id')}${like(['x.title', 'x.venue', 'x.city'])} ORDER BY x.date, x.time LIMIT ${MAX_EACH + 1}`, ...box, from, to, now, me, me, ...likes(3)))
        .map((x) => ({ kind: 'event', id: x.id, title: x.title, sub: x.venue || x.city || '', lat: x.mlat, lon: x.mlon, about: x.lat == null, image: pic(x.cover), date: x.date, time: x.time || '', timezone: x.timezone || 'Africa/Lagos', paid: !!x.paid, ownerId: x.creator_id, by: x.cname || '', href: `/event/${x.id}` })),
      community: async () => (await q.all(`SELECT x.*, gc.lat AS mlat, gc.lon AS mlon, (SELECT COUNT(*)::int FROM memberships m WHERE m.community_id = x.id) AS people FROM communities x ${joinSpots('x', false)}
        WHERE ${within('gc.lat', 'gc.lon')} AND x.scope <> 'global' AND COALESCE(x.needs_approval, 0) = 0 AND x.suspended_at IS NULL AND (x.expires_at IS NULL OR x.expires_at > ?) AND ${realCommunity('x')}
          AND ${notBlocked("COALESCE(x.created_by, '')")}${like(['x.name', 'x.tagline'])} ORDER BY people DESC LIMIT ${MAX_EACH + 1}`, ...box, now, me, me, ...likes(2)))
        .map((x) => ({ kind: 'community', id: x.id, title: x.name, sub: x.tagline || '', lat: x.mlat, lon: x.mlon, about: true, image: pic(x.photo || x.cover), people: x.people, ownerId: x.created_by || '', href: `/community/${x.id}` })),
      job: () => work('job'), service: () => work('service'),
      business: async () => (await q.all(`SELECT x.*, COALESCE(ga.lat, gc.lat) AS mlat, COALESCE(ga.lon, gc.lon) AS mlon, EXISTS (SELECT 1 FROM business_promotions p WHERE p.business_id = x.id AND p.ends_at > ?) AS boosted FROM businesses x ${joinSpots('x', true)}
        WHERE ${within('COALESCE(ga.lat, gc.lat)', 'COALESCE(ga.lon, gc.lon)')} AND ${notBySample('x.owner_id')} AND ${active('x.owner_id')} AND ${notBlocked('x.owner_id')}${like(['x.name', 'x.description'])}
        ORDER BY boosted DESC, x.created_at DESC LIMIT ${MAX_EACH + 1}`, now, ...box, me, me, ...likes(2)))
        .map((x) => ({ kind: 'business', id: x.id, title: x.name, sub: (x.description || '').slice(0, 120), lat: x.mlat, lon: x.mlon, about: true, area: [x.area, x.city].filter(Boolean).join(', '), image: pic(x.logo), promoted: !!x.boosted, ownerId: x.owner_id, href: `/business/${x.id}` })),
    }
    const work = async (kind) => (await q.all(`SELECT x.*, COALESCE(ga.lat, gc.lat) AS mlat, COALESCE(ga.lon, gc.lon) AS mlon FROM jobs x ${joinSpots('x', true)}
      WHERE ${within('COALESCE(ga.lat, gc.lat)', 'COALESCE(ga.lon, gc.lon)')} AND x.status = 'open' AND COALESCE(x.kind, 'job') = ? AND COALESCE(x.arrangement, CASE WHEN x.remote = 1 THEN 'remote' ELSE 'local' END) <> 'remote'
        AND ${notBySample('x.poster_id')} AND ${active('x.poster_id')} AND ${notBlocked('x.poster_id')}${like(['x.title', 'x.description'])}
      ORDER BY CASE WHEN x.bumped_until > ? THEN 0 ELSE 1 END, x.created_at DESC LIMIT ${MAX_EACH + 1}`, ...box, kind, me, me, ...likes(2), now))
      .map((x) => ({ kind, id: x.id, title: x.title, sub: (x.description || '').slice(0, 120), lat: x.mlat, lon: x.mlon, about: true, area: [x.area, x.city].filter(Boolean).join(', '), timing: x.timing || '', promoted: Number(x.bumped_until) > now, ownerId: x.poster_id, href: kind === 'service' ? `/services?s=${encodeURIComponent(x.id)}` : `/jobs?job=${encodeURIComponent(x.id)}` }))

    const found = await Promise.all(kinds.map((k) => FIND[k]()))
    res.json({ kinds: MAP_KINDS.filter((k) => set.kinds[k]), more: found.some((f) => f.length > MAX_EACH), items: found.flatMap((f) => f.slice(0, MAX_EACH)) })
  })

  // A town, state or country that isn't one of the cities we know. Only when
  // someone presses search, never as they type.
  app.get('/api/map/place', requireAuth, async (req, res) => {
    if (!(await mapSettings()).on) return err(res, 404, 'The map isn’t open right now.')
    const words = String(req.query.q || '').replace(/\s+/g, ' ').trim().slice(0, 80)
    if (words.length < 2) return err(res, 400, 'Type a place.')
    if (await guard.over(`place:${req.userId}`, { max: 30, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of searches. Try again in a while.')
    await guard.record(`place:${req.userId}`)
    const hit = process.env.VITEST ? null : await lookup(words).catch(() => null)
    if (!hit) return err(res, 404, 'We couldn’t find that place. Try the town and country.')
    res.json({ place: { name: hit.name || words, lat: hit.lat, lon: hit.lon, box: hit.box?.length === 4 ? hit.box : null } })
  })

  app.get('/api/admin/map', requireAuth, requireAdmin, async (req, res) => res.json({ ...(await mapSettings()), founder: isFounder(req.userRow) }))
  app.put('/api/admin/map', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change the map.')
    const was = await mapSettings()
    const next = { on: req.body?.on === undefined ? was.on : !!req.body.on, kinds: { ...was.kinds } }
    for (const k of MAP_KINDS) if (req.body?.kinds?.[k] !== undefined) next.kinds[k] = !!req.body.kinds[k]
    await q.run("INSERT INTO site_settings (id, value) VALUES ('map', ?) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value", JSON.stringify(next))
    await audit(q, req, 'map.changed', JSON.stringify(next))
    res.json({ ...next, founder: true })
  })
}
