// ── The Founder Dashboard (Nuel's spec, Dec 3) ───────────────────────
// Phase 1 of "VOIDAJ Founder Dashboard": every number on the admin page's
// thirteen sections comes from one request, for a chosen period, compared
// with the period before it. Money is kept apart: only founders see or
// change the financial records, and every change to them (and every
// export) goes in the audit log.
//
// What it does not do yet, and says so on the page rather than showing a
// made-up number: account suspension, ad impressions and clicks before
// tracking started, page-speed timing, and the marketing / review /
// revenue team roles. Two-factor sign-in is not built.
//
// Counting rules from the spec:
// - Real accounts only: sample accounts and deleted accounts are left out.
// - "Active" means doing something (posting, a take, a spark, a message,
//   joining, going to an event, posting or asking about a job, a status),
//   not just having an account or opening the app.
// - Private message text is never read: only how many conversations began.
// - Payments between members for Quick Jobs are not VOIDAJ's revenue.
import crypto from 'crypto'

const DAY = 24 * 3600 * 1000
const num = (v) => Number(v) || 0
const uid = (p) => `${p}-${crypto.randomBytes(6).toString('hex')}`
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null)

// ── Who is a founder ──
// FOUNDER_EMAILS (comma-separated) names the founders; a founder can also
// give founder access to another admin under Dashboard Settings.
const FOUNDER_EMAILS = () => (process.env.FOUNDER_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
export const isFounder = (row) => !!row && !!row.is_admin && (!!row.is_founder || FOUNDER_EMAILS().includes(String(row.email || '').toLowerCase()))
// The developer can see the money too (David, Dec 18): the cards, the
// Revenue & Finance tab and its CSV. Adding, changing or deleting records
// stays with founders. DEV_EMAILS names them, or a founder ticks it under
// Dashboard Settings.
const DEV_EMAILS = () => (process.env.DEV_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
export const isDev = (row) => !!row && !!row.is_admin && (!!Number(row.is_dev) || DEV_EMAILS().includes(String(row.email || '').toLowerCase()))
export const seesMoney = (row) => isFounder(row) || isDev(row)

// ── Money ──
// Amounts are whole kobo (or cents) so sums never drift.
export const REVENUE_CATEGORIES = { advertising: 'Advertisements', promotions: 'Promotions', subscriptions: 'Subscriptions', other_revenue: 'Other platform revenue' }
export const EXPENSE_CATEGORIES = {
  hosting: 'Hosting and servers', database: 'Database and storage', software: 'Domain and software', developers: 'Developers and maintenance',
  marketing: 'Marketing', payment_fees: 'Payment processing fees', admin_legal: 'Administrative and legal', other_expense: 'Other operating expenses',
}
export const FINANCE_KINDS = {
  revenue: { label: 'Revenue', categories: REVENUE_CATEGORIES },
  expense: { label: 'Expense', categories: EXPENSE_CATEGORIES },
  refund: { label: 'Refund', categories: { refund: 'Refund to a customer' } },
  // Money put into the business. It's cash, but not revenue.
  funding: { label: 'Money put in', categories: { funding: 'Founder or investor funds' } },
}
const CURRENCIES = ['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'KES', 'ZAR', 'CAD']

export function cleanFinanceEntry(b = {}) {
  const kind = FINANCE_KINDS[b.kind] ? b.kind : null
  if (!kind) throw new Error('Pick revenue, expense, refund or money put in.')
  const category = FINANCE_KINDS[kind].categories[b.category] ? b.category : Object.keys(FINANCE_KINDS[kind].categories)[0]
  const amount = Math.round(Number(String(b.amount ?? '').replace(/[, ₦$£€]/g, '')) * 100)
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e14) throw new Error('Enter an amount above zero.')
  const currency = CURRENCIES.includes(String(b.currency || 'NGN').toUpperCase()) ? String(b.currency || 'NGN').toUpperCase() : 'NGN'
  const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : new Date().toISOString().slice(0, 10)
  // Settled: the money has actually come in (revenue) or gone out (expense).
  const settled = b.settled === false ? 0 : 1
  return { kind, category, amount, currency, date, settled, note: String(b.note || '').trim().slice(0, 300) }
}

// Totals for a list of entries, in one currency.
export function financeSummary(entries, currency = 'NGN') {
  const list = entries.filter((e) => e.currency === currency)
  const sum = (f) => list.filter(f).reduce((a, e) => a + num(e.amount), 0)
  const byCat = (kind) => Object.fromEntries(Object.keys(FINANCE_KINDS[kind].categories).map((c) => [c, sum((e) => e.kind === kind && e.category === c)]))
  const gross = sum((e) => e.kind === 'revenue')
  const refunds = sum((e) => e.kind === 'refund')
  const expenses = sum((e) => e.kind === 'expense')
  const received = sum((e) => e.kind === 'revenue' && e.settled)
  const fundsIn = sum((e) => e.kind === 'funding' && e.settled)
  const paid = sum((e) => (e.kind === 'expense' || e.kind === 'refund') && e.settled)
  return {
    currency,
    revenue: byCat('revenue'), expensesByCategory: byCat('expense'),
    grossRevenue: gross, refunds, netRevenue: gross - refunds,
    totalExpenses: expenses,
    // Profit is not cash: these are kept apart on purpose (spec).
    operatingResult: gross - refunds - expenses,
    cashReceived: received, fundsPutIn: fundsIn, cashPaid: paid,
    availableFunds: received + fundsIn - paid,
    outstandingObligations: sum((e) => e.kind === 'expense' && !e.settled),
    owedToUs: sum((e) => e.kind === 'revenue' && !e.settled),
  }
}

// ── The period ──
// ?days=1|7|30|90, or ?from=YYYY-MM-DD&to=YYYY-MM-DD (both days included).
export function periodOf(query = {}, now = Date.now()) {
  const okDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s))
  let start, end, label
  if (okDay(query.from) && okDay(query.to) && query.from <= query.to) {
    start = Date.parse(query.from + 'T00:00:00Z'); end = Date.parse(query.to + 'T00:00:00Z') + DAY
    label = `${query.from} to ${query.to}`
  } else {
    const days = [1, 7, 30, 90].includes(Number(query.days)) ? Number(query.days) : 30
    end = now; start = now - days * DAY
    label = days === 1 ? 'Today' : `Last ${days} days`
  }
  const len = end - start
  return { start, end, prevStart: start - len, prevEnd: start, days: Math.max(1, Math.round(len / DAY)), label }
}

// Counts in this period and the one before, with the change in percent.
const compare = (now, before) => ({ value: now, previous: before, change: before ? Math.round(((now - before) / before) * 1000) / 10 : (now ? null : 0) })
const inWin = (t, a, b) => num(t) >= a && num(t) < b
const tally = (list, key, n = 8) => {
  const m = new Map()
  for (const x of list) { const k = typeof key === 'function' ? key(x) : x[key]; if (k) m.set(k, (m.get(k) || 0) + 1) }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, n).map(([label, count]) => ({ label, count }))
}
// One bar per day (or per week over long periods), oldest first.
function buckets(times, p) {
  const step = p.days > 60 ? 7 * DAY : DAY
  const n = Math.max(1, Math.ceil((p.end - p.start) / step))
  const out = Array.from({ length: n }, (_, i) => ({ date: new Date(p.start + i * step).toISOString().slice(0, 10), count: 0 }))
  for (const t of times) { const i = Math.floor((num(t) - p.start) / step); if (i >= 0 && i < n) out[i].count++ }
  return out
}
const parseList = (s) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }

// ── Everything on the dashboard except money ──
export async function buildFounderStats(q, query = {}, now = Date.now()) {
  const p = periodOf(query, now)
  const country = String(query.country || '').toUpperCase().slice(0, 2)
  const city = String(query.city || '').trim().toLowerCase().slice(0, 60)
  const inPlace = (c, ci) => (!country || String(c || 'NG').toUpperCase() === country) && (!city || String(ci || '').toLowerCase() === city)
  const safe = (sql, ...a) => q.all(sql, ...a).catch(() => [])

  const allUsers = await safe(`SELECT id, created_at, last_seen_at, onboarded, deleted_at, is_seed, country, city, profile_type, skills, job_skills, id_verified, suspended_at, paused_at FROM users`)
  const nonSample = allUsers.filter((u) => !num(u.is_seed))
  const users = nonSample.filter((u) => !u.deleted_at && inPlace(u.country, u.city))
  const ids = new Set(users.map((u) => u.id))
  const mine = (rows, key) => rows.filter((r) => ids.has(r[key]))

  const [posts, comments, sparks, dms, chatMsgs, members, rsvps, jobs, interests, statuses, follows,
    communities, events, businesses, listings, promotions, ads, reports, idChecks, disputes, flags, agreements, jobReviews, bizReviews, tracked] = await Promise.all([
    safe('SELECT id, author_id, community_id, created_at, loom_of, hidden, base_score FROM posts'),
    safe('SELECT post_id, author_id, created_at FROM comments'),
    safe('SELECT post_id, user_id, kind, created_at FROM post_sparks'),
    safe('SELECT from_id, to_id, created_at FROM dm_messages'),
    safe('SELECT sender_id, created_at FROM chat_messages'),
    safe('SELECT user_id, community_id, created_at FROM memberships'),
    safe("SELECT event_id, user_id, created_at, COALESCE(status, 'going') AS status FROM event_rsvps"),
    safe("SELECT id, poster_id, category, city, country, status, created_at, COALESCE(kind, 'job') AS kind, COALESCE(opportunity, 'paid') AS opportunity, COALESCE(remote, 0) AS remote FROM jobs"),
    safe('SELECT job_id, user_id, created_at FROM job_interests'),
    safe('SELECT user_id, created_at FROM statuses'),
    safe('SELECT follower_id, created_at FROM follows'),
    safe('SELECT id, name, category, country, created_at FROM communities'),
    safe('SELECT id, creator_id, category, city, country, date, created_at, format FROM events'),
    safe('SELECT id, owner_id, category, city, views, enquiries, created_at FROM businesses'),
    safe('SELECT id, business_id, kind, views, created_at FROM business_listings'),
    safe('SELECT id, business_id, goal, days, budget, starts_at, ends_at FROM business_promotions'),
    safe("SELECT id, owner_id, status, active, reach, created_at FROM ads WHERE COALESCE(status, 'live') <> 'sample'"),
    safe('SELECT id, target_type, reason, status, created_at, resolved_at FROM reports'),
    safe('SELECT status, created_at FROM id_checks'),
    safe('SELECT status, created_at FROM job_disputes'),
    safe('SELECT kind, created_at, cleared_at FROM risk_flags'),
    safe('SELECT job_id, accepted_at FROM job_agreements'),
    safe('SELECT created_at FROM job_reviews'),
    safe('SELECT created_at FROM business_reviews'),
    safe('SELECT name, user_id, category, city, country, at FROM analytics_events WHERE at >= ?', p.prevStart),
  ])
  const realPosts = mine(posts, 'author_id').filter((x) => !num(x.hidden))

  // ── Who did something, and when ──
  const acts = [
    ...realPosts.map((r) => [r.author_id, r.created_at]), ...mine(comments, 'author_id').map((r) => [r.author_id, r.created_at]),
    ...mine(sparks, 'user_id').map((r) => [r.user_id, r.created_at]), ...mine(dms, 'from_id').map((r) => [r.from_id, r.created_at]),
    ...mine(chatMsgs, 'sender_id').map((r) => [r.sender_id, r.created_at]), ...mine(members, 'user_id').map((r) => [r.user_id, r.created_at]),
    ...mine(rsvps, 'user_id').map((r) => [r.user_id, r.created_at]), ...mine(jobs, 'poster_id').map((r) => [r.poster_id, r.created_at]),
    ...mine(interests, 'user_id').map((r) => [r.user_id, r.created_at]), ...mine(statuses, 'user_id').map((r) => [r.user_id, r.created_at]),
    ...mine(follows, 'follower_id').map((r) => [r.follower_id, r.created_at]),
  ]
  const activeIn = (a, b) => new Set(acts.filter(([, t]) => inWin(t, a, b)).map(([u]) => u))
  const end = p.end
  const dau = activeIn(end - DAY, end).size, wau = activeIn(end - 7 * DAY, end).size, mau = activeIn(end - 30 * DAY, end).size
  const activeNow = activeIn(p.start, p.end), activeBefore = activeIn(p.prevStart, p.prevEnd)
  const joinedNow = users.filter((u) => inWin(u.created_at, p.start, p.end))
  const joinedBefore = users.filter((u) => inWin(u.created_at, p.prevStart, p.prevEnd))
  // Returning: joined before this period and active in it.
  const returning = users.filter((u) => num(u.created_at) < p.start && activeNow.has(u.id)).length
  const inactive = users.filter((u) => !activeIn(end - 30 * DAY, end).has(u.id) && num(u.created_at) < end - 30 * DAY).length
  // Retention: of those who joined in the period before, how many were active in this one.
  const retained = joinedBefore.filter((u) => activeNow.has(u.id)).length
  const deletedNow = nonSample.filter((u) => u.deleted_at && inWin(u.deleted_at, p.start, p.end)).length

  const count = (rows, key = 'created_at', a = p.start, b = p.end) => rows.filter((r) => inWin(r[key], a, b)).length
  const cmp = (rows, key = 'created_at') => compare(count(rows, key), count(rows, key, p.prevStart, p.prevEnd))

  // ── Content ──
  const looms = realPosts.filter((x) => x.loom_of)
  const contributors = new Set([...realPosts.filter((r) => inWin(r.created_at, p.start, p.end)).map((r) => r.author_id), ...mine(comments, 'author_id').filter((r) => inWin(r.created_at, p.start, p.end)).map((r) => r.author_id)])
  // Conversations started: a pair of people's first direct message.
  const firstDm = new Map()
  for (const m of mine(dms, 'from_id')) { const k = [m.from_id, m.to_id].sort().join('|'); if (!firstDm.has(k) || num(m.created_at) < firstDm.get(k)) firstDm.set(k, num(m.created_at)) }
  const conversations = [...firstDm.values()]
  const commentsOn = new Map(), sparksOn = new Map()
  for (const c of comments) commentsOn.set(c.post_id, (commentsOn.get(c.post_id) || 0) + 1)
  for (const s of sparks) sparksOn.set(s.post_id, (sparksOn.get(s.post_id) || 0) + 1)
  const commName = new Map(communities.map((c) => [c.id, c.name]))
  const engaged = realPosts.filter((x) => inWin(x.created_at, p.start, p.end))
    .map((x) => ({ id: x.id, takes: commentsOn.get(x.id) || 0, sparks: sparksOn.get(x.id) || 0, community: commName.get(x.community_id) || null }))
    .map((x) => ({ ...x, score: x.takes * 2 + x.sparks })).sort((a, b) => b.score - a.score).slice(0, 8)
  const ev = (name) => tracked.filter((t) => t.name === name)

  // ── Communities and events ──
  const realComms = communities.filter((c) => !country || String(c.country || 'NG').toUpperCase() === country)
  const activeComms = new Set([...realPosts.filter((x) => inWin(x.created_at, p.start, p.end)).map((x) => x.community_id), ...members.filter((m) => inWin(m.created_at, p.start, p.end)).map((m) => m.community_id)])
  const commActivity = new Map()
  for (const x of realPosts.filter((x) => inWin(x.created_at, p.start, p.end))) commActivity.set(x.community_id, (commActivity.get(x.community_id) || 0) + 1)
  const realEvents = events.filter((e) => inPlace(e.country, e.city))
  const today = new Date(end).toISOString().slice(0, 10)
  const eventIds = new Set(realEvents.map((e) => e.id))
  const regs = rsvps.filter((r) => eventIds.has(r.event_id))

  // ── Business and skills ──
  const realBiz = businesses.filter((b) => !city || String(b.city || '').toLowerCase() === city)
  const skillsProfiles = users.filter((u) => parseList(u.job_skills).length || parseList(u.skills).length)
  const skillTally = tally(users.flatMap((u) => [...parseList(u.job_skills), ...parseList(u.skills)]).map((s) => ({ s: String(typeof s === 'string' ? s : s?.name || '').trim() })), 's')

  // ── Jobs and services ──
  const realJobs = jobs.filter((j) => inPlace(j.country, j.city))
  const jobIds = new Set(realJobs.map((j) => j.id))
  const confirmed = agreements.filter((a) => jobIds.has(a.job_id) && a.accepted_at)

  // ── Ads and promotions (kept apart) ──
  const liveAds = ads.filter((a) => num(a.active) && (a.status || 'live') === 'live')
  const promoActive = promotions.filter((x) => num(x.starts_at) <= end && num(x.ends_at) > end)

  // ── Safety ──
  const resolved = reports.filter((r) => r.resolved_at)
  const avgHours = resolved.length ? Math.round((resolved.reduce((a, r) => a + (num(r.resolved_at) - num(r.created_at)), 0) / resolved.length / 3600000) * 10) / 10 : null

  return {
    period: { label: p.label, start: p.start, end: p.end, previousStart: p.prevStart, days: p.days, country: country || null, city: city || null },
    overview: {
      totalUsers: users.length,
      dailyActive: dau, monthlyActive: mau,
      newRegistrations: compare(joinedNow.length, joinedBefore.length),
      totalPosts: realPosts.length, postsInPeriod: cmp(realPosts),
      activeCommunities: realComms.filter((c) => activeComms.has(c.id)).length,
      activeEvents: realEvents.filter((e) => e.date >= today).length,
      businessProfiles: realBiz.length, skillsProfiles: skillsProfiles.length,
      activeListings: realJobs.filter((j) => j.status === 'open').length,
      pendingReports: reports.filter((r) => r.status === 'open').length,
    },
    users: {
      total: users.length, newInPeriod: compare(joinedNow.length, joinedBefore.length),
      newToday: users.filter((u) => inWin(u.created_at, end - DAY, end)).length,
      newWeek: users.filter((u) => inWin(u.created_at, end - 7 * DAY, end)).length,
      newMonth: users.filter((u) => inWin(u.created_at, end - 30 * DAY, end)).length,
      dailyActive: dau, weeklyActive: wau, monthlyActive: mau,
      activeInPeriod: compare(activeNow.size, activeBefore.size),
      returning, inactive, deleted: deletedNow, suspended: users.filter((u) => u.suspended_at && !u.paused_at).length,
      completionRate: pct(users.filter((u) => num(u.onboarded)).length, users.length),
      retention: { joinedBefore: joinedBefore.length, stillActive: retained, rate: pct(retained, joinedBefore.length) },
      signups: buckets(joinedNow.map((u) => u.created_at), p),
      active: buckets(acts.filter(([, t]) => inWin(t, p.start, p.end)).map(([, t]) => t), p),
      byCountry: tally(users, (u) => u.country || 'NG'), byCity: tally(users, (u) => u.city),
      verified: users.filter((u) => num(u.id_verified)).length,
    },
    engagement: {
      posts: compare(count(realPosts), count(realPosts, 'created_at', p.prevStart, p.prevEnd)), totalPosts: realPosts.length,
      sparks: cmp(mine(sparks, 'user_id')), takes: cmp(mine(comments, 'author_id')), looms: cmp(looms),
      stashes: compare(count(ev('stash_created'), 'at'), count(ev('stash_created'), 'at', p.prevStart, p.prevEnd)),
      contributors: contributors.size,
      conversations: compare(conversations.filter((t) => inWin(t, p.start, p.end)).length, conversations.filter((t) => inWin(t, p.prevStart, p.prevEnd)).length),
      contentViews: compare(count(ev('content_viewed'), 'at'), count(ev('content_viewed'), 'at', p.prevStart, p.prevEnd)),
      popularCommunities: tally(realPosts.filter((x) => inWin(x.created_at, p.start, p.end)), (x) => commName.get(x.community_id)),
      mostEngaged: engaged,
      byDay: buckets(realPosts.filter((x) => inWin(x.created_at, p.start, p.end)).map((x) => x.created_at), p),
    },
    communities: {
      total: realComms.length, created: cmp(realComms),
      active: realComms.filter((c) => activeComms.has(c.id)).length,
      inactive: realComms.filter((c) => !activeComms.has(c.id)).length,
      newMemberships: cmp(mine(members, 'user_id')),
      mostActive: [...commActivity.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, n]) => ({ label: commName.get(id) || id, count: n })),
      reports: reports.filter((r) => r.target_type === 'community' || r.target_type === 'post').length,
      byCategory: tally(realComms, 'category'),
    },
    events: {
      total: realEvents.length, created: cmp(realEvents),
      upcoming: realEvents.filter((e) => e.date > today).length,
      ongoing: realEvents.filter((e) => e.date === today).length,
      completed: realEvents.filter((e) => e.date < today).length,
      registrations: cmp(regs.filter((r) => r.status === 'going' || r.status === 'waitlist')),
      interested: regs.filter((r) => r.status === 'interested').length,
      byCategory: tally(realEvents, 'category'), byCity: tally(realEvents, 'city'),
      online: realEvents.filter((e) => e.format === 'online').length,
    },
    business: {
      businessProfiles: realBiz.length, newBusinesses: cmp(realBiz),
      skillsProfiles: skillsProfiles.length,
      profileViews: realBiz.reduce((a, b) => a + num(b.views), 0) + listings.reduce((a, l) => a + num(l.views), 0),
      inquiries: realBiz.reduce((a, b) => a + num(b.enquiries), 0),
      viewsInPeriod: compare(count(ev('business_viewed'), 'at'), count(ev('business_viewed'), 'at', p.prevStart, p.prevEnd)),
      listings: listings.length, reviews: bizReviews.length,
      byCategory: tally(realBiz, 'category'), byCity: tally(realBiz, 'city'), popularSkills: skillTally,
    },
    jobs: {
      jobsPosted: cmp(realJobs.filter((j) => j.kind !== 'service')), servicesOffered: cmp(realJobs.filter((j) => j.kind === 'service')),
      open: realJobs.filter((j) => j.status === 'open').length,
      paid: realJobs.filter((j) => j.opportunity === 'paid').length,
      unpaid: realJobs.filter((j) => j.opportunity !== 'paid').length,
      online: realJobs.filter((j) => num(j.remote)).length, local: realJobs.filter((j) => !num(j.remote)).length,
      inquiries: cmp(interests.filter((i) => jobIds.has(i.job_id))),
      confirmed: confirmed.length,
      completed: realJobs.filter((j) => j.status === 'completed').length,
      reviews: jobReviews.length,
      byCategory: tally(realJobs, 'category'),
    },
    ads: {
      ads: { total: ads.length, live: liveAds.length, pending: ads.filter((a) => a.status === 'pending').length,
        ended: ads.filter((a) => !num(a.active) && a.status !== 'pending').length,
        advertisers: new Set(ads.map((a) => a.owner_id)).size,
        requested: cmp(ads),
        impressions: compare(count(ev('ad_impression'), 'at'), count(ev('ad_impression'), 'at', p.prevStart, p.prevEnd)),
        clicks: compare(count(ev('ad_click'), 'at'), count(ev('ad_click'), 'at', p.prevStart, p.prevEnd)),
        byReach: tally(ads, (a) => a.reach || 'local') },
      promotions: { total: promotions.length, active: promoActive.length, completed: promotions.filter((x) => num(x.ends_at) <= end).length,
        started: cmp(promotions, 'starts_at'), budgetBooked: promotions.reduce((a, x) => a + num(x.budget), 0),
        byGoal: tally(promotions, 'goal') },
    },
    geo: {
      usersByCountry: tally(users, (u) => u.country || 'NG', 20), usersByCity: tally(users, (u) => u.city, 20),
      activeByCity: tally(users.filter((u) => activeNow.has(u.id)), (u) => u.city, 12),
      eventsByCity: tally(realEvents, 'city', 12), businessesByCity: tally(realBiz, 'city', 12), jobsByCity: tally(realJobs, 'city', 12),
      mapInteractions: compare(count(ev('map_interaction'), 'at'), count(ev('map_interaction'), 'at', p.prevStart, p.prevEnd)),
    },
    safety: {
      reports: cmp(reports), open: reports.filter((r) => r.status === 'open').length, resolved: resolved.length,
      byReason: tally(reports, (r) => r.reason || 'other'), byTarget: tally(reports, 'target_type'),
      avgResolutionHours: avgHours, suspended: users.filter((u) => u.suspended_at && !u.paused_at).length,
      idChecksPending: idChecks.filter((c) => c.status === 'pending').length, idChecks: cmp(idChecks),
      disputesOpen: disputes.filter((d) => d.status === 'open').length,
      riskFlagsOpen: flags.filter((f) => !f.cleared_at).length, riskByKind: tally(flags.filter((f) => !f.cleared_at), 'kind'),
    },
    tracking: {
      // Since when the event log has been running, and what it has seen.
      since: tracked.length ? Math.min(...tracked.map((t) => num(t.at))) : null,
      inPeriod: tally(tracked.filter((t) => inWin(t.at, p.start, p.end)), 'name', 30),
    },
  }
}

// ── Platform performance ──
export async function buildPlatformStats(q, now = Date.now()) {
  const one = (sql, ...a) => q.get(sql, ...a).catch(() => null)
  const since = now - 7 * DAY
  const [db, images, errors, errorsDay] = await Promise.all([
    one('SELECT pg_database_size(current_database()) AS n'),
    one('SELECT COUNT(*)::int AS n, COALESCE(SUM(LENGTH(data)), 0) AS bytes FROM images'),
    q.all("SELECT category, at FROM analytics_events WHERE name = 'server_error' AND at >= ? ORDER BY at DESC LIMIT 200", since).catch(() => []),
    one("SELECT COUNT(*)::int AS n FROM analytics_events WHERE name = 'server_error' AND at >= ?", now - DAY),
  ])
  return {
    databaseBytes: db ? num(db.n) : null,
    images: images ? { count: num(images.n), bytes: num(images.bytes) } : null,
    serverErrorsWeek: errors.length, serverErrorsDay: num(errorsDay?.n),
    recentErrors: tally(errors, 'category', 8),
    uptimeSeconds: Math.round(process.uptime()),
    alerts: [
      ...(num(errorsDay?.n) >= 20 ? [{ level: 'high', text: `${errorsDay.n} server errors in the last 24 hours.` }] : num(errorsDay?.n) > 0 ? [{ level: 'low', text: `${errorsDay.n} server error${num(errorsDay.n) === 1 ? '' : 's'} in the last 24 hours.` }] : []),
      ...(db && num(db.n) > 400 * 1024 * 1024 ? [{ level: 'high', text: 'The database is over 400 MB. Check the hosting plan’s limit.' }] : []),
    ],
  }
}

// ── Tracking ──
// One row per meaningful action, from the server's own successful
// responses, so nothing depends on the browser. Only the action, who, and
// a category or place: never what anyone wrote.
const TRACK = {
  'POST /api/auth/register': 'user_registered',
  'POST /api/posts': 'post_published',
  'POST /api/posts/:id/spark': 'spark_created',
  'POST /api/posts/:id/comments': 'take_created',
  'POST /api/posts/:id/loom': 'loom_created',
  'POST /api/communities/:id/join': 'community_joined',
  'POST /api/events/:id/rsvp': 'event_registered',
  'POST /api/jobs/:id/interest': 'job_inquiry',
  'POST /api/reports': 'report_submitted',
  'POST /api/ads': 'ad_requested',
  'POST /api/businesses/:id/promote': 'promotion_purchased',
  'GET /api/businesses/:id': 'business_viewed',
  'GET /api/posts/:id': 'content_viewed',
}
// What the page itself may report (things only the browser sees).
export const CLIENT_EVENTS = ['stash_created', 'ad_impression', 'ad_click', 'map_interaction']

export async function track(q, name, { userId = null, category = null, city = null, country = null } = {}) {
  try {
    await q.run('INSERT INTO analytics_events (id, name, user_id, category, city, country, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      uid('ae'), name, userId, category ? String(category).slice(0, 60) : null, city ? String(city).slice(0, 60) : null, country ? String(country).slice(0, 2) : null, Date.now())
  } catch { /* tracking must never break a request */ }
}

export function trackingMiddleware(q) {
  return (req, res, next) => {
    res.on('finish', () => {
      const route = req.route?.path
      if (res.statusCode >= 500) return void track(q, 'server_error', { category: `${req.method} ${route || req.path}`.slice(0, 60) })
      if (!route || res.statusCode >= 400) return
      const name = TRACK[`${req.method} ${route}`]
      if (name) track(q, name, { userId: req.userId || null, city: req.userRow?.city || null, country: req.userRow?.country || null })
    })
    next()
  }
}

export async function audit(q, req, action, detail = '') {
  try {
    await q.run('INSERT INTO admin_audit (id, user_id, action, detail, at) VALUES (?, ?, ?, ?, ?)', uid('au'), req.userId || null, action, String(detail).slice(0, 300), Date.now())
  } catch { /* logged below either way */ }
  console.log(JSON.stringify({ at: 'admin.audit', by: req.userId, action, detail }))
}

// CSV cells, with formulas neutralised (as in the members download).
export const csvCell = (v) => {
  let t = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}
const sendCsv = (res, name, rows) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`)
  res.send('﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'))
}

export function founderRoutes(app, { q, requireAuth, requireAdmin, err, publicUser }) {
  const requireFounder = (req, res, next) => (isFounder(req.userRow) ? next() : err(res, 403, 'Only founders can change the financial records.'))
  const requireMoneyView = (req, res, next) => (seesMoney(req.userRow) ? next() : err(res, 403, 'Only founders and the developer can see the financial records.'))
  const amountOut = (e) => ({ id: e.id, kind: e.kind, category: e.category, amount: num(e.amount) / 100, currency: e.currency, date: e.occurred_on, settled: !!num(e.settled), note: e.note || '', createdAt: num(e.created_at) })

  app.get('/api/admin/founder', requireAuth, requireAdmin, async (req, res) => {
    const stats = await buildFounderStats(q, req.query)
    const founder = isFounder(req.userRow)
    const moneyView = seesMoney(req.userRow)
    let money = null
    if (moneyView) {
      const p = periodOf(req.query)
      const day = (t) => new Date(t).toISOString().slice(0, 10)
      // Dates are whole days, so the period's last day is included.
      const rows = await q.all('SELECT * FROM finance_entries WHERE occurred_on >= ? AND occurred_on <= ?', day(p.prevStart), day(p.end - 1)).catch(() => [])
      const now = financeSummary(rows.filter((r) => r.occurred_on >= day(p.start)).map(amountOut).map((e) => ({ ...e, amount: Math.round(e.amount * 100) })))
      const before = financeSummary(rows.filter((r) => r.occurred_on < day(p.start)).map(amountOut).map((e) => ({ ...e, amount: Math.round(e.amount * 100) })))
      const k = (v) => v / 100
      money = {
        adRevenue: compare(k(now.revenue.advertising), k(before.revenue.advertising)),
        promotionRevenue: compare(k(now.revenue.promotions), k(before.revenue.promotions)),
        totalExpenses: compare(k(now.totalExpenses), k(before.totalExpenses)),
        operatingResult: compare(k(now.operatingResult), k(before.operatingResult)),
      }
    }
    res.json({ ...stats, founder, seesMoney: moneyView, money })
  })

  app.get('/api/admin/platform', requireAuth, requireAdmin, async (_req, res) => res.json(await buildPlatformStats(q)))

  // ── Money: founders only ──
  app.get('/api/admin/finance', requireAuth, requireAdmin, requireMoneyView, async (req, res) => {
    const rows = (await q.all('SELECT * FROM finance_entries ORDER BY occurred_on DESC, created_at DESC LIMIT 1000')).map(amountOut)
    const p = periodOf(req.query)
    const day = (t) => new Date(t).toISOString().slice(0, 10)
    const inPeriod = rows.filter((e) => e.date >= day(p.start) && e.date <= day(p.end - 1))
    const asMinor = (list) => list.map((e) => ({ ...e, amount: Math.round(e.amount * 100) }))
    const toMajor = (s) => Object.fromEntries(Object.entries(s).map(([key, v]) => [key, typeof v === 'number' ? v / 100 : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, b / 100])) : v]))
    // Month by month, for the trend chart (the last 12 months, NGN).
    const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - (11 - i)); return d.toISOString().slice(0, 7) })
    const monthly = months.map((m) => { const s = financeSummary(asMinor(rows.filter((e) => e.date.startsWith(m)))); return { month: m, revenue: s.netRevenue / 100, expenses: s.totalExpenses / 100, result: s.operatingResult / 100 } })
    const otherCurrencies = [...new Set(rows.map((e) => e.currency))].filter((c) => c !== 'NGN')
    res.json({
      period: { label: p.label },
      summary: toMajor(financeSummary(asMinor(inPeriod))),
      allTime: toMajor(financeSummary(asMinor(rows))),
      others: otherCurrencies.map((c) => toMajor(financeSummary(asMinor(inPeriod), c))),
      monthly, entries: rows,
      kinds: Object.fromEntries(Object.entries(FINANCE_KINDS).map(([k, v]) => [k, { label: v.label, categories: v.categories }])),
      currencies: CURRENCIES,
    })
  })

  app.post('/api/admin/finance', requireAuth, requireAdmin, requireFounder, async (req, res) => {
    let e
    try { e = cleanFinanceEntry(req.body || {}) } catch (x) { return err(res, 400, x.message) }
    const id = uid('fin')
    await q.run(`INSERT INTO finance_entries (id, kind, category, amount, currency, occurred_on, settled, note, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, e.kind, e.category, e.amount, e.currency, e.date, e.settled, e.note, req.userId, Date.now())
    await audit(q, req, 'finance.add', `${e.kind} ${e.category} ${e.currency} ${e.amount / 100} on ${e.date}`)
    res.json({ entry: amountOut(await q.get('SELECT * FROM finance_entries WHERE id = ?', id)) })
  })

  app.patch('/api/admin/finance/:id', requireAuth, requireAdmin, requireFounder, async (req, res) => {
    const row = await q.get('SELECT * FROM finance_entries WHERE id = ?', req.params.id)
    if (!row) return err(res, 404, 'Entry not found.')
    await q.run('UPDATE finance_entries SET settled = ? WHERE id = ?', req.body?.settled ? 1 : 0, row.id)
    await audit(q, req, 'finance.settled', `${row.id} → ${req.body?.settled ? 'settled' : 'not settled'}`)
    res.json({ entry: amountOut(await q.get('SELECT * FROM finance_entries WHERE id = ?', row.id)) })
  })

  app.delete('/api/admin/finance/:id', requireAuth, requireAdmin, requireFounder, async (req, res) => {
    const row = await q.get('SELECT * FROM finance_entries WHERE id = ?', req.params.id)
    if (!row) return err(res, 404, 'Entry not found.')
    await q.run('DELETE FROM finance_entries WHERE id = ?', row.id)
    await audit(q, req, 'finance.delete', `${row.kind} ${row.category} ${row.currency} ${num(row.amount) / 100} on ${row.occurred_on}`)
    res.json({ ok: true })
  })

  app.get('/api/admin/finance.csv', requireAuth, requireAdmin, requireMoneyView, async (req, res) => {
    const rows = (await q.all('SELECT * FROM finance_entries ORDER BY occurred_on, created_at')).map(amountOut)
    await audit(q, req, 'export.finance', `${rows.length} entries`)
    sendCsv(res, 'voidaj-finance', [['Date', 'Type', 'Category', 'Amount', 'Currency', 'Settled', 'Note'],
      ...rows.map((e) => [e.date, FINANCE_KINDS[e.kind]?.label || e.kind, FINANCE_KINDS[e.kind]?.categories[e.category] || e.category, e.amount.toFixed(2), e.currency, e.settled ? 'yes' : 'no', e.note])])
  })

  // A one-sheet summary of the period, for Reports & Exports.
  app.get('/api/admin/report.csv', requireAuth, requireAdmin, async (req, res) => {
    const s = await buildFounderStats(q, req.query)
    await audit(q, req, 'export.summary', s.period.label)
    const c = (x) => (x && typeof x === 'object' ? [x.value, x.previous, x.change == null ? '' : `${x.change}%`] : [x ?? '', '', ''])
    const lines = [
      ['VOIDAJ summary', s.period.label, '', ''], ['Measure', 'This period', 'Previous period', 'Change'],
      ['Members', ...c(s.users.total)], ['New registrations', ...c(s.users.newInPeriod)], ['Active members', ...c(s.users.activeInPeriod)],
      ['Daily active', ...c(s.users.dailyActive)], ['Monthly active', ...c(s.users.monthlyActive)], ['Returning members', ...c(s.users.returning)],
      ['Posts', ...c(s.engagement.posts)], ['Sparks', ...c(s.engagement.sparks)], ['Takes', ...c(s.engagement.takes)], ['Looms', ...c(s.engagement.looms)],
      ['Conversations started', ...c(s.engagement.conversations)], ['Communities created', ...c(s.communities.created)], ['Events created', ...c(s.events.created)],
      ['Event registrations', ...c(s.events.registrations)], ['Businesses created', ...c(s.business.newBusinesses)], ['Jobs posted', ...c(s.jobs.jobsPosted)],
      ['Services offered', ...c(s.jobs.servicesOffered)], ['Job inquiries', ...c(s.jobs.inquiries)], ['Adverts requested', ...c(s.ads.ads.requested)],
      ['Promotions started', ...c(s.ads.promotions.started)], ['Reports received', ...c(s.safety.reports)], ['Reports open', ...c(s.safety.open)],
    ]
    sendCsv(res, 'voidaj-summary', lines)
  })

  // What the page itself saw (a stash, an ad shown or tapped, the map used).
  app.post('/api/track', async (req, res) => {
    const name = String(req.body?.name || '')
    if (!CLIENT_EVENTS.includes(name)) return err(res, 400, 'Unknown event.')
    await track(q, name, { userId: req.userId || null, category: req.body?.category || null, city: req.userRow?.city || null, country: req.userRow?.country || null })
    res.json({ ok: true })
  })

  // ── Dashboard settings: who has founder access, and the audit log ──
  app.get('/api/admin/access', requireAuth, requireAdmin, async (req, res) => {
    const admins = await q.all('SELECT * FROM users WHERE is_admin = 1 AND deleted_at IS NULL ORDER BY name')
    const log = isFounder(req.userRow) ? await q.all('SELECT * FROM admin_audit ORDER BY at DESC LIMIT 100').catch(() => []) : []
    const names = new Map(admins.map((a) => [a.id, a.name]))
    res.json({
      founder: isFounder(req.userRow),
      admins: admins.map((a) => ({ ...publicUser(a), founder: isFounder(a), byEmail: FOUNDER_EMAILS().includes(String(a.email || '').toLowerCase()),
        dev: isDev(a), devByEmail: DEV_EMAILS().includes(String(a.email || '').toLowerCase()) })),
      audit: log.map((l) => ({ id: l.id, who: names.get(l.user_id) || l.user_id, action: l.action, detail: l.detail, at: num(l.at) })),
    })
  })

  app.post('/api/admin/access/:id', requireAuth, requireAdmin, requireFounder, async (req, res) => {
    const row = await q.get('SELECT * FROM users WHERE id = ? AND is_admin = 1', req.params.id)
    if (!row) return err(res, 404, 'That person isn’t an admin.')
    if (row.id === req.userId) return err(res, 400, 'You can’t change your own access.')
    const on = !!req.body?.founder
    await q.run('UPDATE users SET is_founder = ? WHERE id = ?', on ? 1 : 0, row.id)
    await audit(q, req, on ? 'access.grant_founder' : 'access.remove_founder', row.name)
    res.json({ ok: true, founder: on || FOUNDER_EMAILS().includes(String(row.email || '').toLowerCase()) })
  })

  // Developer access: sees the money, can't change it.
  app.post('/api/admin/access/:id/dev', requireAuth, requireAdmin, requireFounder, async (req, res) => {
    const row = await q.get('SELECT * FROM users WHERE id = ? AND is_admin = 1', req.params.id)
    if (!row) return err(res, 404, 'That person isn’t an admin.')
    const on = !!req.body?.dev
    await q.run('UPDATE users SET is_dev = ? WHERE id = ?', on ? 1 : 0, row.id)
    await audit(q, req, on ? 'access.grant_dev' : 'access.remove_dev', row.name)
    res.json({ ok: true, dev: on || DEV_EMAILS().includes(String(row.email || '').toLowerCase()) })
  })
}
