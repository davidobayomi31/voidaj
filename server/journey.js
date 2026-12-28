// ── VOIDAJ Journey (Nuel, Dec 27) ─────────────────────────────────────
// One ladder of levels, reached by inviting people or by taking part;
// achievements across the whole site; and rewards to claim and use. It is
// separate from Basic, Pro and Prime, and never closes anything basic: the
// few things that can be locked have their own switches (server/unlocks.js).
//
// Founders change all of it in Admin → Dashboard Settings → Journey.
// A reward someone holds keeps the terms it had the day they got it. When one
// ends, what they made with it stays.
import crypto from 'crypto'
import q, { transaction, getUserById, journey, friendsOf, publicUser, readSettings, confirmNeeded } from './db.js'
import { requireAuth } from './auth.js'
import { isFounder, audit } from './founder.js'
import { catalogue, entitlementsFor, ENTITLEMENTS } from './plans.js'
import { journeySettings, saveJourney, LEVELS } from './journey-rules.js'
import { realUser } from './samples.js'
import { notice } from './dec18.js'
import { onCron } from './payments.js'
import { switchedOff } from './site-switches.js'
import { INVITE_DOES, GROUPS, MEASURES, STYLES, REWARD_TYPES, FRAMES, WAYS, PROMO_DAYS } from '../src/journeyKinds.js'

const now = () => Date.now()
const DAY = 86400000
const FOR_GOOD = Date.UTC(2125, 0, 1)
const uid = (p) => `${p}-${crypto.randomBytes(6).toString('hex')}`
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const list = (v) => { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : [] } catch { return [] } }
const TYPE = Object.fromEntries(REWARD_TYPES.map((t) => [t.id, t]))
const ENT = Object.fromEntries(ENTITLEMENTS.map((e) => [e.id, e]))
export const TOOLS = ENTITLEMENTS.filter((e) => e.kind === 'feature' && !e.soon && e.id !== 'planBadge')
export const ROOMS = ENTITLEMENTS.filter((e) => e.slots)
const running = (x, at = now()) => x.on && (!x.starts || at >= x.starts) && (!x.ends || at < x.ends)
const today = () => new Date().toISOString().slice(0, 10)

// ── What someone has really done ──
const COUNT = {
  profile: (u) => [u.photo, clip(u.bio, 20).length >= 10, list(u.interests).length, u.city].filter(Boolean).length,
  parts: ["SELECT (EXISTS (SELECT 1 FROM posts WHERE author_id = $u AND hidden = 0))::int + (EXISTS (SELECT 1 FROM memberships WHERE user_id = $u))::int + (EXISTS (SELECT 1 FROM event_rsvps WHERE user_id = $u) OR EXISTS (SELECT 1 FROM events WHERE creator_id = $u))::int + (EXISTS (SELECT 1 FROM jobs WHERE poster_id = $u) OR EXISTS (SELECT 1 FROM job_interests WHERE user_id = $u))::int + (EXISTS (SELECT 1 FROM business_follows WHERE user_id = $u) OR EXISTS (SELECT 1 FROM businesses WHERE owner_id = $u) OR EXISTS (SELECT 1 FROM business_reviews WHERE user_id = $u))::int + (EXISTS (SELECT 1 FROM connections WHERE user_id = $u OR other_id = $u))::int AS n"],
  communities: ['SELECT COUNT(*)::int AS n FROM memberships WHERE user_id = $u AND created_at < $t', () => now() - 3 * DAY],
  people: ['SELECT COUNT(DISTINCT p.author_id)::int AS n FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.author_id = $u AND p.author_id <> $u AND c.hidden = 0'],
  liked: ['SELECT COUNT(*)::int AS n FROM (SELECT p.id FROM posts p JOIN post_sparks s ON s.post_id = p.id WHERE p.author_id = $u AND p.hidden = 0 AND s.user_id <> $u GROUP BY p.id HAVING COUNT(*) >= 3) x'],
  went: ["SELECT COUNT(*)::int AS n FROM event_rsvps r JOIN events e ON e.id = r.event_id WHERE r.user_id = $u AND r.status = 'going' AND e.creator_id <> $u AND e.date < $t AND r.created_at < (e.date::date + 1 - DATE '1970-01-01') * 86400000::bigint", today],
  hosted: ["SELECT COUNT(*)::int AS n FROM events e WHERE e.creator_id = $u AND e.date < $t AND (SELECT COUNT(*) FROM event_rsvps r WHERE r.event_id = e.id AND r.status = 'going' AND r.user_id <> $u) >= 5", today],
  worked: ["SELECT COUNT(DISTINCT poster_id)::int AS n FROM jobs WHERE worker_id = $u AND status = 'completed' AND poster_id <> $u"],
  hired: ["SELECT COUNT(DISTINCT worker_id)::int AS n FROM jobs WHERE poster_id = $u AND status = 'completed' AND worker_id <> $u"],
  shop: ['SELECT COUNT(*)::int AS n FROM business_listings l JOIN businesses b ON b.id = l.business_id WHERE b.owner_id = $u'],
  praised: ['SELECT COUNT(DISTINCT r.user_id)::int AS n FROM business_reviews r JOIN businesses b ON b.id = r.business_id WHERE b.owner_id = $u AND r.user_id <> $u AND r.stars >= 4'],
  reviewed: ["SELECT (SELECT COUNT(*) FROM business_reviews r JOIN businesses b ON b.id = r.business_id WHERE r.user_id = $u AND b.owner_id <> $u AND LENGTH(COALESCE(r.body, '')) >= 10)::int + (SELECT COUNT(*) FROM ratings WHERE user_id = $u AND LENGTH(COALESCE(review, '')) >= 10)::int AS n"],
  learned: ["SELECT (SELECT COUNT(*) FROM memberships m JOIN communities c ON c.id = m.community_id WHERE m.user_id = $u AND c.category IN ('education', 'learning'))::int + (SELECT COUNT(*) FROM event_rsvps r JOIN events e ON e.id = r.event_id WHERE r.user_id = $u AND r.status = 'going' AND e.category IN ('education', 'learning', 'classes', 'workshop'))::int AS n"],
  helped: ["SELECT COUNT(*)::int AS n FROM jobs WHERE worker_id = $u AND status = 'completed' AND opportunity = 'volunteer' AND poster_id <> $u"],
}
async function countsFor(row, which) {
  const one = async (m) => {
    if (m === 'invited') return (await friendsOf(row.id)).filter((f) => f.state === 'counted').length
    const c = COUNT[m]
    if (typeof c === 'function') return c(row)
    const args = []
    const sql = c[0].replace(/\$[ut]/g, (k) => { args.push(k === '$u' ? row.id : c[1]()); return '?' })
    return (await q.get(sql, ...args)).n
  }
  const ms = [...new Set(which)].filter((m) => m === 'invited' || COUNT[m])
  return Object.fromEntries(await Promise.all(ms.map(async (m) => [m, await one(m)])))
}

// ── Rewards: what they give right now ──
// Worked out again from the grants each time one changes, so nothing can be
// left behind after one ends or is taken back.
async function refreshPerks(userId, t = q) {
  const u = await t.get('SELECT perks FROM users WHERE id = ?', userId)
  const rows = await t.all("SELECT * FROM journey_grants WHERE user_id = ? AND status = 'active' AND type IN ('tool', 'frame') AND (until IS NULL OR until > ?)", userId, now())
  const tools = {}
  for (const g of rows) if (g.type === 'tool') tools[g.of_id] = Math.max(tools[g.of_id] || 0, Number(g.until) || FOR_GOOD)
  let frame = null
  try { frame = JSON.parse(u?.perks || '{}').frame } catch { /* none */ }
  const held = frame && rows.filter((g) => g.type === 'frame' && g.of_id === frame.id)
  const next = { tools, ...(held?.length ? { frame: { id: frame.id, until: Math.max(...held.map((g) => Number(g.until) || FOR_GOOD)) } } : {}) }
  await t.run('UPDATE users SET perks = ? WHERE id = ?', JSON.stringify(next), userId)
}
const grant = (t, userId, r, source, byId = null, reason = '') => t.run(`INSERT INTO journey_grants (id, user_id, reward_id, source, name, type, of_id, amount, days, uses, worth, at, by_id, reason)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, reward_id, source) DO NOTHING`,
uid('jr'), userId, r.id, source, r.name, r.type, r.of || '', r.amount || 1, r.days || 0, TYPE[r.type].credit ? r.uses || 1 : 0, r.worth || 0, now(), byId, reason)

// Brings one person up to date: what they've newly earned, the rewards that
// come with it, and what has run out. Safe to run twice at once.
export async function settle(userId, { tell = false } = {}) {
  let row = await getUserById(userId)
  if (!row || row.deleted_at || row.is_seed) return null
  const { achievements, rewards } = await journeySettings(q)
  const ended = await q.run("UPDATE journey_grants SET status = 'expired', closed_at = until WHERE user_id = ? AND status = 'active' AND until IS NOT NULL AND until <= ?", userId, now())
  if (ended.changes) await refreshPerks(userId)
  const had = new Set((await q.all('SELECT achievement_id FROM journey_earned WHERE user_id = ?', userId)).map((e) => e.achievement_id))
  const live = achievements.filter((a) => running(a))
  const counts = await countsFor(row, live.map((a) => a.measure))
  const fresh = []
  if (!row.suspended_at && !row.journey_hold) for (const a of live) if (!had.has(a.id) && counts[a.measure] >= a.target) {
    const { changes } = await q.run('INSERT INTO journey_earned (user_id, achievement_id, points, at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', userId, a.id, a.points, now())
    if (changes) fresh.push(a)
  }
  const j = await journey(row)
  row = await getUserById(userId)
  const top = Math.min(j.level.level, LEVELS.length - 1)
  const mine = await q.all('SELECT achievement_id FROM journey_earned WHERE user_id = ? AND revoked_at IS NULL', userId)
  const has = new Set(mine.map((e) => e.achievement_id))
  const due = (r) => (r.way === 'level' ? top >= r.level && `level:${r.level}` : r.way === 'achievement' ? has.has(r.achievement) && `did:${r.achievement}` : r.way === 'campaign' && 'campaign')
  let given = 0
  if (!row.suspended_at && !row.journey_hold) for (const r of rewards) if (running(r) && due(r)) given += (await grant(q, userId, r, due(r))).changes
  // Not claimed yet, and no longer theirs: an invite was turned down, say.
  for (const g of await q.all("SELECT id, source FROM journey_grants WHERE user_id = ? AND status = 'ready' AND source NOT LIKE 'team%'", userId)) {
    const [kind, id] = g.source.split(':')
    if ((kind === 'level' && top < Number(id)) || (kind === 'did' && !has.has(id))) await q.run("DELETE FROM journey_grants WHERE id = ? AND status = 'ready'", g.id)
  }
  const told = row.journey_told
  await q.run('UPDATE users SET journey_at = ?, journey_told = GREATEST(COALESCE(journey_told, 0), ?) WHERE id = ?', now(), top, userId)
  // The first time only sets the start, so nobody hears about old news.
  if (tell && told != null && readSettings(row).journeyNews) {
    const up = top > told
    if (up || fresh.length || given) {
      await notice(userId, {
        title: up ? `You’re now ${/^[aeiou]/i.test(LEVELS[top].name) ? 'an' : 'a'} ${LEVELS[top].name}` : fresh.length ? `You earned ${fresh.length === 1 ? `“${fresh[0].name}”` : `${fresh.length} achievements`}` : 'You have a reward to claim',
        body: given ? `${given === 1 ? 'There’s a reward' : `There are ${given} rewards`} waiting for you.` : up ? LEVELS[top].blurb : fresh.map((a) => a.how).join('. '),
        link: `/journey${given ? '?tab=rewards' : up ? '' : '?tab=earn'}`, email: false, alert: 'account',
      })
    }
  }
  return { j, row, counts, has, top, rewards, achievements }
}

const grantOut = (g) => ({ id: g.id, rewardId: g.reward_id, name: g.name, type: g.type, of: g.of_id, amount: g.amount, days: g.days, uses: g.uses, used: g.used, usedOn: list(g.used_on), status: g.status === 'active' && g.until && g.until <= now() ? 'expired' : g.status, source: g.source, at: g.at, claimedAt: g.claimed_at, until: g.until, closedAt: g.closed_at, reason: g.status === 'revoked' || g.source.startsWith('team') ? g.reason || '' : '' })
const levelsOut = (levels, rewards) => levels.map((l) => ({ ...l, rewards: rewards.filter((r) => r.way === 'level' && r.level === l.level && running(r)).map((r) => ({ id: r.id, name: r.name, type: r.type, of: r.of || '' })) }))
const open = (r) => ({ id: r.id, name: r.name, type: r.type, of: r.of || '', amount: r.amount || 1, days: r.days || 0, uses: r.uses || 0, way: r.way, level: r.level, achievement: r.achievement, campaign: r.campaign || '', ends: r.ends || 0 })

onCron(async () => {
  if (await switchedOff('journey')) return
  // People who've been around since they were last looked at.
  const rows = await q.all(`SELECT id FROM users u WHERE deleted_at IS NULL AND suspended_at IS NULL AND ${realUser('u')} AND last_seen_at > COALESCE(journey_at, 0) AND COALESCE(journey_at, 0) < ? ORDER BY COALESCE(journey_at, 0) LIMIT 40`, now() - 20 * 3600000)
  for (const u of rows) await settle(u.id, { tell: true }).catch((e) => console.error('[journey]', e.message))
  // Whoever hasn't come back: only close what has run out.
  await q.run("UPDATE journey_grants SET status = 'expired', closed_at = until WHERE status = 'active' AND until IS NOT NULL AND until <= ?", now())
})

export function journeyRoutes(app, { err, requireAdmin }) {
  const mineOut = async (userId) => {
    const s = await settle(userId)
    const [friends, grants] = await Promise.all([friendsOf(userId), q.all('SELECT * FROM journey_grants WHERE user_id = ? ORDER BY at DESC LIMIT 200', userId)])
    const row = await getUserById(userId)
    const { rules } = await journeySettings(q)
    const people = Object.fromEntries((friends.length ? await q.all('SELECT * FROM users WHERE id = ANY(?)', friends.slice(0, 100).map((f) => f.id)) : []).map((u) => [u.id, { id: u.id, name: u.name, handle: u.handle, photo: u.photo || '', color: u.color }]))
    let frame = ''
    try { frame = JSON.parse(row.perks || '{}').frame?.id || '' } catch { /* none */ }
    const done = Object.fromEntries((await q.all('SELECT achievement_id, at FROM journey_earned WHERE user_id = ? AND revoked_at IS NULL', userId)).map((e) => [e.achievement_id, e.at]))
    return {
      level: s.j.level, next: s.j.next, points: s.j.points, progress: s.j.progress, toNext: s.j.toNext, invitesToNext: s.j.invitesToNext,
      levels: levelsOut(LEVELS, s.rewards), rules: { ...rules, burst: undefined, check: undefined },
      invites: { counted: friends.filter((f) => f.state === 'counted').length, people: friends.slice(0, 100).map((f) => ({ ...people[f.id], at: f.at, state: f.state, reason: f.state === 'refused' ? f.reason : '' })) },
      // A finished campaign stays only for those who earned it.
      achievements: s.achievements.filter((a) => running(a) || done[a.id]).map(({ on: _on, ...a }) => ({ ...a, count: Math.min(a.target, s.counts[a.measure] ?? a.target), earnedAt: done[a.id] || null })),
      rewards: s.rewards.filter((r) => running(r) && r.way !== 'gift').map(open), grants: grants.map(grantOut), frame, hold: row.journey_hold || '', news: readSettings(row).journeyNews,
    }
  }
  app.get('/api/journey', async (_req, res) => {
    const s = await journeySettings(q)
    res.json({ levels: levelsOut(s.levels, s.rewards), achievements: s.achievements.filter((a) => running(a)).map(({ on: _on, ...a }) => a), rewards: s.rewards.filter((r) => running(r) && r.way !== 'gift').map(open), rules: { ...s.rules, burst: undefined, check: undefined } })
  })
  app.get('/api/me/journey', requireAuth, async (req, res) => res.json(await mineOut(req.userId)))

  // Claiming starts the clock on anything with an end.
  app.post('/api/me/journey/claim/:id', requireAuth, async (req, res) => {
    const u = req.userRow
    if (u.journey_hold) return err(res, 403, `Your rewards are paused while the team looks at your account. Reason: ${u.journey_hold}`)
    if (confirmNeeded() && !u.email_confirmed_at) return err(res, 403, 'Confirm your email first, in Settings.', { code: 'confirm_email' })
    await settle(req.userId)
    const { rewards } = await journeySettings(q, true)
    const limitsOn = (await catalogue()).limitsOn
    const has = await entitlementsFor(u)
    const no = await transaction(async (t) => {
      const g = await t.get('SELECT * FROM journey_grants WHERE id = ? AND user_id = ? FOR UPDATE', String(req.params.id).slice(0, 40), req.userId)
      if (!g) return [404, 'That reward isn’t yours to claim any more.']
      if (g.status !== 'ready') return [409, g.status === 'revoked' ? 'That reward was taken back.' : 'You’ve already claimed this.']
      const r = rewards.find((x) => x.id === g.reward_id)
      // One the team gave by hand is theirs even when the reward is off.
      if (!g.source.startsWith('team')) {
        if (!r || !running(r)) return [409, 'That reward isn’t being given right now.']
        if (r.most) {
          await t.get('SELECT pg_advisory_xact_lock(hashtext(?)) AS x', `reward:${r.id}`)
          const { n } = await t.get("SELECT COUNT(*)::int AS n FROM journey_grants WHERE reward_id = ? AND claimed_at IS NOT NULL AND source NOT LIKE 'team%'", r.id)
          if (n >= r.most) return [409, 'All of these have been claimed.']
        }
      }
      if (g.type === 'tool' && has[g.of_id]) return [409, 'You already have this one, so keep the reward for when you need it.', 'keep']
      if (g.type === 'room') {
        if (!limitsOn && !ENT[g.of_id]?.always) return [409, 'There’s no limit on these right now, so keep the reward for when you need it.', 'keep']
        const { room } = await catalogue()
        if (has[g.of_id] >= room[g.of_id].max) return [409, `You already have room for ${room[g.of_id].max}, the most there is. Keep the reward for later.`, 'keep']
      }
      const until = g.days ? now() + g.days * DAY : null
      await t.run("UPDATE journey_grants SET status = 'active', claimed_at = ?, until = ? WHERE id = ?", now(), until, g.id)
      if (g.type === 'room') await t.run('INSERT INTO extra_slots (id, user_id, entitlement, amount, until, created_at) VALUES (?, ?, ?, ?, ?, ?)', g.id, req.userId, g.of_id, g.amount, until || FOR_GOOD, now())
      if (g.type === 'frame') await t.run('UPDATE users SET perks = ? WHERE id = ?', JSON.stringify({ frame: { id: g.of_id, until: until || FOR_GOOD } }), req.userId)
      if (g.type === 'frame' || g.type === 'tool') await refreshPerks(req.userId, t)
      return null
    })
    if (no) return err(res, no[0], no[1], no[2] ? { code: no[2] } : undefined)
    res.json({ journey: await mineOut(req.userId), user: publicUser(await getUserById(req.userId)) })
  })
  // Which frame to wear, of the ones they've claimed. '' takes it off.
  app.put('/api/me/journey/frame', requireAuth, async (req, res) => {
    const id = String(req.body?.id || '')
    if (id && !(await q.get("SELECT 1 AS x FROM journey_grants WHERE user_id = ? AND type = 'frame' AND of_id = ? AND status = 'active' AND (until IS NULL OR until > ?)", req.userId, id, now()))) return err(res, 400, 'Pick a frame you’ve claimed.')
    await q.run('UPDATE users SET perks = ? WHERE id = ?', JSON.stringify(id ? { frame: { id, until: FOR_GOOD } } : {}), req.userId)
    await refreshPerks(req.userId)
    res.json({ journey: await mineOut(req.userId), user: publicUser(await getUserById(req.userId)) })
  })

  // ── Admin ──
  const founderOnly = (req, res, next) => (isFounder(req.userRow) ? next() : err(res, 403, 'Only founders can change this.'))
  const person = (u) => u && ({ id: u.id, name: u.name, handle: u.handle, photo: u.photo || '', color: u.color })
  const adminOut = async (req) => {
    const s = await journeySettings(q, true)
    const [held, stats, made, top, totals] = await Promise.all([
      q.all("SELECT c.*, u.created_at AS joined FROM invite_checks c JOIN users u ON u.id = c.user_id AND u.deleted_at IS NULL WHERE c.flags <> '[]' AND c.decision IS NULL ORDER BY c.at DESC LIMIT 100"),
      q.all("SELECT reward_id, COUNT(*)::int AS given, COUNT(claimed_at)::int AS claimed, COALESCE(SUM(used), 0)::int AS used, COALESCE(SUM(worth * CASE WHEN uses > 0 THEN used ELSE (claimed_at IS NOT NULL)::int END), 0) AS cost FROM journey_grants GROUP BY reward_id"),
      q.all('SELECT achievement_id, COUNT(*)::int AS n FROM journey_earned WHERE revoked_at IS NULL GROUP BY achievement_id'),
      q.all(`SELECT u.id, u.name, u.handle, u.photo, u.color, COUNT(f.id)::int AS joined FROM users f JOIN users u ON u.id = f.referred_by WHERE f.deleted_at IS NULL AND u.deleted_at IS NULL AND ${realUser('u')} GROUP BY u.id ORDER BY joined DESC LIMIT 10`),
      q.get(`SELECT COUNT(*)::int AS members, COUNT(u.referred_by)::int AS invited, COUNT(u.referred_by) FILTER (WHERE u.created_at > ?)::int AS lately FROM users u WHERE u.deleted_at IS NULL AND ${realUser('u')}`, now() - 30 * DAY),
    ])
    const ids = [...new Set(held.flatMap((h) => [h.user_id, h.inviter_id]))]
    const who = Object.fromEntries((ids.length ? await q.all('SELECT * FROM users WHERE id = ANY(?)', ids) : []).map((u) => [u.id, person(u)]))
    const by = Object.fromEntries(stats.map((x) => [x.reward_id, x]))
    const n = Object.fromEntries(made.map((x) => [x.achievement_id, x.n]))
    const levels = await q.all(`SELECT LEAST(COALESCE(citizen_level, 0), ?)::int AS level, COUNT(*)::int AS n FROM users u WHERE deleted_at IS NULL AND ${realUser('u')} GROUP BY 1`, s.levels.length - 1)
    return {
      founder: isFounder(req.userRow),
      levels: s.levels.map((l) => ({ ...l, people: levels.find((x) => x.level === l.level)?.n || 0 })), rules: s.rules,
      achievements: s.achievements.map((a) => ({ ...a, earned: n[a.id] || 0 })),
      rewards: s.rewards.map((r) => ({ ...r, given: by[r.id]?.given || 0, claimed: by[r.id]?.claimed || 0, used: by[r.id]?.used || 0, cost: Number(by[r.id]?.cost) || 0 })),
      tools: TOOLS.map((e) => ({ id: e.id, label: e.addon || e.label })), rooms: ROOMS.map((e) => ({ id: e.id, label: e.one })), limitsOn: (await catalogue()).limitsOn,
      held: held.map((h) => ({ id: h.user_id, who: who[h.user_id], inviter: who[h.inviter_id], flags: list(h.flags), joined: h.joined })),
      top: await Promise.all(top.map(async (u) => ({ ...person(u), joined: u.joined, counted: (await friendsOf(u.id)).filter((f) => f.state === 'counted').length }))),
      totals: { ...totals, cost: stats.reduce((sum, x) => sum + Number(x.cost), 0) },
    }
  }
  app.get('/api/admin/journey', requireAuth, requireAdmin, async (req, res) => res.json(await adminOut(req)))

  const int = (v, lo, hi, what) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi || String(v).trim() === '') throw new Error(`${what}: enter a whole number from ${lo} to ${hi.toLocaleString('en')}.`); return n }
  const time = (v, what) => { if (!v) return 0; const n = Number(v); if (!Number.isFinite(n) || n < Date.UTC(2025, 0, 1) || n > FOR_GOOD) throw new Error(`${what}: pick a date.`); return n }
  const named = (v, what, max = 40) => { const s = clip(v, max); if (s.length < 2) throw new Error(`${what}: enter a name.`); return s }
  const idFrom = (x, taken) => { const own = String(x.id || ''); if (/^[a-z0-9-]{2,40}$/.test(own)) return own; const s = clip(x.name, 24).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x'; return taken.has(s) ? `${s}-${crypto.randomBytes(2).toString('hex')}` : s }
  const dates = (x) => { const starts = time(x.starts, 'Starts'), ends = time(x.ends, 'Ends'); if (starts && ends && ends <= starts) throw new Error('It has to end after it starts.'); return { starts, ends } }
  const CLEAN = {
    levels: (v) => {
      if (!Array.isArray(v) || v.length < 5 || v.length > 12) throw new Error('Keep between 5 and 12 levels. The first five open the older unlocks.')
      return v.map((l, i) => {
        const x = { name: named(l.name, `Level ${i + 1}`, 24), blurb: clip(l.blurb, 80), at: i ? int(l.at, 1, 1000000, `${l.name}, points`) : 0, invites: i ? int(l.invites, 1, 100000, `${l.name}, invites`) : 0 }
        if (i > 1 && (x.at <= Number(v[i - 1].at) || x.invites <= Number(v[i - 1].invites))) throw new Error(`${x.name} has to need more than ${v[i - 1].name}.`)
        return x
      })
    },
    rules: (v) => {
      const does = INVITE_DOES.map(([d]) => d).filter((d) => v?.does?.includes(d))
      if (!does.length) throw new Error('Pick at least one thing an invited person has to do.')
      return { does, need: int(v.need, 1, does.length, 'How many of them'), days: int(v.days, 1, 90, 'Days'), check: v.check !== false, burst: int(v.burst, 2, 100, 'Sign-ups from one place') }
    },
    achievements: (v) => {
      if (!Array.isArray(v) || v.length > 60) throw new Error('Keep it to 60 achievements.')
      const ids = new Set()
      return v.map((a) => {
        const name = named(a.name, 'Achievement')
        const m = MEASURES.find(([id]) => id === a.measure)
        if (!m) throw new Error(`${name}: pick what it counts.`)
        if (!GROUPS.some(([g]) => g === a.group)) throw new Error(`${name}: pick a group.`)
        const id = idFrom(a, ids)
        if (ids.has(id)) throw new Error('Two achievements have the same name.')
        ids.add(id)
        return { id, name, group: a.group, how: clip(a.how, 120) || m[1], measure: m[0], target: int(a.target, 1, m[2], `${name}, how many`), points: int(a.points, 0, 500, `${name}, points`), style: STYLES.includes(a.style) ? a.style : 'violet', on: a.on !== false, ...dates(a) }
      })
    },
    rewards: (v, s) => {
      if (!Array.isArray(v) || v.length > 60) throw new Error('Keep it to 60 rewards.')
      const ids = new Set()
      return v.map((r) => {
        const name = named(r.name, 'Reward')
        const t = TYPE[r.type]
        if (!t) throw new Error(`${name}: pick what it is.`)
        const choices = { frame: FRAMES.map(([f]) => f), tool: TOOLS.map((e) => e.id), room: ROOMS.map((e) => e.id) }[t.id]
        if (choices && !choices.includes(r.of)) throw new Error(`${name}: pick which one.`)
        if (!WAYS.some(([w]) => w === r.way)) throw new Error(`${name}: pick how people get it.`)
        if (r.way === 'achievement' && !s.achievements.some((a) => a.id === r.achievement)) throw new Error(`${name}: pick an achievement.`)
        const d = dates(r)
        if (r.way === 'campaign' && r.on && !d.ends) throw new Error(`${name}: a campaign needs an end date.`)
        const id = idFrom(r, ids)
        if (ids.has(id)) throw new Error('Two rewards have the same name.')
        ids.add(id)
        return { id, name, type: t.id, of: choices ? r.of : '', on: !!r.on, way: r.way, campaign: clip(r.campaign, 40),
          amount: t.id === 'promo' ? (PROMO_DAYS.includes(Number(r.amount)) ? Number(r.amount) : 3) : t.id === 'room' ? int(r.amount || 1, 1, 10, `${name}, how many`) : 1,
          uses: t.credit ? int(r.uses || 1, 1, 20, `${name}, times it can be used`) : 0, days: int(r.days || 0, 0, 3650, `${name}, days`),
          most: int(r.most || 0, 0, 1000000, `${name}, the most to give`), worth: int(r.worth || 0, 0, 10000000, `${name}, what it’s worth`),
          ...(r.way === 'level' ? { level: int(r.level, 1, s.levels.length - 1, `${name}, level`) } : {}), ...(r.way === 'achievement' ? { achievement: r.achievement } : {}), ...d }
      })
    },
  }
  app.put('/api/admin/journey/:part', requireAuth, requireAdmin, founderOnly, async (req, res) => {
    const clean = Object.hasOwn(CLEAN, req.params.part) && CLEAN[req.params.part]
    if (!clean) return err(res, 404, 'Not found.')
    const s = await journeySettings(q, true)
    let value
    try { value = clean(req.body?.value, s) } catch (e) { return err(res, 400, e.message) }
    // A reward tied to something that's going would never be given again.
    const left = req.params.part === 'levels' ? s.rewards.find((r) => r.way === 'level' && r.level >= value.length) : req.params.part === 'achievements' ? s.rewards.find((r) => r.way === 'achievement' && !value.some((a) => a.id === r.achievement)) : null
    if (left) return err(res, 409, `“${left.name}” is a reward for that. Change the reward first.`)
    await saveJourney(q, req.params.part, value)
    await audit(q, req, `journey.${req.params.part}`, `${Array.isArray(value) ? `${value.length} saved` : JSON.stringify(value)}`)
    res.json(await adminOut(req))
  })

  // An invite that looked wrong: let it count, or turn it down with a reason.
  app.post('/api/admin/journey/invites/:id', requireAuth, requireAdmin, async (req, res) => {
    const u = await getUserById(String(req.params.id).slice(0, 80))
    if (!u?.referred_by) return err(res, 404, 'Nobody invited that person.')
    const ok = req.body?.ok === true
    const reason = clip(req.body?.reason, 300)
    if (!ok && reason.length < 5) return err(res, 400, 'Say why, in a few words. The person who invited them will see it.')
    await q.run(`INSERT INTO invite_checks (user_id, inviter_id, flags, at, decision, reason, by_id, decided_at) VALUES (?, ?, '[]', ?, ?, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET decision = excluded.decision, reason = excluded.reason, by_id = excluded.by_id, decided_at = excluded.decided_at`, u.id, u.referred_by, now(), ok ? 'ok' : 'no', reason, req.userId, now())
    await audit(q, req, ok ? 'journey.invite_counts' : 'journey.invite_refused', `${u.handle}${reason ? `: ${reason}` : ''}`)
    await settle(u.referred_by)
    res.json(await adminOut(req))
  })

  const personOut = async (u) => {
    const s = await settle(u.id)
    return {
      person: person(u), level: s.j.level.name, points: s.j.points, hold: (await getUserById(u.id)).journey_hold || '',
      invites: await (async () => { const f = await friendsOf(u.id); const who = Object.fromEntries((f.length ? await q.all('SELECT * FROM users WHERE id = ANY(?)', f.map((x) => x.id)) : []).map((x) => [x.id, person(x)])); return f.slice(0, 200).map((x) => ({ ...who[x.id], state: x.state, flags: x.flags, reason: x.reason, at: x.at })) })(),
      achievements: (await q.all('SELECT * FROM journey_earned WHERE user_id = ? ORDER BY at DESC', u.id)).map((e) => ({ id: e.achievement_id, name: s.achievements.find((a) => a.id === e.achievement_id)?.name || e.achievement_id, points: e.points, at: e.at, revoked: !!e.revoked_at, reason: e.reason || '' })),
      grants: (await q.all('SELECT * FROM journey_grants WHERE user_id = ? ORDER BY at DESC', u.id)).map((g) => ({ ...grantOut(g), reason: g.reason || '' })),
    }
  }
  const find = async (v) => { const s = String(v || '').trim().slice(0, 80); return s ? q.get('SELECT * FROM users WHERE (id = ? OR LOWER(handle) = LOWER(?)) AND deleted_at IS NULL AND COALESCE(is_seed, 0) = 0', s, `@${s.replace(/^@/, '')}`) : null }
  app.get('/api/admin/journey/person', requireAuth, requireAdmin, async (req, res) => {
    const u = await find(req.query.who)
    if (!u) return err(res, 404, 'Nobody has that username.')
    res.json(await personOut(u))
  })
  // { do: 'give' | 'take' | 'take-achievement' | 'hold' | 'release', id, reason }
  app.post('/api/admin/journey/person/:id', requireAuth, requireAdmin, founderOnly, async (req, res) => {
    const u = await find(req.params.id)
    if (!u) return err(res, 404, 'Nobody has that username.')
    const reason = clip(req.body?.reason, 300)
    const id = String(req.body?.id || '').slice(0, 60)
    const what = req.body?.do
    if (what !== 'release' && reason.length < 5) return err(res, 400, 'Say why, in a few words. It’s kept with the record, and they can see it.')
    if (what === 'give') {
      const r = (await journeySettings(q, true)).rewards.find((x) => x.id === id)
      if (!r) return err(res, 404, 'Pick a reward.')
      if (await q.get("SELECT 1 AS x FROM journey_grants WHERE user_id = ? AND reward_id = ? AND source LIKE 'team%' AND status = 'ready'", u.id, id)) return err(res, 409, 'They already have one of these waiting.')
      const { n } = await q.get("SELECT COUNT(*)::int AS n FROM journey_grants WHERE user_id = ? AND reward_id = ? AND source LIKE 'team%'", u.id, id)
      await grant(q, u.id, r, n ? `team-${n + 1}` : 'team', req.userId, reason)
      await notice(u.id, { title: 'The VOIDAJ team gave you a reward', body: `${r.name}. ${reason}`, link: '/journey?tab=rewards', email: false })
    } else if (what === 'take') {
      const g = await transaction(async (t) => {
        const x = await t.get("UPDATE journey_grants SET status = 'revoked', closed_at = ?, reason = ?, by_id = ? WHERE id = ? AND user_id = ? AND status <> 'revoked' RETURNING *", now(), reason, req.userId, id, u.id)
        // Whatever they made with the extra room stays; only the room goes.
        if (x?.type === 'room') await t.run('DELETE FROM extra_slots WHERE id = ? AND user_id = ?', x.id, u.id)
        if (x) await refreshPerks(u.id, t)
        return x
      })
      if (!g) return err(res, 404, 'That was already taken back.')
      await notice(u.id, { title: 'A reward was taken back', body: `${g.name}. Reason: ${reason}`, link: '/journey?tab=rewards', email: false })
    } else if (what === 'take-achievement') {
      const { changes } = await q.run('UPDATE journey_earned SET revoked_at = ?, reason = ?, by_id = ? WHERE user_id = ? AND achievement_id = ? AND revoked_at IS NULL', now(), reason, req.userId, u.id, id)
      if (!changes) return err(res, 404, 'They don’t have that one.')
      let on = null
      try { on = JSON.parse(u.photo_badge || 'null') } catch { /* nothing chosen */ }
      if (on?.id === `j-${id}`) await q.run("UPDATE users SET photo_badge = '' WHERE id = ?", u.id)
      await notice(u.id, { title: 'An achievement was taken back', body: `Reason: ${reason}`, link: '/journey?tab=earn', email: false })
    } else if (what === 'hold' || what === 'release') await q.run('UPDATE users SET journey_hold = ? WHERE id = ?', what === 'hold' ? reason : '', u.id)
    else return err(res, 400, 'Pick what to do.')
    await audit(q, req, `journey.${what}`, `${u.handle}${id ? ` ${id}` : ''}${reason ? `: ${reason}` : ''}`)
    res.json(await personOut(await getUserById(u.id)))
  })
}
