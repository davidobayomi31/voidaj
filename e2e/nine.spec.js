// The nine requests built on Dec 28 (Nuel, Dec 24 to 27), on screen.
import pg from 'pg'
import { test, expect, quickAccount, unique, PASSWORD } from './helpers.js'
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

test('privacy: choices save, a private profile stays shut, and someone can be muted', async ({ page, browser }) => {
  const a = await quickAccount(page, { name: 'Private Pat' })
  await page.goto('/settings/privacy')
  await page.getByRole('radio', { name: /Connections only.*you’ve connected with/ }).first().click()
  await page.getByLabel(/^Tag you/).selectOption('nobody')
  await page.locator('.settings-toggle', { hasText: 'When you’re online' }).click()
  await expect(page.getByRole('switch', { name: /When you’re online/ })).not.toBeChecked()
  await page.reload()
  await expect(page.getByLabel(/^Tag you/)).toHaveValue('nobody')
  await expect(page.getByRole('switch', { name: /When you’re online/ })).not.toBeChecked()
  await shot(page, 'nine-privacy', true)
  const id = await page.evaluate(() => fetch('/api/auth/me').then((r) => r.json()).then((d) => d.user.id))
  const ctx = await browser.newContext(test.info().project.use)
  const p2 = await ctx.newPage()
  await quickAccount(p2, { name: 'Viewer Vic' })
  await p2.goto(`/profile/${id}`)
  await expect(p2.getByText('This profile is private.')).toBeVisible()
  await expect(p2.getByRole('tab', { name: 'Posts' })).toHaveCount(0)
  await shot(p2, 'nine-locked')
  await p2.getByRole('button', { name: 'More actions' }).click()
  if (process.env.SHOTS) await p2.screenshot({ path: `${process.env.SHOTS}/nine-mute-${test.info().project.name}.png` })
  await p2.getByRole('menuitem', { name: 'Mute Private' }).click()
  await p2.goto('/settings/privacy')
  await p2.getByRole('button', { name: 'Unmute' }).click()
  await expect(p2.getByText('Nobody. Mute or restrict someone')).toBeVisible()
  await ctx.close()
  expect(a.email).toBeTruthy()
})

test('handing over: an owner offers a business page and the other person takes it', async ({ page, browser }) => {
  test.skip(!local, 'reads the username from a local database')
  await quickAccount(page, { name: 'Giver Gbenga' })
  const biz = (await (await page.request.post('/api/businesses', { data: { name: 'Gbenga Prints', category: 'food', description: 'Prints for all', city: 'Lagos', country: 'NG' } })).json()).business
  const ctx = await browser.newContext(test.info().project.use)
  const p2 = await ctx.newPage()
  const b = await quickAccount(p2, { name: 'Taker Tola' })
  const handle = (await sql('SELECT handle FROM users WHERE email = $1', [b.email])).rows[0].handle
  await page.goto(`/business/${biz.id}`)
  await page.getByRole('button', { name: 'Hand over' }).click()
  await page.locator('.bt-body').getByRole('button', { name: 'Hand over' }).click()
  const sheet = page.getByRole('dialog', { name: /Hand over Gbenga/ })
  await sheet.getByPlaceholder('username').fill(handle)
  await sheet.getByLabel(/Your password/).fill('not-the-one')
  await sheet.getByRole('button', { name: 'Offer it' }).click()
  await expect(sheet.getByRole('alert')).toContainText('password')
  await shot(page, 'nine-handover')
  await sheet.getByLabel(/Your password/).fill(PASSWORD)
  await sheet.getByRole('button', { name: 'Offer it' }).click()
  await expect(sheet.getByText('Offered to Taker Tola')).toBeVisible()
  await p2.goto('/handovers')
  await expect(p2.getByText('Giver Gbenga wants to hand you')).toBeVisible()
  await shot(p2, 'nine-handovers')
  await p2.getByRole('button', { name: 'Take it over' }).click()
  await p2.getByRole('alertdialog').getByRole('button', { name: 'Take it over' }).click()
  await expect(p2.getByText('Nothing is waiting.')).toBeVisible()
  await p2.goto(`/business/${biz.id}`)
  await expect(p2.getByRole('button', { name: 'Add listing' }).first()).toBeVisible()
  await ctx.close()
})
test('handing over: the team sees the ones with money in them', async ({ page }) => {
  await founder(page)
  const id = `ho-${unique()}`
  await sql(`INSERT INTO handovers (id, kind, item_id, title, from_id, to_id, status, reasons, created_at, expires_at)
    SELECT $1, 'event', $1, $2, (SELECT id FROM users ORDER BY id LIMIT 1), (SELECT id FROM users ORDER BY id DESC LIMIT 1), 'review', '["3 tickets are already bought or being paid for"]', $3, $3`, [id, `Party ${id}`, Date.now()])
  await page.goto('/admin?tab=safety&tool=handovers')
  const row = page.locator('.handover-decide', { hasText: `Party ${id}` })
  await expect(row).toContainText('3 tickets are already bought')
  await shot(page, 'nine-handover-admin', true)
  await row.getByRole('button', { name: 'Refuse' }).click()
  await expect(page.getByRole('alert')).toContainText('Say why')
  await row.getByLabel(/Note for/).fill('Refund the tickets first')
  await row.getByRole('button', { name: 'Refuse' }).click()
  await expect(page.getByText('Refused.')).toBeVisible()
  await expect(row).toHaveCount(0)
})
