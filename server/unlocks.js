// Referral unlocks (David, Dec 23). Extras that open up as you bring
// active friends to VOIDAJ, or as you climb the citizen ladder, whichever
// comes first. Posting, chat, jobs, events and joining communities stay
// open to everyone; only these extras are locked.
//
// A friend counts once they've confirmed their email and posted or joined
// a community within their first week (db.js friendCounts), so throwaway
// sign-ups don't count.
//
//   Tier 1  Resident      4 more photo filters, a custom profile title
//   Tier 2  Neighbour     disappearing messages, status extras
//   Tier 3  Local Voice   start a community, a free promotion each month
//   Tier 4  Connector     host Live rooms first, a gold profile ring
//
// The tiers are levels 1 to 4 of VOIDAJ Journey (server/journey-rules.js),
// where founders set each one's name and how many friends or points it takes.
// Admins have every unlock, so the team can try each one.
//
// Every lock starts switched off, so everything is open to everyone until
// an admin switches a lock on (David, Dec 23: VOIDAJ is new, and locks could
// just turn people away). Admins switch each one in Dashboard Settings ->
// Referral unlocks (table unlock_settings). The gold ring and the free
// promotion block nobody, so they have no switch: the ring always goes to
// Connectors. REFERRAL_LOCKS=off keeps every lock off whatever the
// switches say (the test suite sets it, because most tests start
// communities with brand-new accounts; test/unlocks.test.js turns it back on).
import q, { friendCounts, journey, LEVELS, getUserById } from './db.js'
import { journeySettings } from './journey-rules.js'
import { textAllowed } from './content-filter.js'

export const UNLOCK_TIERS = [
  {
    tier: 1, level: 1,
    unlocks: [
      { id: 'photo-filters', name: '4 more photo filters', blurb: 'Vintage, Cool, Drama and Fade for your photos.' },
      { id: 'custom-title', name: 'A custom profile title', blurb: 'A few words of your own under your name.' },
    ],
  },
  {
    tier: 2, level: 2,
    unlocks: [
      { id: 'disappearing-messages', name: 'Disappearing messages', blurb: 'Set a chat’s messages to vanish after 24 hours, 7 days or 90 days.' },
      { id: 'status-extras', name: 'Status extras', blurb: 'Statuses that stay up for 48 hours, and more backgrounds.' },
    ],
  },
  {
    tier: 3, level: 3,
    unlocks: [
      { id: 'start-community', name: 'Start a community', blurb: 'Build your own community and run it.' },
      { id: 'free-promotion', name: 'A free promotion every month', blurb: 'Promote a business listing once a month, free. Promotions are free for everyone during the beta.', reward: true },
    ],
  },
  {
    tier: 4, level: 4,
    unlocks: [
      { id: 'live-first', name: 'Host Live rooms first', blurb: 'Go live in your communities before everyone else.' },
      { id: 'gold-ring', name: 'A gold profile ring', blurb: 'A gold ring round your photo, wherever you appear.', reward: true },
    ],
  },
]
// Read each time, because founders can change them.
for (const t of UNLOCK_TIERS) for (const [key, of] of [['name', 'name'], ['friends', 'invites']]) Object.defineProperty(t, key, { enumerable: true, get: () => LEVELS[t.level][of] })

const TIER_OF = Object.fromEntries(UNLOCK_TIERS.flatMap((t) => t.unlocks.map((u) => [u.id, t])))
export const UNLOCK_IDS = Object.keys(TIER_OF)
export const tierOfUnlock = (id) => TIER_OF[id] || null

export const locksOn = () => process.env.REFERRAL_LOCKS !== 'off'
// The unlocks an admin can switch on as a lock (the rewards block nobody).
export const LOCKABLE_IDS = UNLOCK_IDS.filter((id) => !TIER_OF[id].unlocks.find((u) => u.id === id).reward)

// The unlocks that are locked right now. Rewards always follow the tier.
export async function lockedNow() {
  if (!locksOn()) return new Set()
  const rows = await q.all('SELECT id FROM unlock_settings WHERE locked = 1')
  return new Set(rows.map((r) => r.id).filter((id) => LOCKABLE_IDS.includes(id)))
}
const isReward = (id) => !LOCKABLE_IDS.includes(id)

// The highest tier reached by friends or by citizen level.
export function tierFor({ friends = 0, citizenLevel = 0 } = {}) {
  const byFriends = UNLOCK_TIERS.filter((t) => friends >= t.friends).length
  const byLevel = UNLOCK_TIERS.filter((t) => citizenLevel >= t.level).length
  return Math.max(byFriends, byLevel)
}

// Keeps users.unlock_tier fresh (it drives the gold ring in publicUser).
async function remember(row, tier) {
  if ((row.unlock_tier ?? 0) !== tier) {
    await q.run('UPDATE users SET unlock_tier = ? WHERE id = ?', tier, row.id)
    row.unlock_tier = tier
  }
}

// Everything the Invite & Unlock screen shows. Refreshes the citizen level
// first, so a level reached by taking part counts straight away.
export async function unlocksFor(row) {
  const j = await journey(row)
  const citizenLevel = Math.min(j.level.level, LEVELS.length - 1)
  const { joined, active, checking } = await friendCounts(row.id)
  const tier = tierFor({ friends: active, citizenLevel })
  await remember(row, tier)
  const locked = await lockedNow()
  const all = !!row.is_admin
  const nextTier = UNLOCK_TIERS.find((t) => t.tier === tier + 1) || null
  return {
    friends: active,
    joined,
    // Signed up from your link but not active yet (no confirmed email, or
    // no post or community joined in their first week, so far).
    waiting: Math.max(0, joined - active - checking),
    checking,
    activeDays: (await journeySettings(q)).rules.days,
    citizenLevel,
    citizenLevelName: LEVELS[citizenLevel].name,
    tier,
    everything: all,
    next: nextTier && {
      tier: nextTier.tier, name: nextTier.name, friends: nextTier.friends,
      friendsToGo: Math.max(0, nextTier.friends - active),
      progress: Math.min(100, Math.round((active / nextTier.friends) * 100)),
    },
    // Whether any lock is switched on. With none, everything is open to
    // everyone and the screen says so instead of showing locks.
    anyLocked: locked.size > 0,
    tiers: UNLOCK_TIERS.map((t) => ({
      ...t,
      unlocks: t.unlocks.map((u) => ({ ...u, open: !u.reward && !locked.has(u.id) })),
      unlocked: tier >= t.tier,
      byFriends: active >= t.friends,
      byLevel: citizenLevel >= t.level,
    })),
    unlocked: all ? UNLOCK_IDS : UNLOCK_IDS.filter((id) => tier >= TIER_OF[id].tier || (!isReward(id) && !locked.has(id))),
    customTitle: row.custom_title || '',
  }
}

// Whether someone has an unlock. The cheap check (stored level, a count of
// friends) comes first; only if that says no is the citizen level worked
// out afresh, in case they've climbed since it was last stored.
export async function hasUnlock(row, id) {
  const t = tierOfUnlock(id)
  if (!t) return false
  if (!row) return false
  if (row.is_admin) return true
  if (!isReward(id) && !(await lockedNow()).has(id)) return true // switched off: open to everyone
  const { active } = await friendCounts(row.id)
  let tier = tierFor({ friends: active, citizenLevel: row.citizen_level ?? 0 })
  if (tier < t.tier) {
    const j = await journey(row)
    tier = tierFor({ friends: active, citizenLevel: j.level.level })
  }
  await remember(row, tier)
  return tier >= t.tier
}

// What a locked request answers: the error, plus enough for the app to
// show what unlocks it.
export function lockedMessage(id) {
  const t = tierOfUnlock(id)
  const u = t.unlocks.find((x) => x.id === id)
  return {
    error: `${u.name} unlocks at ${t.name}. Bring ${t.friends} active friends to VOIDAJ, or reach ${t.name} by taking part.`,
    locked: { id, name: u.name, tier: t.tier, tierName: t.name, friends: t.friends },
  }
}

export function requireUnlock(id) {
  return async (req, res, next) => {
    try {
      if (await hasUnlock(req.userRow, id)) return next()
      res.status(403).json(lockedMessage(id))
    } catch (e) { next(e) }
  }
}

export function unlockRoutes(app, { requireAuth, requireAdmin, err, publicUser, audit }) {
  // The tiers, for anyone (the screen shows them before you sign up too).
  app.get('/api/unlocks', async (_req, res) => {
    const { rules } = await journeySettings(q)
    const locked = await lockedNow()
    res.json({
      tiers: UNLOCK_TIERS.map((t) => ({ ...t, unlocks: t.unlocks.map((u) => ({ ...u, open: !u.reward && !locked.has(u.id) })) })),
      anyLocked: locked.size > 0,
      activeDays: rules.days,
    })
  })

  // Where you stand.
  app.get('/api/me/unlocks', requireAuth, async (req, res) => {
    res.json(await unlocksFor(req.userRow))
  })

  // Admin switches (Dashboard Settings -> Referral unlocks): which unlocks
  // are locked. Off means open to everyone; every lock starts off.
  const switches = async () => {
    const locked = await lockedNow()
    const rows = await q.all('SELECT id, locked FROM unlock_settings')
    const saved = new Map(rows.map((r) => [r.id, !!r.locked]))
    return {
      // REFERRAL_LOCKS=off in the server's settings overrides the switches.
      overridden: !locksOn(),
      switches: LOCKABLE_IDS.map((id) => {
        const t = TIER_OF[id]
        const u = t.unlocks.find((x) => x.id === id)
        return { id, name: u.name, tier: t.tier, tierName: t.name, friends: t.friends, locked: locksOn() ? locked.has(id) : !!saved.get(id) }
      }),
    }
  }
  app.get('/api/admin/unlocks', requireAuth, requireAdmin, async (_req, res) => res.json(await switches()))
  // { locks: { 'start-community': true, ... } }, any of them at once.
  app.put('/api/admin/unlocks', requireAuth, requireAdmin, async (req, res) => {
    const locks = req.body?.locks && typeof req.body.locks === 'object' ? req.body.locks : {}
    const changes = Object.entries(locks).filter(([id]) => LOCKABLE_IDS.includes(id))
    if (!changes.length) return err(res, 400, 'Pick at least one unlock to switch.')
    for (const [id, on] of changes) {
      await q.run(`INSERT INTO unlock_settings (id, locked, updated_by, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET locked = excluded.locked, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      id, on ? 1 : 0, req.userId, Date.now())
    }
    await audit?.(q, req, 'unlocks.switched', changes.map(([id, on]) => `${id} ${on ? 'locked' : 'open'}`).join(', '))
    res.json(await switches())
  })

  // Resident: a custom profile title, shown under your name. Empty clears it.
  app.put('/api/me/custom-title', requireAuth, requireUnlock('custom-title'), async (req, res) => {
    const title = String(req.body?.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 32)
    if (title && title.length < 2) return err(res, 400, 'Make it at least 2 letters.')
    if (!textAllowed(res, title)) return
    await q.run('UPDATE users SET custom_title = ? WHERE id = ?', title, req.userId)
    res.json({ customTitle: title, user: publicUser(await getUserById(req.userId)) })
  })
}
