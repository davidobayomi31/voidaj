// ── Handing something over (Nuel, Dec 24 and 26) ─────────────────────
// The owner of a community, a business page or an event can give it to
// someone else. The other person has to say yes. If money or a dispute is
// involved, the VOIDAJ team looks at it before it moves. Everything that
// happened to each one is kept.
import crypto from 'crypto'
import q, { transaction, getUserById, publicUser } from './db.js'
import { requireAuth, checkPassword } from './auth.js'
import * as guard from './guard.js'
import { refusal } from './privacy.js'
import { spaceFor } from './plans.js'
import { findByHandle } from './events-extra.js'
import { notice } from './dec18.js'
import { audit } from './founder.js'

const now = () => Date.now()
const uid = (p) => `${p}-${crypto.randomBytes(6).toString('hex')}`
const clip = (s, n) => String(s ?? '').trim().slice(0, n)
const today = () => new Date().toISOString().slice(0, 10)
const DAYS = 14
const no = (status, message) => Object.assign(new Error(message), { status })

const KINDS = {
  community: { word: 'community', table: 'communities', name: 'name', room: 'communities', link: (id) => `/community/${id}` },
  business: { word: 'business page', table: 'businesses', name: 'name', room: 'businesses', link: (id) => `/business/${id}` },
  event: { word: 'event', table: 'events', name: 'title', room: 'events', link: (id) => `/event/${id}` },
}
const kindOf = (k) => (Object.hasOwn(KINDS, k) ? KINDS[k] : null)
const find = (t, kind, id, lock = '') => t.get(`SELECT * FROM ${KINDS[kind].table} WHERE id = ? ${lock}`, id)
const ownerOf = async (t, kind, row) => (kind === 'business' ? row.owner_id : kind === 'event' ? row.creator_id
  : (await t.get("SELECT user_id FROM memberships WHERE community_id = ? AND role = 'owner' ORDER BY created_at LIMIT 1", row.id))?.user_id)

// Why the team should look first. Empty when nothing stands in the way.
async function reasonsFor(t, kind, id) {
  const n = async (sql, ...args) => (await t.get(sql, ...args)).n
  const out = []
  if (kind !== 'business') {
    const where = kind === 'event' ? 'e.id = ?' : 'e.community_id = ?'
    const sold = await n(`SELECT COUNT(*)::int AS n FROM purchases p JOIN events e ON e.id = p.item_id WHERE p.kind = 'ticket' AND p.status IN ('paid', 'pending') AND ${where} AND e.date >= ?`, id, today())
    if (sold) out.push(`${sold} ${sold === 1 ? 'ticket is' : 'tickets are'} already bought or being paid for`)
    const given = await n(`SELECT COUNT(*)::int AS n FROM event_contributions c JOIN events e ON e.id = c.event_id WHERE c.status IN ('paid', 'pending') AND ${where} AND e.date >= ?`, id, today())
    if (given) out.push('money has been collected for an event')
  } else {
    const promos = await n(`SELECT COUNT(*)::int AS n FROM business_promotions WHERE business_id = ? AND ends_at > ? AND via = 'paid'`, id, now())
    if (promos) out.push('a paid promotion is still running')
    const paying = await n("SELECT COUNT(*)::int AS n FROM purchases WHERE kind = 'promotion' AND status = 'pending' AND created_at > ? AND meta LIKE ?", now() - 86400000, `%"${id}"%`)
    if (paying) out.push('a payment is still going through')
  }
  const reports = await n("SELECT COUNT(*)::int AS n FROM reports WHERE status = 'open' AND ((target_type = ? AND target_id = ?) OR community_id = ?)", kind, id, kind === 'community' ? id : '')
  if (reports) out.push(`${reports} open ${reports === 1 ? 'report' : 'reports'}`)
  return out
}

// Whether this person can take it, checked when it's offered, when they say
// yes and when the team allows it.
async function canReceive(kind, row, to) {
  if (!to || to.deleted_at || to.suspended_at || to.is_seed) throw no(400, 'Pick someone else on VOIDAJ.')
  if (kind === 'event' && row.community_id && !(await q.get('SELECT 1 FROM memberships WHERE community_id = ? AND user_id = ?', row.community_id, to.id))) throw no(400, `${to.name} has to be in the community this event belongs to.`)
}
const usable = (row) => { if (row.suspended_at) throw no(400, 'The VOIDAJ team has paused this, so it can’t be handed over right now.') }

// Makes the change itself. Runs inside a transaction.
async function move(t, h) {
  const { kind, item_id: id, from_id: from, to_id: to } = h
  if (kind === 'community') {
    const added = await t.run("INSERT INTO memberships (user_id, community_id, role, created_at) VALUES (?, ?, 'owner', ?) ON CONFLICT DO NOTHING", to, id, now())
    if (added.changes) await t.run('UPDATE communities SET member_count = member_count + 1 WHERE id = ?', id)
    await t.run("UPDATE memberships SET role = 'owner', role_set_at = ? WHERE community_id = ? AND user_id = ?", now(), id, to)
    await t.run('UPDATE memberships SET role = ?, role_set_at = ? WHERE community_id = ? AND user_id = ?', h.stay ? 'admin' : 'member', now(), id, from)
    await t.run('DELETE FROM join_requests WHERE community_id = ? AND user_id = ?', id, to)
    await t.run('UPDATE communities SET created_by = ?, verified = 0 WHERE id = ?', to, id)
    await t.run("INSERT INTO mod_log (id, community_id, actor_id, action, target_user_id, summary, created_at) VALUES (?, ?, ?, 'owner.changed', ?, '', ?)", uid('log'), id, from, to, now())
  } else if (kind === 'business') {
    await t.run('UPDATE businesses SET owner_id = ?, verified = 0 WHERE id = ?', to, id)
    await t.run('DELETE FROM business_team WHERE business_id = ? AND user_id = ?', id, to)
    // Nobody follows or reviews their own business.
    await t.run('DELETE FROM business_follows WHERE business_id = ? AND user_id = ?', id, to)
    await t.run('DELETE FROM business_reviews WHERE business_id = ? AND user_id = ?', id, to)
  } else {
    await t.run('UPDATE events SET creator_id = ?, verified = 0, fund_open = 0 WHERE id = ?', to, id)
    await t.run('DELETE FROM event_hosts WHERE event_id = ? AND user_id = ?', id, to)
    if (h.stay) await t.run("INSERT INTO event_hosts (event_id, user_id, role, added_at) VALUES (?, ?, 'cohost', ?) ON CONFLICT DO NOTHING", id, from, now())
    for (const c of await t.all('SELECT id FROM chats WHERE event_id = ?', id)) {
      await t.run('UPDATE chats SET creator_id = ? WHERE id = ?', to, c.id)
      await t.run('INSERT INTO chat_members (chat_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', c.id, to, now())
    }
  }
}

// An offer nobody answered closes by itself after two weeks.
export const expireHandovers = () => q.run("UPDATE handovers SET status = 'expired', closed_at = ? WHERE status = 'offered' AND expires_at <= ?", now(), now())

async function out(h) {
  const [from, to] = await Promise.all([getUserById(h.from_id), getUserById(h.to_id)])
  return {
    id: h.id, kind: h.kind, itemId: h.item_id, title: h.title, link: KINDS[h.kind].link(h.item_id), status: h.status, note: h.note, stay: !!h.stay,
    from: publicUser(from), to: publicUser(to), reasons: JSON.parse(h.reasons || '[]'), teamNote: h.team_note || '',
    at: Number(h.created_at), expiresAt: Number(h.expires_at), closedAt: h.closed_at ? Number(h.closed_at) : null,
  }
}
const word = (h) => KINDS[h.kind].word
const tell = (userId, title, body) => notice(userId, { title, body, link: '/handovers' })

// Someone's account is being erased: what others help run goes to them
// rather than disappearing (Nuel: deleting an account "shouldn't destroy
// managed entities involving others"). Communities are handed on in
// eraseAccount, which did so already.
export async function handOnAtErase(t, id) {
  const told = []
  await t.run("UPDATE handovers SET status = 'cancelled', closed_at = ? WHERE status IN ('offered', 'review') AND (from_id = ? OR to_id = ?)", now(), id, id)
  const next = async (kind, itemId, title, heir) => {
    const h = { id: uid('ho'), kind, item_id: itemId, from_id: id, to_id: heir, stay: 0 }
    await move(t, h)
    await t.run(`INSERT INTO handovers (id, kind, item_id, title, from_id, to_id, status, created_at, expires_at, closed_at) VALUES (?, ?, ?, ?, ?, ?, 'passed', ?, ?, ?)`, h.id, kind, itemId, title, id, heir, now(), now(), now())
    told.push({ heir, kind, title, link: KINDS[kind].link(itemId) })
  }
  const active = "u.deleted_at IS NULL AND u.suspended_at IS NULL"
  for (const b of await t.all('SELECT id, name FROM businesses WHERE owner_id = ?', id)) {
    const heir = await t.get(`SELECT m.user_id FROM business_team m JOIN users u ON u.id = m.user_id WHERE m.business_id = ? AND ${active} ORDER BY m.created_at LIMIT 1`, b.id)
    if (heir) await next('business', b.id, b.name, heir.user_id)
  }
  for (const e of await t.all('SELECT id, title FROM events WHERE creator_id = ? AND date >= ?', id, today())) {
    const heir = await t.get(`SELECT m.user_id FROM event_hosts m JOIN users u ON u.id = m.user_id WHERE m.event_id = ? AND m.role = 'cohost' AND ${active} ORDER BY m.added_at LIMIT 1`, e.id)
    if (heir) await next('event', e.id, e.title, heir.user_id)
  }
  return () => Promise.all(told.map((x) => notice(x.heir, { title: `You now run ${x.title}`, body: `The person who ran this ${KINDS[x.kind].word} left VOIDAJ. You helped run it, so it’s yours now.`, link: x.link }).catch(() => {})))
}

export function handoverRoutes(app, { err, requireAdmin }) {
  // Turns a thrown no() into an answer.
  const safe = (fn) => async (req, res) => { try { await fn(req, res) } catch (e) { if (!e.status) throw e; err(res, e.status, e.message) } }
  const load = async (id) => { await expireHandovers(); return q.get('SELECT * FROM handovers WHERE id = ?', clip(id, 40)) }

  app.get('/api/handovers', requireAuth, async (req, res) => {
    await expireHandovers()
    const rows = await q.all('SELECT * FROM handovers WHERE from_id = ? OR to_id = ? ORDER BY created_at DESC LIMIT 100', req.userId, req.userId)
    res.json({ handovers: await Promise.all(rows.map(out)) })
  })
  // The history of one community, business or event, for whoever runs it now.
  app.get('/api/handovers/:kind/:id', requireAuth, safe(async (req, res) => {
    await expireHandovers()
    const row = kindOf(req.params.kind) && await find(q, req.params.kind, clip(req.params.id, 80))
    if (!row || (await ownerOf(q, req.params.kind, row) !== req.userId && !req.userRow.is_admin)) throw no(404, 'Not found.')
    const rows = await q.all('SELECT * FROM handovers WHERE kind = ? AND item_id = ? ORDER BY created_at DESC LIMIT 50', req.params.kind, row.id)
    res.json({ handovers: await Promise.all(rows.map(out)), checks: await reasonsFor(q, req.params.kind, row.id) })
  }))

  app.post('/api/handovers', requireAuth, guard.requireConfirmed, safe(async (req, res) => {
    const { kind, id, password } = req.body || {}
    const k = kindOf(kind)
    const row = k && await find(q, kind, clip(id, 80))
    if (!row) throw no(404, 'Not found.')
    if (await ownerOf(q, kind, row) !== req.userId) throw no(403, `Only the person who owns this ${k.word} can hand it over.`)
    usable(row)
    // The same check as deleting an account: someone who picked up an
    // unlocked phone can't give your business away.
    if (await guard.over(`handover:${req.userId}`, { max: 10, windowMs: 3600000 })) throw no(429, 'That’s a lot of attempts. Try again in an hour.')
    await guard.record(`handover:${req.userId}`)
    if (req.userRow.password_hash && !checkPassword(String(password || ''), req.userRow.password_hash)) throw no(401, 'That password isn’t right.')
    const to = await findByHandle(req.body?.to)
    if (!to || await guard.eitherBlocked(req.userId, to.id)) throw no(400, 'No one has that username.')
    if (to.id === req.userId) throw no(400, 'It’s already yours.')
    await canReceive(kind, row, to)
    const wont = await refusal(to, req.userId, 'invites')
    if (wont) throw no(403, wont)
    await expireHandovers()
    const h = { id: uid('ho'), title: clip(row[k.name], 120) }
    const made = await q.run(`INSERT INTO handovers (id, kind, item_id, title, from_id, to_id, note, stay, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'offered', ?, ?) ON CONFLICT DO NOTHING`,
      h.id, kind, row.id, h.title, req.userId, to.id, clip(req.body?.note, 300), kind !== 'business' && req.body?.stay === true ? 1 : 0, now(), now() + DAYS * 86400000)
    if (!made.changes) throw no(409, 'You’ve already offered this to someone. Take that back first.')
    await tell(to.id, `${req.userRow.name} wants to hand you ${h.title}`, `Say yes and you’ll own this ${k.word}. You have ${DAYS} days to answer.`)
    await tell(req.userId, `You offered ${h.title} to ${to.name}`, 'It stays yours until they say yes. If this wasn’t you, take it back and change your password.')
    res.json({ handover: await out(await q.get('SELECT * FROM handovers WHERE id = ?', h.id)) })
  }))

  app.post('/api/handovers/:id/cancel', requireAuth, safe(async (req, res) => {
    const h = await load(req.params.id)
    if (!h || h.from_id !== req.userId) throw no(404, 'Not found.')
    const r = await q.run("UPDATE handovers SET status = 'cancelled', closed_at = ? WHERE id = ? AND status IN ('offered', 'review')", now(), h.id)
    if (!r.changes) throw no(409, 'This is already finished.')
    await tell(h.to_id, `${h.title} is staying with ${req.userRow.name}`, 'They took the offer back.')
    res.json({ handover: await out(await load(h.id)) })
  }))

  // Does the move once, with the item and the offer locked. `from` is the
  // state it has to be in; `ask` stops for the team if something's open.
  const finish = (id, from, { ask, by = null, note = '' }) => transaction(async (t) => {
    const h = await t.get('SELECT * FROM handovers WHERE id = ? FOR UPDATE', id)
    if (h?.status !== from) throw no(409, 'This is already finished.')
    const row = await find(t, h.kind, h.item_id, 'FOR UPDATE')
    if (!row || await ownerOf(t, h.kind, row) !== h.from_id) throw no(409, `This ${word(h)} can’t be handed over any more.`)
    usable(row)
    const reasons = ask ? await reasonsFor(t, h.kind, h.item_id) : []
    if (reasons.length) {
      await t.run("UPDATE handovers SET status = 'review', reasons = ? WHERE id = ?", JSON.stringify(reasons), id)
      return { ...h, status: 'review', reasons: JSON.stringify(reasons) }
    }
    await move(t, h)
    await t.run("UPDATE handovers SET status = 'done', closed_at = ?, decided_by = ?, team_note = ? WHERE id = ?", now(), by, note, id)
    return { ...h, status: 'done' }
  })
  const done = async (h) => {
    const to = await getUserById(h.to_id)
    await tell(h.from_id, `${h.title} now belongs to ${to.name}`, `The ${word(h)} has been handed over.${h.stay ? ' You still help run it.' : ''}`)
    await tell(h.to_id, `${h.title} is yours now`, `You own this ${word(h)}. If it had a blue check, ask for it again in Settings → Verification.`)
  }

  app.post('/api/handovers/:id/answer', requireAuth, guard.requireConfirmed, safe(async (req, res) => {
    const h = await load(req.params.id)
    if (!h || h.to_id !== req.userId) throw no(404, 'Not found.')
    if (h.status !== 'offered') throw no(409, h.status === 'expired' ? 'This offer has run out.' : 'This is already finished.')
    if (req.body?.accept !== true) {
      const r = await q.run("UPDATE handovers SET status = 'declined', closed_at = ? WHERE id = ? AND status = 'offered'", now(), h.id)
      if (r.changes) await tell(h.from_id, `${req.userRow.name} said no to ${h.title}`, 'It’s still yours.')
      return res.json({ handover: await out(await load(h.id)) })
    }
    const row = await find(q, h.kind, h.item_id)
    if (!row) throw no(409, `This ${word(h)} isn’t here any more.`)
    await canReceive(h.kind, row, req.userRow)
    const full = await spaceFor(req.userRow, KINDS[h.kind].room)
    if (full) throw no(403, full)
    const after = await finish(h.id, 'offered', { ask: true })
    if (after.status === 'done') await done(after)
    else await tell(h.from_id, `${req.userRow.name} said yes to ${h.title}`, `The VOIDAJ team looks at it first, because ${JSON.parse(after.reasons).join(', and ')}. It stays yours until then.`)
    res.json({ handover: await out(await load(h.id)) })
  }))

  // ── The team ──
  app.get('/api/admin/handovers', requireAuth, requireAdmin, async (_req, res) => {
    await expireHandovers()
    const rows = await q.all("SELECT * FROM handovers ORDER BY (status = 'review') DESC, created_at DESC LIMIT 200")
    res.json({ handovers: await Promise.all(rows.map(out)) })
  })
  app.post('/api/admin/handovers/:id', requireAuth, requireAdmin, safe(async (req, res) => {
    const h = await load(req.params.id)
    if (!h) throw no(404, 'Not found.')
    if ([h.from_id, h.to_id].includes(req.userId)) throw no(403, 'Someone else on the team has to decide this one.')
    const note = clip(req.body?.note, 300)
    if (req.body?.allow === true) {
      const row = await find(q, h.kind, h.item_id)
      if (row) await canReceive(h.kind, row, await getUserById(h.to_id))
      await done(await finish(h.id, 'review', { ask: false, by: req.userId, note }))
    } else {
      if (note.length < 3) throw no(400, 'Say why, so they know.')
      const r = await q.run("UPDATE handovers SET status = 'refused', closed_at = ?, decided_by = ?, team_note = ? WHERE id = ? AND status = 'review'", now(), req.userId, note, h.id)
      if (!r.changes) throw no(409, 'This is already finished.')
      for (const who of [h.from_id, h.to_id]) await tell(who, `${h.title} wasn’t handed over`, note)
    }
    await audit(q, req, req.body?.allow === true ? 'handover.allow' : 'handover.refuse', `${h.kind} ${h.title} (${h.item_id})${note ? `: ${note}` : ''}`)
    res.json({ handover: await out(await load(h.id)) })
  }))
}
