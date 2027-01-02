// The pictures Nuel sent on Dec 28 at 2:13 to 2:15 PM.
import { test, expect, quickAccount, unique } from './helpers.js'
import { overflowProblems, overlapProblems, squeezedProblems } from '../scripts/layout-check.mjs'

const shot = (page, name, info) => page.screenshot({ path: `${process.env.SHOTS || 'test-results'}/${name}-${info.project.name}.png` })
const clean = async (page) => expect([...await page.evaluate(overflowProblems), ...await page.evaluate(overlapProblems, {})]).toEqual([])
const second = async (browser, baseURL, name) => {
  const context = await browser.newContext({ baseURL }); const page = await context.newPage()
  await quickAccount(page, { name })
  return { context, page, id: (await (await page.request.get('/api/auth/me')).json()).user.id }
}

test('“Matches for you” and “Jobs near you” have no services in them', async ({ page, browser, baseURL }, info) => {
  const tag = unique()
  const them = await second(browser, baseURL, 'Work Poster')
  for (const kind of ['job', 'service']) {
    const r = await them.page.request.post('/api/jobs', { data: { kind, title: `A ${kind} ${tag}`, category: 'cleaning', budget: '250,000' } })
    expect(r.ok(), await r.text()).toBeTruthy()
  }
  await quickAccount(page)
  expect((await page.request.patch('/api/auth/me', { data: { jobSkills: ['cleaning'] } })).ok()).toBeTruthy()
  await page.goto('/jobs')
  const matches = page.locator('.section', { has: page.getByRole('heading', { name: 'Matches for you' }) })
  await expect(matches).toBeVisible()
  await expect(matches.getByText(`A job ${tag}`)).toBeVisible()
  await expect(matches.getByText('Service', { exact: true })).toHaveCount(0)
  await shot(page, 'matches', info)
  // Under Services there are only services.
  await page.getByRole('tab', { name: 'Services' }).click()
  await expect(page.getByText(`A service ${tag}`)).toBeVisible()
  await expect(matches).toHaveCount(0)
  await page.goto('/home')
  const near = page.locator('section', { has: page.getByRole('heading', { name: 'Jobs near you' }) }).last()
  if (await near.count()) await expect(near.getByText('Service', { exact: true })).toHaveCount(0)
  await them.context.close()
})

test('Hot this week shows the whole picture', async ({ page }, info) => {
  await quickAccount(page)
  const poster = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#123a8c"/><text x="400" y="80" font-size="70" fill="#fff" text-anchor="middle">FIRST LINE</text><text x="400" y="960" font-size="70" fill="#fff" text-anchor="middle">LAST LINE</text></svg>')}`
  await page.route(/\/api\/posts(\?|$)/, async (r) => {
    if (r.request().method() !== 'GET') return r.continue()
    const post = { id: 'p-hot', title: '🎄🎄', body: '', createdAt: Date.now(), author: { id: 'u-x', name: 'VOIDAJ spokes Master' }, media: [{ kind: 'image', src: poster }], sparks: { total: 2 }, score: 0, commentCount: 0, loomCount: 0 }
    return r.fulfill({ json: { posts: [post] } })
  })
  await page.goto('/explore')
  const photo = page.locator('.xp-hot-photo img').last()
  await expect(photo).toBeVisible()
  await photo.scrollIntoViewIfNeeded()
  expect(await photo.evaluate((i) => getComputedStyle(i).objectFit)).toBe('contain')
  const [img, card] = [await photo.boundingBox(), await page.locator('.xp-hot-card').boundingBox()]
  expect(img.height).toBeGreaterThan(180)
  expect(img.y).toBeGreaterThanOrEqual(card.y - 1)
  expect(img.y + img.height).toBeLessThanOrEqual(card.y + card.height + 1)
  await clean(page)
  await shot(page, 'hot', info)
})

test('the chat list shows badges and verification', async ({ page, browser, baseURL }, info) => {
  await quickAccount(page)
  const mine = (await (await page.request.get('/api/auth/me')).json()).user.id
  const them = await second(browser, baseURL, 'VOIDAJ spokes Master with a long name')
  expect((await them.page.request.post(`/api/messages/${mine}`, { data: { body: 'Hello' } })).ok()).toBeTruthy()
  // What the server sends for someone verified, ID checked, with a badge.
  await page.route('**/api/messages', async (r) => {
    const b = await (await r.fetch()).json()
    b.conversations.forEach((c) => Object.assign(c.other, { verifiedKinds: ['account'], idVerified: true, plus: 'pro', plusName: 'Pro', photoBadge: { kind: 'badge', id: 'recruiter', name: 'Recruiter', style: 'gold' } }))
    await r.fulfill({ json: b })
  })
  await page.goto('/chats')
  await page.getByRole('button', { name: '1 request' }).click()
  const row = page.locator('.dm-item', { hasText: 'spokes Master' })
  await expect(row.locator('.blue-check')).toBeVisible()
  await expect(row.locator('.avatar-badge')).toBeVisible()
  await expect(row.getByText('Request', { exact: true })).toBeVisible()
  await clean(page)
  await shot(page, 'chat-badges', info)
  await them.context.close()
})

test('a long area name leaves room for the other privacy choices', async ({ page }, info) => {
  await quickAccount(page)
  if (info.project.name === 'desktop') await page.setViewportSize({ width: 1280, height: 800 })
  expect((await page.request.patch('/api/auth/me', { data: { area: 'Abcdefghijklmnopqrstuvwxyzabcdefghijklmnopq', city: 'Jos' } })).ok()).toBeTruthy()
  await page.goto('/settings/privacy')
  await expect(page.getByText(/Abcdefghij/).first()).toBeVisible()
  for (const choice of await page.locator('.settings-choice').all()) expect((await choice.boundingBox()).width).toBeGreaterThanOrEqual(149)
  expect(await page.evaluate(squeezedProblems, {})).toEqual([])
  await clean(page)
  await page.locator('.settings-choices').nth(1).scrollIntoViewIfNeeded()
  await shot(page, 'privacy-long', info)
})

test('what you bought or use now is apart from the other choices', async ({ page }, info) => {
  await quickAccount(page)
  // They bought the theme and the badge; the card design is still locked.
  let theme = 'gold'
  const mine = (u) => { if (u) Object.assign(u, { profileLook: theme, decor: 'fire', planGives: { ...u.planGives, profileStyles: true, decor: true } }) }
  const me = (await (await page.request.get('/api/auth/me')).json()).user
  await page.route('**/api/auth/me', async (r) => { const res = await r.fetch(); const b = await res.json(); mine(b.user); await r.fulfill({ response: res, json: b }) })
  await page.route('**/api/me/look', (r) => { theme = r.request().postDataJSON().profileLook; const user = { ...me }; mine(user); return r.fulfill({ json: { user } }) })
  await page.goto('/id')
  const top = async (l) => (await l.boundingBox()).y
  const [yours, notYet] = [page.getByRole('heading', { name: 'Yours to use' }), page.getByRole('heading', { name: 'Not yours yet' })]
  await expect(yours).toBeVisible()
  for (const name of ['Profile theme', 'Decorative badge']) {
    const y = await top(page.getByRole('heading', { name, exact: true }))
    expect(y).toBeGreaterThan(await top(yours)); expect(y).toBeLessThan(await top(notYet))
  }
  for (const name of ['Card design', 'Chat background']) expect(await top(page.getByRole('heading', { name, exact: true }))).toBeGreaterThan(await top(notYet))
  // The one in use has a line of its own, above every other choice.
  const themes = page.getByRole('radiogroup', { name: 'Profile theme' })
  const alone = async (name) => {
    const now = await themes.getByRole('radio', { name }).boundingBox()
    for (const other of await themes.getByRole('radio', { checked: false }).all()) expect((await other.boundingBox()).y).toBeGreaterThanOrEqual(now.y + now.height)
  }
  await expect(themes.getByText('In use now')).toBeVisible()
  await expect(themes.getByRole('radio')).toHaveCount(7)
  await alone('Gold')
  await themes.getByRole('radio', { name: 'Rose' }).click()
  await expect(themes.getByRole('radio', { name: 'Rose' })).toBeChecked()
  await alone('Rose')
  await yours.scrollIntoViewIfNeeded()
  await clean(page)
  await shot(page, 'looks-apart', info)
})

test('extras you have are listed apart from the ones for sale', async ({ page }, info) => {
  await quickAccount(page)
  const extra = (id, name) => ({ id, name, about: 'One month of it.', price: 50000, days: 30, again: 'any' })
  const change = (url, edit) => page.route(url, async (r) => { const res = await r.fetch(); const b = await res.json(); edit(b); await r.fulfill({ response: res, json: b }) })
  await change('**/api/prices', (b) => { b.addons = [extra('cardStyles', 'Digital card design'), extra('decor', 'Decorative badge'), extra('eventInsights', 'Event analytics')]; b.canPay = true })
  await change('**/api/me/plan', (b) => { b.addons = { decor: Date.now() + 86400000 * 30 } })
  await page.goto('/settings/plan')
  const group = (name) => page.locator('.addon-group', { has: page.getByRole('heading', { name, exact: true }) })
  await expect(group('Yours').getByText('Decorative badge')).toBeVisible()
  await expect(group('Yours').locator('li')).toHaveCount(1)
  await expect(group('You can add').locator('li')).toHaveCount(2)
  await group('Yours').scrollIntoViewIfNeeded()
  await clean(page)
  await shot(page, 'extras-apart', info)
})
