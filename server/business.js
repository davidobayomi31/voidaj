// ── Business on VOIDAJ ───────────────────────────────────────────────
// Nuel's "Business on VOIDAJ — Simplified" mockup (Nov 8): "This is my
// vision… so you can design around it."
//
//   Create Identity → Post & Share → Promote (optional) → Get Discovered → Connect
//
// A business has a profile (name, category, description, location, logo,
// cover), listings (properties, services, products or offers, each with a
// price), followers and reviews. Owners can promote a listing; promoted
// listings show first on Explore Businesses and My City. People enquire
// through Chat, and the owner sees views, enquiries and followers.
//
// Payments aren't live, so promotions run free while VOIDAJ is in beta,
// and the app says so. Verification is a flag set by an admin for now.
import { deleteBusiness } from './account-care.js'
import { notBySample } from './samples.js'
import crypto from 'crypto'
import q, { publicUser, getUserById } from './db.js'
import { batch, byId, listsById } from './batch.js'
import * as guard from './guard.js'
import { refusal } from './privacy.js'
import { PROMO_DAYS, currencyFor, priceOf, checkout, sells } from './pricing.js'
import { entitlementsFor, can, needsRoom, LOOKS } from './plans.js'
import { useCredit, giveBack, creditsOf } from './journey-credits.js'
import { requireAuth } from './auth.js'
import { currencyOf } from './countries.js'
import { notice } from './dec18.js'
import { cleanCover } from './storage.js'

// Accounts that are gone, suspended or paused: their pages don't show.
const AWAY = '(SELECT id FROM users WHERE deleted_at IS NOT NULL OR suspended_at IS NOT NULL)'

const uid = (p) => `${p}-${crypto.randomUUID().slice(0, 8)}`
const now = () => Date.now()
const DAY = 24 * 3600 * 1000
const err = (res, code, msg, extra = {}) => res.status(code).json({ error: msg, ...extra })
const clip = (v, n) => String(v ?? '').trim().slice(0, n)

// The category chips on Explore Businesses, and what each one's listings
// are called on its page (an estate agent lists properties, a mechanic
// services, a shop products).
export const CATEGORIES = [
  { id: 'real-estate', label: 'Real Estate', icon: 'home', listings: ['property', 'service', 'offer'] },
  { id: 'auto', label: 'Auto & Repairs', icon: 'car', listings: ['service', 'product', 'offer'] },
  { id: 'food', label: 'Food & Drinks', icon: 'flame', listings: ['product', 'service', 'offer'] },
  { id: 'fashion', label: 'Fashion', icon: 'tag', listings: ['product', 'service', 'offer'] },
  { id: 'tech', label: 'Tech', icon: 'code', listings: ['service', 'product', 'offer'] },
  { id: 'beauty', label: 'Beauty & Wellness', icon: 'sparkle', listings: ['service', 'product', 'offer'] },
  { id: 'health', label: 'Health', icon: 'heart', listings: ['service', 'product', 'offer'] },
  { id: 'education', label: 'Education', icon: 'book', listings: ['service', 'offer'] },
  { id: 'events', label: 'Events & Venues', icon: 'calendar', listings: ['service', 'offer'] },
  { id: 'home-services', label: 'Home Services', icon: 'wrench', listings: ['service', 'offer'] },
  { id: 'other', label: 'Other', icon: 'store', listings: ['product', 'service', 'offer'] },
]
const CATEGORY_IDS = CATEGORIES.map((c) => c.id)
export const LISTING_KINDS = ['property', 'service', 'product', 'offer']
const LISTING_STATUS = ['', 'for-sale', 'for-rent', 'available', 'sold']

// Promote Post: what you want, who should see it, for how long, for how much.
export const PROMOTION = {
  goals: [
    { id: 'enquiries', label: 'Get more views and enquiries' },
    { id: 'followers', label: 'Get more followers' },
    { id: 'visits', label: 'Get people to visit' },
  ],
  audiences: [
    { id: 'city', label: 'Your city' },
    { id: 'nearby', label: 'Your city and nearby areas' },
    { id: 'nigeria', label: 'Everywhere on VOIDAJ' },
  ],
  days: PROMO_DAYS,
}
// The tables (businesses, business_listings, business_follows,
// business_reviews, business_promotions) are in db.js's SCHEMA.

// ── Shapes sent to the app ───────────────────────────────────────────
// Photos kept inline (local development) are fine on the business's own
// page but too heavy for lists, so lists get links only.
const listImage = (s) => (String(s || '').startsWith('data:') ? '' : s || '')

function serializeListing(row, promoted, { inline = true, country } = {}) {
  return {
    id: row.id, businessId: row.business_id, kind: row.kind, title: row.title, description: row.description,
    price: row.price ?? null, status: row.status || '', image: inline ? row.image || '' : listImage(row.image),
    area: row.area || '', views: row.views || 0, enquiries: row.enquiries || 0,
    promoted: promoted.has(row.id), createdAt: row.created_at, currency: currencyOf(country || 'NG'),
  }
}

// One question to the database for a whole page of businesses (batch.js).
const followersOf = batch(async (ids) => byId(await q.all('SELECT business_id AS id, COUNT(*) AS n FROM business_follows WHERE business_id = ANY(?) GROUP BY business_id', ids)))
const starsOf = batch(async (ids) => byId(await q.all('SELECT business_id AS id, COUNT(*) AS n, AVG(stars) AS avg FROM business_reviews WHERE business_id = ANY(?) GROUP BY business_id', ids)))
const listingsOf = batch(async (ids) => listsById(ids, await q.all('SELECT * FROM business_listings WHERE business_id = ANY(?) ORDER BY created_at DESC', ids), 'business_id'))
const followedBy = batch(async (ids, viewer) => byId(await q.all('SELECT business_id AS id FROM business_follows WHERE business_id = ANY(?) AND user_id = ?', ids, viewer)))
const promotedOf = batch(async (ids) => listsById(ids, await q.all('SELECT business_id, listing_id FROM business_promotions WHERE ends_at > ? AND business_id = ANY(?)', now(), ids), 'business_id'))
// Services offered under Jobs & Services are the business's too, so a
// business that has posted one doesn't say "0 listings" (Nuel, Dec 29: "Post
// not listing"). The form asks who it's for (David, Dec 30), and it counts
// while whoever posted it owns the business or is on its team. Services from
// before that go to the owner's business when they have only one: with two or
// more we can't tell which. Jobs are left out: they're people to hire, not
// something the business offers.
const servicesOf = batch(async (ids) => listsById(ids, await q.all(`SELECT j.*, b.id AS for_business FROM businesses b JOIN jobs j ON
    (j.business_id = b.id AND (j.poster_id = b.owner_id OR EXISTS (SELECT 1 FROM business_team t WHERE t.business_id = b.id AND t.user_id = j.poster_id)))
    OR (j.business_id IS NULL AND j.poster_id = b.owner_id AND NOT EXISTS (SELECT 1 FROM businesses x WHERE x.owner_id = b.owner_id AND x.id <> b.id))
  WHERE b.id = ANY(?) AND j.status = 'open' AND j.kind = 'service' ORDER BY j.created_at DESC`, ids), 'for_business'))
const serializeService = (j) => ({ id: j.id, title: j.title, category: j.category, budget: j.budget || '', currency: j.currency || 'NGN', area: [j.area, j.city].filter(Boolean).join(', ') })

async function serializeBusiness(row, viewerId, { full = false } = {}) {
  const [followers, rating, listings, following, promos, services] = await Promise.all([
    followersOf(row.id),
    starsOf(row.id),
    listingsOf(row.id),
    viewerId ? followedBy(row.id, viewerId) : null,
    promotedOf(row.id),
    servicesOf(row.id),
  ])
  const promoted = new Set(promos.map((p) => p.listing_id))
  // The colour and pinned listing show while the owner's plan includes them.
  const looks = row.style || row.pinned_listing || full ? await entitlementsFor(await getUserById(row.owner_id)) : {}
  const pinned = looks.businessStyles && listings.find((l) => l.id === row.pinned_listing)
  if (pinned) listings.unshift(...listings.splice(listings.indexOf(pinned), 1))
  const cat = CATEGORIES.find((c) => c.id === row.category) ?? CATEGORIES.at(-1)
  const out = {
    id: row.id, name: row.name, category: cat.id, categoryLabel: (cat.id === 'other' && row.category_other) || cat.label, categoryOther: row.category_other || '', listingKinds: cat.listings,
    description: row.description || '', city: row.city || '', country: row.country || 'NG', area: row.area || '',
    logo: full ? row.logo || '' : listImage(row.logo), cover: full ? row.cover || '' : listImage(row.cover),
    verified: !!row.verified, ownerId: row.owner_id, isOwner: viewerId === row.owner_id, canManage: viewerId === row.owner_id || await onTeam(row, viewerId),
    followers: followers?.n || 0, isFollowing: !!following,
    rating: { count: rating?.n || 0, avg: rating?.avg ? Math.round(rating.avg * 10) / 10 : null },
    listingsCount: listings.length + services.length, promoted: promoted.size > 0, createdAt: row.created_at,
    // What's listed, so a search can find the business by it.
    offers: [...listings, ...services].map((l) => l.title),
    ...(looks.businessStyles && row.style ? { look: row.style } : {}),
    // The first few listings, for cards in lists.
    preview: listings.slice(0, 3).map((l) => serializeListing(l, promoted, { inline: false, country: row.country })),
  }
  if (full) {
    Object.assign(out, {
      phone: row.phone || '', website: row.website || '', hours: row.hours || '',
      listings: listings.map((l) => ({ ...serializeListing(l, promoted, { country: row.country }), ...(l === pinned ? { pinned: true } : {}) })),
      services: services.map(serializeService),
      canStyle: !!looks.businessStyles,
      owner: publicUser(await getUserById(row.owner_id)),
    })
    if (out.canManage) out.stats = { views: row.views || 0, enquiries: row.enquiries || 0, followers: out.followers }
  }
  return out
}

// What a business may be given: trimmed text, known category, safe photos.
function cleanBusiness(b, { partial = false } = {}) {
  const out = {}
  const text = (k, n) => { if (b[k] != null) out[k] = clip(b[k], n) }
  if (!partial || b.name != null) {
    out.name = clip(b.name, 80)
    if (!out.name) throw new Error('Give your business a name.')
  }
  if (b.category != null || !partial) {
    out.category = CATEGORY_IDS.includes(b.category) ? b.category : null
    if (!out.category) throw new Error('Pick a category.')
  }
  if (b.categoryOther != null) out.category_other = clip(b.categoryOther, 40)
  if (out.category && out.category !== 'other') out.category_other = ''
  text('description', 600); text('city', 40); text('area', 60); text('phone', 30); text('hours', 120)
  if (b.website != null) {
    const w = clip(b.website, 200)
    if (w && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(w) && !/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(w)) throw new Error('That website doesn’t look right.')
    out.website = w && !/^https?:\/\//i.test(w) ? `https://${w}` : w
  }
  if (b.style != null) {
    if (b.style !== '' && !LOOKS.includes(b.style)) throw new Error('Pick one of the colours.')
    out.style = b.style
  }
  for (const k of ['logo', 'cover']) {
    if (b[k] == null) continue
    const v = cleanCover(b[k])
    if (v === null) throw new Error('That photo link isn’t one we stored.')
    out[k] = v
  }
  return out
}

function cleanListing(b) {
  const title = clip(b.title, 100)
  if (!title) throw new Error('Give it a title.')
  const kind = LISTING_KINDS.includes(b.kind) ? b.kind : null
  if (!kind) throw new Error('Pick what kind of listing this is.')
  let price = null
  if (b.price !== '' && b.price != null) {
    price = Math.round(Number(String(b.price).replace(/[₦,\s]/g, '')))
    if (!Number.isFinite(price) || price < 0 || price > 1e13) throw new Error('Enter the price as a number of naira.')
  }
  const status = LISTING_STATUS.includes(b.status) ? b.status : ''
  const image = b.image ? cleanCover(b.image) : ''
  if (image === null) throw new Error('That photo link isn’t one we stored.')
  return { title, kind, price, status, image, description: clip(b.description, 600), area: clip(b.area, 60) }
}

// ── Routes ───────────────────────────────────────────────────────────
async function startPromotion(db, m, via, paidNaira = 0) {
  const id = uid('promo')
  const l = await db.get('SELECT views, enquiries FROM business_listings WHERE id = ?', m.listingId)
  // Paid twice, or still running: the new days follow the ones left.
  const last = await db.get('SELECT MAX(ends_at) AS at FROM business_promotions WHERE listing_id = ? AND ends_at > ?', m.listingId, now())
  const end = (Number(last?.at) || now()) + m.days * DAY
  await db.run(`INSERT INTO business_promotions (id, business_id, listing_id, goal, audience, days, budget, views_at_start, enquiries_at_start, starts_at, ends_at, via)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, m.businessId, m.listingId, m.goal, m.audience, m.days, paidNaira, l?.views || 0, l?.enquiries || 0, now(), end, via)
  return id
}
sells('promotion', { fulfil: (t, p, meta) => startPromotion(t, meta, 'paid', Math.round(Number(p.amount) / 100)) })

// Someone the owner put on this business's team. It only counts while the
// owner's plan includes a team; the people stay listed if it ends.
async function onTeam(row, userId) {
  if (!userId || !(await q.get('SELECT 1 FROM business_team WHERE business_id = ? AND user_id = ?', row.id, userId))) return false
  return (await entitlementsFor(await getUserById(row.owner_id))).team > 0
}

// The businesses someone may post as: their own, then the ones they help run.
export async function mayPostAs(userId) {
  const mine = await q.all('SELECT id, name FROM businesses WHERE owner_id = ? ORDER BY created_at', userId)
  const helping = await q.all('SELECT b.* FROM business_team t JOIN businesses b ON b.id = t.business_id WHERE t.user_id = ? AND b.owner_id <> t.user_id ORDER BY b.created_at', userId)
  const allowed = await Promise.all(helping.map((b) => onTeam(b, userId)))
  return [...mine.map((b) => ({ id: b.id, name: b.name, isOwner: true })), ...helping.filter((_, i) => allowed[i]).map((b) => ({ id: b.id, name: b.name, isOwner: false }))]
}

export function businessRoutes(app) {
  // `adminToo` lets an admin do it as well: taking a business down (Nuel,
  // Dec 3: "I've tried so many times to take it down").
  // `teamToo` lets the people on its team do it: listings, details and
  // promotions, never deleting it or choosing the team.
  const owned = async (req, res, { adminToo = false, teamToo = false } = {}) => {
    const row = await q.get('SELECT * FROM businesses WHERE id = ?', req.params.id)
    if (!row) { err(res, 404, 'Business not found.'); return null }
    if (row.owner_id !== req.userId && !(adminToo && req.userRow?.is_admin) && !(teamToo && await onTeam(row, req.userId))) { err(res, 403, 'Only the business owner can do that.'); return null }
    return row
  }

  app.get('/api/business-meta', (_req, res) => res.json({ categories: CATEGORIES, listingKinds: LISTING_KINDS, promotion: PROMOTION }))

  // Explore Businesses: ?q= searches name and description, ?category= and
  // ?city= filter. Businesses with a live promotion come first.
  app.get('/api/businesses', async (req, res) => {
    const { category, city } = req.query
    const needle = clip(req.query.q, 60).toLowerCase()
    const where = []; const args = []
    if (CATEGORY_IDS.includes(category)) { where.push('category = ?'); args.push(category) }
    if (city) { where.push('LOWER(city) = LOWER(?)'); args.push(clip(city, 40)) }
    if (needle) {
      where.push(`(LOWER(name) LIKE ? OR LOWER(description) LIKE ? OR EXISTS (SELECT 1 FROM business_listings l WHERE l.business_id = businesses.id AND LOWER(l.title) LIKE ?))`)
      args.push(`%${needle}%`, `%${needle}%`, `%${needle}%`)
    }
    where.push(notBySample('owner_id'))
    // A deleted account's businesses no longer show (Nuel, Dec 20), nor do
    // those of someone suspended or paused.
    where.push(`owner_id NOT IN ${AWAY}`)
    const rows = await q.all(`SELECT * FROM businesses WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT 60`, ...args)
    const list = await Promise.all(rows.map((r) => serializeBusiness(r, req.userId)))
    list.sort((a, b) => Number(b.promoted) - Number(a.promoted))
    res.json({ businesses: list })
  })

  // How many businesses a city and its country have, for Home.
  app.get('/api/businesses/count', async (req, res) => {
    const row = await q.get(`SELECT COUNT(*) FILTER (WHERE LOWER(city) = LOWER(?))::int AS city, COUNT(*)::int AS country FROM businesses
      WHERE COALESCE(country, 'NG') = ? AND ${notBySample('owner_id')} AND owner_id NOT IN ${AWAY}`,
    clip(req.query.city, 40), clip(req.query.country, 2).toUpperCase() || 'NG')
    res.json(row)
  })

  app.get('/api/businesses/mine', requireAuth, async (req, res) => {
    const rows = await q.all('SELECT * FROM businesses WHERE owner_id = ? ORDER BY created_at DESC', req.userId)
    res.json({ businesses: await Promise.all(rows.map((r) => serializeBusiness(r, req.userId))) })
  })

  // For the "Posting as" choice on the service form.
  app.get('/api/businesses/post-as', requireAuth, async (req, res) => {
    res.json({ businesses: await mayPostAs(req.userId) })
  })

  // Promoted listings for the Home feed and My City, newest promotion first.
  app.get('/api/businesses/promoted', async (req, res) => {
    const rows = await q.all(`SELECT l.*, b.country AS biz_country, b.name AS biz_name, b.logo AS biz_logo, b.city AS biz_city, b.verified AS biz_verified, b.category AS biz_category, b.category_other AS biz_category_other
      FROM business_promotions p JOIN business_listings l ON l.id = p.listing_id JOIN businesses b ON b.id = p.business_id
      WHERE p.ends_at > ? AND ${notBySample('b.owner_id')} AND b.owner_id NOT IN ${AWAY} ${req.query.city ? 'AND (p.audience = \'nigeria\' OR LOWER(b.city) = LOWER(?))' : ''}
      ORDER BY p.starts_at DESC LIMIT 8`, now(), ...(req.query.city ? [clip(req.query.city, 40)] : []))
    const seen = new Set()
    res.json({
      listings: rows.filter((r) => !seen.has(r.id) && seen.add(r.id)).map((r) => ({
        ...serializeListing(r, new Set([r.id]), { inline: false, country: r.biz_country }),
        business: { id: r.business_id, name: r.biz_name, logo: listImage(r.biz_logo), city: r.biz_city, verified: !!r.biz_verified, categoryLabel: (r.biz_category === 'other' && r.biz_category_other) || CATEGORIES.find((c) => c.id === r.biz_category)?.label },
      })),
    })
  })

  app.post('/api/businesses', requireAuth, needsRoom('businesses'), async (req, res) => {
    let b
    try { b = cleanBusiness(req.body || {}) } catch (e) { return err(res, 400, e.message) }
    const id = uid('biz')
    await q.run(`INSERT INTO businesses (id, owner_id, name, category, category_other, description, city, country, area, logo, cover, phone, website, hours, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, req.userId, b.name, b.category, b.category_other || '', b.description || '',
      b.city || req.userRow.city || '', req.userRow.country || 'NG', b.area || '', b.logo || '', b.cover || '', b.phone || '', b.website || '', b.hours || '', now())
    res.json({ business: await serializeBusiness(await q.get('SELECT * FROM businesses WHERE id = ?', id), req.userId, { full: true }) })
  })

  app.get('/api/businesses/:id', async (req, res, next) => {
    if (['mine', 'promoted', 'count'].includes(req.params.id)) return next()
    const row = await q.get('SELECT * FROM businesses WHERE id = ?', req.params.id)
    if (!row || (row.owner_id !== req.userId && !req.userRow?.is_admin && await q.get(`SELECT 1 WHERE ? IN ${AWAY}`, row.owner_id))) return err(res, 404, 'Business not found.')
    // Every open by someone other than the owner counts as a view.
    if (row.owner_id !== req.userId) await q.run('UPDATE businesses SET views = views + 1 WHERE id = ?', row.id)
    res.json({ business: await serializeBusiness(row, req.userId, { full: true }) })
  })

  app.patch('/api/businesses/:id', requireAuth, async (req, res) => {
    const row = await owned(req, res, { teamToo: true }); if (!row) return
    let b
    try { b = cleanBusiness(req.body || {}, { partial: true }) } catch (e) { return err(res, 400, e.message) }
    if (req.body?.pinned != null) {
      b.pinned_listing = String(req.body.pinned).slice(0, 80)
      if (b.pinned_listing && !(await q.get('SELECT 1 FROM business_listings WHERE id = ? AND business_id = ?', b.pinned_listing, row.id))) return err(res, 400, 'Pick one of your listings to pin.')
    }
    // Taking a look or a pin off is always allowed; choosing one isn't.
    if (((b.style && b.style !== row.style) || b.pinned_listing) && !(await can(await getUserById(row.owner_id), 'businessStyles'))) return err(res, 403, 'Styling your business page is part of the Prime plan. See Settings → Subscription & Plans.', { code: 'plan_limit' })
    const keys = Object.keys(b)
    if (keys.length) await q.run(`UPDATE businesses SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => b[k]), row.id)
    res.json({ business: await serializeBusiness(await q.get('SELECT * FROM businesses WHERE id = ?', row.id), req.userId, { full: true }) })
  })

  app.delete('/api/businesses/:id', requireAuth, async (req, res) => {
    const row = await owned(req, res, { adminToo: true }); if (!row) return
    const { days } = await deleteBusiness(row, req.userId)
    res.json({ ok: true, days })
  })

  app.post('/api/businesses/:id/follow', requireAuth, async (req, res) => {
    const row = await q.get('SELECT id, owner_id FROM businesses WHERE id = ?', req.params.id)
    if (!row) return err(res, 404, 'Business not found.')
    if (row.owner_id === req.userId) return err(res, 400, 'You can’t follow your own business.')
    if (req.body?.follow === false) await q.run('DELETE FROM business_follows WHERE business_id = ? AND user_id = ?', row.id, req.userId)
    else await q.run('INSERT INTO business_follows (business_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', row.id, req.userId, now())
    const n = await q.get('SELECT COUNT(*) AS n FROM business_follows WHERE business_id = ?', row.id)
    res.json({ following: req.body?.follow !== false, followers: n?.n || 0 })
  })

  // Listings: properties, services, products and offers.
  app.post('/api/businesses/:id/listings', requireAuth, async (req, res) => {
    const row = await owned(req, res, { teamToo: true }); if (!row) return
    let l
    try { l = cleanListing(req.body || {}) } catch (e) { return err(res, 400, e.message) }
    const id = uid('lst')
    await q.run(`INSERT INTO business_listings (id, business_id, kind, title, description, price, status, image, area, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, row.id, l.kind, l.title, l.description, l.price, l.status, l.image, l.area, now())
    res.json({ listing: serializeListing(await q.get('SELECT * FROM business_listings WHERE id = ?', id), new Set(), { country: row.country }) })
  })

  app.delete('/api/businesses/:id/listings/:listingId', requireAuth, async (req, res) => {
    const row = await owned(req, res, { teamToo: true }); if (!row) return
    await q.run('DELETE FROM business_promotions WHERE listing_id = ? AND business_id = ?', req.params.listingId, row.id)
    const r = await q.run('DELETE FROM business_listings WHERE id = ? AND business_id = ?', req.params.listingId, row.id)
    if (!r.changes) return err(res, 404, 'Listing not found.')
    res.json({ ok: true })
  })

  // Opening a listing counts a view of it.
  app.post('/api/businesses/:id/listings/:listingId/view', async (req, res) => {
    const biz = await q.get('SELECT owner_id FROM businesses WHERE id = ?', req.params.id)
    if (biz && biz.owner_id !== req.userId) await q.run('UPDATE business_listings SET views = views + 1 WHERE id = ? AND business_id = ?', req.params.listingId, req.params.id)
    res.json({ ok: true })
  })

  // Reviews: one per person, not by the owner.
  app.get('/api/businesses/:id/reviews', async (req, res) => {
    const rows = await q.all('SELECT * FROM business_reviews WHERE business_id = ? ORDER BY created_at DESC LIMIT 50', req.params.id)
    const reviews = await Promise.all(rows.map(async (r) => ({
      user: publicUser(await getUserById(r.user_id)), stars: r.stars, body: r.body, createdAt: r.created_at, mine: r.user_id === req.userId,
    })))
    res.json({ reviews: reviews.filter((r) => r.user) })
  })

  app.post('/api/businesses/:id/reviews', requireAuth, async (req, res) => {
    const row = await q.get('SELECT id, owner_id FROM businesses WHERE id = ?', req.params.id)
    if (!row) return err(res, 404, 'Business not found.')
    if (row.owner_id === req.userId) return err(res, 400, 'You can’t review your own business.')
    const stars = Math.round(Number(req.body?.stars))
    if (!(stars >= 1 && stars <= 5)) return err(res, 400, 'Pick from one to five stars.')
    await q.run(`INSERT INTO business_reviews (business_id, user_id, stars, body, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (business_id, user_id) DO UPDATE SET stars = excluded.stars, body = excluded.body, created_at = excluded.created_at`,
    row.id, req.userId, stars, clip(req.body?.body, 600), now())
    res.json({ ok: true })
  })

  // Promote a listing for a set number of days. No view estimates are shown
  // (Nuel, Dec 23: "please don't give people estimated views just how long").
  // Free until a founder sets a price for that many days (server/pricing.js);
  // after that Pro and Prime still get some free each month.
  const freeLeft = async (userRow) => {
    const { freePromos: allowed, promoDays } = await entitlementsFor(userRow)
    if (!allowed || !promoDays) return 0
    const used = await q.get("SELECT COUNT(*)::int AS n FROM business_promotions p JOIN businesses b ON b.id = p.business_id WHERE b.owner_id = ? AND p.via = 'plan' AND p.starts_at > ?", userRow.id, now() - 30 * DAY)
    return Math.max(0, allowed - used.n)
  }
  app.get('/api/promotions/offer', requireAuth, async (req, res) => {
    const prices = {}
    for (const d of PROMO_DAYS) prices[d] = await priceOf(`promo_${d}`, currencyFor(req.userRow))
    res.json({ prices, currency: currencyFor(req.userRow), rewards: (await creditsOf(req.userId, 'promo')).map((c) => ({ days: c.amount, n: c.n })), freeLeft: await freeLeft(req.userRow), freeDays: (await entitlementsFor(req.userRow)).promoDays })
  })
  app.post('/api/businesses/:id/promote', requireAuth, async (req, res) => {
    const row = await owned(req, res, { teamToo: true }); if (!row) return
    const b = req.body || {}
    const listing = await q.get('SELECT * FROM business_listings WHERE id = ? AND business_id = ?', b.listingId, row.id)
    if (!listing) return err(res, 400, 'Pick one of your listings to promote.')
    if (!PROMOTION.goals.some((g) => g.id === b.goal)) return err(res, 400, 'Pick a goal.')
    if (!PROMOTION.audiences.some((a) => a.id === b.audience)) return err(res, 400, 'Pick who should see it.')
    const days = Number(b.days)
    if (!PROMOTION.days.includes(days)) return err(res, 400, 'Pick how long it runs.')
    const live = await q.get('SELECT id FROM business_promotions WHERE listing_id = ? AND ends_at > ?', listing.id, now())
    if (live) return err(res, 409, 'That listing is already being promoted.')
    const currency = currencyFor(req.userRow)
    const price = await priceOf(`promo_${days}`, currency)
    const planned = price && days <= (await entitlementsFor(req.userRow)).promoDays && await freeLeft(req.userRow) > 0
    const meta = { businessId: row.id, listingId: listing.id, goal: b.goal, audience: b.audience, days }
    // A free promotion from Journey covers one that would cost money.
    const credit = price && !planned && b.reward ? await useCredit(req.userId, 'promo', listing.title, { atLeast: days }) : null
    if (b.reward && price && !planned && !credit) return err(res, 409, 'You don’t have a free promotion for that many days.')
    if (price && !planned && !credit) {
      if (await guard.over(`buy:${req.userId}`, { max: 20, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
      await guard.record(`buy:${req.userId}`)
      try {
        const c = await checkout(req, { kind: 'promotion', itemId: listing.id, amount: price, currency, meta, back: `/business/${encodeURIComponent(row.id)}`, label: `Promoting “${listing.title}”, ${days} days`.slice(0, 160) })
        return res.json(await c.start())
      } catch (e) { return err(res, e.status || 500, e.message) }
    }
    let id
    try { id = await startPromotion(q, meta, planned ? 'plan' : credit ? 'reward' : '') } catch (e) { if (credit) await giveBack(credit); throw e }
    res.json({ promotion: await serializePromotion(await q.get('SELECT * FROM business_promotions WHERE id = ?', id)) })
  })

  // ── Team and performance, with the plans that include them (plans.js) ──
  const teamOf = async (row) => ({
    most: (await entitlementsFor(await getUserById(row.owner_id))).team,
    people: (await q.all('SELECT u.* FROM business_team t JOIN users u ON u.id = t.user_id WHERE t.business_id = ? AND u.deleted_at IS NULL ORDER BY t.created_at', row.id)).map(publicUser),
  })
  app.get('/api/businesses/:id/team', requireAuth, async (req, res) => {
    const row = await owned(req, res); if (!row) return
    res.json(await teamOf(row))
  })
  app.post('/api/businesses/:id/team', requireAuth, async (req, res) => {
    const row = await owned(req, res); if (!row) return
    const { most, people } = await teamOf(row)
    if (!most) return err(res, 403, 'A team is part of the Prime plan. See Settings → Subscription & Plans.', { code: 'plan_limit' })
    const person = await getUserById(String(req.body?.userId || ''))
    if (!person || person.deleted_at || person.suspended_at || person.id === req.userId || await guard.eitherBlocked(req.userId, person.id)) return err(res, 400, 'Pick someone else on VOIDAJ.')
    const no = await refusal(person, req.userId, 'invites')
    if (no) return err(res, 403, no)
    if (people.some((p) => p.id === person.id)) return res.json({ most, people })
    if (people.length >= most) return err(res, 403, `Your plan has room for ${most} on this team.`, { code: 'plan_limit' })
    await q.run('INSERT INTO business_team (business_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', row.id, person.id, now())
    await notice(person.id, { title: `You’re on the team for ${row.name}`, body: 'You can add and remove its listings, edit its page and promote it.', link: `/business/${row.id}`, email: false })
    res.json(await teamOf(row))
  })
  // The owner takes someone off, or they take themselves off.
  app.delete('/api/businesses/:id/team/:userId', requireAuth, async (req, res) => {
    const row = await q.get('SELECT * FROM businesses WHERE id = ?', req.params.id)
    if (!row) return err(res, 404, 'Business not found.')
    if (row.owner_id !== req.userId && req.params.userId !== req.userId) return err(res, 403, 'Only the business owner can do that.')
    await q.run('DELETE FROM business_team WHERE business_id = ? AND user_id = ?', row.id, req.params.userId)
    res.json(row.owner_id === req.userId ? await teamOf(row) : { ok: true })
  })
  app.get('/api/businesses/:id/performance', requireAuth, async (req, res) => {
    const row = await owned(req, res, { teamToo: true }); if (!row) return
    if (!(await can(await getUserById(row.owner_id), 'businessInsights'))) return err(res, 403, 'Business performance is part of the Prime plan. See Settings → Subscription & Plans.', { code: 'plan_limit' })
    const month = now() - 30 * DAY
    const n = async (sql, ...a) => (await q.get(sql, ...a)).n
    const listings = await q.all('SELECT id, title, views, enquiries FROM business_listings WHERE business_id = ? ORDER BY enquiries DESC, views DESC LIMIT 50', row.id)
    const promos = await q.all('SELECT * FROM business_promotions WHERE business_id = ? ORDER BY starts_at DESC LIMIT 20', row.id)
    res.json({
      views: row.views || 0, enquiries: row.enquiries || 0,
      followers: await n('SELECT COUNT(*)::int AS n FROM business_follows WHERE business_id = ?', row.id),
      newFollowers: await n('SELECT COUNT(*)::int AS n FROM business_follows WHERE business_id = ? AND created_at > ?', row.id, month),
      newReviews: await n('SELECT COUNT(*)::int AS n FROM business_reviews WHERE business_id = ? AND created_at > ?', row.id, month),
      listings: listings.map((l) => ({ id: l.id, title: l.title, views: l.views || 0, enquiries: l.enquiries || 0 })),
      promotions: await Promise.all(promos.map(serializePromotion)),
    })
  })

  app.get('/api/businesses/:id/promotions', requireAuth, async (req, res) => {
    const row = await owned(req, res, { teamToo: true }); if (!row) return
    const rows = await q.all('SELECT * FROM business_promotions WHERE business_id = ? ORDER BY starts_at DESC', row.id)
    res.json({ promotions: await Promise.all(rows.map(serializePromotion)) })
  })
}

// How a promotion is doing: views and enquiries on the listing since it
// started.
async function serializePromotion(p) {
  const l = await q.get('SELECT * FROM business_listings WHERE id = ?', p.listing_id)
  return {
    id: p.id, businessId: p.business_id, listingId: p.listing_id, goal: p.goal, audience: p.audience,
    days: p.days, paid: p.via === 'paid' ? p.budget : 0,
    startsAt: p.starts_at, endsAt: p.ends_at, live: p.ends_at > now(),
    listing: l ? serializeListing(l, new Set([l.id]), { inline: false, country: (await q.get('SELECT country FROM businesses WHERE id = ?', p.business_id))?.country }) : null,
    views: Math.max(0, (l?.views || 0) - (p.views_at_start || 0)),
    enquiries: Math.max(0, (l?.enquiries || 0) - (p.enquiries_at_start || 0)),
  }
}

// For Chat: a conversation started from a business or one of its listings.
// Recording it counts an enquiry for the business (and the listing).
export async function businessContext(raw, other) {
  const biz = await q.get('SELECT id, name, logo, owner_id, city FROM businesses WHERE id = ?', clip(raw?.id, 80))
  if (!biz || biz.owner_id !== other.id) return null
  const listing = raw?.listing ? await q.get('SELECT id, title, image, price FROM business_listings WHERE id = ? AND business_id = ?', clip(raw.listing, 80), biz.id) : null
  const price = listing?.price != null ? `₦${Number(listing.price).toLocaleString('en-NG')}` : ''
  return {
    kind: 'business', id: biz.id, listing: listing?.id || undefined,
    title: listing ? listing.title : biz.name,
    sub: listing ? [biz.name, price].filter(Boolean).join(' · ') : ['Business', biz.city].filter(Boolean).join(' · '),
    image: listImage(listing?.image) || listImage(biz.logo),
    link: `/business/${biz.id}${listing ? `?listing=${listing.id}` : ''}`,
  }
}
export async function countEnquiry(context) {
  if (context?.kind !== 'business') return
  await q.run('UPDATE businesses SET enquiries = enquiries + 1 WHERE id = ?', context.id)
  if (context.listing) await q.run('UPDATE business_listings SET enquiries = enquiries + 1 WHERE id = ?', context.listing)
}
