// Nuel's messages of Dec 28.
import { test, expect, quickAccount, unique } from './helpers.js'

const shot = async (page, name, info, more = {}) => { if (process.env.SHOTS) { await page.waitForTimeout(2200); await page.screenshot({ path: `${process.env.SHOTS}/${name}-${info.project.name}.png`, ...more }) } }
const me = async (page) => (await (await page.request.get('/api/auth/me')).json()).user
async function second(browser, baseURL, name) {
  const context = await browser.newContext({ baseURL }); await context.addInitScript(() => { try { localStorage.setItem('voidaj_tour_done', '1') } catch { /* private mode */ } }); const page = await context.newPage()
  await quickAccount(page, { name })
  return { context, page, user: await me(page) }
}

test('the Hub lists what you can make, with no photos', async ({ page }, info) => {
  await quickAccount(page)
  await page.goto('/add')
  await expect(page.getByRole('heading', { name: 'Bring people together' })).toBeVisible()
  await expect(page.locator('.addhub2 img')).toHaveCount(0)
  await shot(page, 'hub', info, { fullPage: true })
  await page.getByRole('button', { name: /Share something/ }).click()
  await expect(page.getByRole('dialog', { name: 'New post' })).toBeVisible()
  await page.getByRole('dialog', { name: 'New post' }).getByRole('button', { name: 'Close' }).click()
  await page.getByRole('link', { name: /Post a job/ }).click()
  await expect(page).toHaveURL(/\/jobs\/new$/)
})

test('a message request stays under Requests until you write back', async ({ page, browser, baseURL }, info) => {
  await quickAccount(page)
  const mine = await me(page)
  const from = await second(browser, baseURL, 'New Person')
  expect((await from.page.request.post(`/api/messages/${mine.id}`, { data: { body: 'Hello there' } })).ok()).toBeTruthy()
  await page.goto('/chats')
  const row = page.locator('.dm-item', { hasText: 'New Person' })
  await expect(page.getByRole('button', { name: '1 request' })).toBeVisible()
  await expect(row).toHaveCount(0)
  await shot(page, 'chat-requests', info)
  await page.getByRole('button', { name: '1 request' }).click()
  await expect(row).toBeVisible()
  expect((await page.request.post(`/api/messages/${from.user.id}`, { data: { body: 'Hi!' } })).ok()).toBeTruthy()
  await page.goto('/chats')
  await expect(row).toBeVisible()
  await expect(page.getByRole('button', { name: /request/ })).toHaveCount(0)
  await from.context.close()
})

test('a business page’s buttons all fit, and usage doesn’t mention extras', async ({ page, browser, baseURL }, info) => {
  const owner = await second(browser, baseURL, 'Shop Owner')
  const made = await owner.page.request.post('/api/businesses', { data: { name: `F&J ${unique()} Enterprises`, category: 'other', city: 'Abuja' } })
  expect(made.ok(), await made.text()).toBeTruthy()
  const { business } = await made.json()
  await quickAccount(page)
  // An admin has the most buttons: Take down as well.
  await page.route('**/api/auth/me', async (r) => { const res = await r.fetch(); const b = await res.json(); await r.fulfill({ json: { ...b, user: b.user && { ...b.user, isAdmin: true } } }) })
  await page.goto(`/business/${business.id}`)
  await expect(page.getByRole('button', { name: 'Take down' })).toBeVisible()
  const box = await page.locator('.biz-hero').boundingBox()
  for (const b of await page.locator('.biz-hero .biz-actions > *').all()) {
    const at = await b.boundingBox()
    expect(at.x).toBeGreaterThanOrEqual(box.x)
    expect(at.x + at.width).toBeLessThanOrEqual(box.x + box.width)
  }
  await shot(page, 'biz-buttons', info)
  await page.goto('/settings/plan')
  await expect(page.getByRole('heading', { name: 'What you’re using' })).toBeVisible()
  await expect(page.locator('.plan-usage')).not.toContainText('extras')
  await owner.context.close()
})

test('a new advert has its own page', async ({ page }, info) => {
  await quickAccount(page)
  await page.goto('/adverts/new')
  await expect(page.getByRole('heading', { name: 'New advert' })).toBeVisible()
  await shot(page, 'advert-page', info, { fullPage: true })
  await page.getByLabel('Business name').fill('Mama Foods')
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByText('Request sent')).toBeVisible()
  await page.locator('.adform-sent').getByRole('link', { name: 'Your adverts' }).click()
  await expect(page.getByText('Being reviewed')).toBeVisible()
})
