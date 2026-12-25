// Prices, plans, tickets, adverts and promoted listings (Dec 24). Paystack is
// faked, as in payments.test.js.
import crypto from 'crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q from '../server/db.js'
import { forgetPlans } from '../server/plans.js'
import { feeFor } from '../server/payments.js'

const SECRET = 'sk_test_voidaj_fake'
const fake = { initialized: [], verified: {} }
const realFetch = globalThis.fetch
const reply = (data, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => (ok ? { status: true, data } : { status: false, message: data }) })
beforeAll(() => {
  process.env.PAYSTACK_SECRET_KEY = SECRET
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts = {}) => {
    if (!String(url).startsWith('https://api.paystack.co')) return realFetch(url, opts)
    const path = new URL(url).pathname
    if (path === '/transaction/initialize') { const b = JSON.parse(opts.body); fake.initialized.push(b); return reply({ authorization_url: `https://checkout.paystack.com/${b.reference}` }) }
    if (path.startsWith('/transaction/verify/')) { const d = fake.verified[decodeURIComponent(path.split('/').pop())]; return d ? reply(d) : reply('not found', false) }
    return reply(`unexpected ${path}`, false)
  })
})
afterAll(async () => { delete process.env.PAYSTACK_SECRET_KEY; vi.restoreAllMocks(); for (const t of ['prices', 'ticket_rates', 'finance_entries', 'purchases']) await q.run(`DELETE FROM ${t}`) })

const last = () => fake.initialized.at(-1)
const pay = async (who, over = {}) => {
  const i = last()
  fake.verified[i.reference] = { status: 'success', amount: i.amount, currency: 'NGN', ...over }
  return who.agent.post('/api/payments/verify').send({ reference: i.reference })
}
const setPrice = (id, naira) => q.run('INSERT INTO prices (id, amount, updated_at) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET amount = EXCLUDED.amount', id, naira * 100, Date.now())
const admin = async (founder) => {
  const p = await signUp('Admin')
  await q.run('UPDATE users SET is_admin = 1, is_founder = ? WHERE id = ?', founder ? 1 : 0, p.user.id)
  return p
}

describe('prices', () => {
  it('are changed by founders only, and checked', async () => {
    const [founder, staff, member] = [await admin(true), await admin(false), await signUp()]
    const put = (who, prices) => who.agent.put('/api/admin/prices').send({ prices })
    expect((await put(member, { plan_pro_month: '2,000' })).status).toBe(403)
    expect((await put(staff, { plan_pro_month: '2,000' })).status).toBe(403)
    expect((await put(founder, { plan_pro_month: 'two thousand' })).status).toBe(400)
    expect((await put(founder, { ticket_percent: '80' })).status).toBe(400)
    expect((await put(founder, { plan_pro_month: '2,000', ticket_percent: '2.5' })).body.prices).toEqual({ plan_pro_month: 200000, ticket_percent: 250 })
    expect((await request(app).get('/api/prices')).body.plans).toMatchObject([{ id: 'pro', month: 200000, year: null }])
    await put(founder, { ticket_percent: '' })
    expect((await founder.agent.get('/api/admin/prices')).body.prices.ticket_percent).toBeUndefined()
  })
  it('sell nothing while payments are off', async () => {
    const m = await signUp()
    delete process.env.PAYSTACK_SECRET_KEY
    expect((await request(app).get('/api/prices')).body).toMatchObject({ enabled: false, prices: {}, plans: [] })
    expect((await m.agent.post('/api/plans/checkout').send({ plan: 'pro', period: 'month' })).status).toBe(503)
    process.env.PAYSTACK_SECRET_KEY = SECRET
  })
})

describe('plans', () => {
  it('start once paid, are recorded as revenue once, and never verify anyone', async () => {
    const m = await signUp('Payer')
    const thief = await signUp()
    expect((await m.agent.post('/api/plans/checkout').send({ plan: 'business', period: 'month' })).status).toBe(503)
    expect((await m.agent.post('/api/plans/checkout').send({ plan: 'pro', period: 'month' })).body.total).toBe(200000)
    const ref = last().reference
    expect((await pay(m, { amount: 100 })).body.ok).toBe(false)
    expect((await m.agent.get('/api/me/plan')).body.plan).toBe(null)
    fake.verified[ref].amount = 200000
    expect((await thief.agent.post('/api/payments/verify').send({ reference: ref })).status).toBe(404)
    expect((await pay(m)).body).toMatchObject({ ok: true, kind: 'plan' })
    const until = (await m.agent.get('/api/me/plan')).body.planUntil
    const body = JSON.stringify({ event: 'charge.success', data: { reference: ref, status: 'success', amount: 200000, currency: 'NGN' } })
    await request(app).post('/api/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', crypto.createHmac('sha512', SECRET).update(body).digest('hex')).send(body)
    const after = (await m.agent.get('/api/me/plan')).body
    expect(after).toMatchObject({ plan: 'pro', planUntil: until })
    expect(after.purchases).toHaveLength(1)
    expect(after.user).toMatchObject({ plus: 'pro', idVerified: false })
    expect((await q.get("SELECT COUNT(*)::int AS n FROM finance_entries WHERE kind = 'revenue' AND note LIKE ?", `%${ref}%`)).n).toBe(1)
    // Another month goes on the end.
    await m.agent.post('/api/plans/checkout').send({ plan: 'pro', period: 'month' })
    await pay(m)
    expect((await m.agent.get('/api/me/plan')).body.planUntil - until).toBe(30 * 86400000)
    await q.run('UPDATE users SET plan_until = 1 WHERE id = ?', m.user.id)
    expect((await m.agent.get('/api/me/plan')).body.plan).toBe(null)
  })
})

describe('tickets', () => {
  const date = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)
  const makeEvent = async (host, tickets, extra = {}) => (await host.agent.post('/api/events').send({ title: 'Live show', date, tickets, ...extra })).body.event
  const payout = (u) => q.run('INSERT INTO payout_accounts (user_id, subaccount_code, created_at) VALUES (?, ?, ?)', u.user.id, 'ACCT_host', Date.now())
  const buy = (who, ev, typeId, quantity) => who.agent.post(`/api/events/${ev.id}/tickets/checkout`).send({ typeId, quantity })
  const types = async (who, ev) => (await who.agent.get(`/api/events/${ev.id}/tickets`)).body.types

  it('go to the host’s bank, with one code each, checked in once', async () => {
    const [host, buyer, other] = [await signUp('Host'), await signUp('Buyer'), await signUp()]
    const ev = await makeEvent(host, [{ kind: 'regular', price: '5,000' }, { kind: 'vip', price: '20000', quantity: 2 }, { kind: 'group', price: '4000' }])
    expect(ev.paid).toBe(true)
    let [reg, vip, group] = await types(buyer, ev)
    expect(reg.onSale).toBe(false)
    expect((await buy(buyer, ev, reg.id, 1)).status).toBe(400)
    await payout(host);
    [reg, vip, group] = await types(buyer, ev)
    expect(reg.onSale).toBe(true)
    // No going without a ticket.
    expect((await buyer.agent.post(`/api/events/${ev.id}/rsvp`).send({ status: 'going' })).body.needsTicket).toBe(true)
    expect((await buy(buyer, ev, group.id, 3)).status).toBe(400)
    expect((await buy(buyer, ev, vip.id, 3)).status).toBe(409)
    await setPrice('ticket_percent', 2) // 200 hundredths = 2%
    const bought = await buy(buyer, ev, reg.id, 2)
    const share = 20000, fee = feeFor(1000000)
    expect(bought.body.total).toBe(1000000 + fee)
    expect(last()).toMatchObject({ subaccount: 'ACCT_host', transaction_charge: share + fee, bearer: 'account' })
    expect((await pay(buyer)).body).toMatchObject({ ok: true, kind: 'ticket' })
    const { mine } = (await buyer.agent.get(`/api/events/${ev.id}/tickets`)).body
    expect(mine).toHaveLength(2)
    expect(mine[0].code).not.toBe(mine[1].code)
    expect((await buyer.agent.get(`/api/events/${ev.id}/people`)).body.totals.going).toBe(1)
    expect((await buyer.agent.post(`/api/events/${ev.id}/rsvp`).send({ status: 'going' })).status).toBe(400)
    // Only VOIDAJ's share is its revenue.
    expect(Number((await q.get("SELECT amount FROM finance_entries WHERE kind = 'revenue' AND note LIKE ?", `%${last().reference}%`)).amount)).toBe(share)

    const door = (who, code) => who.agent.post(`/api/events/${ev.id}/tickets/check-in`).send({ code })
    expect((await door(other, mine[0].code)).status).toBe(403)
    expect((await door(host, 'AAAA-AAAA')).status).toBe(404)
    expect((await door(host, mine[0].code.toLowerCase())).status).toBe(200)
    expect((await door(host, mine[0].code)).status).toBe(409)
    expect((await other.agent.get(`/api/events/${ev.id}/tickets/sold`)).status).toBe(403)
    const sold = (await host.agent.get(`/api/events/${ev.id}/tickets/sold`)).body
    expect(sold).toMatchObject({ total: 2, used: 1, taken: 980000 })
    expect(JSON.stringify(sold)).not.toContain(mine[1].code)
    // The host can't delete their account from under ticket holders.
    expect((await host.agent.delete('/api/auth/me').send({ password: host.password })).status).toBe(400)
  })
  it('take 5%, 7% when VOIDAJ helps, or an agreed rate, from the buyer or the organiser', async () => {
    const [boss, staff, host, buyer] = [await admin(true), await admin(false), await signUp('Rated'), await signUp()]
    await payout(host)
    const [ev, two] = [await makeEvent(host, [{ kind: 'regular', price: '10000' }]), await makeEvent(host, [{ kind: 'regular', price: '10000' }])]
    const quote = async (e) => (await buyer.agent.get(`/api/events/${e.id}/tickets/quote?type=${(await types(buyer, e))[0].id}&quantity=1`)).body
    const rate = (who, body) => who.agent.put('/api/admin/ticket-rates').send(body)
    await q.run("DELETE FROM prices WHERE id LIKE 'ticket_percent%'")
    expect(await quote(ev)).toMatchObject({ share: 0, amount: 1000000 })
    await setPrice('ticket_percent', 5); await setPrice('ticket_percent_managed', 7)
    expect(await quote(ev)).toMatchObject({ share: 50000, amount: 950000, total: 1000000 + feeFor(1000000) })
    await boss.agent.put('/api/admin/plans').send({ hostPaysShare: false })
    expect(await quote(ev)).toMatchObject({ share: 50000, amount: 1000000, total: 1050000 + feeFor(1050000) })
    const { handle } = await q.get('SELECT handle FROM users WHERE id = ?', host.user.id)
    const agreed = { scope: 'host', who: handle, kind: 'agreed', percent: '3.5' }
    for (const p of [staff, host]) expect((await rate(p, agreed)).status).toBe(403)
    for (const bad of [{ percent: '' }, { percent: '50' }, { percent: '-1' }, { scope: 'all' }]) expect((await rate(boss, { ...agreed, ...bad })).status).toBe(400)
    expect((await rate(boss, { ...agreed, who: '@nobody_at_all' })).status).toBe(404)
    expect((await rate(boss, agreed)).body.ticketRates).toMatchObject([{ scope: 'host', percent: 350 }])
    // An event's own rate comes before its organiser's.
    expect((await rate(boss, { scope: 'event', who: `https://voidaj.com/event/${two.id}?x=1`, kind: 'managed' })).status).toBe(200)
    expect((await quote(ev)).share).toBe(35000)
    expect((await quote(two)).share).toBe(70000)
    // Taken from the organiser: the buyer pays the ticket price and the card fee.
    expect((await boss.agent.put('/api/admin/plans').send({ hostPaysShare: true })).body.hostPaysShare).toBe(true)
    expect(await quote(two)).toMatchObject({ share: 70000, amount: 930000, total: 1000000 + feeFor(1000000), added: feeFor(1000000) })
    expect((await host.agent.get(`/api/events/${two.id}/tickets`)).body.rate).toEqual({ percent: 700, from: 'host' })
    expect((await buyer.agent.get(`/api/events/${two.id}/tickets`)).body.rate).toBeUndefined()
    await buy(buyer, two, (await types(buyer, two))[0].id, 1)
    expect(last()).toMatchObject({ amount: 1000000 + feeFor(1000000), transaction_charge: 70000 + feeFor(1000000) })
    await boss.agent.delete(`/api/admin/ticket-rates/host/${host.user.id}`)
    expect((await quote(ev)).share).toBe(50000)
    // Free tickets have no commission.
    const free = await makeEvent(host, [{ kind: 'regular', price: '0' }])
    expect(await quote(free)).toMatchObject({ share: 0, total: 0 })
  })
  it('can’t be oversold by two people paying at once', async () => {
    const [host, x, y] = [await signUp(), await signUp(), await signUp()]
    await payout(host)
    const ev = await makeEvent(host, [{ kind: 'regular', price: '1000' }], { capacity: 1 })
    const [t] = await types(x, ev)
    const both = await Promise.all([buy(x, ev, t.id, 1), buy(y, ev, t.id, 1)])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
  })
  it('gives free tickets straight away, and only the maker can change them', async () => {
    const [host, guest] = [await signUp(), await signUp()]
    const ev = await makeEvent(host, [{ kind: 'regular', price: '0', quantity: 5 }])
    const [t] = await types(guest, ev)
    expect((await buy(guest, ev, t.id, 2)).body.mine).toHaveLength(2)
    expect((await guest.agent.put(`/api/events/${ev.id}/tickets`).send({ types: [] })).status).toBe(403)
    expect((await host.agent.put(`/api/events/${ev.id}/tickets`).send({ types: [{ price: 'lots' }] })).status).toBe(400)
    expect((await host.agent.put(`/api/events/${ev.id}/tickets`).send({ types: [] })).body.paid).toBe(false)
    expect((await guest.agent.get('/api/me/tickets')).body.events[0].tickets).toHaveLength(2)
  })
})

describe('adverts', () => {
  it('go live once paid for, for the days and place chosen', async () => {
    const [boss, adv, near, far] = [await admin(false), await signUp(), await signUp(), await signUp()]
    await q.run("UPDATE users SET city = 'Ikeja', country = 'NG' WHERE id = ?", near.user.id)
    await q.run("UPDATE users SET city = 'Kano', country = 'NG' WHERE id = ?", far.user.id)
    await setPrice('ad_region_7', 5000)
    const form = { businessName: 'Lagos Bakes', days: 7, reach: 'region', region: 'Lagos' }
    expect((await adv.agent.post('/api/ads').send({ ...form, region: 'Atlantis' })).status).toBe(400)
    const { ad } = (await adv.agent.post('/api/ads').send(form)).body
    expect(ad).toMatchObject({ days: 7, region: 'Lagos', price: 500000, status: 'pending' })
    await setPrice('ad_region_7', 9000) // a later change doesn't move theirs
    expect((await adv.agent.post(`/api/ads/${ad.id}/pay`)).status).toBe(400)
    await boss.agent.post(`/api/admin/ads/${ad.id}`).send({ decision: 'approve' })
    const sees = async (who) => (await who.agent.get('/api/ads')).body.ads.some((x) => x.id === ad.id)
    expect(await sees(near)).toBe(false)
    expect((await near.agent.post(`/api/ads/${ad.id}/pay`)).status).toBe(404)
    expect((await adv.agent.post(`/api/ads/${ad.id}/pay`)).body.total).toBe(500000)
    await pay(adv)
    expect(await sees(near)).toBe(true)
    expect(await sees(far)).toBe(false)
    const live = (await adv.agent.get('/api/ads/mine')).body.ads.find((x) => x.id === ad.id)
    expect(live.status).toBe('live')
    expect(Math.round((live.endsAt - Date.now()) / 86400000)).toBe(7)
  })
  it('go live on approval when there’s no price', async () => {
    const [boss, adv] = [await admin(false), await signUp()]
    const { ad } = (await adv.agent.post('/api/ads').send({ businessName: 'No Price', days: 14, reach: 'universal' })).body
    expect((await boss.agent.post(`/api/admin/ads/${ad.id}`).send({ decision: 'approve' })).body.ad.status).toBe('live')
  })
})

describe('promoted listings', () => {
  it('are paid for when there’s a price, with one a month in Business Pro', async () => {
    const owner = await signUp()
    const biz = (await owner.agent.post('/api/businesses').send({ name: 'Shop', category: 'other', categoryOther: 'Shop' })).body.business
    const add = async (title) => (await owner.agent.post(`/api/businesses/${biz.id}/listings`).send({ kind: 'product', title, price: 1000 })).body.listing
    const [one, two] = [await add('Lamp'), await add('Chair')]
    const promote = (l) => owner.agent.post(`/api/businesses/${biz.id}/promote`).send({ listingId: l.id, goal: 'enquiries', audience: 'city', days: 7 })
    await setPrice('promo_7', 1500)
    expect((await promote(one)).body.total).toBe(150000)
    await pay(owner)
    expect((await promote(one)).status).toBe(409)
    await q.run("UPDATE users SET plan = 'business', plan_until = ? WHERE id = ?", Date.now() + 86400000, owner.user.id)
    expect((await promote(two)).body.promotion.live).toBe(true)
    expect((await owner.agent.get('/api/promotions/offer')).body.freeLeft).toBe(0)
  })
  it('are only free up to the length the plan includes', async () => {
    const owner = await signUp()
    const biz = (await owner.agent.post('/api/businesses').send({ name: 'Long', category: 'other', categoryOther: 'Shop' })).body.business
    const { listing } = (await owner.agent.post(`/api/businesses/${biz.id}/listings`).send({ kind: 'product', title: 'Rug', price: 1000 })).body
    await q.run("UPDATE users SET plan = 'business', plan_until = ? WHERE id = ?", Date.now() + 86400000, owner.user.id)
    await setPrice('promo_14', 2500)
    expect((await owner.agent.get('/api/promotions/offer')).body).toMatchObject({ freeLeft: 1, freeDays: 7 })
    expect((await owner.agent.post(`/api/businesses/${biz.id}/promote`).send({ listingId: listing.id, goal: 'enquiries', audience: 'city', days: 14 })).body.total).toBe(250000)
  })
})

// Nuel, Dec 24, 8:24 PM: "Renew a job listing for 30 days… Bumping up".
describe('bumping up a listing', () => {
  const DAY = 86400000
  const bump = (who, id) => who.agent.post(`/api/jobs/${id}/bump`)
  const poster = async () => { const p = await signUp(); await q.run('UPDATE users SET email_confirmed_at = ? WHERE id = ?', Date.now(), p.user.id); return p }
  const job = async (p, title) => (await p.agent.post('/api/jobs').send({ title, category: 'bump-test' })).body.job
  const order = async () => (await request(app).get('/api/jobs?category=bump-test')).body.jobs.map((j) => j.title)
  const until = async (id) => Math.round((Number((await q.get('SELECT bumped_until FROM jobs WHERE id = ?', id)).bumped_until) - Date.now()) / DAY)

  it('goes above the others once paid, for 30 days, and only its owner can', async () => {
    const [p, other] = [await poster(), await signUp()]
    const first = await job(p, 'First'); await job(p, 'Second'); const third = await job(p, 'Third')
    expect((await bump(p, first.id)).status).toBe(503) // no price yet
    await setPrice('bump_job', 200)
    expect((await bump(other, first.id)).status).toBe(404)
    expect((await bump(p, first.id)).body.total).toBe(20000)
    expect(last().callback_url).toContain(`/jobs?job=${first.id}&paystack=bump`)
    expect(await order()).toEqual(['Third', 'Second', 'First']) // not until it's paid
    await pay(p); await pay(p) // confirming twice adds the days once
    expect(await order()).toEqual(['First', 'Third', 'Second'])
    expect(await until(first.id)).toBe(30)
    await bump(p, third.id); await pay(p)
    expect((await order())[0]).toBe('Third')
    await bump(p, first.id); await pay(p) // again: back to the top, 30 more days
    expect((await order())[0]).toBe('First')
    expect(await until(first.id)).toBe(60)
    await q.run('UPDATE jobs SET bumped_until = 1 WHERE id IN (?, ?)', first.id, third.id)
    expect(await order()).toEqual(['Third', 'Second', 'First'])
    await q.run("UPDATE jobs SET status = 'completed' WHERE id = ?", first.id)
    expect((await bump(p, first.id)).status).toBe(400)
    const books = await q.all("SELECT category, amount FROM finance_entries WHERE kind = 'revenue' AND note LIKE 'Bumping up%'")
    expect(books).toHaveLength(3)
    expect(books[0].category).toBe('promotions')
  })

  it('works for services, at their own price', async () => {
    const p = await poster()
    const add = async (title) => (await p.agent.post('/api/services').send({ title, category: 'bump-svc', price: '5000' })).body.service
    const one = await add('Braids'); await add('Nails')
    await setPrice('bump_service', 250)
    expect((await bump(p, one.id)).body.total).toBe(25000)
    expect(last().callback_url).toContain(`/services?view=mine&s=${one.id}&paystack=bump`)
    await pay(p)
    const list = (await request(app).get('/api/services?category=bump-svc')).body.services
    expect(list.map((s) => s.title)).toEqual(['Braids', 'Nails'])
    expect(list[0].bumpedUntil).toBeGreaterThan(Date.now())
    expect(list[1].bumpedUntil).toBe(null)
  })
})

// Nuel's subscription arrangement, Dec 24 (server/plans.js).
describe('subscriptions', () => {
  const DAY = 86400000
  const me = async (p) => (await p.agent.get('/api/me/plan')).body
  const onPlan = (p, plan, days) => q.run('UPDATE users SET plan = ?, plan_until = ? WHERE id = ?', plan, Date.now() + days * DAY, p.user.id)
  const plans = (who, body) => who.agent.put('/api/admin/plans').send(body)
  afterAll(async () => { await q.run('DELETE FROM plan_settings'); forgetPlans() })

  it('everyone starts on Basic and sees what they have and have used', async () => {
    const d = await me(await signUp())
    expect(d).toMatchObject({ name: 'Basic', plan: null, limitsOn: false, next: [], slots: [], purchases: [] })
    expect(d.allowances).toMatchObject({ communities: 1, events: 2, jobs: 2, services: 2, businesses: 1, photos: 5, postDays: 90, badges: 0, insights: false })
    expect(d.usage).toMatchObject({ communities: 0, jobs: 0 })
  })

  it('moving up starts now and keeps the time left for afterwards; moving down waits', async () => {
    const p = await signUp()
    await setPrice('plan_pro_month', 2000); await setPrice('plan_business_month', 5000)
    await onPlan(p, 'pro', 20)
    await p.agent.post('/api/plans/checkout').send({ plan: 'business', period: 'month' })
    await pay(p)
    const up = await me(p)
    expect(up).toMatchObject({ plan: 'business', period: 'month' })
    expect(Math.round((up.planUntil - Date.now()) / DAY)).toBe(30)
    expect(Math.round((up.next[0].until - up.next[0].from) / DAY)).toBe(20)
    await p.agent.post('/api/plans/checkout').send({ plan: 'pro', period: 'month' })
    await pay(p)
    const down = await me(p)
    expect(down.plan).toBe('business')
    expect(down.planUntil).toBe(up.planUntil)
    expect(Math.round((down.next[0].until - down.next[0].from) / DAY)).toBe(50)
    await q.run('UPDATE users SET plan_until = ? WHERE id = ?', Date.now() - 1000, p.user.id)
    expect(await me(p)).toMatchObject({ plan: 'pro', next: [] })
  })

  it('cancelling keeps the time paid for, and can be undone', async () => {
    const p = await signUp()
    expect((await p.agent.post('/api/plans/cancel').send({ cancelled: true })).status).toBe(400)
    await onPlan(p, 'pro', 9)
    await p.agent.post('/api/plans/cancel').send({ cancelled: true })
    expect(await me(p)).toMatchObject({ plan: 'pro', cancelled: true })
    await p.agent.post('/api/plans/cancel').send({ cancelled: false })
    expect(await me(p)).toMatchObject({ plan: 'pro', cancelled: false })
  })

  it('founders change what plans give and add plans; nobody else can', async () => {
    const [member, staff, boss] = [await signUp(), await admin(false), await admin(true)]
    for (const p of [member, staff]) expect((await plans(p, { limitsOn: true })).status).toBe(403)
    expect((await plans(boss, { plans: [{ id: 'pro', gives: { communities: 'lots' } }] })).status).toBe(400)
    expect((await plans(boss, { plans: [{ id: 'pro', gives: { communities: '' } }] })).status).toBe(400)
    expect((await plans(boss, { plans: [{ id: 'pro', gives: { communities: '7' } }] })).body.plans.find((p) => p.id === 'pro').gives).toMatchObject({ communities: 7, photos: 10 })
    const added = (await plans(boss, { add: 'Creator' })).body
    expect(added.plans.find((p) => p.id === 'creator')).toMatchObject({ onSale: false })
    expect(added.items.some((i) => i.id === 'plan_creator_month')).toBe(true)
    await plans(boss, { plans: [{ id: 'creator', onSale: true, gives: { events: 40 } }] })
    await setPrice('plan_creator_month', 3000)
    expect((await request(app).get('/api/prices')).body.compare.find((p) => p.id === 'creator')).toMatchObject({ month: 300000 })
    await onPlan(member, 'creator', 5)
    expect((await me(member)).allowances.events).toBe(40)
  })

  it('limits stop new things only, extra room lifts them, and nothing made is lost', async () => {
    const [p, boss] = [await signUp(), await admin(true)]
    await q.run('UPDATE users SET email_confirmed_at = ? WHERE id = ?', Date.now(), p.user.id)
    await setPrice('slot_jobs_month', 500)
    const job = (title) => p.agent.post('/api/jobs').send({ title, category: 'Moving' })
    const slot = () => p.agent.post('/api/slots/checkout').send({ entitlement: 'jobs', period: 'month', quantity: 3 })
    for (const t of ['One', 'Two', 'Three', 'Four']) expect((await job(t)).status).toBe(200)
    expect((await slot()).status).toBe(503) // nothing to add to while limits are off
    await plans(boss, { limitsOn: true })
    const no = await job('Five')
    expect(no.status).toBe(403)
    expect(no.body).toMatchObject({ code: 'plan_limit', entitlement: 'jobs' })
    expect((await me(p)).usage.jobs).toBe(4)
    expect((await slot()).body.total).toBe(150000)
    await pay(p); await pay(p) // confirming twice adds it once
    expect(await me(p)).toMatchObject({ allowances: { jobs: 5 }, extra: { jobs: 3 } })
    expect((await job('Five')).status).toBe(200)
    expect((await job('Six')).status).toBe(403)
    await q.run('UPDATE extra_slots SET until = 1 WHERE user_id = ?', p.user.id)
    expect((await me(p)).usage.jobs).toBe(5)
    await plans(boss, { limitsOn: false })
    expect((await job('Six')).status).toBe(200)
  })

  it('one more business page can be bought', async () => {
    const [p, boss] = [await signUp(), await admin(true)]
    expect((await boss.agent.get('/api/admin/prices')).body.items.find((i) => i.id === 'slot_businesses_month')).toMatchObject({ group: 'slots', suggest: '1,000' })
    await setPrice('slot_businesses_month', 1000)
    const biz = (name) => p.agent.post('/api/businesses').send({ name, category: 'other', categoryOther: 'Shop' })
    await plans(boss, { limitsOn: true })
    expect((await biz('One')).status).toBe(200)
    expect((await biz('Two')).status).toBe(403)
    expect((await request(app).get('/api/prices')).body.slots.find((s) => s.id === 'businesses')).toMatchObject({ month: 100000 })
    expect((await p.agent.post('/api/slots/checkout').send({ entitlement: 'businesses', period: 'month', quantity: 1 })).body.total).toBe(100000)
    await pay(p)
    expect((await biz('Two')).status).toBe(200)
    expect((await biz('Three')).status).toBe(403)
    await plans(boss, { limitsOn: false })
  })

  it('insights and business performance come with the plans that include them', async () => {
    const p = await signUp()
    expect((await p.agent.get('/api/me/insights')).status).toBe(403)
    await onPlan(p, 'pro', 5)
    expect((await p.agent.get('/api/me/insights')).body).toMatchObject({ posts: { now: 0, before: 0 }, topPosts: [] })
    const biz = (await p.agent.post('/api/businesses').send({ name: 'Numbers', category: 'other', categoryOther: 'Shop' })).body.business
    expect((await p.agent.get(`/api/businesses/${biz.id}/performance`)).status).toBe(403)
    await onPlan(p, 'business', 5)
    expect((await p.agent.get(`/api/businesses/${biz.id}/performance`)).body).toMatchObject({ views: 0, listings: [] })
  })

  it('card colours and page styling come with a plan, stop showing when it ends, and come back', async () => {
    const p = await signUp()
    const look = (v) => p.agent.put('/api/me/look').send({ look: v })
    expect((await look('ocean')).status).toBe(403)
    await onPlan(p, 'pro', 5)
    expect((await look('plaid')).status).toBe(400)
    expect((await look('ocean')).body.user).toMatchObject({ look: 'ocean', plus: 'pro', plusName: 'Pro', planGives: { photos: 10 } })
    const biz = (await p.agent.post('/api/businesses').send({ name: 'Styled', category: 'other', categoryOther: 'Shop' })).body.business
    const add = async (title) => (await p.agent.post(`/api/businesses/${biz.id}/listings`).send({ kind: 'product', title, price: 1000 })).body.listing
    const first = await add('First'); await add('Second')
    const edit = (body) => p.agent.patch(`/api/businesses/${biz.id}`).send(body)
    const page = async () => (await request(app).get(`/api/businesses/${biz.id}`)).body.business
    expect((await edit({ style: 'gold' })).status).toBe(403)
    expect((await edit({ pinned: first.id })).status).toBe(403)
    expect((await edit({ style: '', pinned: '', name: 'Still editable' })).status).toBe(200)
    await onPlan(p, 'business', 5)
    expect((await edit({ pinned: 'someone-elses' })).status).toBe(400)
    expect((await edit({ style: 'gold', pinned: first.id })).body.business).toMatchObject({ look: 'gold', canStyle: true })
    expect((await page()).listings[0]).toMatchObject({ id: first.id, pinned: true })
    await onPlan(p, 'business', -1)
    const after = await page()
    expect(after.look).toBeUndefined()
    expect(after.listings.some((l) => l.pinned)).toBe(false)
    const mine = (await p.agent.get('/api/auth/me')).body.user
    expect([mine.look, mine.plus, mine.planGives.photos]).toEqual([undefined, undefined, 5])
    await onPlan(p, 'business', 5)
    expect((await page()).look).toBe('gold')
  })

  it('sells each extra on its own for a month, and it stops when the month ends', async () => {
    const p = await signUp()
    const buy = (addon) => p.agent.post('/api/addons/checkout').send({ addon })
    const pick = (body) => p.agent.put('/api/me/look').send(body)
    const mine = async () => (await p.agent.get('/api/auth/me')).body.user
    expect((await buy('decor')).status).toBe(503)
    for (const [id, price] of [['cardStyles', 500], ['profileStyles', 500], ['decor', 300], ['eventInsights', 500]]) await setPrice(`addon_${id}_month`, price)
    expect((await request(app).get('/api/prices')).body.addons.map((x) => [x.id, x.month])).toEqual([['cardStyles', 50000], ['profileStyles', 50000], ['decor', 30000], ['eventInsights', 50000]])
    expect((await buy('insights')).status).toBe(400) // not sold on its own
    expect((await pick({ decor: 'fire' })).status).toBe(403)
    expect((await buy('decor')).body.total).toBe(30000)
    expect((await pick({ decor: 'fire' })).status).toBe(403) // not until it's paid
    await pay(p); await pay(p) // confirming twice adds one month
    expect(Math.round(((await me(p)).addons.decor - Date.now()) / DAY)).toBe(30)
    expect((await pick({ decor: 'tick' })).status).toBe(400)
    expect((await pick({ decor: 'fire' })).body.user).toMatchObject({ decor: 'fire' })
    expect((await pick({ look: 'ocean' })).status).toBe(403) // only the one they bought
    await buy('decor'); await pay(p)
    expect(Math.round(((await me(p)).addons.decor - Date.now()) / DAY)).toBe(60)
    await buy('cardStyles'); await pay(p)
    const both = (await pick({ look: 'ocean' })).body.user
    expect([both.look, both.profileLook, both.decor]).toEqual(['ocean', undefined, 'fire'])
    await q.run('UPDATE users SET addons = ? WHERE id = ?', JSON.stringify({ decor: 1, cardStyles: 1 }), p.user.id)
    const after = await mine()
    expect([after.look, after.decor, after.planGives.decor]).toEqual([undefined, undefined, false])
    await onPlan(p, 'pro', 5)
    expect((await buy('decor')).status).toBe(409) // Pro has it already
    expect(await mine()).toMatchObject({ look: 'ocean', decor: 'fire' })
    expect((await pick({ profileLook: 'rose' })).body.user).toMatchObject({ look: 'ocean', profileLook: 'rose' })
  })

  it('a card colour chosen before themes were separate still shows on the profile', async () => {
    const p = await signUp()
    await onPlan(p, 'pro', 5)
    await q.run("UPDATE users SET card_style = 'gold', profile_style = NULL WHERE id = ?", p.user.id)
    expect((await p.agent.get('/api/auth/me')).body.user).toMatchObject({ look: 'gold', profileLook: 'gold' })
    expect((await p.agent.put('/api/me/look').send({ look: 'ocean' })).body.user).toMatchObject({ look: 'ocean', profileLook: 'gold' })
  })

  it('event analytics count sign-ups, places, returning guests and tickets, for hosts who have it', async () => {
    const [host, a, b, c] = [await signUp(), await signUp(), await signUp(), await signUp()]
    const event = async (id, days) => q.run("INSERT INTO events (id, community_id, creator_id, title, date, created_at) VALUES (?, '', ?, 'Party', ?, ?)", id, host.user.id, new Date(Date.now() + days * DAY).toISOString().slice(0, 10), Date.now())
    const [old, ev] = [`ev-old-${host.user.id}`, `ev-new-${host.user.id}`]
    await event(old, -9); await event(ev, 9)
    const go = (e, who, status, ago) => q.run('INSERT INTO event_rsvps (event_id, user_id, status, created_at) VALUES (?, ?, ?, ?)', e, who.user.id, status, Date.now() - ago * DAY)
    await go(old, a, 'going', 20)
    await go(ev, a, 'going', 1); await go(ev, b, 'going', 9); await go(ev, c, 'interested', 1); await go(ev, host, 'going', 1)
    await q.run("UPDATE users SET city = 'Lagos', privacy = 'city' WHERE id IN (?, ?)", a.user.id, b.user.id)
    await q.run("INSERT INTO event_ticket_types (id, event_id, kind, name, price, quantity) VALUES (?, ?, 'regular', 'Regular', 100000, 10)", `tt-${ev}`, ev)
    await q.run('INSERT INTO event_tickets (id, code, event_id, type_id, user_id, used_at) VALUES (?, ?, ?, ?, ?, 5), (?, ?, ?, ?, ?, NULL)', `t1-${ev}`, `A${ev}`, ev, `tt-${ev}`, a.user.id, `t2-${ev}`, `B${ev}`, ev, `tt-${ev}`, b.user.id)
    const get = (who) => who.agent.get(`/api/events/${ev}/insights`)
    expect((await get(host)).status).toBe(403)
    await q.run('UPDATE users SET addons = ? WHERE id = ?', JSON.stringify({ eventInsights: Date.now() + DAY }), host.user.id)
    expect((await get(a)).status).toBe(403) // guests never see it
    const d = (await get(host)).body
    expect(d).toMatchObject({ going: 2, interested: 1, thisWeek: 1, weekBefore: 1, returning: 1, firstTime: 1, cities: [{ name: 'Lagos', n: 2 }], other: 0,
      tickets: { sold: 2, checkedIn: 1, turnout: 50, types: [{ name: 'Regular', sold: 2, of: 10, value: 200000 }] } })
    expect(d.days).toHaveLength(14)
  })

  it('a business team can post listings but not delete the page, and only while the plan lasts', async () => {
    const [owner, mate, other] = [await signUp(), await signUp(), await signUp()]
    const biz = (await owner.agent.post('/api/businesses').send({ name: 'Team', category: 'other', categoryOther: 'Shop' })).body.business
    const add = (who, u) => who.agent.post(`/api/businesses/${biz.id}/team`).send({ userId: u.user.id })
    const list = (who) => who.agent.post(`/api/businesses/${biz.id}/listings`).send({ kind: 'product', title: 'Lamp', price: 1000 })
    expect((await add(owner, mate)).status).toBe(403)
    await onPlan(owner, 'business', 5)
    expect((await add(owner, mate)).body.people).toHaveLength(1)
    expect((await add(mate, other)).status).toBe(403)
    expect((await list(mate)).status).toBe(200)
    expect((await list(other)).status).toBe(403)
    expect((await mate.agent.delete(`/api/businesses/${biz.id}`)).status).toBe(403)
    await onPlan(owner, 'pro', 5)
    expect((await list(mate)).status).toBe(403)
  })
})
