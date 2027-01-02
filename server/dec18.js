// ── Dec 18 round: tickets, verification requests, Keep Active, policies,
// limits and two-step admin sign-in ──────────────────────────────────
// From Nuel's chat (Dec 5–18) and David's own promise (Dec 10). See
// NUEL-FEEDBACK-DEC5-18.md for who asked for what.
import crypto from 'crypto'
import q, { getUserById, publicUser } from './db.js'
import { requireAuth } from './auth.js'
import { entitlementsFor } from './plans.js'
import { useCredit } from './journey-credits.js'
import * as guard from './guard.js'
import { wantsEmail, offLink, offHeaders } from './email-choices.js'
import { push } from './alerts.js'
import { isStoredLink } from './storage.js'
import { noticeEmail, adminCodeEmail } from './email-templates.js'

const now = () => Date.now()
const uid = (p) => `${p}-${crypto.randomBytes(6).toString('hex')}`
const clip = (s, n) => String(s ?? '').trim().slice(0, n)
const json = (v, d = []) => { try { return JSON.parse(v ?? '') ?? d } catch { return d } }
const DAY = 86400000
const teamEmail = () => process.env.TEAM_NOTIFY_EMAIL || process.env.ADS_NOTIFY_EMAIL || 'hello@voidaj.com'
const audit = (req, action, detail) => q.run('INSERT INTO admin_audit (id, user_id, action, detail, at) VALUES (?, ?, ?, ?, ?)', uid('au'), req.userId, action, String(detail).slice(0, 300), now()).catch(() => {})

// The tables live in db.js (SCHEMA there), with the rest.

// ── Notices: messages from VOIDAJ to one person ("your report is fixed",
// "your post leaves the feed in 7 days", "you're verified"). Shown on the
// Notifications page and emailed.
// `about` is one of the kinds of email that can be switched off
// (server/email-choices.js); without it the email always goes.
export async function notice(userId, { title, body = '', link = '', email = true, about = '', alert = 'account' }) {
  await q.run('INSERT INTO notices (id, user_id, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?)', uid('nt'), userId, title, body, link, now())
  push(userId, alert, { title, body, link: link || '/notifications' })
  if (!email) return
  const u = await getUserById(userId)
  if (!u?.email || (about && !wantsEmail(u, about))) return
  const mail = noticeEmail({ subject: title, name: u.name, heading: title, paragraphs: [body].filter(Boolean), off: about ? offLink(u.id, about) : '' })
  guard.sendMail(u.email, mail.subject || title, mail.text, mail.html, about ? offHeaders(u.id, about) : undefined).catch(() => {})
}

// ── Keep Active (Nuel, Dec 9–11) ──
// Profiles are permanent. Posts on the public timeline (everyone, or your
// city) stay up for 90 days; the owner hears 7 days before, then the post
// moves to their archive (not deleted) and they can bring it back. Posts in
// communities, circles and private chats never expire. Paid renewal waits
// for prices.
export const POST_LIFESPAN_DAYS = 90
export const ARCHIVED = 3 // posts.hidden: 1 taken down, 2 suspended, 3 archived
export const startLifespan = (postId, days = POST_LIFESPAN_DAYS) =>
  q.run("UPDATE posts SET active_until = ? WHERE id = ? AND COALESCE(audience, 'public') IN ('public', 'city')", now() + days * DAY, postId)

export async function keepActiveTick() {
  const soon = await q.all("SELECT id, author_id, title, body FROM posts WHERE active_until IS NOT NULL AND active_until < ? AND COALESCE(expiry_noticed, 0) = 0 AND hidden = 0 LIMIT 100", now() + 7 * DAY).catch(() => [])
  for (const p of soon) {
    await q.run('UPDATE posts SET expiry_noticed = 1 WHERE id = ?', p.id)
    await notice(p.author_id, { title: 'Your post leaves the feed in 7 days', body: `“${clip(p.title || p.body, 80)}” has been up for a while. In 7 days it moves to your archive, where you can bring it back.`, link: `/post/${p.id}`, about: 'posts' })
  }
  const due = await q.run('UPDATE posts SET hidden = ? WHERE active_until IS NOT NULL AND active_until < ? AND hidden = 0', ARCHIVED, now()).catch(() => null)
  return { noticed: soon.length, archived: due?.changes ?? due?.rowCount ?? 0 }
}

// ── The limits the site enforces, in one place (Nuel, Dec 11) ──
export const LIMITS = [
  ['Photos per post', '5, or 10 on a paid plan'], ['Video per post', '1, up to 60 seconds'], ['Photo size', '5 MB (GIFs 8 MB), compressed before upload'],
  ['Video size', '50 MB with Supabase Storage, otherwise 25 MB'], ['Voice note size', '5 MB'],
  ['GIFs', 'In posts and chats; not as a profile or cover photo'],
  ['Public post lifespan', `${POST_LIFESPAN_DAYS} days, then the owner's archive (community and private posts never expire)`],
  ['Advert run', '7–90 days, picked when it is approved (30 by default)'],
  ['Workers per job', 'Up to 20'], ['Open advert requests per person', '3'],
  ['Sign-in tries', 'Slowed down after repeated wrong passwords'], ['Admin sign-in', 'Emailed 6-digit code, valid 10 minutes, 12-hour session'],
  ['Messages shown per chat', 'The latest 200'], ['Upload not finished', 'Removed after 24 hours'],
]

const DEFAULT_POLICIES = [
  ['privacy', 'Privacy and personal data', 'What we collect (account details, what you post, sign-in records), why, and who sees it. See the Privacy Policy page for the full text.'],
  ['retention', 'Data retention', `Public timeline posts move to the owner's archive after ${POST_LIFESPAN_DAYS} days. Unfinished uploads are removed after 24 hours. Verification documents are deleted once a decision is made. Deleted accounts are removed from public view straight away.`],
  ['security', 'Security measures', 'Passwords are hashed with bcrypt. Sessions are signed, httpOnly cookies. Sign-in and password-reset attempts are rate-limited. Admins confirm a 6-digit emailed code the first time they open the dashboard on a device. Payment details never touch VOIDAJ servers (Paystack or Stripe holds them).'],
  ['cookies', 'Cookies', 'One sign-in cookie (needed to stay signed in), one that remembers which sign-in button you used last, and one for the admin dashboard. No advertising or tracking cookies. Visit counts use Vercel Analytics, which sets no cookies.'],
  ['payments', 'Payments', 'Quick Job payments go through Paystack (or Stripe, for Canadian and US dollars) and are split straight to the worker. VOIDAJ takes no cut and never holds the money.'],
]

// ── Two-step sign-in for admins (Nuel's security checklist, Dec 6) ──
// Before the admin dashboard answers, an admin confirms a 6-digit code sent
// to their email. Asked once on each device (David, Jan 2): a signed cookie
// remembers that device for that account, and is renewed whenever it's used.
// Changing the password or signing out other devices raises token_version,
// which makes every device ask again.
// On whenever email can be sent (a code nobody receives would lock admins
// out); ADMIN_TWO_STEP=off turns it off, =on forces it.
const SECRET = () => process.env.JWT_SECRET || 'voidaj-dev-secret-change-me'
const TWO_STEP_COOKIE = 'voidaj_admin2'
// 400 days is the longest a browser keeps any cookie.
const TWO_STEP_MS = 400 * 24 * 3600 * 1000
export const twoStepOn = () => process.env.ADMIN_TWO_STEP === 'on' || (process.env.ADMIN_TWO_STEP !== 'off' && guard.emailReady())
const sign = (v) => crypto.createHmac('sha256', SECRET()).update(v).digest('hex')
const deviceSig = (userId, version, exp) => sign(`device.${userId}.${version || 0}.${exp}`)
export function twoStepPassed(req) {
  if (!twoStepOn()) return true
  const raw = String(req.cookies?.[TWO_STEP_COOKIE] || '')
  const [userId, exp, sig] = raw.split('.')
  if (!userId || userId !== req.userId || !(Number(exp) > now())) return false
  const want = deviceSig(userId, req.userRow?.token_version, exp)
  return sig?.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))
}
function rememberDevice(req, res) {
  const exp = now() + TWO_STEP_MS
  res.cookie(TWO_STEP_COOKIE, `${req.userId}.${exp}.${deviceSig(req.userId, req.userRow.token_version, exp)}`, { httpOnly: true, sameSite: 'lax', secure: !!process.env.VERCEL || process.env.NODE_ENV === 'production', maxAge: TWO_STEP_MS, path: '/' })
}

// What someone can write to us about. An appeal can be sent signed out,
// because a suspended person can't sign in.
const SUPPORT_KINDS = ['problem', 'question', 'idea', 'payment', 'data', 'appeal']
export function dec18Routes(app, { err, requireAdmin, cleanMediaLinks }) {
  // ── Two-step ──
  app.get('/api/admin/two-step', requireAuth, requireAdmin, (req, res) => {
    const passed = twoStepPassed(req)
    // Opening the dashboard keeps a known device known.
    if (passed && twoStepOn()) rememberDevice(req, res)
    res.json({ on: twoStepOn(), passed })
  })
  app.post('/api/admin/two-step/send', requireAuth, requireAdmin, async (req, res) => {
    if (await guard.over(`2step:${req.userId}`, { max: 5, windowMs: 15 * 60 * 1000 })) return err(res, 429, 'Too many codes. Wait a few minutes.')
    await guard.record(`2step:${req.userId}`)
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
    await q.run(`INSERT INTO admin_codes (user_id, code_hash, expires_at, tries) VALUES (?, ?, ?, 0)
      ON CONFLICT (user_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, tries = 0`, req.userId, sign(code), now() + 10 * 60 * 1000)
    const mail = adminCodeEmail({ name: req.userRow.name, code })
    const sent = await guard.sendMail(req.userRow.email, mail.subject, mail.text, mail.html).catch(() => ({ sent: false }))
    if (!sent?.sent && process.env.NODE_ENV !== 'test') return err(res, 502, 'The code email didn’t send. Try again in a minute.')
    res.json({ ok: true, to: String(req.userRow.email || '').replace(/^(.).*(@.*)$/, '$1•••$2'), ...(process.env.NODE_ENV === 'test' ? { code } : {}) })
  })
  app.post('/api/admin/two-step/verify', requireAuth, requireAdmin, async (req, res) => {
    const row = await q.get('SELECT * FROM admin_codes WHERE user_id = ?', req.userId)
    if (!row || Number(row.expires_at) < now()) return err(res, 400, 'That code has run out. Send a new one.')
    if (!(await guard.takeTry('admin_codes', 'user_id', req.userId, 'code_hash', row.code_hash))) return err(res, 429, 'Too many wrong codes. Send a new one.')
    if (sign(String(req.body?.code || '').replace(/\D/g, '')) !== row.code_hash) return err(res, 400, 'That code isn’t right.')
    await q.run('DELETE FROM admin_codes WHERE user_id = ?', req.userId)
    rememberDevice(req, res)
    await audit(req, 'admin.two_step', 'confirmed sign-in code, device remembered')
    res.json({ ok: true })
  })

  // ── Tickets: Report a problem (David, Dec 10) ──
  app.post('/api/support', async (req, res) => {
    const body = clip(req.body?.body, 4000)
    const media = cleanMediaLinks(req.body?.media)
    if (body.length < 5 && !media.length) return err(res, 400, 'Tell us a little more about what happened.')
    if (await guard.over(`support:${req.userId || guard.ipOf(req)}`, { max: 10, windowMs: 60 * 60 * 1000 })) return err(res, 429, 'That’s a lot of reports. Try again later.')
    await guard.record(`support:${req.userId || guard.ipOf(req)}`)
    const kind = SUPPORT_KINDS.includes(req.body?.kind) ? req.body.kind : 'problem'
    const id = uid('sup')
    await q.run("INSERT INTO support_requests (id, user_id, kind, body, page, media, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)",
      id, req.userId || null, kind, body || '(voice note or photo)', clip(req.body?.page, 200), JSON.stringify(media), now())
    guard.sendMail(teamEmail(), `New ${kind} report on VOIDAJ`, `${req.userRow?.name || 'Someone signed out'}: ${body}\n\n${media.length ? `${media.length} attachment(s). ` : ''}See Admin → Safety → Tickets.`).catch(() => {})
    res.json({ ok: true, id })
  })
  app.get('/api/support/mine', requireAuth, async (req, res) => {
    const rows = await q.all('SELECT * FROM support_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 30', req.userId)
    res.json({ tickets: rows.map(ticketOut) })
  })
  app.get('/api/admin/tickets', requireAuth, requireAdmin, async (req, res) => {
    const status = req.query.status === 'fixed' ? 'fixed' : 'open'
    const rows = await q.all("SELECT * FROM support_requests WHERE COALESCE(status, 'open') = ? ORDER BY created_at DESC LIMIT 200", status)
    const out = await Promise.all(rows.map(async (r) => ({ ...ticketOut(r), user: r.user_id ? publicUser(await getUserById(r.user_id)) : null })))
    const open = await q.get("SELECT COUNT(*)::int AS n FROM support_requests WHERE COALESCE(status, 'open') = 'open'")
    res.json({ tickets: out, open: open?.n || 0 })
  })
  app.post('/api/admin/tickets/:id', requireAuth, requireAdmin, async (req, res) => {
    const row = await q.get('SELECT * FROM support_requests WHERE id = ?', String(req.params.id).slice(0, 40))
    if (!row) return err(res, 404, 'Ticket not found.')
    const fixed = req.body?.status === 'fixed'
    const reply = clip(req.body?.reply, 1000)
    await q.run('UPDATE support_requests SET status = ?, reply = ?, fixed_at = ? WHERE id = ?', fixed ? 'fixed' : 'open', reply, fixed ? now() : null, row.id)
    if (fixed && row.user_id && (row.status || 'open') !== 'fixed') {
      await notice(row.user_id, { title: row.kind === 'problem' ? 'The problem you reported is fixed' : 'We’ve answered your message', body: [`You wrote: “${clip(row.body, 140)}”`, reply].filter(Boolean).join('\n\n'), link: '/settings/help' })
    }
    await audit(req, fixed ? 'ticket.fixed' : 'ticket.reopened', row.id)
    res.json({ ok: true })
  })

  // ── Notices ──
  app.get('/api/notices', requireAuth, async (req, res) => {
    const rows = await q.all('SELECT * FROM notices WHERE user_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT 50', req.userId, Number(req.userRow.notifications_cleared_at) || 0)
    res.json({ notices: rows.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, at: Number(n.created_at), read: !!n.read_at })) })
  })
  app.post('/api/notices/read', requireAuth, async (req, res) => {
    await q.run('UPDATE notices SET read_at = ? WHERE user_id = ? AND read_at IS NULL', now(), req.userId)
    res.json({ ok: true })
  })

  // ── Verification requests (Nuel, Dec 6–14) ──
  // A short application, no mandatory ID. Types: general (account),
  // business, pro (a trade; licensed trades must attach a document),
  // community, event. Admins approve, decline or ask for more; every
  // decision is logged and the person is told. Documents are private to
  // admins and dropped once decided.
  const TYPES = ['account', 'business', 'pro', 'community', 'event']
  const LICENSED = /electric|medic|doctor|nurse|pharm|law|legal|driv|gas|engineer|architect|account/i
  app.get('/api/verification/requests/mine', requireAuth, async (req, res) => {
    const rows = await q.all('SELECT * FROM verification_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 20', req.userId)
    const me = await getUserById(req.userId)
    res.json({ requests: rows.map((r) => vreqOut(r, false)), verified: json(me?.verified_kinds) })
  })
  app.post('/api/verification/requests', requireAuth, async (req, res) => {
    // The ID check comes first (Nuel, Dec 24), where it's available.
    if (!req.userRow.id_verified) return err(res, 403, 'Do your ID check first, then ask for verification.', { code: 'id_first' })
    const b = req.body || {}
    const type = TYPES.includes(b.type) ? b.type : null
    if (!type) return err(res, 400, 'Pick what you want verified.')
    const why = clip(b.why, 1000)
    if (why.length < 20) return err(res, 400, 'Tell us a little more about why (a couple of sentences).')
    const links = (Array.isArray(b.links) ? b.links : []).map((l) => clip(l, 300)).filter((l) => /^https?:\/\/\S+\.\S+/.test(l)).slice(0, 5)
    let targetId = ''
    if (type === 'community' || type === 'event') {
      targetId = clip(b.targetId, 80)
      const table = type === 'community' ? 'communities' : 'events'
      const owner = type === 'community'
        ? await q.get("SELECT 1 FROM memberships WHERE community_id = ? AND user_id = ? AND role IN ('owner', 'admin')", targetId, req.userId)
        : await q.get('SELECT 1 FROM events WHERE id = ? AND creator_id = ?', targetId, req.userId)
      if (!(await q.get(`SELECT 1 FROM ${table} WHERE id = ?`, targetId))) return err(res, 404, `That ${type} wasn’t found.`)
      if (!owner) return err(res, 403, `Only the ${type}’s owner can ask for this.`)
    }
    const profession = type === 'pro' ? clip(b.profession, 80) : ''
    if (type === 'pro' && profession.length < 2) return err(res, 400, 'Say which trade or profession.')
    const document = typeof b.document === 'string' && isStoredLink(b.document) ? b.document : ''
    if (type === 'pro' && LICENSED.test(profession) && !document) return err(res, 400, `${profession} needs a licence or certificate. Attach a photo of it.`, { code: 'document_required' })
    if (await q.get("SELECT 1 FROM verification_requests WHERE user_id = ? AND type = ? AND COALESCE(target_id, '') = ? AND status IN ('pending', 'more')", req.userId, type, targetId)) {
      return err(res, 400, 'You already have a request for this waiting. We’ll get back to you.')
    }
    const id = uid('vr')
    await q.run('INSERT INTO verification_requests (id, user_id, type, target_id, profession, why, links, document, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, req.userId, type, targetId, profession, why, JSON.stringify(links), document, 'pending', now())
    guard.sendMail(teamEmail(), `Verification request: ${req.userRow.name} (${type})`, `${req.userRow.name} asked for ${type} verification${profession ? ` as ${profession}` : ''}.\n\n“${why}”\n\nReview it in Admin → Safety → Verification.`).catch(() => {})
    res.json({ request: vreqOut(await q.get('SELECT * FROM verification_requests WHERE id = ?', id), false) })
  })
  app.get('/api/admin/verification', requireAuth, requireAdmin, async (req, res) => {
    const rows = await q.all("SELECT * FROM verification_requests ORDER BY (status IN ('pending', 'more')) DESC, created_at DESC LIMIT 200")
    res.json({ requests: await Promise.all(rows.map(async (r) => ({ ...vreqOut(r, true), user: publicUser(await getUserById(r.user_id)), profileUrl: `/profile/${r.user_id}` }))) })
  })
  app.post('/api/admin/verification/:id', requireAuth, requireAdmin, async (req, res) => {
    const r = await q.get('SELECT * FROM verification_requests WHERE id = ?', String(req.params.id).slice(0, 40))
    if (!r) return err(res, 404, 'Request not found.')
    const decision = req.body?.decision
    if (!['approve', 'decline', 'more'].includes(decision)) return err(res, 400, 'Approve, decline or ask for more.')
    const note = clip(req.body?.note, 500)
    if (decision !== 'approve' && note.length < 3) return err(res, 400, 'Say why, or what you need, so they know.')
    const status = decision === 'approve' ? 'approved' : decision === 'decline' ? 'declined' : 'more'
    // Documents are only kept while a decision is open.
    await q.run('UPDATE verification_requests SET status = ?, note = ?, decided_at = ?, decided_by = ?, document = ? WHERE id = ?',
      status, note, now(), req.userId, decision === 'more' ? r.document : '', r.id)
    if (decision === 'approve') {
      if (r.type === 'community') await q.run('UPDATE communities SET verified = 1 WHERE id = ?', r.target_id)
      else if (r.type === 'event') await q.run('UPDATE events SET verified = 1 WHERE id = ?', r.target_id)
      else {
        const u = await getUserById(r.user_id)
        const kinds = json(u?.verified_kinds).filter((k) => (r.type === 'pro' ? !String(k).startsWith('pro:') : k !== r.type))
        kinds.push(r.type === 'pro' ? `pro:${r.profession}` : r.type)
        await q.run('UPDATE users SET verified_kinds = ? WHERE id = ?', JSON.stringify(kinds), r.user_id)
      }
    }
    const what = r.type === 'pro' ? `Verified Pro (${r.profession})` : { account: 'account', business: 'business', community: 'community', event: 'event' }[r.type] + ' verification'
    await notice(r.user_id, {
      title: decision === 'approve' ? `You’re verified: ${what}` : decision === 'decline' ? `Your ${what} request wasn’t approved` : `We need a little more for your ${what} request`,
      body: decision === 'approve' ? 'The badge now shows on your profile.' : note,
      link: '/settings/verification',
    })
    await audit(req, `verification.${decision}`, `${r.type} ${r.user_id}${note ? `: ${note}` : ''}`)
    res.json({ ok: true })
  })

  // ── Policies and limits (Nuel, Dec 11) ──
  app.get('/api/policies', async (_req, res) => {
    const rows = await q.all('SELECT * FROM policies ORDER BY id')
    const have = new Map(rows.map((r) => [r.id, r]))
    res.json({ policies: DEFAULT_POLICIES.map(([id, title, body]) => have.get(id) || { id, title, body, version: 0, updated_at: null }).concat(rows.filter((r) => !DEFAULT_POLICIES.some(([id]) => id === r.id)))
      .map((p) => ({ id: p.id, title: p.title, body: p.body, version: Number(p.version) || 0, updatedAt: p.updated_at ? Number(p.updated_at) : null })) })
  })
  app.put('/api/admin/policies/:id', requireAuth, requireAdmin, async (req, res) => {
    const { isFounder } = await import('./founder.js')
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change the policies.')
    const id = clip(req.params.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '')
    const title = clip(req.body?.title, 120)
    const body = clip(req.body?.body, 20000)
    if (!id || title.length < 3) return err(res, 400, 'Give the policy a title.')
    await q.run(`INSERT INTO policies (id, title, body, version, updated_at, updated_by) VALUES (?, ?, ?, 1, ?, ?)
      ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body, version = policies.version + 1, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by`, id, title, body, now(), req.userId)
    await audit(req, 'policy.update', id)
    res.json({ ok: true })
  })
  app.get('/api/admin/limits', requireAuth, requireAdmin, (_req, res) => res.json({ limits: LIMITS.map(([name, value]) => ({ name, value })) }))

  // ── Archive (Keep Active) ──
  app.get('/api/posts/archive/mine', requireAuth, async (req, res) => {
    const rows = await q.all('SELECT id, title, body, created_at, active_until FROM posts WHERE author_id = ? AND hidden = ? ORDER BY created_at DESC LIMIT 100', req.userId, ARCHIVED)
    res.json({ posts: rows.map((p) => ({ id: p.id, title: p.title, body: clip(p.body, 200), createdAt: Number(p.created_at), endedAt: Number(p.active_until) })) })
  })
  app.post('/api/posts/:id/restore', requireAuth, async (req, res) => {
    const p = await q.get('SELECT id, author_id, hidden FROM posts WHERE id = ?', String(req.params.id).slice(0, 80))
    if (!p || p.author_id !== req.userId) return err(res, 404, 'Post not found.')
    if (Number(p.hidden) !== ARCHIVED) return err(res, 400, 'That post isn’t in your archive.')
    await q.run('UPDATE posts SET hidden = 0, expiry_noticed = 0, active_until = ? WHERE id = ?', now() + (await entitlementsFor(req.userRow)).postDays * DAY, p.id)
    res.json({ ok: true, activeUntil: now() + POST_LIFESPAN_DAYS * DAY })
  })
  // Renew one that's still up, so it never leaves (Nuel's launch list, Dec
  // 27: "Keep Active renewals"). Part of the paid plans.
  app.post('/api/posts/:id/renew', requireAuth, async (req, res) => {
    const p = await q.get('SELECT id, author_id, hidden, active_until FROM posts WHERE id = ?', String(req.params.id).slice(0, 80))
    if (!p || p.author_id !== req.userId) return err(res, 404, 'Post not found.')
    const has = await entitlementsFor(req.userRow)
    if (Number(p.hidden) || !p.active_until) return err(res, 400, 'This post doesn’t have an end date to renew.')
    // Without a plan, a Keep Active reward does it once (server/journey.js).
    if (!has.renewPosts && !(await useCredit(req.userId, 'keep', 'A post'))) return err(res, 403, 'Renewing a post comes with a paid plan. See Settings → Subscription & Plans. You can still bring a post back from your archive for free.', { code: 'plan_limit' })
    const activeUntil = Math.max(Number(p.active_until), now() + has.postDays * DAY)
    await q.run('UPDATE posts SET active_until = ?, expiry_noticed = 0 WHERE id = ?', activeUntil, p.id)
    res.json({ ok: true, activeUntil })
  })
}

const ticketOut = (r) => ({ id: r.id, kind: r.kind, body: r.body, page: r.page || '', media: json(r.media), status: r.status || 'open', reply: r.reply || '', createdAt: Number(r.created_at), fixedAt: r.fixed_at ? Number(r.fixed_at) : null })
const vreqOut = (r, admin) => ({
  id: r.id, type: r.type, targetId: r.target_id || '', profession: r.profession || '', why: r.why, links: json(r.links),
  status: r.status, note: r.note || '', createdAt: Number(r.created_at), decidedAt: r.decided_at ? Number(r.decided_at) : null,
  ...(admin ? { document: r.document || '' } : { hasDocument: !!r.document }),
})
