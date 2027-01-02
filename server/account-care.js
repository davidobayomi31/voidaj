// ── Looking after your own account (Nuel, Dec 27: Deletion & Recovery) ──
//
// - Pause: hides an account without deleting it. Signing in brings it back.
// - Delete your account: it's hidden for up to 30 days and signing in keeps
//   it; after that it goes for good (or straight away, if you ask for that).
// - Recently deleted: posts, takes, communities, business pages and extra
//   profiles wait here before they're cleared. Restoring one puts back what
//   was there. How long each kind waits is a founder's setting.
//
// A deleted post or take stays in its table with a `hidden` number, which
// every list already leaves out. The others are taken out of their tables
// and kept as they were in recently_deleted.data, so nothing else on VOIDAJ
// has to remember to skip them.
import crypto from 'crypto'
import q, { transaction, getUserById } from './db.js'
import { titlesFor } from './post-access.js'
import { requireAuth, checkPassword, clearSession } from './auth.js'
import { roomFor } from './plans.js'
import { endRoomsOf } from './live.js'
import { onCron } from './payments.js'
import * as guard from './guard.js'
import { noticeEmail } from './email-templates.js'
import { IMAGE_PATH } from './storage.js'

const now = () => Date.now()
const DAY = 86400000
const uid = (p) => `${p}-${crypto.randomBytes(6).toString('hex')}`
const dayName = (t) => new Date(Number(t)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

// posts.hidden and comments.hidden. 1 is taken down, 3 archived, 4 hidden
// because its community is suspended.
export const HIDDEN_BY_SUSPENSION = 2
export const DELETED_BY_AUTHOR = 5
export const GONE_WITH_COMMUNITY = 6

// ── Hiding a whole account, and showing it again ──
export async function hideAccount(id) {
  await q.run('UPDATE posts SET hidden = ? WHERE author_id = ? AND COALESCE(hidden, 0) = 0', HIDDEN_BY_SUSPENSION, id)
  await q.run('UPDATE comments SET hidden = ? WHERE author_id = ? AND COALESCE(hidden, 0) = 0', HIDDEN_BY_SUSPENSION, id)
  await q.run("UPDATE jobs SET status = 'suspended' WHERE poster_id = ? AND status = 'open'", id)
}
export async function showAccount(id) {
  await q.run('UPDATE users SET suspended_at = NULL, suspended_reason = NULL, suspended_by = NULL, suspended_until = NULL, paused_at = NULL, delete_after = NULL WHERE id = ?', id)
  await q.run('UPDATE posts SET hidden = 0 WHERE author_id = ? AND hidden = ?', id, HIDDEN_BY_SUSPENSION)
  await q.run('UPDATE comments SET hidden = 0 WHERE author_id = ? AND hidden = ?', id, HIDDEN_BY_SUSPENSION)
  await q.run("UPDATE jobs SET status = 'open' WHERE poster_id = ? AND status = 'suspended'", id)
}
// Kept out by the team, rather than away by choice or done serving a
// suspension that had an end.
export const isBarred = (row) => !!row?.suspended_at && !row.paused_at && !(row.suspended_until && Number(row.suspended_until) <= now())

// Called once someone has proved who they are. Brings a paused account (or
// one waiting to be deleted) back, and lifts a suspension that has run out.
export async function comeBack(row) {
  if (!row?.suspended_at || isBarred(row)) return { row, back: '' }
  const back = row.delete_after ? 'deleting' : row.paused_at ? 'paused' : ''
  await showAccount(row.id)
  if (back === 'deleting') await q.run("UPDATE recently_deleted SET state = 'restored', closed_at = ?, closed_by = ? WHERE kind = 'account' AND item_id = ? AND state = 'waiting'", now(), row.id, row.id)
  return { row: await getUserById(row.id), back }
}

// ── How long things wait ──
export const PERIODS = { post: 7, community: 14, business: 14, profile: 30, account: 30 }
const PERIOD_OF = { take: 'post' }
export async function recoveryDays() {
  const row = await q.get("SELECT value FROM site_settings WHERE id = 'recovery'").catch(() => null)
  let set = {}
  try { set = JSON.parse(row?.value || '{}') } catch { /* the usual periods */ }
  return { ...PERIODS, ...set }
}
export async function putAway({ kind, itemId, ownerId, by, title = '', data = null }, t = q) {
  const days = (await recoveryDays())[PERIOD_OF[kind] || kind]
  const until = now() + days * DAY
  await t.run('INSERT INTO recently_deleted (id, kind, item_id, owner_id, deleted_by, title, data, deleted_at, purge_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    uid('del'), kind, itemId, ownerId, by, String(title || '').slice(0, 120), data ? JSON.stringify(data) : '', now(), until)
  return { days, until }
}

// Rows as they are, and back again. Postgres does the types both ways, and a
// column added in between is simply empty.
const copy = async (t, table, where, ...args) => (await t.get(`SELECT COALESCE(json_agg(x), '[]'::json)::text AS rows FROM (SELECT * FROM ${table} WHERE ${where}) x`, ...args)).rows
const paste = (t, table, rows) => t.run(`INSERT INTO ${table} SELECT * FROM json_populate_recordset(NULL::${table}, CAST(? AS json)) ON CONFLICT DO NOTHING`, rows)

// What goes with a community or a business, children first.
const inCommunity = 'chat_id IN (SELECT id FROM chats WHERE community_id = ?)'
const PARTS = {
  community: [['chat_messages', inCommunity], ['chat_members', inCommunity], ['chats', 'community_id = ?'], ['events', 'community_id = ?'],
    ['join_requests', 'community_id = ?'], ['ratings', 'community_id = ?'], ['memberships', 'community_id = ?'], ['communities', 'id = ?']],
  business: [['business_team', 'business_id = ?'], ['business_listings', 'business_id = ?'], ['business_follows', 'business_id = ?'], ['business_reviews', 'business_id = ?'],
    ['business_promotions', 'business_id = ?'], ['businesses', 'id = ?']],
  profile: [['voices', 'id = ?']],
}
const PEOPLE = { community: [['memberships', 'user_id', 'community_id'], ['join_requests', 'user_id', 'community_id'], ['ratings', 'user_id', 'community_id']], business: [['business_team', 'user_id', 'business_id'], ['business_follows', 'user_id', 'business_id']], profile: [] }

async function takeOut(kind, itemId, { ownerId, by, title }) {
  return transaction(async (t) => {
    const tables = {}
    for (const [table, where] of PARTS[kind]) tables[table] = await copy(t, table, where, itemId)
    const posts = kind === 'community' ? await t.all('SELECT id, hidden FROM posts WHERE community_id = ? AND COALESCE(hidden, 0) IN (0, 2, 3, 4)', itemId) : []
    if (posts.length) await t.run('UPDATE posts SET hidden = ? WHERE community_id = ? AND COALESCE(hidden, 0) IN (0, 2, 3, 4)', GONE_WITH_COMMUNITY, itemId)
    for (const [table, where] of PARTS[kind]) await t.run(`DELETE FROM ${table} WHERE ${where}`, itemId)
    return putAway({ kind, itemId, ownerId, by, title, data: { tables, posts } }, t)
  })
}
export const deleteCommunity = (row, by) => takeOut('community', row.id, { ownerId: row.owner || row.created_by || by, by, title: row.name })
export const deleteBusiness = (row, by) => takeOut('business', row.id, { ownerId: row.owner_id, by, title: row.name })
export const deleteProfile = (row, by) => takeOut('profile', row.id, { ownerId: row.user_id, by, title: row.name })

// People have paid to be at something in this community that's still to come.
export const ticketsSoldIn = (communityId) => q.get(`SELECT 1 FROM purchases p JOIN events e ON e.id = p.item_id
  WHERE p.kind = 'ticket' AND p.status = 'paid' AND e.community_id = ? AND e.date >= ? LIMIT 1`, communityId, new Date().toISOString().slice(0, 10))

// A post or take its author deletes. One the team already took down only
// stays down: deleting and restoring isn't a way to put it back up.
export async function deleteOwn(kind, row) {
  const table = kind === 'take' ? 'comments' : 'posts'
  const was = Number(row.hidden) || 0
  if (was === 1 || was === DELETED_BY_AUTHOR || was === GONE_WITH_COMMUNITY) return null
  const { changes } = await q.run(`UPDATE ${table} SET hidden = ? WHERE id = ? AND COALESCE(hidden, 0) = ?`, DELETED_BY_AUTHOR, row.id, was)
  if (!changes) return null
  const title = kind === 'take' ? '' : (await titlesFor([row.loom_of], row.author_id))(row.title, row.loom_of)
  return putAway({ kind, itemId: row.id, ownerId: row.author_id, by: row.author_id, title: title || row.body || (kind === 'take' ? 'A take' : 'A post'), data: { was } })
}

class Refused extends Error {}
const ROOM = { community: 'communities', business: 'businesses', profile: 'profiles' }

async function restore(item, by) {
  await transaction(async (t) => {
    // Claimed first, so it can't come back twice or while it's being cleared.
    const { changes } = await t.run("UPDATE recently_deleted SET state = 'restored', closed_at = ?, closed_by = ?, data = '' WHERE id = ? AND state = 'waiting'", now(), by, item.id)
    if (!changes) throw new Refused('That has already been restored or cleared.')
    const data = item.data ? JSON.parse(item.data) : {}
    if (item.kind === 'post' || item.kind === 'take') {
      const table = item.kind === 'take' ? 'comments' : 'posts'
      const row = await t.get(`SELECT * FROM ${table} WHERE id = ?`, item.item_id)
      if (!row || Number(row.hidden) !== DELETED_BY_AUTHOR) throw new Refused('The VOIDAJ team or the community took this down, so it can’t come back.')
      let hidden = data.was === 3 ? 3 : 0
      if (item.kind === 'post' && row.community_id) {
        const c = await t.get('SELECT suspended_at FROM communities WHERE id = ?', row.community_id)
        if (!c) throw new Refused('The community it was posted in isn’t there any more.')
        if (c.suspended_at) hidden = 4
      }
      const author = await t.get('SELECT suspended_at FROM users WHERE id = ?', row.author_id)
      if (author?.suspended_at && !hidden) hidden = HIDDEN_BY_SUSPENSION
      await t.run(`UPDATE ${table} SET hidden = ? WHERE id = ?`, hidden, row.id)
      return
    }
    if (item.kind === 'profile') {
      const [row] = JSON.parse(data.tables.voices)
      if (await t.get("SELECT 1 FROM voices WHERE handle = ? UNION ALL SELECT 1 FROM users WHERE LOWER(REPLACE(COALESCE(handle, ''), '@', '')) = ? LIMIT 1", row.handle, String(row.handle).toLowerCase())) throw new Refused(`Someone else has taken @${row.handle} since, so this profile can’t come back.`)
    }
    // Parents first this time.
    for (const [table] of [...PARTS[item.kind]].reverse()) await paste(t, table, data.tables[table])
    // Anyone who deleted their account in the meantime stays gone.
    for (const [table, col, on] of PEOPLE[item.kind]) await t.run(`DELETE FROM ${table} WHERE ${on} = ? AND ${col} IN (SELECT id FROM users WHERE deleted_at IS NOT NULL)`, item.item_id)
    for (const p of data.posts || []) {
      await t.run(`UPDATE posts SET hidden = CASE WHEN ? IN (0, 2) THEN (SELECT CASE WHEN u.suspended_at IS NULL THEN 0 ELSE 2 END FROM users u WHERE u.id = posts.author_id) ELSE ? END
        WHERE id = ? AND hidden = ?`, Number(p.hidden) || 0, Number(p.hidden) || 0, p.id, GONE_WITH_COMMUNITY)
    }
  })
}

// Uploads we keep ourselves go too, if they're this person's and nothing
// else on VOIDAJ shows them.
const SHOWN_IN = [['posts', 'media'], ['statuses', 'image'], ['statuses', 'video'], ['users', 'photo'], ['users', 'cover'], ['dm_messages', 'media'], ['chat_messages', 'media'],
  ['post_drafts', 'data'], ['communities', 'cover'], ['communities', 'photo'], ['events', 'cover'], ['businesses', 'logo'], ['businesses', 'cover']]
async function dropUploads(text, ownerId) {
  for (const src of new Set(String(text || '').match(/\/api\/images\/[0-9a-f-]{36}\.\w+/g) || [])) {
    const id = IMAGE_PATH.exec(src)?.[1]
    if (!id) continue
    let used = false
    for (const [table, col] of SHOWN_IN) used = used || !!(await q.get(`SELECT 1 FROM ${table} WHERE POSITION(? IN COALESCE(${col}, '')) > 0 LIMIT 1`, id))
    if (!used) await q.run('DELETE FROM images WHERE id = ? AND owner_id = ?', id, ownerId)
  }
}
const openReport = (id) => q.get("SELECT 1 FROM reports WHERE target_id = ? AND status = 'open' LIMIT 1", id)
async function wipePost(id) {
  const row = await q.get('SELECT author_id, media FROM posts WHERE id = ?', id)
  if (!row) return
  await q.run("UPDATE posts SET hidden = 1, title = '', body = '', media = '[]', location = '', poll = NULL WHERE id = ?", id)
  await dropUploads(row.media, row.author_id)
}

let eraseAccount = async () => ({ owes: true })
// Clears one for good. False when it has to wait: a report about it is still
// open, or (an account) there's money or a job to settle first.
async function purge(item, by = 'time') {
  if ((item.kind === 'post' || item.kind === 'take') && await openReport(item.item_id)) return false
  if (item.kind === 'account') {
    const u = await getUserById(item.item_id)
    if (!u || u.deleted_at || !u.delete_after) { await q.run("UPDATE recently_deleted SET state = ?, closed_at = ? WHERE id = ? AND state = 'waiting'", !u || u.deleted_at ? 'cleared' : 'restored', now(), item.id); return false }
    if ((await eraseAccount(u.id)).owes) return false
    if (u.email) {
      const mail = noticeEmail({ subject: 'Your VOIDAJ account has been deleted', name: u.name, heading: 'Your account has been deleted', paragraphs: ['Your VOIDAJ account has been permanently deleted, as you asked. You’re welcome to make a new one any time.'] })
      guard.sendMail(u.email, mail.subject, mail.text, mail.html).catch(() => {})
    }
    await q.run("UPDATE recently_deleted SET state = 'cleared', closed_at = ?, closed_by = ? WHERE id = ?", now(), by, item.id)
    return true
  }
  const { changes } = await q.run("UPDATE recently_deleted SET state = 'cleared', closed_at = ?, closed_by = ?, data = '', title = CASE WHEN kind IN ('post', 'take') THEN '' ELSE title END WHERE id = ? AND state = 'waiting'", now(), by, item.id)
  if (!changes) return false
  if (item.kind === 'take') await q.run("UPDATE comments SET hidden = 1, body = '' WHERE id = ?", item.item_id)
  else if (item.kind === 'post') await wipePost(item.item_id)
  else {
    const data = JSON.parse(item.data || '{}')
    // One reported and not yet looked at keeps its words until it is.
    for (const p of data.posts || []) if (!(await openReport(p.id))) await wipePost(p.id)
    await dropUploads(item.data, item.owner_id)
  }
  return true
}
export async function purgeDue() {
  const due = await q.all("SELECT * FROM recently_deleted WHERE state = 'waiting' AND purge_at <= ? ORDER BY purge_at LIMIT 100", now())
  let cleared = 0
  for (const item of due) if (await purge(item).catch((e) => { console.error('[deleted]', item.id, e.message); return false })) cleared++
  return cleared
}
// Deleting an account clears what it had waiting here as well.
export async function purgeAllOf(userId) {
  for (const item of await q.all("SELECT * FROM recently_deleted WHERE owner_id = ? AND state = 'waiting' AND kind <> 'account'", userId)) await purge(item, userId)
}

const LINK = { post: (i) => `/post/${i.item_id}`, community: (i) => `/community/${i.item_id}`, business: (i) => `/business/${i.item_id}`, profile: () => '/profiles' }
const out = (i) => ({ id: i.id, kind: i.kind, title: i.title || '', at: Number(i.deleted_at), until: Number(i.purge_at) })

export function accountCareRoutes(app, { err, requireAdmin, audit, erase, isFounder }) {
  eraseAccount = erase
  onCron(purgeDue)

  // Their password, or a typed word for accounts made with Google or Apple.
  const proved = (req, res, word) => {
    if (req.userRow.password_hash ? checkPassword(String(req.body?.password || ''), req.userRow.password_hash) : req.body?.confirm === word) return true
    err(res, req.userRow.password_hash ? 401 : 400, req.userRow.password_hash ? 'That password isn’t right.' : `Type ${word} to confirm.`)
    return false
  }
  const settled = async (req, res, what) => {
    const owes = await erase(req.userId, { onlyCheck: true })
    if (owes.tickets) err(res, 400, `People have paid for tickets to an event you’re hosting. You can ${what} your account once it’s over.`)
    else if (owes.owes) err(res, 400, `You have a paid job that isn’t finished or paid yet. Finish it, cancel it, or wait for the VOIDAJ team to decide it, then you can ${what} your account.`)
    return !owes.owes
  }
  const goAway = async (req, res, until = null) => {
    await q.run(`UPDATE users SET suspended_at = ?, paused_at = ?, delete_after = ?, suspended_reason = NULL, suspended_by = NULL, suspended_until = NULL,
      token_version = COALESCE(token_version, 0) + 1 WHERE id = ?`, now(), now(), until, req.userId)
    await hideAccount(req.userId)
    await endRoomsOf(req.userId).catch(() => {})
    clearSession(res)
  }
  const tell = (u, subject, paragraphs) => {
    if (!u.email) return
    const mail = noticeEmail({ subject, name: u.name, heading: subject, paragraphs })
    guard.sendMail(u.email, mail.subject, mail.text, mail.html).catch(() => {})
  }

  app.post('/api/me/pause', requireAuth, async (req, res) => {
    if (!proved(req, res, 'PAUSE') || !(await settled(req, res, 'pause'))) return
    await goAway(req, res)
    tell(req.userRow, 'Your VOIDAJ account is paused', ['Your account is hidden from everyone. Nothing has been deleted. To bring it back, sign in at voidaj.com whenever you like.', 'If this wasn’t you, sign in and change your password in Settings.'])
    res.json({ ok: true })
  })

  // Used by DELETE /api/auth/me when they chose to keep the waiting time.
  app.post('/api/me/delete-later', requireAuth, async (req, res) => {
    if (!proved(req, res, 'DELETE') || !(await settled(req, res, 'delete'))) return
    const { until } = await putAway({ kind: 'account', itemId: req.userId, ownerId: req.userId, by: req.userId, title: req.userRow.name })
    await goAway(req, res, until)
    tell(req.userRow, 'Your VOIDAJ account will be deleted', [`Your account is hidden now, and will be permanently deleted on ${dayName(until)}.`, 'Changed your mind? Sign in at voidaj.com before then and everything comes back.', 'If this wasn’t you, sign in and change your password in Settings.'])
    res.json({ ok: true, until })
  })

  // ── Recently deleted ──
  const mine = (req) => q.get("SELECT * FROM recently_deleted WHERE id = ? AND owner_id = ? AND deleted_by = ? AND kind <> 'account' AND state = 'waiting'", String(req.params.id).slice(0, 40), req.userId, req.userId)
  const GONE = 'That has already been restored or cleared.'
  app.get('/api/me/deleted', requireAuth, async (req, res) => {
    const rows = await q.all("SELECT * FROM recently_deleted WHERE owner_id = ? AND deleted_by = ? AND kind <> 'account' AND state = 'waiting' AND purge_at > ? ORDER BY deleted_at DESC LIMIT 200", req.userId, req.userId, now())
    res.json({ items: rows.map(out), days: await recoveryDays() })
  })
  app.post('/api/me/deleted/:id/restore', requireAuth, async (req, res) => {
    const item = await mine(req)
    if (!item || Number(item.purge_at) <= now()) return err(res, 404, GONE)
    // Their limits still count, so deleting isn't a way around them.
    if (ROOM[item.kind] && !(await roomFor(req, res, ROOM[item.kind]))) return
    try { await restore(item, req.userId) } catch (e) { if (e instanceof Refused) return err(res, 400, e.message); throw e }
    res.json({ ok: true, link: LINK[item.kind]?.(item) || '' })
  })
  app.delete('/api/me/deleted/:id', requireAuth, async (req, res) => {
    const item = await mine(req)
    if (!item) return err(res, 404, GONE)
    if (!(await purge(item, req.userId))) return err(res, 400, 'Someone reported this, so it stays hidden here until the report has been looked at. Then it’s cleared by itself.')
    res.json({ ok: true })
  })

  // ── For the team ──
  app.get('/api/admin/deleted', requireAuth, requireAdmin, async (req, res) => {
    const rows = await q.all(`SELECT d.*, u.name AS owner, u.handle, b.name AS by_name FROM recently_deleted d LEFT JOIN users u ON u.id = d.owner_id LEFT JOIN users b ON b.id = d.deleted_by
      ORDER BY (d.state = 'waiting') DESC, d.deleted_at DESC LIMIT 200`)
    res.json({
      items: rows.map((i) => ({ ...out(i), state: i.state, owner: i.owner || '', handle: i.handle || '', byTeam: i.deleted_by !== i.owner_id, by: i.by_name || '', closedAt: Number(i.closed_at) || null })),
      days: await recoveryDays(), usual: PERIODS, founder: isFounder(req.userRow),
    })
  })
  app.put('/api/admin/deleted/days', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change how long things are kept.')
    const next = await recoveryDays()
    for (const k of Object.keys(PERIODS)) {
      if (req.body?.[k] === undefined) continue
      const n = Number(req.body[k])
      if (!Number.isInteger(n) || n < 1 || n > 30) return err(res, 400, 'Use a whole number of days from 1 to 30.')
      next[k] = n
    }
    await q.run("INSERT INTO site_settings (id, value) VALUES ('recovery', ?) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value", JSON.stringify(next))
    await audit(q, req, 'recovery.changed', JSON.stringify(next))
    res.json({ days: next })
  })
  const anyone = (req) => q.get("SELECT * FROM recently_deleted WHERE id = ? AND state = 'waiting'", String(req.params.id).slice(0, 40))
  app.post('/api/admin/deleted/:id/restore', requireAuth, requireAdmin, async (req, res) => {
    const item = await anyone(req)
    if (!item) return err(res, 404, GONE)
    if (item.kind === 'account') {
      const u = await getUserById(item.item_id)
      if (!u?.delete_after) return err(res, 404, GONE)
      await comeBack(u)
    } else try { await restore(item, req.userId) } catch (e) { if (e instanceof Refused) return err(res, 400, e.message); throw e }
    await audit(q, req, 'deleted.restored', `${item.kind} ${item.title} (${item.item_id})`)
    res.json({ ok: true })
  })
  app.delete('/api/admin/deleted/:id', requireAuth, requireAdmin, async (req, res) => {
    const item = await anyone(req)
    if (!item) return err(res, 404, GONE)
    if (!(await purge(item, req.userId))) return err(res, 400, item.kind === 'account' ? 'This account has a paid job or sold tickets that aren’t settled yet.' : 'There’s an open report about this. Close the report first.')
    await audit(q, req, 'deleted.cleared', `${item.kind} (${item.item_id})`)
    res.json({ ok: true })
  })
}
