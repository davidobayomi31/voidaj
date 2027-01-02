// ── Emails to a group of members (Nuel, Dec 27) ───────────────────────
// Founders write one, see it, send themselves a test, then send it now, at a
// time, or by itself some days after someone joins or goes quiet.
//
// Two kinds. "News" goes only to people who turned News and offers on in
// Settings, and each has a link to stop. "Important" goes to everyone in the
// group, for things people have to know (a change to the terms, a fault):
// never offers. Nobody gets the same one twice, and group emails leave room
// in the day's allowance for sign-in codes.
import crypto from 'crypto'
import dns from 'dns/promises'
import { waitUntil } from '@vercel/functions'
import q, { transaction } from './db.js'
import { realUser } from './samples.js'
import { requireAuth } from './auth.js'
import * as guard from './guard.js'
import { isFounder, audit } from './founder.js'
import { noticeEmail } from './email-templates.js'
import { wantsEmail, offLink, offHeaders } from './email-choices.js'
import { activePlan } from './plan-time.js'
import { onCron } from './payments.js'

const now = () => Date.now()
const DAY = 86400000
const uid = (p) => `${p}-${crypto.randomBytes(6).toString('hex')}`
const clip = (s, n) => String(s ?? '').trim().slice(0, n)
const json = (v, d) => { try { return JSON.parse(v) ?? d } catch { return d } }
export const GROUPS = {
  all: ['Everyone', ''],
  basic: ['On Basic', '', (u) => [null, undefined, '', 'basic'].includes(activePlan(u).plan)],
  paid: ['On a paid plan', '', (u) => ![null, undefined, '', 'basic'].includes(activePlan(u).plan)],
  business: ['Has a business page', 'AND EXISTS (SELECT 1 FROM businesses b WHERE b.owner_id = u.id)'],
  hosts: ['Has made an event', 'AND EXISTS (SELECT 1 FROM events e WHERE e.creator_id = u.id)'],
  owners: ['Owns a community', "AND EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id AND m.role = 'owner')"],
  new: ['Joined in the last 30 days', 'AND u.created_at > $now - 2592000000'],
  quiet: ['Not seen for 30 days', 'AND COALESCE(u.last_seen_at, u.created_at) < $now - 2592000000'],
}
const TRIGGERS = ['joined', 'quiet']
const START = { most: 50 }
const settings = async () => ({ ...START, ...json((await q.get("SELECT value FROM site_settings WHERE id = 'mailings'"))?.value, {}) })

// Who it would go to now.
async function people(m, extra = '', args = []) {
  const a = m.audience
  const where = [GROUPS[a.group]?.[1] || '', a.country ? 'AND u.country = ?' : '', a.city ? 'AND LOWER(TRIM(u.city)) = LOWER(?)' : ''].join(' ').replaceAll('$now', String(now()))
  const rows = await q.all(`SELECT u.id, u.name, u.email, u.settings, u.deleted_at, u.suspended_at, u.is_seed, u.plan, u.plan_until, u.plan_queue FROM users u
    WHERE u.deleted_at IS NULL AND u.suspended_at IS NULL AND COALESCE(u.email, '') <> '' AND u.email_confirmed_at IS NOT NULL AND ${realUser('u')} ${where} ${extra} ORDER BY u.created_at`,
    ...[a.country, a.city].filter(Boolean), ...args)
  const fits = GROUPS[a.group]?.[2]
  return rows.filter((u) => can(u, m) && (!fits || fits(u)))
}
const can = (u, m) => (m.kind === 'news' ? wantsEmail(u, 'news') : wantsEmail(u))
const read = (r) => r && ({ ...r, audience: json(r.audience, {}), send_at: r.send_at ? Number(r.send_at) : null })
export function build(m, u) {
  const news = m.kind === 'news'
  return noticeEmail({ subject: m.subject, name: u.name, heading: m.heading || m.subject, preheader: m.preheader, paragraphs: m.body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean), button: m.link ? { label: m.link_label || 'Open VOIDAJ', url: m.link } : null, off: news ? offLink(u.id, 'news') : '' })
}

// ── Sending ──
// Started: the list of people is fixed, so a slow send can stop and carry on.
async function start(id) {
  const m = read(await q.get("SELECT * FROM mailings WHERE id = ? AND status IN ('draft', 'scheduled')", id))
  if (!m) return
  const list = await people(m)
  await transaction(async (t) => {
    const mine = await t.run("UPDATE mailings SET status = 'sending', started_at = ? WHERE id = ? AND status IN ('draft', 'scheduled')", now(), id)
    if (!mine.changes) return
    for (let i = 0; i < list.length; i += 500) await add(t, id, list.slice(i, i + 500))
  })
}
const add = (t, id, users) => t.run(`INSERT INTO mailing_sends (mailing_id, user_id, status, at) VALUES ${users.map(() => "(?, ?, 'waiting', ?)").join(', ')} ON CONFLICT DO NOTHING`, ...users.flatMap((u) => [id, u.id, now()]))
const today = async () => (await q.get("SELECT COUNT(*)::int AS n FROM mailing_sends WHERE sent_at > ?", now() - DAY)).n

// Send what's due, for at most `ms`. Two runs at once never take the same person.
export async function runMailings(ms = 40000) {
  const until = now() + ms
  for (const m of await q.all("SELECT id FROM mailings WHERE status = 'scheduled' AND send_at <= ?", now())) await start(m.id)
  // The ones that send themselves: only people who got there in the last few
  // days, so switching one on never writes to everyone from years ago.
  for (const r of await q.all("SELECT * FROM mailings WHERE status = 'auto'")) {
    const m = read(r)
    const col = m.trigger_on === 'joined' ? 'u.created_at' : 'COALESCE(u.last_seen_at, u.created_at)'
    const end = now() - m.trigger_days * DAY
    const list = await people(m, `AND ${col} BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM mailing_sends s WHERE s.mailing_id = ? AND s.user_id = u.id)`, [end - 3 * DAY, end, m.id])
    if (list.length) await add(q, m.id, list.slice(0, 500))
  }
  // A send that broke off half way isn't tried again: once too few is better
  // than twice.
  await q.run("UPDATE mailing_sends SET status = 'unknown' WHERE status = 'taken' AND at < ?", now() - 15 * 60000)
  const { most } = await settings()
  let sent = 0
  for (const r of await q.all("SELECT * FROM mailings WHERE status IN ('sending', 'auto') ORDER BY started_at NULLS LAST")) {
    const m = read(r)
    while (now() < until) {
      const room = Math.min(50, most - await today())
      if (room <= 0) return sent
      if (!['sending', 'auto'].includes((await q.get('SELECT status FROM mailings WHERE id = ?', m.id))?.status)) break
      const taken = await q.all(`UPDATE mailing_sends SET status = 'taken', at = ?, sent_at = ? WHERE (mailing_id, user_id) IN (SELECT mailing_id, user_id FROM mailing_sends WHERE mailing_id = ? AND status = 'waiting' ORDER BY at, user_id LIMIT ? FOR UPDATE SKIP LOCKED) RETURNING user_id`, now(), now(), m.id, room)
      if (!taken.length) {
        if (m.status === 'sending') await q.run("UPDATE mailings SET status = 'sent', finished_at = ? WHERE id = ? AND status = 'sending' AND NOT EXISTS (SELECT 1 FROM mailing_sends WHERE mailing_id = ? AND status IN ('waiting', 'taken'))", now(), m.id, m.id)
        break
      }
      // Asked again now: someone may have said stop, or left, since it started.
      const ids = taken.map((t) => t.user_id)
      const users = (await q.all('SELECT * FROM users WHERE id = ANY(?)', ids)).filter((u) => can(u, m))
      const skipped = ids.filter((id) => !users.some((u) => u.id === id))
      if (skipped.length) await q.run("UPDATE mailing_sends SET status = 'skipped', sent_at = NULL WHERE mailing_id = ? AND user_id = ANY(?)", m.id, skipped)
      if (!users.length) continue
      const out = await guard.sendMany(users.map((u) => { const mail = build(m, u); return { to: u.email, ...mail, headers: m.kind === 'news' ? offHeaders(u.id, 'news') : undefined } }), `${m.id}-${users[0].id}`)
      // The email service said no: they wait for the next try. No answer at
      // all: they may have it, so they aren't written to again.
      if (!out.ids) {
        await q.run(`UPDATE mailing_sends SET status = ?${out.refused ? ', sent_at = NULL' : ''} WHERE mailing_id = ? AND user_id = ANY(?)`, out.refused ? 'waiting' : 'unknown', m.id, users.map((u) => u.id))
        return sent
      }
      for (let i = 0; i < users.length; i++) await q.run("UPDATE mailing_sends SET status = 'sent', resend_id = ? WHERE mailing_id = ? AND user_id = ?", out.ids[i] || null, m.id, users[i].id)
      sent += users.length
    }
  }
  return sent
}
const soon = () => waitUntil(runMailings().catch((e) => console.error('[mailings]', e.message)))

// ── What happened to each one, told by Resend (needs RESEND_WEBHOOK_SECRET) ──
const secret = () => (process.env.RESEND_WEBHOOK_SECRET || '').trim()
export function signed(req) {
  const id = req.get('svix-id'), at = req.get('svix-timestamp'), given = String(req.get('svix-signature') || '')
  if (!secret() || !id || !at || !req.rawBody || Math.abs(now() / 1000 - Number(at)) > 300) return false
  const good = crypto.createHmac('sha256', Buffer.from(secret().replace(/^whsec_/, ''), 'base64')).update(`${id}.${at}.${req.rawBody}`).digest()
  return given.split(' ').some((s) => { const b = Buffer.from(s.replace(/^v1,/, ''), 'base64'); return b.length === good.length && crypto.timingSafeEqual(b, good) })
}
const TOLD = { 'email.delivered': 'delivered', 'email.bounced': 'bounced', 'email.complained': 'complained' }

// Whether other mail services can tell our emails are really from us.
async function domainCheck() {
  const domain = (/@([a-z0-9.-]+)/i.exec(process.env.EMAIL_FROM || 'hello@voidaj.com')?.[1] || 'voidaj.com').toLowerCase()
  const has = async (name, test) => { try { return (await Promise.race([dns.resolveTxt(name), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 3000).unref?.())])).some((t) => test.test(t.join(''))) } catch (e) { return ['ENOTFOUND', 'ENODATA'].includes(e.code) ? false : null } }
  const [spf, spfRoot, dkim, dmarc] = await Promise.all([has(`send.${domain}`, /^v=spf1/i), has(domain, /^v=spf1.*(resend|amazonses)/i), has(`resend._domainkey.${domain}`, /p=/), has(`_dmarc.${domain}`, /^v=DMARC1/i)])
  return { domain, spf: spf || spfRoot || (spf === null ? null : false), dkim, dmarc }
}

export function mailingRoutes(app, { err, requireAdmin }) {
  onCron(() => runMailings())

  app.post('/api/resend/webhook', async (req, res) => {
    if (!signed(req)) return res.status(401).end()
    const status = TOLD[req.body?.type], id = String(req.body?.data?.email_id || '')
    if (status && id) {
      const row = await q.get('SELECT * FROM mailing_sends WHERE resend_id = ?', id)
      if (row && !(status === 'delivered' && row.status !== 'sent')) await q.run('UPDATE mailing_sends SET status = ? WHERE resend_id = ?', status, id)
      // Marked as spam: they don't want news from us.
      if (row && status === 'complained') {
        const u = await q.get('SELECT settings FROM users WHERE id = ?', row.user_id)
        const s = json(u?.settings || '{}', {})
        await q.run('UPDATE users SET settings = ? WHERE id = ?', JSON.stringify({ ...s, email: { ...s.email, news: false } }), row.user_id)
      }
    }
    res.json({ ok: true })
  })

  const founder = (req, res) => (isFounder(req.userRow) ? true : (err(res, 403, 'Only founders can email members.'), false))
  const view = async (req) => {
    const rows = await q.all("SELECT * FROM mailings ORDER BY created_at DESC LIMIT 100")
    const counts = {}
    for (const r of await q.all('SELECT mailing_id, status, COUNT(*)::int AS n FROM mailing_sends GROUP BY mailing_id, status')) (counts[r.mailing_id] ??= {})[r.status] = r.n
    return {
      founder: isFounder(req.userRow), ready: guard.emailReady(), tracking: !!secret(), ...await settings(), today: await today(),
      month: (await q.get('SELECT COUNT(*)::int AS n FROM mailing_sends WHERE sent_at > ?', now() - 30 * DAY)).n,
      groups: Object.entries(GROUPS).map(([id, [label]]) => ({ id, label })),
      mailings: rows.map(read).map((m) => ({ id: m.id, kind: m.kind, subject: m.subject, heading: m.heading, preheader: m.preheader, body: m.body, link: m.link, linkLabel: m.link_label, audience: m.audience, status: m.status, sendAt: m.send_at, triggerOn: m.trigger_on, triggerDays: m.trigger_days, startedAt: m.started_at ? Number(m.started_at) : null, counts: counts[m.id] || {} })),
    }
  }
  function clean(b) {
    const link = clip(b?.link, 300)
    const m = {
      kind: b?.kind === 'important' ? 'important' : 'news', subject: clip(b?.subject, 120).replace(/[\r\n]+/g, ' '), heading: clip(b?.heading, 120), preheader: clip(b?.preheader, 140), body: clip(b?.body, 5000),
      link: link.startsWith('/') && !link.startsWith('//') ? `https://voidaj.com${link}` : link, link_label: clip(b?.linkLabel, 40),
      audience: { group: GROUPS[b?.audience?.group] ? b.audience.group : 'all', country: /^[A-Z]{2}$/.test(b?.audience?.country || '') ? b.audience.country : '', city: clip(b?.audience?.city, 60) },
      trigger_on: TRIGGERS.includes(b?.triggerOn) ? b.triggerOn : '', trigger_days: Math.max(0, Math.min(365, Math.round(Number(b?.triggerDays) || 0))),
    }
    if (!m.subject) return 'Write a subject first.'
    if (!m.body) return 'Write the email first.'
    if (m.link && !/^https:\/\/[^\s"<>]+$/.test(m.link)) return 'The link has to start with https:// or /.'
    // Writing to people who went quiet is asking them back: that's news.
    if (m.trigger_on === 'quiet') { m.kind = 'news'; if (m.trigger_days < 7) return 'Wait at least 7 quiet days before writing.' }
    return m
  }
  const FIELDS = ['kind', 'subject', 'heading', 'preheader', 'body', 'link', 'link_label', 'audience', 'trigger_on', 'trigger_days']
  const values = (m) => FIELDS.map((f) => (f === 'audience' ? JSON.stringify(m.audience) : m[f]))
  const draft = (id) => q.get("SELECT * FROM mailings WHERE id = ? AND status IN ('draft', 'template', 'stopped')", id)

  app.get('/api/admin/mailings', requireAuth, requireAdmin, async (req, res) => (founder(req, res) ? res.json(await view(req)) : null))
  app.get('/api/admin/mailings/domain', requireAuth, requireAdmin, async (req, res) => (founder(req, res) ? res.json(await domainCheck()) : null))
  app.put('/api/admin/mailings/settings', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    const most = Math.max(0, Math.min(20000, Math.round(Number(req.body?.most) || 0)))
    await q.run("INSERT INTO site_settings (id, value) VALUES ('mailings', ?) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value", JSON.stringify({ most }))
    await audit(q, req, 'mailing.settings', `${most} a day`)
    res.json(await view(req))
  })
  // How it looks and how many it reaches, as it's being written.
  app.post('/api/admin/mailings/preview', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    const m = clean(req.body)
    if (typeof m === 'string') return err(res, 400, m)
    const everyone = await people({ ...m, kind: 'important' })
    res.json({ ...build(m, req.userRow), people: m.kind === 'news' ? (await people(m)).length : everyone.length, group: everyone.length })
  })
  app.post('/api/admin/mailings', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    const m = clean(req.body)
    if (typeof m === 'string') return err(res, 400, m)
    const status = req.body?.template ? 'template' : 'draft'
    const id = uid('ml')
    await q.run(`INSERT INTO mailings (id, status, created_by, created_at, ${FIELDS.join(', ')}) VALUES (?, ?, ?, ?, ${FIELDS.map(() => '?').join(', ')})`, id, status, req.userId, now(), ...values(m))
    await audit(q, req, 'mailing.save', m.subject)
    res.json({ ...await view(req), id })
  })
  app.put('/api/admin/mailings/:id', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    const was = await draft(req.params.id)
    if (!was || was.status === 'stopped') return err(res, 409, 'This one has already gone out or is set to go. Copy it instead.')
    const m = clean(req.body)
    if (typeof m === 'string') return err(res, 400, m)
    await q.run(`UPDATE mailings SET ${FIELDS.map((f) => `${f} = ?`).join(', ')} WHERE id = ? AND status IN ('draft', 'template')`, ...values(m), was.id)
    res.json({ ...await view(req), id: was.id })
  })
  // Only ever to the founder who asked.
  app.post('/api/admin/mailings/:id/test', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    const m = read(await q.get('SELECT * FROM mailings WHERE id = ?', req.params.id))
    if (!m) return err(res, 404, 'That email isn’t there any more.')
    if (await guard.over(`mail-test:${req.userId}`, { max: 10, windowMs: DAY })) return err(res, 429, 'That’s ten tests today. Try again tomorrow.')
    await guard.record(`mail-test:${req.userId}`)
    const mail = build(m, req.userRow)
    const { sent } = await guard.sendMail(req.userRow.email, `[Test] ${mail.subject}`, mail.text, mail.html)
    if (!sent) return err(res, 502, guard.emailReady() ? 'The email service didn’t take it. Try again in a minute.' : 'Email isn’t set up here.')
    res.json({ ok: true })
  })
  // `expect` is the number they were shown when they said yes. If it would go
  // to more people than that, they're asked again.
  app.post('/api/admin/mailings/:id/send', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    const m = read(await q.get("SELECT * FROM mailings WHERE id = ? AND status = 'draft'", req.params.id))
    if (!m) return err(res, 409, 'This one has already gone out or is set to go.')
    if (!guard.emailReady()) return err(res, 503, 'Email isn’t set up here yet.')
    const at = Number(req.body?.at) || 0
    if (m.trigger_on) {
      await q.run("UPDATE mailings SET status = 'auto', started_at = ? WHERE id = ? AND status = 'draft'", now(), m.id)
      await audit(q, req, 'mailing.auto', m.subject)
      return res.json(await view(req))
    }
    const n = (await people(m)).length
    if (!n) return err(res, 400, m.kind === 'news' ? 'Nobody in this group has news emails on.' : 'Nobody is in this group.')
    if (!(Number(req.body?.expect) >= n)) return err(res, 409, `This now goes to ${n} ${n === 1 ? 'person' : 'people'}. Check and send again.`, { code: 'count_changed', people: n })
    if (at && (at < now() - 60000 || at > now() + 90 * DAY)) return err(res, 400, 'Pick a time in the next 90 days.')
    if (at > now()) await q.run("UPDATE mailings SET status = 'scheduled', send_at = ? WHERE id = ? AND status = 'draft'", at, m.id)
    else { await start(m.id); soon() }
    await audit(q, req, at > now() ? 'mailing.schedule' : 'mailing.send', `${m.subject} (${n} people)`)
    res.json(await view(req))
  })
  // Stops the rest. What already went can't be called back.
  app.post('/api/admin/mailings/:id/stop', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    const m = await q.get('SELECT * FROM mailings WHERE id = ?', req.params.id)
    if (!m || !['scheduled', 'sending', 'auto'].includes(m.status)) return err(res, 409, 'It isn’t waiting to go out.')
    await q.run('UPDATE mailings SET status = ?, send_at = NULL WHERE id = ? AND status = ?', m.status === 'sending' ? 'stopped' : 'draft', m.id, m.status)
    await q.run("DELETE FROM mailing_sends WHERE mailing_id = ? AND status = 'waiting'", m.id)
    await audit(q, req, 'mailing.stop', m.subject)
    res.json(await view(req))
  })
  app.delete('/api/admin/mailings/:id', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    const { changes } = await q.run("DELETE FROM mailings WHERE id = ? AND status IN ('draft', 'template') AND NOT EXISTS (SELECT 1 FROM mailing_sends s WHERE s.mailing_id = mailings.id)", req.params.id)
    if (!changes) return err(res, 409, 'Emails that went out stay in the list, so there’s a record.')
    await audit(q, req, 'mailing.delete', req.params.id)
    res.json(await view(req))
  })
}
