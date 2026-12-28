// The founders' screens from the Dec 27 build, and asking a person to look.
import pg from 'pg'
import { test, expect, quickAccount, signInInPage } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

test.use({ actionTimeout: 8000 })
const url = process.env.DATABASE_URL || ''
const sql = async (text, args) => {
  const c = new pg.Client({ connectionString: url })
  await c.connect()
  try { return await c.query(text, args) } finally { await c.end() }
}
const shot = async (page, name, full = false) => {
  await page.waitForTimeout(500)
  if (process.env.SHOTS) await page.screenshot({ fullPage: full, path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(await page.evaluate(overlapProblems, {})).toEqual([])
}

test('founders: payment safety, advert sizes, the map switches', async ({ page }) => {
  test.skip(!/@(127\.0\.0\.1|localhost)[:/]/.test(url), 'makes a founder straight in a local database')
  const { email } = await quickAccount(page, { name: 'Boss Founder' })
  await sql('UPDATE users SET is_admin = 1, is_founder = 1 WHERE email = $1', [email])
  await page.goto('/admin?tab=prices')
  const safety = page.locator('form', { has: page.getByRole('heading', { name: 'Payment safety' }) })
  await expect(safety).toContainText('For emergencies only')
  await expect(page.getByRole('heading', { name: 'Advert sizes and the pop-up' })).toBeVisible()
  await safety.scrollIntoViewIfNeeded()
  await shot(page, 'admin-safety')
  await page.locator('.ad-sizes').scrollIntoViewIfNeeded()
  await shot(page, 'admin-sizes')
  // Look, but don't leave payments stopped for the tests beside this one.
  await safety.getByRole('button', { name: 'Stop all payments' }).click()
  await expect(page.getByRole('alertdialog')).toContainText('Nobody can start a payment')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(safety).toContainText('For emergencies only')
  await page.goto('/admin?tab=settings')
  await page.getByRole('button', { name: 'Map', exact: true }).or(page.getByRole('tab', { name: 'Map', exact: true })).first().click()
  await expect(page.getByRole('checkbox', { name: /Map open/ })).toBeChecked()
  await shot(page, 'admin-map')
})

test('a suspended member can ask us to look again', async ({ page }) => {
  test.skip(!/@(127\.0\.0\.1|localhost)[:/]/.test(url), 'suspends someone straight in a local database')
  const { email, password } = await quickAccount(page, { name: 'Sus Pended' })
  await page.goto('/settings/data')
  await expect(page.getByText('Ask about your data')).toBeVisible()
  await shot(page, 'settings-data')
  await sql('UPDATE users SET suspended_at = 1 WHERE email = $1', [email])
  await page.context().clearCookies()
  await signInInPage(page, email, password)
  await page.getByRole('button', { name: 'Ask us to look again' }).click()
  await page.getByLabel('Why should we look again?').fill('I think this was a mix-up.')
  await shot(page, 'appeal')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('Sent. A person on the team will read it')).toBeVisible()
})
