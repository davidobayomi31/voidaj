// Advert sizes and the pop-up (server/ad-sizes.js, pricing.js, ads.js).
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q from '../server/db.js'
import { sizePrice, cleanAdSettings } from '../server/ad-sizes.js'

let boss, shop, shopCA
const ask = (who, extra = {}) => who.agent.post('/api/ads').send({ businessName: `Shop ${Math.random().toString(36).slice(2, 7)}`, tagline: 'Fresh daily', contactEmail: 'a@example.com', reach: 'city', city: 'Lagos', days: 7, details: 'We bake all day.', ...extra })
const settings = (body, who = boss) => who.agent.put('/api/admin/ad-settings').send(body)
beforeAll(async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_x'
  ;[boss, shop, shopCA] = [await signUp('Boss'), await signUp('Shop'), await signUp('Shop CA')]
  await q.run('UPDATE users SET is_admin = 1, is_founder = 1 WHERE id = ?', boss.user.id)
  await q.run("UPDATE users SET country = 'CA' WHERE id = ?", shopCA.user.id)
  await boss.agent.put('/api/admin/prices').send({ prices: { ad_city_7: '2,500' } })
})
afterAll(async () => { delete process.env.PAYSTACK_SECRET_KEY; await q.run("DELETE FROM site_settings WHERE id = 'ads'"); await q.run("DELETE FROM prices WHERE id = 'ad_city_7'") })

describe('advert sizes', () => {
  it('there is one size until a founder prices the others', async () => {
    expect((await shop.agent.get('/api/prices')).body.adSizes).toEqual([])
    expect((await ask(shop, { size: 'premium' })).body.ad).toMatchObject({ size: '', price: 250000, details: 'We bake all day.' })
    expect((await settings({ times: { premium: 4 } }, shop)).status).toBe(403)
  })

  it('checks what a founder types', async () => {
    for (const times of [{ standard: '1' }, { premium: 'x' }, { premium: 51 }, { standard: 4, premium: 3 }]) expect((await settings({ times })).status).toBe(400)
    for (const popup of [{ seconds: 2 }, { wait: 5 }, { perDay: 0 }, { seconds: 4.5 }]) expect((await settings({ popup })).status).toBe(400)
    expect(() => cleanAdSettings({ times: { standard: '' } })).not.toThrow()
    expect([sizePrice(250000, 'standard', { standard: 1.5 }, 'NGN'), sizePrice(999, 'premium', { premium: 2.5 }, 'CAD'), sizePrice(null, 'premium', { premium: 2 }, 'NGN'), sizePrice(100, 'premium', {}, 'NGN')]).toEqual([375000, 2498, null, null])
  })

  it('sells them at a multiple of the basic price, which the server works out', async () => {
    const saved = await settings({ names: { premium: 'Gold' }, times: { standard: '2', premium: '4' }, popup: { seconds: 6, wait: 10, perDay: 2 } })
    expect(saved.body.adSettings).toMatchObject({ names: { premium: 'Gold' }, times: { standard: 2, premium: 4 }, popup: { on: true, seconds: 6, wait: 10, perDay: 2 } })
    expect((await shop.agent.get('/api/prices')).body.adSizes.map((s) => [s.id, s.name, s.times])).toEqual([['basic', 'Basic', 1], ['standard', 'Standard', 2], ['premium', 'Gold', 4]])
    expect((await ask(shop, { size: 'premium', price: 1 })).body.ad).toMatchObject({ size: 'premium', price: 1000000 })
    expect((await ask(shop)).body.ad).toMatchObject({ size: 'basic', price: 250000, details: '' })
    // No price for 30 days, and Canadian dollars can't be charged yet.
    const other = await signUp('Other shop')
    expect((await ask(other, { size: 'premium', days: 30 })).status).toBe(400)
    expect((await ask(shopCA, { size: 'premium' })).status).toBe(400)
    expect((await ask(shopCA)).body.ad).toMatchObject({ size: 'basic', price: null, currency: 'CAD' })
  })

  it('shows the biggest first, and spares paying members the pop-up', async () => {
    await q.run("UPDATE ads SET active = 0")
    for (const size of ['basic', '', 'premium', 'standard']) {
      const { ad } = (await ask(await signUp('Seller'), { reach: 'universal' })).body
      await q.run("UPDATE ads SET size = ?, active = 1, status = 'live', ends_at = ? WHERE id = ?", size, Date.now() + 1e8, ad.id)
    }
    const feed = async (who) => (await (who ? who.agent : request(app)).get('/api/ads')).body
    const seen = await feed(shop)
    expect([seen.ads[0].size, seen.ads.at(-1).size]).toEqual(['premium', 'basic'])
    expect(seen.popup).toEqual({ seconds: 6, wait: 10, perDay: 2 })
    await q.run("UPDATE users SET plan = 'pro', plan_until = ? WHERE id = ?", Date.now() + 1e9, shop.user.id)
    expect((await feed(shop)).popup).toBeNull()
    await settings({ popup: { on: false } })
    expect((await feed(shopCA)).popup).toBeNull()
  })
})
