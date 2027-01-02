// ── Event tickets (Dec 24) ───────────────────────────────────────────
// Regular, VIP and Group (four people or more), as Nuel asked. The host sets
// the kinds and prices; buyers pay through Paystack and the ticket price goes
// straight to the host's bank, the same way as event funds. The card fee
// (and VOIDAJ's share, if a founder has set one) is added on top.
//
// Paying gives one ticket per person, each with its own code to check in at
// the door, and marks the buyer as going. A paid event's places are counted
// in tickets, including ones being paid for in the last half hour, so it
// can't be oversold by two people paying at once.
import crypto from 'crypto'
import q, { getUserById, publicUser, serializeEvent, transaction } from './db.js'
import { requireAuth } from './auth.js'
import * as guard from './guard.js'
import { paymentsReady, parseAmount, feeFor, payoutOf } from './payments.js'
import { checkout, sells, ticketShare, ticketRate } from './pricing.js'
import { eventRole, joinEventCircle } from './events-extra.js'

const now = () => Date.now()
const err = (res, code, msg, extra = {}) => res.status(code).json({ error: msg, ...extra })
const uid = (p) => `${p}-${crypto.randomUUID().slice(0, 8)}`
const HOLD_MS = 30 * 60 * 1000
export const TICKET_KINDS = ['regular', 'vip', 'group']
const NAMES = { regular: 'Regular', vip: 'VIP', group: 'Group (4 or more)' }
export const GROUP_MIN = 4
const MAX_PER_ORDER = 20

// No 0/O or 1/I/L, so a code can be read out loud at the door.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const newCode = () => Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('')
const cleanCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const showCode = (c) => `${c.slice(0, 4)}-${c.slice(4)}`

export function cleanTicketTypes(list) {
  if (!Array.isArray(list) || !list.length) throw new Error('Add at least one kind of ticket, or make the event free.')
  if (list.length > 6) throw new Error('An event can have up to 6 kinds of ticket.')
  return list.map((t) => {
    const kind = TICKET_KINDS.includes(t?.kind) ? t.kind : 'regular'
    const name = String(t?.name || '').trim().slice(0, 40) || NAMES[kind]
    const text = String(t?.price ?? '').trim()
    const price = !text || /^[₦\s]*0+(\.0+)?$/.test(text) ? 0 : parseAmount(text)
    if (price === null) throw new Error(`${name}: enter a price like 5,000, or 0 for a free ticket. The least is ₦100.`)
    const n = Number(t?.quantity)
    return { id: t?.id ? String(t.id).slice(0, 80) : null, kind, name, price, quantity: Number.isInteger(n) && n > 0 ? Math.min(n, 100000) : null }
  })
}

export async function saveTicketTypes(eventId, types) {
  await transaction(async (t) => {
    await t.get('SELECT id FROM events WHERE id = ? FOR UPDATE', eventId)
    const old = await t.all('SELECT id FROM event_ticket_types WHERE event_id = ?', eventId)
    const keep = new Set()
    for (const [i, x] of types.entries()) {
      const had = x.id && old.some((o) => o.id === x.id)
      const id = had ? x.id : uid('tt')
      keep.add(id)
      if (had) await t.run('UPDATE event_ticket_types SET kind = ?, name = ?, price = ?, quantity = ?, position = ?, active = 1 WHERE id = ?', x.kind, x.name, x.price, x.quantity, i, id)
      else await t.run('INSERT INTO event_ticket_types (id, event_id, kind, name, price, quantity, position, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)', id, eventId, x.kind, x.name, x.price, x.quantity, i, now())
    }
    // Taken off sale, not deleted: people may already hold one.
    for (const o of old) if (!keep.has(o.id)) await t.run('UPDATE event_ticket_types SET active = 0 WHERE id = ?', o.id)
    await t.run('UPDATE events SET paid = ? WHERE id = ?', types.length ? 1 : 0, eventId)
  })
}

// Tickets taken: sold, plus the ones someone is paying for right now.
async function takenFor(db, eventId) {
  const rows = await db.all(`SELECT type_id, COUNT(*)::int AS n FROM event_tickets WHERE event_id = ? GROUP BY type_id
    UNION ALL SELECT meta::json->>'typeId' AS type_id, SUM((meta::json->>'quantity')::int)::int AS n FROM purchases
      WHERE kind = 'ticket' AND item_id = ? AND status = 'pending' AND created_at > ? GROUP BY 1`, eventId, eventId, now() - HOLD_MS)
  const by = {}
  let all = 0
  for (const r of rows) { by[r.type_id] = (by[r.type_id] || 0) + Number(r.n); all += Number(r.n) }
  return { by, all }
}
const over = (ev) => (ev.expires_at != null && Number(ev.expires_at) <= now()) || String(ev.date) < new Date(now() - 86400000).toISOString().slice(0, 10)

export const hasTicket = async (eventId, userId) => !!(await q.get('SELECT 1 FROM event_tickets WHERE event_id = ? AND user_id = ? LIMIT 1', eventId, userId))

async function issue(t, { eventId, typeId, quantity, userId, purchaseId }) {
  for (let i = 0; i < quantity; i++) {
    await t.run('INSERT INTO event_tickets (id, code, event_id, type_id, user_id, purchase_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', uid('tk'), newCode(), eventId, typeId, userId, purchaseId || null, now())
  }
  await t.run(`INSERT INTO event_rsvps (event_id, user_id, created_at, status, visible) VALUES (?, ?, ?, 'going', 0)
    ON CONFLICT (event_id, user_id) DO UPDATE SET status = 'going'`, eventId, userId, now())
}
sells('ticket', {
  lock: (t, p) => t.get('SELECT id FROM events WHERE id = ? FOR UPDATE', p.item_id),
  // A payment can arrive after its places were let go: an old payment page,
  // a second try, or more than half an hour. Then there has to be room still.
  fulfil: async (t, p, meta) => {
    if (p.was !== 'pending' || Number(p.created_at) <= now() - HOLD_MS) {
      const ev = await t.get('SELECT capacity FROM events WHERE id = ?', p.item_id)
      const type = await t.get('SELECT quantity FROM event_ticket_types WHERE id = ?', meta.typeId)
      const taken = await takenFor(t, p.item_id)
      const left = Math.min(type?.quantity == null ? Infinity : type.quantity - (taken.by[meta.typeId] || 0), ev?.capacity ? ev.capacity - taken.all : Infinity)
      if (meta.quantity > left) return false
    }
    await issue(t, { eventId: p.item_id, typeId: meta.typeId, quantity: meta.quantity, userId: p.user_id, purchaseId: p.id })
  },
  after: async (p) => { await joinEventCircle(p.item_id, p.user_id) },
})

const ticketOut = (r) => ({ id: r.id, code: showCode(r.code), type: r.type_name, kind: r.type_kind, usedAt: r.used_at ? Number(r.used_at) : null })
const ticketsOf = (eventId, userId) => q.all(`SELECT k.*, t.name AS type_name, t.kind AS type_kind FROM event_tickets k JOIN event_ticket_types t ON t.id = k.type_id
  WHERE k.event_id = ? AND k.user_id = ? ORDER BY k.created_at, k.id`, eventId, userId)

export function ticketRoutes(app) {
  const load = async (req, res) => {
    const ev = await q.get('SELECT * FROM events WHERE id = ?', String(req.params.id).slice(0, 80))
    if (!ev || ev.removed_at || ev.suspended_at) { err(res, 404, 'Event not found.'); return null }
    return ev
  }
  const view = async (ev, userId) => {
    const [types, taken, mine, payout, role] = await Promise.all([
      q.all('SELECT * FROM event_ticket_types WHERE event_id = ? AND active = 1 ORDER BY position', ev.id),
      takenFor(q, ev.id), userId ? ticketsOf(ev.id, userId) : [], payoutOf(ev.creator_id), eventRole(ev, userId),
    ])
    const room = ev.capacity ? Math.max(0, ev.capacity - taken.all) : null
    const canCharge = paymentsReady() && !!payout
    return {
      paid: !!ev.paid, ended: over(ev), isHost: ev.creator_id === userId, isStaff: !!role,
      ...(ev.creator_id === userId ? { paymentsOn: paymentsReady(), hasPayout: !!payout, rate: await ticketRate(ev) } : {}),
      types: types.map((t) => {
        const own = t.quantity == null ? null : Math.max(0, t.quantity - (taken.by[t.id] || 0))
        const left = own === null ? room : room === null ? own : Math.min(own, room)
        const price = Number(t.price)
        return { id: t.id, kind: t.kind, name: t.name, price, quantity: t.quantity, left, min: t.kind === 'group' ? GROUP_MIN : 1, onSale: !over(ev) && (price === 0 || canCharge) }
      }),
      mine: mine.map(ticketOut),
    }
  }

  app.get('/api/events/:id/tickets', async (req, res) => {
    const ev = await q.get('SELECT * FROM events WHERE id = ?', String(req.params.id).slice(0, 80))
    if (!ev || ev.removed_at || ev.suspended_at) return res.json({ paid: false, types: [], mine: [] })
    res.json(await view(ev, req.userId))
  })

  // The host's kinds and prices. Only the person who made the event, since
  // the money goes to their bank. An empty list makes the event free again.
  app.put('/api/events/:id/tickets', requireAuth, async (req, res) => {
    const ev = await load(req, res)
    if (!ev) return
    if (ev.creator_id !== req.userId) return err(res, 403, 'Only the person who made the event can set its tickets.')
    let types = []
    try { if (req.body?.types?.length) types = cleanTicketTypes(req.body.types) } catch (e) { return err(res, 400, e.message) }
    await saveTicketTypes(ev.id, types)
    res.json(await view(await q.get('SELECT * FROM events WHERE id = ?', ev.id), req.userId))
  })

  // What an order comes to, fees included, before paying.
  // `amount` is what reaches the organiser's bank. VOIDAJ's share comes out of
  // the ticket price (Nuel, Dec 24: "Organizer"), unless a founder has it
  // added on top for the buyer in Admin → Prices & Plans.
  const costOf = async (ev, price, quantity) => {
    const full = price * quantity
    if (!full) return { amount: 0, share: 0, fee: 0, total: 0, added: 0 }
    const { share, from } = await ticketShare(full, ev)
    const onTop = from === 'buyer' ? share : 0
    const fee = feeFor(full + onTop)
    return { amount: full + onTop - share, share, fee, total: full + onTop + fee, added: onTop + fee }
  }
  app.get('/api/events/:id/tickets/quote', requireAuth, async (req, res) => {
    const ev = await load(req, res)
    if (!ev) return
    const type = await q.get('SELECT * FROM event_ticket_types WHERE id = ? AND event_id = ? AND active = 1', String(req.query.type || ''), ev.id)
    const n = Number(req.query.quantity)
    if (!type || !(Number.isInteger(n) && n > 0 && n <= MAX_PER_ORDER)) return err(res, 400, 'Pick a ticket and how many.')
    res.json(await costOf(ev, Number(type.price), n))
  })

  app.post('/api/events/:id/tickets/checkout', requireAuth, async (req, res) => {
    const ev = await load(req, res)
    if (!ev) return
    if (!ev.paid) return err(res, 400, 'This event is free. Tap Join event.')
    if (over(ev)) return err(res, 400, 'This event has ended.')
    if (await guard.eitherBlocked(req.userId, ev.creator_id)) return err(res, 403, 'You can’t get a ticket for this event.')
    const quantity = Number(req.body?.quantity)
    const typeId = String(req.body?.typeId || '').slice(0, 80)
    const type = await q.get('SELECT * FROM event_ticket_types WHERE id = ? AND event_id = ? AND active = 1', typeId, ev.id)
    if (!type) return err(res, 400, 'Pick a ticket.')
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PER_ORDER) return err(res, 400, `You can get up to ${MAX_PER_ORDER} at a time.`)
    if (type.kind === 'group' && quantity < GROUP_MIN) return err(res, 400, `Group tickets are for ${GROUP_MIN} people or more.`)
    if (ev.invite_only && !(await eventRole(ev, req.userId))) {
      const r = await q.get('SELECT status, approved FROM event_rsvps WHERE event_id = ? AND user_id = ?', ev.id, req.userId)
      if (!r?.approved && !['invited', 'going'].includes(r?.status)) return err(res, 403, 'This event is invite only. Ask to join first; you can get a ticket once the host says yes.')
    }
    if (await guard.over(`ticket:${req.userId}`, { max: 20, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
    await guard.record(`ticket:${req.userId}`)
    const price = Number(type.price)
    const payout = price ? await payoutOf(ev.creator_id) : null
    if (price && !(paymentsReady() && payout)) return err(res, 400, 'Tickets aren’t on sale yet. The host hasn’t finished setting up where the money goes.')
    if (price && !req.userRow.email) return err(res, 400, 'Add an email address to your account first.')
    const cost = await costOf(ev, price, quantity)
    try {
      // Checking what's left and holding the places happen under one lock.
      const order = await transaction(async (t) => {
        const fresh = await t.get('SELECT capacity FROM events WHERE id = ? FOR UPDATE', ev.id)
        // Starting again gives back the places your last unfinished try held.
        await t.run("UPDATE purchases SET status = 'abandoned' WHERE kind = 'ticket' AND item_id = ? AND user_id = ? AND status = 'pending'", ev.id, req.userId)
        const taken = await takenFor(t, ev.id)
        const left = Math.min(type.quantity == null ? Infinity : type.quantity - (taken.by[type.id] || 0), fresh.capacity ? fresh.capacity - taken.all : Infinity)
        if (quantity > left) throw Object.assign(new Error(left > 0 ? `Only ${left} left.` : 'Sold out.'), { status: 409 })
        if (!price) { await issue(t, { eventId: ev.id, typeId: type.id, quantity, userId: req.userId }); return null }
        return checkout(req, { runner: t, kind: 'ticket', itemId: ev.id, payeeId: ev.creator_id, amount: cost.amount, fee: cost.fee, share: cost.share,
          meta: { typeId: type.id, quantity }, back: `/event/${encodeURIComponent(ev.id)}`, subaccount: payout.subaccount_code,
          label: `${quantity} × ${type.name} ticket${quantity > 1 ? 's' : ''} for “${ev.title}”`.slice(0, 160) })
      })
      if (!order) { await joinEventCircle(ev.id, req.userId); return res.json({ ok: true, ...(await view(ev, req.userId)) }) }
      res.json(await order.start())
    } catch (e) { if (!e.status) throw e; err(res, e.status, e.message) }
  })

  // ── At the door, and how sales are going (hosts and moderators) ──
  app.get('/api/events/:id/tickets/sold', requireAuth, async (req, res) => {
    const ev = await load(req, res)
    if (!ev) return
    if (!(await eventRole(ev, req.userId))) return err(res, 403, 'Only the event’s hosts can see this.')
    const rows = await q.all(`SELECT k.*, t.name AS type_name, t.kind AS type_kind FROM event_tickets k JOIN event_ticket_types t ON t.id = k.type_id WHERE k.event_id = ? ORDER BY k.created_at DESC LIMIT 1000`, ev.id)
    const money = await q.get("SELECT COALESCE(SUM(amount), 0)::bigint AS n FROM purchases WHERE kind = 'ticket' AND item_id = ? AND status = 'paid'", ev.id)
    const people = new Map()
    for (const id of new Set(rows.map((r) => r.user_id))) people.set(id, publicUser(await getUserById(id)))
    // The code itself stays with the buyer; the door asks for it.
    res.json({ total: rows.length, used: rows.filter((r) => r.used_at).length, taken: Number(money.n),
      tickets: rows.map((r) => ({ id: r.id, type: r.type_name, usedAt: r.used_at ? Number(r.used_at) : null, user: people.get(r.user_id) })) })
  })
  app.post('/api/events/:id/tickets/check-in', requireAuth, async (req, res) => {
    const ev = await load(req, res)
    if (!ev) return
    if (!(await eventRole(ev, req.userId))) return err(res, 403, 'Only the event’s hosts can check people in.')
    const row = await q.get(`SELECT k.*, t.name AS type_name, t.kind AS type_kind FROM event_tickets k JOIN event_ticket_types t ON t.id = k.type_id WHERE k.event_id = ? AND k.code = ?`, ev.id, cleanCode(req.body?.code))
    if (!row) return err(res, 404, 'No ticket for this event has that code.')
    const holder = publicUser(await getUserById(row.user_id))
    const { changes } = await q.run('UPDATE event_tickets SET used_at = ?, used_by = ? WHERE id = ? AND used_at IS NULL', now(), req.userId, row.id)
    if (!changes) return err(res, 409, `That ticket was already used${row.used_at ? ` at ${new Date(Number(row.used_at)).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: ev.timezone || 'Africa/Lagos' })}` : ''}.`, { user: holder })
    res.json({ ok: true, ticket: { ...ticketOut(row), usedAt: now() }, user: holder })
  })

  // Every ticket you hold, soonest event first.
  app.get('/api/me/tickets', requireAuth, async (req, res) => {
    const evs = await q.all('SELECT * FROM events WHERE id IN (SELECT event_id FROM event_tickets WHERE user_id = ?) ORDER BY date', req.userId)
    res.json({ events: await Promise.all(evs.map(async (e) => ({ event: serializeEvent(e), tickets: (await ticketsOf(e.id, req.userId)).map(ticketOut) }))) })
  })
}
