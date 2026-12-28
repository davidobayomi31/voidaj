// The paid tools of Dec 27: drafts, scheduled posts, search and
// notification filters.
import pg from 'pg'
import { test, expect, quickAccount, openComposer, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

const url = process.env.DATABASE_URL
test.skip(!url || !!process.env.E2E_BASE_URL, 'needs the test database')
const sql = async (text, args) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return await c.query(text, args) } finally { await c.end() } }
const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(await page.evaluate(overlapProblems, {})).toEqual([])
}
const plan = async (page) => {
  const a = await quickAccount(page)
  await sql("UPDATE users SET plan = 'pro', plan_until = $1 WHERE email = $2", [Date.now() + 86400000, a.email])
  return { ...a, user: (await (await page.request.get('/api/auth/me')).json()).user }
}
const local = (t) => { const d = new Date(t); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` }

test('save a draft, change it, schedule it, and it goes up', async ({ page }) => {
  const { user } = await plan(page)
  const text = `Jollof on Saturday ${unique()}`
  await page.goto('/home')
  const box = await openComposer(page)
  await expect(box.getByRole('button', { name: 'Save draft' })).toBeDisabled()
  await box.getByRole('textbox', { name: /happening/ }).fill(text)
  await shot(page, 'draft-box')
  await box.getByRole('button', { name: 'Save draft' }).click()
  await expect(box.getByRole('status')).toContainText('Saved to your drafts.')
  await expect(box.getByRole('textbox', { name: /happening/ })).toHaveValue('')
  await box.getByRole('link', { name: 'See it' }).click()
  await expect(page).toHaveURL(/\/drafts$/)
  await expect(page.locator('.draft-row')).toBeVisible()
  await page.waitForTimeout(1500)
  await shot(page, 'drafts')

  await page.getByRole('link', { name: 'Edit' }).click()
  const again = page.locator('form.feed-composer')
  await expect(again.getByRole('textbox', { name: /happening/ })).toHaveValue(text)
  await again.getByRole('textbox', { name: /happening/ }).fill(`${text}, come hungry`)
  await again.getByRole('button', { name: 'Schedule' }).click()
  await again.getByLabel('When should it go up?').fill(local(Date.now() - 86400000))
  await expect(again.getByText('Pick a time that hasn’t passed yet.')).toBeVisible()
  await expect(again.getByRole('button', { name: 'Schedule', exact: true })).toBeDisabled()
  await again.getByLabel('When should it go up?').fill(local(Date.now() + 2 * 86400000))
  await expect(again.getByRole('button', { name: 'Post', exact: true })).toBeDisabled()
  await shot(page, 'draft-time')
  await again.getByRole('button', { name: 'Schedule', exact: true }).click()
  await expect(again.getByRole('status')).toContainText('Scheduled for')

  await page.goto('/drafts')
  await expect(page.locator('.draft-row')).toHaveCount(1)
  await expect(page.locator('.draft-row')).toContainText('come hungry')
  await expect(page.locator('.draft-row')).toBeVisible()
  await page.waitForTimeout(1500)
  await shot(page, 'scheduled')
  await sql('UPDATE post_drafts SET publish_at = 1 WHERE user_id = $1', [user.id])
  await page.reload()
  await expect(page.getByText('Nothing is waiting to go up.')).toBeVisible()
  await page.goto('/home')
  await expect(page.locator('.feed-post', { hasText: `${text}, come hungry` })).toHaveCount(1)
})

test('a community draft keeps its poll, and can be posted or deleted from the list', async ({ page }) => {
  await plan(page)
  const c = (await (await page.request.post('/api/communities', { data: { name: `Cooks ${unique()}`, tagline: 'We cook', tags: ['food'] } })).json()).community
  await page.goto(`/community/${c.id}`)
  await page.getByRole('button', { name: 'Poll', exact: true }).click()
  await page.getByRole('textbox', { name: 'Your question' }).fill('Rice or yam?')
  await page.getByRole('textbox', { name: 'Choice 1' }).fill('Rice')
  await page.getByRole('textbox', { name: 'Choice 2' }).fill('Yam')
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.locator('.later-saved')).toContainText('Saved to your drafts.')
  await page.goto('/drafts')
  await page.getByRole('link', { name: 'Edit' }).click()
  await expect(page.getByRole('textbox', { name: 'Choice 2' })).toHaveValue('Yam')
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Poll' })).toContainText('Rice')
  await page.request.post('/api/drafts', { data: { audience: 'public', body: 'Never mind' } })
  await page.goto('/drafts')
  await expect(page.locator('.draft-row')).toHaveCount(1)
  await page.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('No drafts.')).toBeVisible()
})

test('search filters narrow Explore, stay in the address, and clear', async ({ page }) => {
  await plan(page)
  const tag = unique()
  const make = async (city) => { await page.request.patch('/api/auth/me', { data: { city } }); return page.request.post('/api/posts', { data: { audience: 'city', body: `${city} night ${tag}` } }) }
  expect((await make('Lagos')).ok()).toBeTruthy()
  expect((await make('Abuja')).ok()).toBeTruthy()
  await page.goto(`/explore?q=${tag}`)
  await expect(page.getByText(`Abuja night ${tag}`)).toBeVisible()
  await page.getByRole('button', { name: /^Filters/ }).click()
  await page.getByLabel('City').fill('Lagos')
  await expect(page.getByText(`Abuja night ${tag}`)).toHaveCount(0)
  await expect(page.getByText(`Lagos night ${tag}`)).toBeVisible()
  await expect(page).toHaveURL(/city=Lagos/)
  await shot(page, 'search-filters')
  await page.getByLabel('Event price').selectOption('paid')
  await expect(page.getByText('Nothing matches those filters.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText(`Abuja night ${tag}`)).toBeVisible()
})

test('notification filters change the list and are remembered; without a plan they’re explained', async ({ page, browser, baseURL }) => {
  const { user, email } = await plan(page)
  const context = await browser.newContext({ baseURL })
  const other = await context.newPage()
  await quickAccount(other, { name: 'Funmi Fan' })
  expect((await other.request.post(`/api/users/${user.id}/follow`)).ok()).toBeTruthy()
  await page.goto('/notifications')
  const row = page.locator('.notif3-item', { hasText: 'Funmi Fan' })
  await expect(row).toBeVisible()
  await page.getByRole('button', { name: /^Filters/ }).click()
  await shot(page, 'notice-filters')
  await page.getByLabel('Find in the list').fill('nobody here')
  await expect(page.getByText('Nothing in your list matches that.')).toBeVisible()
  await page.getByLabel('Find in the list').fill('funmi')
  await expect(row).toBeVisible()
  await page.getByLabel('New since your last visit only').check()
  await expect(row).toBeVisible()
  await page.getByLabel('New followers').click()
  await expect(row).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Filters · on' })).toBeVisible()
  await expect(row).toHaveCount(0)
  await sql('UPDATE users SET plan_until = 1 WHERE email = $1', [email])
  await page.reload()
  await expect(row).toBeVisible()
  await page.getByRole('button', { name: /^Filters/ }).click()
  await expect(page.locator('.sf-panel')).toContainText('with a paid plan')
  await context.close()
})
