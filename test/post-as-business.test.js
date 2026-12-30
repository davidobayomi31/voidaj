// Offering a service as a business you own or help run (David, Dec 30):
// real businesses said "0 listings" because someone else had posted for them.
import { beforeEach, describe, expect, it } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q from '../server/db.js'

let owner, helper, stranger, shop
const business = async (who, name) => (await who.agent.post('/api/businesses').send({ name, category: 'events', city: 'Abuja' })).body.business
const offer = (who, body = {}) => who.agent.post('/api/services').send({ title: 'Deep cleaning', category: 'cleaning', price: '20,000', ...body })
const page = async (id = shop.id) => (await request(app).get(`/api/businesses/${id}`)).body.business
const titles = async (id) => (await page(id)).services.map((s) => s.title)
const join = async () => {
  await q.run("UPDATE users SET plan = 'business', plan_until = ? WHERE id = ?", Date.now() + 1e9, owner.user.id)
  expect((await owner.agent.post(`/api/businesses/${shop.id}/team`).send({ userId: helper.user.id })).status).toBe(200)
}
beforeEach(async () => {
  owner = await signUp('Ola Owner'); helper = await signUp('Hana Helper'); stranger = await signUp('Sam Stranger')
  shop = await business(owner, 'Sunrise Events')
})

describe('posting a service as a business', () => {
  it('someone on the team can, and it counts as a listing', async () => {
    expect((await helper.agent.get('/api/businesses/post-as')).body.businesses).toEqual([])
    await join()
    expect((await helper.agent.get('/api/businesses/post-as')).body.businesses).toEqual([{ id: shop.id, name: 'Sunrise Events', isOwner: false }])
    const r = await offer(helper, { businessId: shop.id })
    expect(r.status).toBe(200)
    expect(r.body.service.business).toEqual({ id: shop.id, name: 'Sunrise Events' })
    expect(await page()).toMatchObject({ listingsCount: 1, services: [{ title: 'Deep cleaning' }] })
    const job = (await request(app).get('/api/jobs')).body.jobs.find((j) => j.id === r.body.service.id)
    expect([job.poster.id, job.business.name]).toEqual([helper.user.id, 'Sunrise Events'])
  })

  it('nobody else can, when posting or when editing', async () => {
    expect((await offer(stranger, { businessId: shop.id })).status).toBe(400)
    const mine = (await offer(stranger)).body.service
    expect((await stranger.agent.patch(`/api/services/${mine.id}`).send({ businessId: shop.id })).status).toBe(400)
    expect((await stranger.agent.get('/api/services/mine')).body.services).toHaveLength(1)
    expect((await page()).listingsCount).toBe(0)
    expect((await request(app).get('/api/businesses/post-as')).status).toBe(401)
  })

  it('a service already posted can be moved to the business and back', async () => {
    await join()
    const s = (await offer(helper, { title: 'Event planning' })).body.service
    expect([s.business, await titles()]).toEqual([null, []])
    const set = (body) => helper.agent.patch(`/api/services/${s.id}`).send(body)
    expect((await set({ businessId: shop.id })).body.service.business.id).toBe(shop.id)
    expect(await titles()).toEqual(['Event planning'])
    await set({ price: '50,000' }) // changing something else leaves it there
    expect(await titles()).toEqual(['Event planning'])
    await set({ businessId: '' })
    expect(await titles()).toEqual([])
  })

  it('leaving the team, or the owner’s plan ending, stops it', async () => {
    await join()
    const s = (await offer(helper, { businessId: shop.id })).body.service
    await q.run('UPDATE users SET plan_until = 1 WHERE id = ?', owner.user.id)
    expect((await offer(helper, { businessId: shop.id })).status).toBe(400)
    expect(await titles()).toHaveLength(1) // what's there stays, like listings do
    await owner.agent.delete(`/api/businesses/${shop.id}/team/${helper.user.id}`)
    expect(await titles()).toEqual([])
    expect((await request(app).get(`/api/services/${s.id}`)).body.service.business).toBeNull()
  })

  it('an owner with two businesses says which, or neither', async () => {
    const second = await business(owner, 'Sparkle Cleaning')
    await offer(owner, { title: 'Fumigation', businessId: second.id })
    await offer(owner, { title: 'Just me', businessId: '' })
    expect([await titles(), await titles(second.id)]).toEqual([[], ['Fumigation']])
  })

  it('an owner with one business can keep a service to themselves', async () => {
    const old = (await offer(owner, { title: 'Before' })).body.service // nobody asked, as before Dec 30
    expect(old.askWho).toBe(true)
    await offer(owner, { title: 'Private', businessId: '' })
    expect(await titles()).toEqual(['Before'])
  })
})
