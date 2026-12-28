// The nine requests built on Dec 28 (Nuel, Dec 24 to 27), on screen.
import pg from 'pg'
import { test, expect, quickAccount, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

test.use({ actionTimeout: 8000 })
const url = process.env.DATABASE_URL || ''
const local = /@(127\.0\.0\.1|localhost)[:/]/.test(url)
const sql = async (text, args) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return await c.query(text, args) } finally { await c.end() } }
const shot = async (page, name, full = false) => {
  await page.waitForTimeout(process.env.SHOTS ? 700 : 200)
  if (process.env.SHOTS) await page.screenshot({ fullPage: full, path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(await page.evaluate(overlapProblems, {})).toEqual([])
}
const founder = async (page) => {
  test.skip(!local, 'makes a founder straight in a local database')
  const a = await quickAccount(page, { name: 'Boss Founder' })
  await sql('UPDATE users SET is_admin = 1, is_founder = 1 WHERE email = $1', [a.email])
  return a
}

// The whole-site modes are answered for this page only: the tests beside this
// one share the same site, and closing it would stop them.
test('site switches: a founder switches one part off, and back on', async ({ page }) => {
  await founder(page)
  await page.goto('/admin?tab=settings&tool=site')
  const row = page.locator('.site-switch', { hasText: 'Bank account changes' })
  await expect(row.getByRole('switch')).toBeChecked()
  await shot(page, 'nine-site', true)
  await row.locator('label').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Switch off' }).click()
  await expect(row.getByRole('switch')).not.toBeChecked()
  await expect(row).toContainText('Off since')
  await expect(row).toContainText('by Boss Founder')
  await row.locator('label').click()
  await expect(row.getByRole('switch')).toBeChecked()
  await page.getByRole('radio', { name: /Maintenance/ }).click()
  await expect(page.getByRole('alertdialog')).toContainText('Only admins can use the site')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('radio', { name: /^Open/ })).toBeChecked()
})
test('members see an announcement, and a page while the site is closed', async ({ page }) => {
  await quickAccount(page)
  let state = { mode: 'readonly', note: '', off: [], say: { id: 'say-1', text: 'New prices from Monday', urgent: false } }
  await page.route('**/api/site', (r) => r.fulfill({ json: state }))
  await page.goto('/home')
  await expect(page.getByText('nothing new can be saved')).toBeVisible()
  await shot(page, 'nine-readonly')
  await page.getByRole('button', { name: 'Close announcement' }).click()
  await expect(page.getByText('New prices from Monday')).toHaveCount(0)
  state = { mode: 'maintenance', note: 'We’re moving to a bigger server. Back by 6 PM.', off: [], say: null }
  await page.reload()
  await expect(page.getByRole('heading', { name: 'We’ll be back soon' })).toBeVisible()
  await expect(page.getByText('Back by 6 PM')).toBeVisible()
  await shot(page, 'nine-closed')
})
