// Money edge cases: tickets paid for late, steps that fail after a payment,
// repeated dispute messages and a corrected legal name. Paystack is faked.
import crypto from 'crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q from '../server/db.js'

const SECRET = 'sk_test_voidaj_fake'
const fake = { initialized: [], verified: {} }
const realFetch = globalThis.fetch
const reply = (data, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => (ok ? { status: true, data } : { status: false, message: data }) })
beforeAll(() => {
  process.env.PAYSTACK_SECRET_KEY = SECRET
  process.env.CRON_SECRET = 'cron-secret'
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts = {}) => {
    if (!String(url).startsWith('https://api.paystack.co')) return realFetch(url, opts)
    const path = new URL(url).pathname
    if (path === '/transaction/initialize') { const b = JSON.parse(opts.body); fake.initialized.push(b); return reply({ authorization_url: `https://checkout.paystack.com/${b.reference}` }) }
    if (path.startsWith('/transaction/verify/')) { const d = fake.verified[decodeURIComponent(path.split('/').pop())]; return d ? reply(d) : reply('not found', false) }
    return reply(`unexpected ${path}`, false)
  })
})
afterAll(async () => { delete process.env.PAYSTACK_SECRET_KEY; delete process.env.CRON_SECRET; vi.restoreAllMocks(); for (const t of ['finance_entries', 'purchases']) await q.run(`DELETE FROM ${t}`) })

const date = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)
const makeShow = async (quantity) => {
  const host = await signUp('Host')
  await q.run('INSERT INTO payout_accounts (user_id, subaccount_code, created_at) VALUES (?, ?, ?)', host.user.id, 'ACCT_host', Date.now())
  const ev = (await host.agent.post('/api/events').send({ title: 'Small show', date, tickets: [{ kind: 'regular', price: '5,000', quantity }] })).body.event
  const type = (await host.agent.get(`/api/events/${ev.id}/tickets`)).body.types[0]
  return { host, ev, type }
}
// Starts a checkout and gives back its reference.
const buy = async (who, { ev, type }) => {
  const res = await who.agent.post(`/api/events/${ev.id}/tickets/checkout`).send({ typeId: type.id, quantity: 1 })
  expect(res.status).toBe(200)
  return fake.initialized.at(-1).reference
}
const pay = (who, reference) => {
  const i = fake.initialized.find((x) => x.reference === reference)
  fake.verified[reference] = { status: 'success', amount: i.amount, currency: 'NGN' }
  return who.agent.post('/api/payments/verify').send({ reference })
}
const held = async (ev) => (await q.get('SELECT COUNT(*)::int AS n FROM event_tickets WHERE event_id = ?', ev.id)).n
const statusOf = async (reference) => (await q.get('SELECT status FROM purchases WHERE reference = ?', reference)).status

describe('tickets paid for on an old payment page', () => {
  it('are not issued twice over when someone started again, and the money is marked to go back', async () => {
    const show = await makeShow(1)
    const buyer = await signUp('Twice')
    const first = await buy(buyer, show)
    const second = await buy(buyer, show)
    expect((await pay(buyer, second)).body.ok).toBe(true)
    const late = (await pay(buyer, first)).body
    expect(late).toMatchObject({ ok: false, soldOut: true })
    expect(await held(show.ev)).toBe(1)
    expect(await statusOf(first)).toBe('refund_due')
    expect((await q.get("SELECT COUNT(*)::int AS n FROM risk_flags WHERE user_id = ? AND kind = 'sold_out' AND detail LIKE ?", buyer.user.id, `%${first}%`)).n).toBe(1)
    expect(await q.get('SELECT 1 FROM finance_entries WHERE note LIKE ?', `%${first}%`)).toBeFalsy()
    // Paystack telling us again changes nothing.
    await pay(buyer, first)
    expect(await held(show.ev)).toBe(1)
    expect(await statusOf(first)).toBe('refund_due')
  })

  it('are not issued once the places went to someone else', async () => {
    const show = await makeShow(1)
    const [slow, quick] = [await signUp('Slow'), await signUp('Quick')]
    const old = await buy(slow, show)
    await q.run('UPDATE purchases SET created_at = ? WHERE reference = ?', Date.now() - 31 * 60000, old)
    const theirs = await buy(quick, show)
    // Still only being paid for: the place is theirs already.
    expect((await pay(slow, old)).body.soldOut).toBe(true)
    expect((await pay(quick, theirs)).body.ok).toBe(true)
    expect(await held(show.ev)).toBe(1)
  })

  it('are still issued late when there’s room', async () => {
    const show = await makeShow(5)
    const buyer = await signUp('Late')
    const old = await buy(buyer, show)
    await q.run('UPDATE purchases SET created_at = ? WHERE reference = ?', Date.now() - 31 * 60000, old)
    expect((await pay(buyer, old)).body.ok).toBe(true)
    expect(await held(show.ev)).toBe(1)
  })
})

describe('a step that fails after the money is in', () => {
  // The database refuses to add anyone to a chat, as if it hiccuped.
  const breakChats = () => q.run(`CREATE OR REPLACE FUNCTION test_no_chat() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'hiccup'; END $$ LANGUAGE plpgsql`)
    .then(() => q.run('CREATE TRIGGER test_no_chat BEFORE INSERT ON chat_members FOR EACH ROW EXECUTE FUNCTION test_no_chat()'))
  const mend = () => q.run('DROP TRIGGER test_no_chat ON chat_members')
  const inCircle = async (who, ev) => !!(await q.get('SELECT 1 FROM chat_members m JOIN chats c ON c.id = m.chat_id WHERE c.event_id = ? AND m.user_id = ?', ev.id, who.user.id))
  const cron = () => request(app).get('/api/cron/payments').set('authorization', 'Bearer cron-secret')

  it('is run again by the hourly job', async () => {
    const show = await makeShow(5)
    const buyer = await signUp('Unlucky')
    const ref = await buy(buyer, show)
    await breakChats()
    try { await pay(buyer, ref) } finally { await mend() }
    expect(await statusOf(ref)).toBe('paid')
    expect(await inCircle(buyer, show.ev)).toBe(false)
    expect((await cron()).status).toBe(200)
    expect(await inCircle(buyer, show.ev)).toBe(true)
    expect(await held(show.ev)).toBe(1)
  })
})

describe('dispute messages', () => {
  const send = (event, reference, id) => {
    const raw = JSON.stringify({ event, data: { id, transaction: { reference }, resolution: 'merchant-accepted' } })
    return request(app).post('/api/paystack/webhook').set('Content-Type', 'application/json')
      .set('x-paystack-signature', crypto.createHmac('sha512', SECRET).update(raw).digest('hex')).send(raw)
  }
  const state = async (ref) => (await q.get('SELECT chargeback_status FROM job_payments WHERE reference = ?', ref)).chargeback_status

  it('don’t reopen a settled dispute, but a new dispute does', async () => {
    const [payer, payee] = [await signUp('Payer'), await signUp('Payee')]
    const ref = `vjp_${crypto.randomUUID().slice(0, 8)}`
    await q.run("INSERT INTO job_payments (id, job_id, payer_id, payee_id, amount, fee, currency, reference, status, created_at) VALUES (?, 'job-x', ?, ?, 500000, 0, 'NGN', ?, 'paid', ?)",
      `pay_${ref}`, payer.user.id, payee.user.id, ref, Date.now())
    await send('charge.dispute.create', ref, 111)
    expect(await state(ref)).toBe('open')
    await send('charge.dispute.resolve', ref, 111)
    await send('charge.dispute.create', ref, 111)
    await send('charge.dispute.remind', ref, 111)
    expect(await state(ref)).toMatch(/^resolved/)
    await send('charge.dispute.create', ref, 222)
    expect(await state(ref)).toBe('open')
  })
})

describe('a corrected legal name', () => {
  it('stays when a bank change that was waiting takes effect', async () => {
    const m = await signUp('Worker')
    await q.run("INSERT INTO payout_accounts (user_id, subaccount_code, account_name, legal_name, created_at) VALUES (?, 'ACCT_old', 'ADA OBI', 'Ada Obbi', ?)", m.user.id, Date.now())
    await q.run(`INSERT INTO payout_changes (id, user_id, bank_code, account_name, subaccount_code, legal_name, confirmed_at, effective_at, created_at)
      VALUES (?, ?, '058', 'ADA OBI', 'ACCT_new', 'Ada Obbi', ?, ?, ?)`, `poc_${m.user.id}`, m.user.id, Date.now(), Date.now() + 3600000, Date.now())
    expect((await m.agent.post('/api/payments/payout/legal-name').send({ legalName: 'Ada Obi' })).status).toBe(200)
    await q.run('UPDATE payout_changes SET effective_at = 1 WHERE user_id = ?', m.user.id)
    const me = (await m.agent.get('/api/payments/me')).body
    expect(me.payout.legalName).toBe('Ada Obi')
  })
})
