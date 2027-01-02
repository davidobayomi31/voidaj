// The robot types (David, Jan 2: press.spec.js only ever pressed buttons).
// Every form for making something is filled in and sent the way a person
// does it, with a double tap on the button, and then the result is checked:
// it's there once, it says what was typed, it's still there after a reload,
// and somebody else can find it. The feed has its own file, feed.spec.js.
import { test, expect, quickAccount, unique } from '../helpers.js'
import { HARD, local, record } from './robot.js'

test.skip(!local, 'only on a throwaway site')
test.setTimeout(90_000)
test.afterEach(({}, info) => record(info)) // eslint-disable-line no-empty-pattern

const WORDS = 'Bring “good” shoes & water <b>please</b> 🎉 مرحبا 你好'

async function someoneElse(browser, info, o) {
  const context = await browser.newContext(info.project.use)
  await context.addInitScript(() => { try { localStorage.setItem('voidaj_tour_done', '1') } catch { /* private mode */ } })
  const page = await context.newPage()
  const me = await quickAccount(page, o)
  return { page, context, me, id: (await (await page.request.get('/api/auth/me')).json()).user.id }
}
const list = async (page, path, key) => { const r = await page.request.get(path); expect(r.ok(), `${path} answered ${r.status()}`).toBeTruthy(); return (await r.json())[key] }
// Two quick taps, the way an impatient thumb does it: one thing, not two.
async function sendTwice(page, name, path, key, title) {
  await page.getByRole('button', { name, exact: true }).dblclick()
  await expect.poll(async () => (await list(page, path, key)).filter((x) => (x.title || x.name) === title).length, { message: `“${title}” is made` }).toBeGreaterThan(0)
  await page.waitForLoadState('networkidle').catch(() => {})
  const made = (await list(page, path, key)).filter((x) => (x.title || x.name) === title)
  expect(made.length, `a double tap on “${name}” makes it once`).toBe(1)
  return made[0]
}

test('an event: typed, sent once, kept, and found by someone else', async ({ page, browser }, info) => {
  await quickAccount(page)
  const title = `Street food walk ${unique()}`
  await page.goto('/events/new')
  const send = page.getByRole('button', { name: 'Create event', exact: true })
  await page.getByLabel('Event title').fill('   ')
  await page.getByLabel('Date', { exact: true }).fill('2035-06-01')
  await expect(send, 'an event with only spaces for a name can’t be made').toBeDisabled()
  await page.getByLabel('Event title').fill(title)
  await page.getByLabel('Category').selectOption({ index: 1 })
  await page.getByLabel('Time', { exact: true }).fill('18:00')
  await page.getByLabel('Venue address').fill('Tafawa Balewa Square, Lagos')
  await page.getByLabel('About the event').fill(WORDS)
  const made = await sendTwice(page, 'Create event', '/api/events', 'events', title)
  await expect(page).toHaveURL(new RegExp(`/event/${made.id}`))
  for (const again of [false, true]) {
    if (again) await page.reload()
    await expect(page.getByText(title).first()).toBeVisible()
    await expect(page.getByText(WORDS).first(), 'the words are shown as they were typed').toBeVisible()
    await expect(page.getByText(/6:00 PM/).first()).toBeVisible()
  }
  const other = await someoneElse(browser, info)
  await other.page.goto('/events')
  await expect(other.page.getByText(title).first(), 'someone else sees it on Events').toBeVisible()
  await other.context.close()
})

test('a job: typed, sent once, and someone else’s offer reaches the owner', async ({ page, browser }, info) => {
  await quickAccount(page)
  const title = `Paint my gate ${unique()}`
  await page.goto('/jobs/new')
  const form = page.locator('form', { has: page.getByPlaceholder(/What do you need done/) })
  await form.getByPlaceholder(/What do you need done/).fill(title)
  await form.getByLabel('Category', { exact: true }).selectOption({ index: 1 })
  await form.getByPlaceholder(/^Area/).fill('Yaba')
  await form.getByPlaceholder(/^Budget/).fill('15,000')
  await form.getByPlaceholder('Add details…').fill(WORDS)
  const made = await sendTwice(page, 'Post job', '/api/jobs', 'jobs', title)
  await page.goto(`/jobs?job=${made.id}`)
  const sheet = page.getByRole('dialog').last()
  await expect(sheet.getByText(WORDS).first(), 'the words are shown as they were typed').toBeVisible()
  await expect(sheet.getByText(/15,000/).first(), 'the price is the one typed').toBeVisible()
  const other = await someoneElse(browser, info, { name: `Chidi ${unique()}` })
  await other.page.goto('/jobs')
  await expect(other.page.getByText(title).first(), 'someone else sees it on Quick Jobs').toBeVisible()
  const sent = await other.page.request.post(`/api/jobs/${made.id}/offer`, { data: { amount: '12,000', offer: '12,000', note: 'I can come on Friday' } })
  expect(sent.ok(), `sending an offer answered ${sent.status()}`).toBeTruthy()
  await page.reload()
  await expect(page.getByRole('dialog').last().getByText(other.me.name).first(), 'the owner sees who made an offer').toBeVisible()
  await other.context.close()
})

test('a service: typed, sent once, and found by someone else', async ({ page, browser }, info) => {
  await quickAccount(page)
  const title = `Gate painting ${unique()}`
  await page.goto('/services/new')
  await page.getByLabel('What do you do?').fill(title)
  await page.getByLabel('About the service').fill(WORDS)
  await page.getByPlaceholder(/^Starting price/).fill('9,500 per gate')
  await sendTwice(page, 'Publish service', '/api/services/mine', 'services', title)
  await expect(page.locator('.svc-card', { hasText: title })).toHaveCount(1)
  const other = await someoneElse(browser, info)
  await other.page.goto('/services')
  await other.page.locator('.svc-card', { hasText: title }).getByText(title).first().click()
  const sheet = other.page.locator('.svc-sheet')
  await expect(sheet.getByText(WORDS).first(), 'the words are shown as they were typed').toBeVisible()
  await expect(sheet.getByText(/9,500 per gate/).first(), 'the price is the one typed').toBeVisible()
  await other.context.close()
})

test('a business: typed, sent once, kept, and found by someone else', async ({ page, browser }, info) => {
  await quickAccount(page)
  const name = `Iya Basira Foods ${unique()}`
  await page.goto('/business/new')
  await page.getByLabel('Business name').fill(name)
  await page.locator('label.field', { hasText: 'Category' }).locator('select').selectOption({ index: 1 })
  await page.getByLabel('Description').fill(WORDS)
  await page.getByLabel('City or town').fill('Lagos')
  const send = page.locator('form button.btn.primary').last()
  await expect(send).toBeEnabled()
  await send.dblclick()
  await expect(page).toHaveURL(/\/business\/biz/)
  expect((await list(page, '/api/businesses/mine', 'businesses')).filter((b) => b.name === name).length, 'a double tap makes one business').toBe(1)
  const path = new URL(page.url()).pathname
  const other = await someoneElse(browser, info)
  await other.page.goto(path)
  await expect(other.page.getByText(name).first()).toBeVisible()
  await other.page.goto('/businesses')
  await expect(other.page.getByText(name).first(), 'someone else sees it on Businesses').toBeVisible()
  await other.context.close()
})

test('a community that approves members: sent once, and its posts stay inside', async ({ page, browser }, info) => {
  await quickAccount(page)
  const name = `Quiet readers ${unique()}`; const secret = `Members only ${unique()}`
  await page.goto('/communities/new')
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('About', { exact: true }).fill(WORDS)
  await page.locator('#community-category').selectOption({ index: 1 })
  await page.getByText('Approve new members').click()
  await page.locator('form.new-community-form button.btn.primary').last().dblclick()
  await expect(page).toHaveURL(/\/community\//)
  const mine = (await list(page, '/api/communities', 'communities')).filter((c) => c.name === name)
  expect(mine.length, 'a double tap makes one community').toBe(1)
  const made = await page.request.post('/api/posts', { data: { audience: 'community', communityId: mine[0].id, title: secret, body: `${secret} #quietreaders` } })
  expect(made.ok(), `posting in it answered ${made.status()}`).toBeTruthy()
  const { post } = await made.json()
  const other = await someoneElse(browser, info)
  for (const who of [other.page.request, (await browser.newContext({ baseURL: info.project.use.baseURL })).request]) {
    for (const path of ['/api/feed', '/api/posts', '/api/tags/quietreaders', `/api/communities/${mine[0].id}`]) {
      const r = await who.get(path)
      expect((await r.text()).includes(post.id), `${path} gives a members-only post to an outsider`).toBe(false)
    }
    expect((await who.get(`/api/posts/${post.id}`)).status(), 'its own address is closed to an outsider').toBe(404)
  }
  await other.page.goto(`/community/${mine[0].id}`)
  await expect(other.page.getByText(name).first()).toBeVisible()
  await expect(other.page.getByText(secret)).toHaveCount(0)
  await other.context.close()
})

test('a chat: sent once, arrives, and a blocked person can’t write', async ({ page, browser }, info) => {
  const me = await quickAccount(page, { name: `Ngozi ${unique()}` })
  const myId = (await (await page.request.get('/api/auth/me')).json()).user.id
  const other = await someoneElse(browser, info, { name: `Emeka ${unique()}` })
  const text = `Are you coming? ${unique()} ${WORDS}`
  await page.goto(`/chats?dm=${other.id}`)
  const box = page.getByRole('textbox', { name: 'Message', exact: true })
  await box.fill('   ')
  await expect(page.getByRole('button', { name: 'Send', exact: true }), 'only spaces can’t be sent').toBeDisabled()
  await box.fill(text)
  await page.getByRole('button', { name: 'Send', exact: true }).dblclick()
  await expect(box, 'the box empties once it’s sent').toHaveValue('')
  await expect(page.locator('.dm-row, .dm-msg, .dm-bubble').filter({ hasText: text }).first()).toBeVisible()
  await expect.poll(async () => (await (await other.page.request.get(`/api/messages/${myId}`)).text()).split(text.slice(0, 24)).length - 1, { message: 'it arrives once' }).toBe(1)
  await other.page.goto(`/chats?dm=${myId}`)
  await expect(other.page.getByText(text).first(), 'the other person reads what was typed').toBeVisible()
  await expect(other.page.getByText(me.name).first()).toBeVisible()
  expect((await page.request.post(`/api/users/${other.id}/block`)).ok()).toBeTruthy()
  const late = await other.page.request.post(`/api/messages/${myId}`, { data: { body: 'Hello?' } })
  expect(late.ok(), 'a blocked person’s message is refused').toBeFalsy()
  await other.context.close()
})

test('a profile: edits are kept and shown to other people', async ({ page, browser }, info) => {
  await quickAccount(page)
  const id = (await (await page.request.get('/api/auth/me')).json()).user.id
  const bio = `I fix phones ${unique()} ${WORDS}`
  await page.goto('/profile/me')
  await page.getByRole('button', { name: 'Edit profile' }).first().click()
  const sheet = page.getByRole('form', { name: 'Edit profile' })
  await sheet.getByLabel('Name', { exact: true }).fill(HARD.name)
  await sheet.getByLabel('Bio').fill(bio)
  await sheet.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(sheet).toHaveCount(0)
  await page.reload()
  await expect(page.getByText(bio).first(), 'the bio is still there after a reload').toBeVisible()
  const other = await someoneElse(browser, info)
  await other.page.goto(`/profile/${id}`)
  await expect(other.page.getByText(HARD.name).first()).toBeVisible()
  await expect(other.page.getByText(bio).first(), 'someone else sees the new bio').toBeVisible()
  await other.context.close()
})
