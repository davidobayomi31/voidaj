// ── Advert requests: asked for in the app, approved by a person ─────
// "Post advert" used to switch an ad on the moment you pressed a button
// that said Pay. Nothing was paid and nothing was checked, so anyone signed
// in could put anything in front of every visitor. Now:
//
//   1. The advertiser sends a request (needs a confirmed email).
//   2. It is saved as pending and shown to nobody. We email hello@voidaj.com
//      and the advertiser.
//   3. Someone on the VOIDAJ team looks at it exactly as it will appear in
//      Admin → Ads, and approves or rejects it. Either way the advertiser
//      is emailed.
//   4. The advertiser picks how long it runs and who sees it (one city, one
//      state, one country or everywhere: Nuel, Dec 23). Where a founder has
//      set a price for that (server/pricing.js), the price is fixed when they
//      ask, approval emails them, and the advert goes live once it's paid
//      for. With no price set it goes live on approval, as before.
//
// Email is only a notification here. The queue in Admin is the record, so
// nothing depends on someone finding the right message in an inbox.
import crypto from 'crypto'
import q, { serializeAd, publicUser, getUserById } from './db.js'
import { requireAuth } from './auth.js'
import { storeImage, readImage, isStoredLink } from './storage.js'
import * as guard from './guard.js'
import { twoStepPassed } from './dec18.js'
import { AD_DAYS, AD_REACH, currencyFor, priceOf, checkout, sells, adSettings, sizesOn } from './pricing.js'
import { sizePrice, DETAILS_MAX } from './ad-sizes.js'
import { cleanCountry, findCountry, priceText } from './countries.js'
import { cleanState } from './regions.js'
import { paymentsReady } from './payments.js'
import { adReceivedEmail, adDecisionEmail, noticeEmail } from './email-templates.js'

const now = () => Date.now()
const err = (res, code, msg) => res.status(code).json({ error: msg })
const uid = (p) => `${p}-${crypto.randomUUID().slice(0, 8)}`
const clip = (v, n) => String(v ?? '').trim().slice(0, n)
const MAX_OPEN = 3
const MAX_IMAGE = 3 * 1024 * 1024

export const adsNotifyEmail = () =>
  (process.env.ADS_NOTIFY_EMAIL || '').trim() || 'hello@voidaj.com'

const ACCENT = /^#[0-9a-f]{6}$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// A logo or cover arrives as a data URL and is stored; the row keeps only
// its link. (Adverts show on every Home visit, so a picture kept inside the
// row was sent out of the database every time: Dec 18 egress fix.)
async function keepImage(dataUrl, folder) {
  if (!dataUrl) return ''
  const { bytes } = readImage(dataUrl)
  if (bytes.length > MAX_IMAGE) throw new Error('That picture is too large. Try a smaller one.')
  return storeImage(dataUrl, folder)
}

// Paid for: live from now for the days they chose. Paying again for one
// that's still running adds the days to its end.
sells('ad', {
  fulfil: async (t, p, meta) => {
    const row = await t.get('SELECT status, ends_at FROM ads WHERE id = ? FOR UPDATE', p.item_id)
    const from = row?.status === 'live' && Number(row.ends_at) > now() ? Number(row.ends_at) : now()
    await t.run("UPDATE ads SET active = 1, status = 'live', paid_at = ?, ends_at = ? WHERE id = ?", now(), from + meta.days * 86400000, p.item_id)
  },
  after: async (p) => {
    guard.sendMail(adsNotifyEmail(), `Advert paid: ${p.label}`, `${p.label} was paid for (${priceText(p.amount, p.currency)}) and is live.`).catch(() => {})
  },
})

const mine = (row) => ({ ...serializeAd(row), price: row.price ? Number(row.price) : null, currency: row.currency || 'NGN', paid: !!row.paid_at, contactEmail: row.contact_email || '', phone: row.phone || '', reviewNote: row.review_note || '', reviewedAt: row.reviewed_at || null })

export const whereOf = (row) => (row.reach === 'city' ? row.city : row.reach === 'region' ? `${row.region} State` : row.reach === 'country' ? findCountry(row.country)?.name || row.country : 'everyone')

export function adRoutes(app) {
  // What the advertiser sees about their own requests.
  app.get('/api/ads/mine', requireAuth, async (req, res) => {
    const rows = await q.all('SELECT * FROM ads WHERE owner_id = ? ORDER BY created_at DESC', req.userId)
    res.json({ ads: rows.map(mine) })
  })

  app.post('/api/ads', requireAuth, guard.requireConfirmed, async (req, res) => {
    const b = req.body || {}
    const businessName = clip(b.businessName, 60)
    if (businessName.length < 2) return err(res, 400, 'Enter your business name.')
    const contactEmail = clip(b.contactEmail || req.userRow.email, 120)
    if (!EMAIL.test(contactEmail)) return err(res, 400, 'Enter an email we can reach you on.')
    let link = clip(b.link, 200)
    if (link && !/^https?:\/\//i.test(link)) link = `https://${link}`
    if (link && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(link)) return err(res, 400, 'That link doesn’t look right.')
    const days = AD_DAYS.includes(Number(b.days)) ? Number(b.days) : 30
    const reach = AD_REACH.some((r) => r.id === b.reach) ? b.reach : 'universal'
    const city = reach === 'city' ? clip(b.city, 40) : ''
    const region = reach === 'region' ? cleanState(b.region) : ''
    const country = reach === 'country' ? cleanCountry(b.country) : ''
    if (reach === 'city' && city.length < 2) return err(res, 400, 'Which city should see it?')
    if (reach === 'region' && !region) return err(res, 400, 'Which state should see it?')
    if (reach === 'country' && !country) return err(res, 400, 'Which country should see it?')
    // Which size. With only one on sale it's left empty: shown as before.
    const settings = await adSettings()
    const sizes = sizesOn(settings)
    const size = sizes.length < 2 ? '' : sizes.some((s) => s.id === b.size) ? b.size : 'basic'
    const currency = currencyFor(req.userRow)
    const base = await priceOf(`ad_${reach}_${days}`, currency)
    const price = sizePrice(base, size || 'basic', settings.times, currency)
    if (size && size !== 'basic' && !price) return err(res, 400, 'That size isn’t on sale for this choice yet. Pick the basic one.')
    const open = await q.get("SELECT COUNT(*)::int AS n FROM ads WHERE owner_id = ? AND status = 'pending'", req.userId)
    if ((open?.n || 0) >= MAX_OPEN) return err(res, 429, `You already have ${MAX_OPEN} requests waiting. We’ll review them first.`)
    if (!(await guard.writeGuard(req, res))) return
    let logo = ''
    let cover = ''
    try {
      logo = await keepImage(b.logo, 'ads')
      cover = await keepImage(b.cover, 'ads')
    } catch (e) { return err(res, 400, e.message) }
    // The video was uploaded already (src/upload.js); only its link comes here.
    const video = b.video && isStoredLink(b.video) && /\.(mp4|webm|mov)$/i.test(String(b.video)) ? String(b.video) : ''
    const id = uid('ad')
    const accent = ACCENT.test(String(b.accent || '')) ? b.accent : '#6B4EFF'
    await q.run(`INSERT INTO ads (id, owner_id, business_name, tagline, cta_label, accent, emoji, reach, active, status,
      contact_email, phone, link, logo, cover, video, created_at, days, city, region, country, price, currency, size, details)
      VALUES (?, ?, ?, ?, ?, ?, '✨', ?, 0, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, req.userId, businessName, clip(b.tagline, 90), clip(b.ctaLabel, 20) || 'Learn more', accent, reach,
    contactEmail, clip(b.phone, 30), link, logo, cover, video, now(), days, city, region, country, price, currency, size, size === 'basic' ? '' : clip(b.details, DETAILS_MAX))
    const row = await q.get('SELECT * FROM ads WHERE id = ?', id)

    // Notifications never block the request: it is already saved.
    const who = req.userRow.name || 'A member'
    guard.sendMail(adsNotifyEmail(), `New advert request: ${businessName}`,
      `${who} (${req.userRow.email || 'no email'}) asked to advertise “${businessName}”.\n\n“${row.tagline}”\nContact: ${contactEmail}${row.phone ? ` · ${row.phone}` : ''}${link ? `\nLink: ${link}` : ''}\nRuns for ${days} days, seen by: ${whereOf(row)}\n\nReview it in Admin → Ads.`).catch(() => {})
    const received = adReceivedEmail({ name: who, business: businessName })
    guard.sendMail(contactEmail, received.subject, received.text, received.html).catch(() => {})
    res.json({ ad: mine(row) })
  })

  // Pay for an approved advert, at the price it had when it was asked for.
  app.post('/api/ads/:id/pay', requireAuth, async (req, res) => {
    const row = await q.get('SELECT * FROM ads WHERE id = ? AND owner_id = ?', String(req.params.id).slice(0, 40), req.userId)
    if (!row) return err(res, 404, 'Advert not found.')
    if (row.status !== 'approved') return err(res, 400, row.status === 'pending' ? 'We’re still reviewing this advert. We’ll email you once it’s approved.' : 'There’s nothing to pay on this advert.')
    if (!paymentsReady()) return err(res, 503, 'Payments aren’t switched on yet.')
    if (await guard.over(`buy:${req.userId}`, { max: 20, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
    await guard.record(`buy:${req.userId}`)
    try {
      const c = await checkout(req, { kind: 'ad', itemId: row.id, amount: Number(row.price), currency: row.currency || 'NGN', meta: { days: row.days }, back: '/adverts', label: `Advert for ${row.business_name}, ${row.days} days` })
      res.json(await c.start())
    } catch (e) { err(res, e.status || 500, e.message) }
  })

  // ── Admin ──────────────────────────────────────────────────────────
  const adminOnly = (req, res, next) => (!req.userRow?.is_admin ? err(res, 403, 'Admins only.') : !twoStepPassed(req) ? res.status(403).json({ error: 'Confirm the code we emailed you first.', code: 'two_step' }) : next())

  app.get('/api/admin/ads', requireAuth, adminOnly, async (_req, res) => {
    const rows = await q.all(`SELECT * FROM ads ORDER BY (status = 'pending') DESC,
      CASE WHEN status = 'pending' THEN created_at END ASC, created_at DESC LIMIT 100`)
    res.json({
      ads: await Promise.all(rows.map(async (r) => ({
        ...mine(r), owner: publicUser(await getUserById(r.owner_id)),
        ownerEmail: (await getUserById(r.owner_id))?.email || '',
      }))),
    })
  })

  app.post('/api/admin/ads/:id', requireAuth, adminOnly, async (req, res) => {
    const row = await q.get('SELECT * FROM ads WHERE id = ?', String(req.params.id).slice(0, 40))
    if (!row) return err(res, 404, 'Request not found.')
    const decision = req.body?.decision
    // 'free': approve without payment, for an advert that has a price.
    const owed = Number(row.price) > 0 && !row.paid_at && ['pending', 'approved', 'rejected'].includes(row.status)
    if (!['approve', 'reject', 'pause'].includes(decision)) return err(res, 400, 'Choose approve, reject or pause.')
    const note = clip(req.body?.note, 300)
    if (decision === 'reject' && note.length < 3) return err(res, 400, 'Say why, so they know what to change.')
    // An approved advert runs for a set number of days (default 30) and then
    // leaves Home by itself; putting a paused one back keeps its end date
    // unless a new length is given.
    const days = Math.round(Number(req.body?.days))
    if (req.body?.days != null && !(days >= 1 && days <= 365)) return err(res, 400, 'Pick between 1 and 365 days.')
    const endsAt = days ? now() + days * 86400000 : (row.status === 'paused' && row.ends_at ? Number(row.ends_at) : now() + (row.days || 30) * 86400000)
    const waits = decision === 'approve' && owed && req.body?.free !== true
    if (waits) await q.run("UPDATE ads SET active = 0, status = 'approved', review_note = '', reviewed_at = ?, days = ? WHERE id = ?", now(), days || row.days || 30, row.id)
    else if (decision === 'approve') await q.run("UPDATE ads SET active = 1, status = 'live', review_note = '', reviewed_at = ?, ends_at = ? WHERE id = ?", now(), endsAt, row.id)
    else if (decision === 'pause') await q.run("UPDATE ads SET active = 0, status = 'paused', reviewed_at = ? WHERE id = ?", now(), row.id)
    else await q.run("UPDATE ads SET active = 0, status = 'rejected', review_note = ?, reviewed_at = ? WHERE id = ?", note, now(), row.id)

    if (waits && row.status === 'pending' && row.contact_email) {
      const mail = noticeEmail({ subject: `Your advert for ${row.business_name} is approved`, name: (await getUserById(row.owner_id))?.name, heading: 'Approved. Pay to go live',
        paragraphs: [`Your advert is approved to run for ${days || row.days || 30} days. It costs ${priceText(row.price, row.currency || 'NGN')}. Open Your adverts on VOIDAJ to pay, and it goes live straight away.`] })
      guard.sendMail(row.contact_email, mail.subject, mail.text, mail.html).catch(() => {})
    } else if (row.status === 'pending' && row.contact_email) {
      const decided = adDecisionEmail({ name: (await getUserById(row.owner_id))?.name, business: row.business_name, approved: decision === 'approve', note })
      guard.sendMail(row.contact_email, decided.subject, decided.text, decided.html).catch(() => {})
    }
    res.json({ ad: mine(await q.get('SELECT * FROM ads WHERE id = ?', row.id)) })
  })

  // Nuel, Dec 5: "Can I have delete also".
  app.delete('/api/admin/ads/:id', requireAuth, adminOnly, async (req, res) => {
    const row = await q.get('SELECT id, business_name FROM ads WHERE id = ?', String(req.params.id).slice(0, 40))
    if (!row) return err(res, 404, 'Advert not found.')
    await q.run('DELETE FROM ads WHERE id = ?', row.id)
    await q.run('INSERT INTO admin_audit (id, user_id, action, detail, at) VALUES (?, ?, ?, ?, ?)', uid('au'), req.userId, 'ads.delete', row.business_name, now()).catch(() => {})
    res.json({ ok: true })
  })
}
