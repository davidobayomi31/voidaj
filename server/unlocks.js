// Referral unlocks (David, Dec 23). Extras that open up as you bring
// active friends to VOIDAJ, or as you climb the citizen ladder, whichever
// comes first. Posting, chat, jobs, events and joining communities stay
// open to everyone; only these extras are locked.
//
// A friend counts once they've confirmed their email and posted or joined
// a community within their first week (db.js friendCounts), so throwaway
// sign-ups don't count.
//
//   Tier 1  Resident          5 friends   4 more photo filters, a custom profile title
//   Tier 2  Neighbour        15 friends   disappearing messages, status extras
//   Tier 3  Local Voice      30 friends   start a community, a free promotion each month
//   Tier 4  Community Pillar 50 friends   host Live rooms first, a gold profile ring
//
// Each tier also opens at the citizen level of the same name (db.js LEVELS).
// Admins have every unlock, so the team can try each one.
// REFERRAL_LOCKS=off opens everything (the test suite does, because most
// tests start communities with brand-new accounts; test/unlocks.test.js
// switches the locks back on for itself).
import q, { friendCounts, journey, LEVELS, getUserById } from './db.js'
import { textAllowed } from './content-filter.js'

export const UNLOCK_TIERS = [
  {
    tier: 1, level: 1, friends: 5,
    unlocks: [
      { id: 'photo-filters', name: '4 more photo filters', blurb: 'Vintage, Cool, Drama and Fade for your photos.' },
      { id: 'custom-title', name: 'A custom profile title', blurb: 'A few words of your own under your name.' },
    ],
  },
  {
    tier: 2, level: 2, friends: 15,
    unlocks: [
      { id: 'disappearing-messages', name: 'Disappearing messages', blurb: 'Messages you send vanish a day after you send them.' },
      { id: 'status-extras', name: 'Status extras', blurb: 'Statuses that stay up for 48 hours, and more backgrounds.' },
    ],
  },
  {
    tier: 3, level: 3, friends: 30,
    unlocks: [
      { id: 'start-community', name: 'Start a community', blurb: 'Build your own community and run it.' },
      { id: 'free-promotion', name: 'A free promotion every month', blurb: 'Promote a business listing once a month, free. Promotions are free for everyone during the beta.' },
    ],
  },
  {
    tier: 4, level: 4, friends: 50,
    unlocks: [
      { id: 'live-first', name: 'Host Live rooms first', blurb: 'Go live in your communities before everyone else.' },
      { id: 'gold-ring', name: 'A gold profile ring', blurb: 'A gold ring round your photo, wherever you appear.' },
    ],
  },
].map((t) => ({ ...t, name: LEVELS[t.level].name }))

const TIER_OF = Object.fromEntries(UNLOCK_TIERS.flatMap((t) => t.unlocks.map((u) => [u.id, t])))
export const UNLOCK_IDS = Object.keys(TIER_OF)
export const tierOfUnlock = (id) => TIER_OF[id] || null

export const locksOn = () => process.env.REFERRAL_LOCKS !== 'off'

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
  const { joined, active } = await friendCounts(row.id)
  const tier = tierFor({ friends: active, citizenLevel })
  await remember(row, tier)
  const all = !!row.is_admin || !locksOn()
  const nextTier = UNLOCK_TIERS.find((t) => t.tier === tier + 1) || null
  return {
    friends: active,
    joined,
    // Signed up from your link but not active yet (no confirmed email, or
    // no post or community joined in their first week, so far).
    waiting: Math.max(0, joined - active),
    activeDays: 7,
    citizenLevel,
    citizenLevelName: LEVELS[citizenLevel].name,
    tier,
    everything: all,
    next: nextTier && {
      tier: nextTier.tier, name: nextTier.name, friends: nextTier.friends,
      friendsToGo: Math.max(0, nextTier.friends - active),
      progress: Math.min(100, Math.round((active / nextTier.friends) * 100)),
    },
    tiers: UNLOCK_TIERS.map((t) => ({
      ...t,
      unlocked: tier >= t.tier,
      byFriends: active >= t.friends,
      byLevel: citizenLevel >= t.level,
    })),
    unlocked: all ? UNLOCK_IDS : UNLOCK_TIERS.filter((t) => tier >= t.tier).flatMap((t) => t.unlocks.map((u) => u.id)),
    customTitle: row.custom_title || '',
  }
}

// Whether someone has an unlock. The cheap check (stored level, a count of
// friends) comes first; only if that says no is the citizen level worked
// out afresh, in case they've climbed since it was last stored.
export async function hasUnlock(row, id) {
  const t = tierOfUnlock(id)
  if (!t) return false
  if (!row || row.is_admin || !locksOn()) return !!row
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
    error: `${u.name} unlocks at ${t.name}. Bring ${t.friends} active friends to VOIDAJ, or reach ${t.name} as a citizen.`,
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

export function unlockRoutes(app, { requireAuth, err, publicUser }) {
  // The tiers, for anyone (the screen shows them before you sign up too).
  app.get('/api/unlocks', (_req, res) => {
    res.json({ tiers: UNLOCK_TIERS, activeDays: 7 })
  })

  // Where you stand.
  app.get('/api/me/unlocks', requireAuth, async (req, res) => {
    res.json(await unlocksFor(req.userRow))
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
