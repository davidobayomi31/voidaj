// ── Notifications someone controls (Nuel, Dec 27) ─────────────────────
// Phone and computer notifications by kind, quiet hours, pausing, muting a
// community or event, a daily or weekly summary email, reminders before an
// event, and clearing the list. Founders choose which kinds exist and how a
// new member starts. Phone notifications need keys (server/web-push.js).
import { waitUntil } from '@vercel/functions'
import { eventOpenSql } from './post-access.js'
import q, { getUserById, readSettings, DEFAULT_SETTINGS } from './db.js'
import { requireAuth } from './auth.js'
import * as guard from './guard.js'
import { ALERT_KINDS, EMAIL_CHOICES, QUIET, SUMMARIES, TIME, clockIn, isQuiet } from '../src/alertKinds.js'
import { cleanSub, pushKey, pushReady, sendPush } from './web-push.js'
import { wantsEmail, offLink, offHeaders } from './email-choices.js'
import { noticeEmail } from './email-templates.js'
import { muteOf } from './privacy.js'
import { isFounder, audit } from './founder.js'
import { onCron } from './payments.js'

const now = () => Date.now()
const DAY = 86400000
const KIND = new Set(ALERT_KINDS.map(([id]) => id))

// ── What founders set ──
// Kept for half a minute, and read before every request so the plain
// functions below can use it without waiting.
const START = { kinds: Object.fromEntries(ALERT_KINDS.map(([id, , , on]) => [id, { on: true, start: on }])), emails: { ...Object.fromEntries(EMAIL_CHOICES.map(([id]) => [id, true])), summary: true } }
let config = START, readAt = 0
async function refresh(fresh = false) {
  if (!fresh && readAt > now() - 30000) return config
  readAt = now()
  try {
    const saved = JSON.parse((await q.get("SELECT value FROM site_settings WHERE id = 'alerts'"))?.value || '{}')
    config = { kinds: Object.fromEntries(Object.entries(START.kinds).map(([id, k]) => [id, { ...k, ...saved.kinds?.[id] }])), emails: { ...START.emails, ...saved.emails } }
  } catch (e) { console.error('[alerts]', e.message) }
  return config
}
export const emailKindOn = (kind) => config.emails[kind] !== false

// ── What a member sets (part of their settings; see cleanSettings) ──
const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x.length <= 80))].slice(0, 500) : null)
export function cleanAlerts(input, next) {
  if (input.push && typeof input.push === 'object') {
    next.push = { ...next.push }
    for (const k of KIND) if (typeof input.push[k] === 'boolean') next.push[k] = input.push[k]
  }
  if (input.quiet && typeof input.quiet === 'object') {
    next.quiet = { ...QUIET, ...next.quiet }
    if (typeof input.quiet.on === 'boolean') next.quiet.on = input.quiet.on
    for (const k of ['from', 'to']) if (TIME.test(input.quiet[k])) next.quiet[k] = input.quiet[k]
  }
  if (Number.isFinite(input.pauseUntil)) next.pauseUntil = Math.max(0, Math.min(Math.round(input.pauseUntil), now() + 31 * DAY))
  if (SUMMARIES.includes(input.summary)) next.summary = input.summary
  if (typeof input.sound === 'boolean') next.sound = input.sound
  if (typeof input.tz === 'string' && input.tz.length <= 60) { try { new Intl.DateTimeFormat('en', { timeZone: input.tz }); next.tz = input.tz } catch { /* not a real one */ } }
  if (input.mute && typeof input.mute === 'object') next.mute = { ...next.mute, ...Object.fromEntries(['communities', 'events'].map((k) => [k, ids(input.mute[k])]).filter(([, v]) => v)) }
  // Everything about being notified, back to how it was at the start. People,
  // communities and events they muted stay muted.
  if (input.alertsReset === true) {
    for (const k of ['push', 'quiet', 'pauseUntil', 'summary', 'sound']) delete next[k]
    next.notify = { ...DEFAULT_SETTINGS.notify }
    next.email = {}
  }
}
export const alertsOf = (row) => {
  const s = readSettings(row)
  return Object.fromEntries(ALERT_KINDS.map(([id]) => [id, config.kinds[id].on ? s.push?.[id] ?? config.kinds[id].start : false]))
}

// ── Sending one ──
// Never holds up or breaks what caused it. `from` is who did it.
export function push(userId, kind, message) {
  if (!pushReady()) return
  waitUntil(deliver(userId, kind, message).catch((e) => console.error('[push]', e.message)))
}
export async function deliver(userId, kind, { title, body = '', link = '/', from = null, tag = '', once = '' }) {
  if (!pushReady() || userId === from) return 0
  const subs = await q.all('SELECT * FROM push_subs WHERE user_id = ? ORDER BY created_at DESC LIMIT 10', userId)
  if (!subs.length) return 0
  await refresh()
  const user = await getUserById(userId)
  if (!user || user.deleted_at || user.suspended_at || !alertsOf(user)[kind]) return 0
  const s = readSettings(user)
  if (isQuiet(s, s.tz || 'Africa/Lagos')) return 0
  if (from && (await guard.eitherBlocked(userId, from) || await muteOf(userId, from))) return 0
  // Following and unfollowing over and over only counts once a day.
  if (once) {
    if (await guard.over(`push:${once}:${userId}`, { max: 1, windowMs: DAY })) return 0
    await guard.record(`push:${once}:${userId}`)
  }
  const data = { title: String(title).slice(0, 100), body: String(body).slice(0, 160), link, tag }
  let sent = 0
  await Promise.all(subs.map(async (sub) => {
    const r = await sendPush(sub, data, { urgent: kind === 'messages' })
    if (r === 'gone') await q.run('DELETE FROM push_subs WHERE endpoint = ?', sub.endpoint)
    if (r === 'sent') sent++
  }))
  return sent
}
// The same to several people (a group, or everyone going to an event).
export function pushAll(sql, args, kind, message, skip) {
  if (!pushReady()) return
  waitUntil((async () => {
    // Only people with a device signed up are worth looking at.
    const rows = await q.all(`SELECT DISTINCT p.user_id AS id FROM push_subs p WHERE p.user_id IN (${sql}) LIMIT 500`, ...args)
    for (let i = 0; i < rows.length; i += 20) await Promise.all(rows.slice(i, i + 20).map(async ({ id }) => (skip && await skip(id) ? 0 : deliver(id, kind, message))))
  })().catch((e) => console.error('[push]', e.message)))
}
export const mutedHere = (what, id) => async (userId) => (readSettings(await getUserById(userId)).mute?.[what] || []).includes(id)

// ── Reminders: once, the day before an event you said you're going to ──
export async function remindEvents(notice) {
  const day = (n) => new Date(now() + n * DAY).toISOString().slice(0, 10)
  const rows = await q.all(`SELECT r.user_id, e.id, e.title, e.date, e.time, e.venue FROM event_rsvps r JOIN events e ON e.id = r.event_id JOIN users u ON u.id = r.user_id
    WHERE r.status = 'going' AND r.reminded_at IS NULL AND e.date IN (?, ?) AND e.suspended_at IS NULL AND e.creator_id <> r.user_id
      AND u.deleted_at IS NULL AND u.suspended_at IS NULL AND r.created_at < ? AND ${eventOpenSql('e', 'r.user_id')} LIMIT 200`, day(0), day(1), now() - 3 * 3600000)
  let n = 0
  for (const r of rows) {
    const mine = await q.run('UPDATE event_rsvps SET reminded_at = ? WHERE event_id = ? AND user_id = ? AND reminded_at IS NULL', now(), r.id, r.user_id)
    if (!mine.changes) continue
    const s = readSettings(await getUserById(r.user_id))
    if (s.notify.events === false || s.mute?.events?.includes(r.id)) continue
    const when = new Date(`${r.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    await notice(r.user_id, { title: `Coming up: ${r.title}`, body: [`${when}${r.time ? ` at ${r.time}` : ''}`, r.venue].filter(Boolean).join(' · '), link: `/event/${r.id}`, email: false, alert: 'events' })
    n++
  }
  return n
}

// ── The daily or weekly email: only what they'd see in Notifications, only
// when there's something new, from 8 in the morning where they are ──
const WORDS = { comments: ['take on your posts', 'takes on your posts'], sparks: ['spark', 'sparks'], looms: ['loom', 'looms'], followers: ['new follower', 'new followers'], connections: ['new connection', 'new connections'], jobInterest: ['person interested in your jobs', 'people interested in your jobs'], joinRequests: ['person asking to join your community', 'people asking to join your community'], communityPosts: ['new post in your communities', 'new posts in your communities'] }
export async function sendSummaries(notificationsFor, at = now()) {
  await refresh()
  if (!emailKindOn('summary')) return 0
  const rows = await q.all("SELECT * FROM users WHERE summary_every IN ('daily', 'weekly') AND deleted_at IS NULL AND suspended_at IS NULL AND email IS NOT NULL AND COALESCE(summary_at, 0) < ? ORDER BY summary_at NULLS FIRST LIMIT 60", at - 20 * 3600000)
  let sent = 0
  for (const u of rows) {
    const s = readSettings(u)
    const clock = clockIn(s.tz || 'Africa/Lagos', at)
    const weekly = u.summary_every === 'weekly'
    if (clock.hour < 8 || (weekly && clock.weekday !== 'Mon') || Number(s.pauseUntil) > at || !wantsEmail(u, 'summary')) continue
    const last = Number(u.summary_at) || 0
    const mine = await q.run('UPDATE users SET summary_at = ? WHERE id = ? AND COALESCE(summary_at, 0) = ?', at, u.id, last)
    if (!mine.changes) continue
    const since = Math.max(last, at - (weekly ? 7 : 1) * DAY, Number(u.notifications_seen_at) || 0)
    const all = await notificationsFor(u.id)
    const unread = (await q.get('SELECT COUNT(*)::int AS n FROM dm_messages WHERE to_id = ? AND COALESCE(read, 0) = 0 AND created_at > ?', u.id, at - 30 * DAY)).n
    const lines = Object.entries(WORDS).map(([k, w]) => [(all[k] || []).filter((x) => Number(x.at) > since).length, w]).filter(([n]) => n).map(([n, w]) => `${n} ${w[n === 1 ? 0 : 1]}`)
    if (unread) lines.unshift(`${unread} unread ${unread === 1 ? 'message' : 'messages'}`)
    if (!lines.length) continue
    const mail = noticeEmail({ subject: weekly ? 'Your week on VOIDAJ' : 'Your day on VOIDAJ', name: u.name, heading: 'What you missed', paragraphs: [...lines, 'Open voidaj.com to see them.'], off: offLink(u.id, 'summary') })
    await guard.sendMail(u.email, mail.subject, mail.text, mail.html, offHeaders(u.id, 'summary')).catch(() => {})
    sent++
  }
  return sent
}

export function alertRoutes(app, { err, requireAdmin, notificationsFor, notice }) {
  onCron(() => remindEvents(notice))
  onCron(() => sendSummaries(notificationsFor))

  app.get('/api/push', requireAuth, async (req, res) => {
    const c = await refresh()
    const n = (await q.get('SELECT COUNT(*)::int AS n FROM push_subs WHERE user_id = ?', req.userId)).n
    // Muted ones by name, and unmutable even after they've gone.
    const mute = readSettings(req.userRow).mute
    const names = {}
    for (const [what, sql] of [['communities', 'SELECT id, name FROM communities WHERE id = ANY(?)'], ['events', 'SELECT id, title AS name FROM events WHERE id = ANY(?)']]) if (mute[what].length) for (const r of await q.all(sql, mute[what])) names[r.id] = r.name
    res.json({ names, key: pushReady() ? pushKey() : null, devices: n, kinds: alertsOf(req.userRow), off: ALERT_KINDS.map(([id]) => id).filter((id) => !c.kinds[id].on), emailsOff: Object.keys(c.emails).filter((k) => !c.emails[k]) })
  })
  // This device, for whoever is signed in on it now.
  app.post('/api/push', requireAuth, async (req, res) => {
    if (!pushReady()) return err(res, 503, 'Phone notifications aren’t switched on yet.')
    const s = cleanSub(req.body?.subscription)
    if (!s) return err(res, 400, 'This browser can’t get notifications.')
    await q.run(`INSERT INTO push_subs (endpoint, user_id, p256dh, auth, agent, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, agent = EXCLUDED.agent, created_at = EXCLUDED.created_at`,
      s.endpoint, req.userId, s.p256dh, s.auth, String(req.get('user-agent') || '').slice(0, 200), now())
    res.json({ ok: true })
  })
  // Not only for the person signed in: whoever holds the address is on that
  // device, and signing out has to stop it even if the session has ended.
  app.post('/api/push/off', async (req, res) => {
    await q.run('DELETE FROM push_subs WHERE endpoint = ?', String(req.body?.endpoint || '').slice(0, 1000))
    res.json({ ok: true })
  })
  app.post('/api/push/test', requireAuth, async (req, res) => {
    if (!pushReady()) return err(res, 503, 'Phone notifications aren’t switched on yet.')
    if (await guard.over(`push-test:${req.userId}`, { max: 5, windowMs: 3600000 })) return err(res, 429, 'That’s enough tests for now. Try again in an hour.')
    await guard.record(`push-test:${req.userId}`)
    const subs = await q.all('SELECT * FROM push_subs WHERE user_id = ? LIMIT 10', req.userId)
    const sent = (await Promise.all(subs.map((s) => sendPush(s, { title: 'VOIDAJ', body: 'Notifications work on this device.', link: '/settings/notifications', tag: 'test' })))).filter((r) => r === 'sent').length
    res.json({ sent })
  })
  app.post('/api/notifications/clear', requireAuth, async (req, res) => {
    await q.run('UPDATE users SET notifications_cleared_at = ?, notifications_seen_at = ? WHERE id = ?', now(), now(), req.userId)
    res.json({ ok: true })
  })

  // ── Founders ──
  const view = async (req) => ({
    founder: isFounder(req.userRow), ready: pushReady(), ...await refresh(true),
    devices: (await q.get('SELECT COUNT(*)::int AS n FROM push_subs')).n, people: (await q.get('SELECT COUNT(DISTINCT user_id)::int AS n FROM push_subs')).n,
    summaries: (await q.get("SELECT COUNT(*)::int AS n FROM users WHERE summary_every IN ('daily', 'weekly') AND deleted_at IS NULL")).n,
  })
  app.get('/api/admin/alerts', requireAuth, requireAdmin, async (req, res) => res.json(await view(req)))
  app.put('/api/admin/alerts', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change this.')
    const c = await refresh(true)
    const next = { kinds: {}, emails: {} }
    for (const id of KIND) for (const k of ['on', 'start']) next.kinds[id] = { ...(next.kinds[id] || c.kinds[id]), ...(typeof req.body?.kinds?.[id]?.[k] === 'boolean' ? { [k]: req.body.kinds[id][k] } : {}) }
    for (const k of Object.keys(START.emails)) next.emails[k] = typeof req.body?.emails?.[k] === 'boolean' ? req.body.emails[k] : c.emails[k]
    await q.run("INSERT INTO site_settings (id, value) VALUES ('alerts', ?) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value", JSON.stringify(next))
    await audit(q, req, 'alerts.save', JSON.stringify(req.body).slice(0, 280))
    res.json(await view(req))
  })
}
// Before every request, so the plain functions above are up to date.
export const alertsReady = (app) => app.use('/api', async (_req, _res, next) => { await refresh(); next() })
