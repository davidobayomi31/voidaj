// ── Payment safety (Nuel, Dec 26) ─────────────────────────────────────
// Two things founders control in Admin → Prices & Plans:
//   • An emergency stop: no new payment of any kind starts while it's on.
//     Payments already made still count, and nothing is lost.
//   • Checks on unusual spending. Nuel's proposed numbers are filled in, but
//     the checks stay off until a founder switches them on. Going over one
//     bans nobody: the purchase waits for a founder to allow it.
// Tickets have no spending check: Nuel wants separate limits for those.
import q, { getUserById, publicUser } from './db.js'
import { requireAuth } from './auth.js'
import { isFounder, audit } from './founder.js'

const err = (res, code, msg) => res.status(code).json({ error: msg })
const DAY = 86400000
const ALLOWED_FOR = 2 * DAY
// Amounts are in naira; tries is checkouts started within `minutes`.
// `cool` is how long to wait after too many tries, `open` checkouts open at
// once, `buys` purchases in a day. These three always apply, checks or not:
// `pending` minutes before an unfinished payment is looked up, `grace` days a
// plan stays on while a renewal is retried, and `payout` hours before a new
// bank account takes over.
export const PAY_DEFAULTS = { stop: false, checks: false, one: 50000, day: 100000, first: 25000, tries: 5, minutes: 15, cool: 30, open: 2, buys: 10, pending: 30, grace: 3, payout: 48 }
const BOUNDS = { one: [100, 1e8], day: [100, 1e8], first: [100, 1e8], tries: [1, 100], minutes: [1, 1440], cool: [0, 1440], open: [1, 20], buys: [1, 1000], pending: [10, 1440], grace: [0, 30], payout: [24, 336] }
export const STOPPED = 'Payments are paused for a short while. Nothing was taken. Please try again later.'

export async function paySafety() {
  const row = await q.get("SELECT value FROM site_settings WHERE id = 'pay'")
  return { ...PAY_DEFAULTS, ...(row ? JSON.parse(row.value) : {}) }
}
export const paymentsStopped = async () => (await paySafety()).stop

const stop = (message, status, code) => { throw Object.assign(new Error(message), { status, code }) }
// Called before every checkout (pricing.js). Throws when it can't go ahead.
export async function checkPurchase(user, { kind, itemId = '', amount, currency = 'NGN', label = '' }) {
  const s = await paySafety()
  if (s.stop) stop(STOPPED, 503, 'payments_stopped')
  if (!s.checks) return
  const now = Date.now()
  const { n } = await q.get('SELECT COUNT(*)::int AS n FROM purchases WHERE user_id = ? AND created_at > ?', user.id, now - s.minutes * 60000)
  const cool = await q.get('SELECT MAX(at) AS at FROM rate_hits WHERE key = ?', `pay-cool:${user.id}`)
  if (n >= s.tries || Number(cool?.at) > now - s.cool * 60000) {
    if (n >= s.tries && s.cool && !(Number(cool?.at) > now - s.cool * 60000)) await q.run('INSERT INTO rate_hits (key, at) VALUES (?, ?)', `pay-cool:${user.id}`, now)
    stop(`That’s a lot of payment attempts in a short time. Wait ${s.cool ? `up to ${s.cool} minutes` : 'a little'}, then try again.`, 429)
  }
  // Going back to the same thing is one checkout, however often it's opened.
  const open = await q.get("SELECT COUNT(DISTINCT (kind, item_id))::int AS n FROM purchases WHERE user_id = ? AND status = 'pending' AND created_at > ? AND NOT (kind = ? AND item_id = ?) AND COALESCE(meta, '') NOT LIKE '%\"renewal\":true%'", user.id, now - 30 * 60000, kind, itemId)
  if (open.n >= s.open) stop(`You have ${open.n} other payments open. Finish one, or wait half an hour, then try again.`, 429)
  if (kind === 'ticket' || currency !== 'NGN') return
  const same = await q.get('SELECT * FROM payment_holds WHERE user_id = ? AND kind = ? AND item_id = ? AND amount >= ? ORDER BY created_at DESC LIMIT 1', user.id, kind, itemId, amount)
  if (same?.status === 'allowed' && Number(same.decided_at) > now - ALLOWED_FOR) return
  const spent = Number((await q.get("SELECT COALESCE(SUM(amount), 0)::bigint AS n FROM purchases WHERE user_id = ? AND status = 'paid' AND kind <> 'ticket' AND currency = 'NGN' AND paid_at > ?", user.id, now - DAY)).n)
  const reason = amount > s.one * 100 ? 'one' : spent + amount > s.day * 100 ? 'day' : Number(user.created_at) > now - DAY && spent + amount > s.first * 100 ? 'first' : (await q.get("SELECT COUNT(*)::int AS n FROM purchases WHERE user_id = ? AND status = 'paid' AND kind <> 'ticket' AND paid_at > ?", user.id, now - DAY)).n >= s.buys ? 'buys' : ''
  if (!reason) return
  if (same?.status !== 'waiting') {
    await q.run("INSERT INTO payment_holds (id, user_id, kind, item_id, amount, label, reason, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting', ?)",
      `hold-${crypto.randomUUID().slice(0, 12)}`, user.id, kind, itemId, amount, String(label).slice(0, 160), reason, now)
  }
  stop('We check larger purchases by hand first, to keep your money safe. Nothing was taken. We’ll tell you as soon as you can pay.', 403, 'payment_review')
}

export function paySafetyRoutes(app, { requireAdmin, notice }) {
  const view = async (req) => ({
    ...(await paySafety()), founder: isFounder(req.userRow),
    holds: await Promise.all((await q.all("SELECT * FROM payment_holds WHERE status = 'waiting' ORDER BY created_at DESC LIMIT 100")).map(async (h) => ({
      id: h.id, label: h.label, amount: Number(h.amount), reason: h.reason, at: Number(h.created_at), user: await getUserById(h.user_id).then((u) => (u ? publicUser(u) : null)),
    }))),
  })
  app.get('/api/admin/pay-safety', requireAuth, requireAdmin, async (req, res) => res.json(await view(req)))
  app.put('/api/admin/pay-safety', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change this.')
    const next = await paySafety()
    for (const k of ['stop', 'checks']) if (req.body?.[k] !== undefined) next[k] = !!req.body[k]
    for (const [k, [min, max]] of Object.entries(BOUNDS)) {
      if (req.body?.[k] === undefined) continue
      const v = Number(String(req.body[k]).replace(/,/g, ''))
      if (!Number.isInteger(v) || v < min || v > max) return err(res, 400, `Enter a whole number from ${min.toLocaleString('en-GB')} to ${max.toLocaleString('en-GB')}.`)
      next[k] = v
    }
    await q.run("INSERT INTO site_settings (id, value) VALUES ('pay', ?) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value", JSON.stringify(next))
    await audit(q, req, 'payments.safety', JSON.stringify(next))
    res.json(await view(req))
  })
  app.post('/api/admin/pay-holds/:id', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can decide this.')
    const allow = req.body?.allow === true
    const h = await q.get("UPDATE payment_holds SET status = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'waiting' RETURNING *", allow ? 'allowed' : 'refused', req.userId, Date.now(), String(req.params.id).slice(0, 40))
    if (!h) return err(res, 404, 'That one has already been decided.')
    await notice(h.user_id, allow
      ? { title: 'You can go ahead and pay', body: `We’ve checked “${h.label}”. Go back to it within two days to pay.`, link: '/settings/plan' }
      : { title: 'We couldn’t approve that purchase', body: `“${h.label}” wasn’t approved, and nothing was taken. If that seems wrong, tell us from Help & Support.`, link: '/settings/help' })
    await audit(q, req, allow ? 'payments.allowed' : 'payments.refused', `${h.user_id} ${h.label}`.slice(0, 200))
    res.json(await view(req))
  })
}
