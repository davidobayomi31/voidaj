// The footer: which one shows where, that every link works, and Admin.
import pg from 'pg'
import { test, expect, quickAccount } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

const url = process.env.DATABASE_URL || ''
const sql = async (text, args) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return await c.query(text, args) } finally { await c.end() } }
const shot = async (page, name) => {
  await page.waitForTimeout(500)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(await page.evaluate(overlapProblems, {})).toEqual([])
}
// Every link goes to a page with something on it, and stays there.
async function walk(page) {
  const { sections } = await (await page.request.get('/api/footer')).json()
  const inside = sections.flatMap((s) => s.links).filter((l) => l.to.startsWith('/'))
  expect(inside.length).toBeGreaterThan(12)
  for (const l of inside) {
    await page.goto(l.to)
    await expect.poll(async () => (await page.locator('main').innerText()).trim().length, l.label).toBeGreaterThan(40)
    const at = new URL(page.url())
    expect(at.pathname, l.label).toBe(l.to.split(/[?#]/)[0])
    if (l.to.includes('#')) await expect(page.locator(`[id="${l.to.split('#')[1]}"]`), l.label).toBeAttached()
  }
}

test('visitors: the full footer, and every link works', async ({ page }) => {
  test.setTimeout(90000)
  await page.goto('/about')
  const foot = page.locator('footer.footer-full')
  await expect(foot).toContainText('We create possibilities, not promises.')
  await expect(foot).toContainText(`© ${new Date().getFullYear()} VOIDAJ Digital Limited`)
  const phone = page.viewportSize().width < 760
  if (phone) {
    await expect(foot.getByRole('link', { name: 'Terms of Service', exact: true })).toBeHidden()
    await foot.getByText('Legal', { exact: true }).click()
  }
  await expect(foot.getByRole('link', { name: 'Terms of Service', exact: true })).toBeVisible()
  await foot.scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await shot(page, 'footer')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; document.documentElement.dataset.mode = 'dark' })
  await shot(page, 'footer-dark')
  await foot.getByRole('link', { name: 'Terms of Service', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Terms and Conditions of Use' })).toBeInViewport()
  await page.goto('/home')
  await expect(page.locator('footer.footer-full')).toBeAttached()
  await walk(page)
})

test('members: small, full or none, and every link works', async ({ page }) => {
  test.setTimeout(90000)
  await quickAccount(page)
  await page.goto('/home')
  await expect(page.getByText(/^What’s happening in /)).toBeVisible()
  await expect(page.locator('footer.footer')).toHaveCount(0)
  await expect(page.locator('.composer-teaser svg')).toHaveCount(0)
  await shot(page, 'home-box')
  await page.goto('/settings/preferences')
  await expect(page.locator('footer.footer-small')).toBeAttached()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await shot(page, 'footer-small')
  await page.goto('/chats'); await expect.poll(async () => (await page.locator('main').innerText()).trim().length).toBeGreaterThan(20)
  await expect(page.locator('footer.footer')).toHaveCount(0)
  await walk(page)
})

test('founders: the footer page, and plans, limits and purchases', async ({ page }) => {
  test.skip(!/@(127\.0\.0\.1|localhost)[:/]/.test(url), 'makes a founder straight in a local database')
  const { email } = await quickAccount(page, { name: 'Boss Founder' })
  await sql('UPDATE users SET is_admin = 1, is_founder = 1 WHERE email = $1', [email])
  // Nothing is saved: other tests are using the same site.
  await page.goto('/admin?tab=settings')
  await page.getByRole('tab', { name: 'Footer', exact: true }).click()
  await expect(page.getByLabel('CAC registration number')).toHaveValue('')
  await page.getByRole('button', { name: 'Move Discover up' }).click()
  await expect(page.getByLabel('Section title').first()).toHaveValue('Discover')
  await expect(page.getByText('Changes not saved')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Show System status' })).not.toBeChecked()
  await shot(page, 'admin-footer')
  await page.goto('/admin?tab=prices')
  await expect(page.getByRole('heading', { name: '1. Subscriptions' })).toBeVisible()
  await shot(page, 'admin-plans')
  await page.getByRole('heading', { name: 'Personalisation and identity' }).nth(1).scrollIntoViewIfNeeded()
  await shot(page, 'admin-tools')
  await expect(page.getByLabel('Communities you run: Everyone gets')).toHaveValue('2')
  await page.getByRole('heading', { name: '2. Creation limits' }).scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollBy(0, 500))
  await shot(page, 'admin-limits')
  await page.getByRole('combobox', { name: 'One more upcoming event: lasts' }).selectOption('90')
  await page.getByRole('checkbox', { name: 'Decorative badge', exact: true }).uncheck()
  await expect(page.getByText('2 changes not saved')).toBeVisible()
  await shot(page, 'admin-buys')
  await page.goto('/settings/plan')
  await expect(page.getByText('Everyone has the same room to create')).toBeVisible()
  await shot(page, 'member-plan')
})
