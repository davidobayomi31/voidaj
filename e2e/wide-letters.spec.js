// GitHub's phones draw letters a little wider than a Mac does, as some real
// phones do, and three places had no room for it (QA robot, Dec 28).
import { test, expect, quickAccount, unique } from './helpers.js'
import { overflowProblems } from '../scripts/layout-check.mjs'

const LINK = `https://example.com/${'abcdefghijklmnopqrstuvwxyz0123456789'.repeat(2)}`
const post = async (page, path, data) => { const r = await page.request.post(`/api${path}`, { data }); expect(r.ok(), `${path} ${r.status()}`).toBe(true); return r.json() }
const wide = (page, em) => page.addStyleTag({ content: `* { letter-spacing: ${em}em !important; }` })
const fits = async (page) => expect(await page.evaluate(overflowProblems)).toEqual([])

test('a community’s About with a long link', async ({ page }) => {
  await quickAccount(page, { name: 'Oluwaseunfunmilayo Adebayo-Williamson' })
  const { community } = await post(page, '/communities', { name: `Wide ${unique()}`, tagline: 'Letters', description: LINK })
  await page.goto(`/community/${community.id}`); await wide(page, 0.06)
  await page.locator('.tabs').getByText('About', { exact: true }).click()
  await expect(page.getByText('How is this community?').last()).toBeVisible()
  await fits(page)
})

test('someone’s service', async ({ page, browser }, info) => {
  const title = `Weekend painting ${unique()}`
  const ctx = await browser.newContext(info.project.use)
  const friend = await ctx.newPage()
  await quickAccount(friend, { name: `Oluwaseunfunmilayo ${unique()}` })
  await post(friend, '/services', { title, category: 'painting', price: '1,250,000,000', description: LINK })
  await ctx.close()
  await quickAccount(page)
  await page.goto('/services'); await wide(page, 0.06)
  await page.getByRole('button', { name: title }).first().click()
  const sheet = page.locator('.svc-sheet')
  await expect(sheet.getByRole('link', { name: /Contact/ })).toBeVisible()
  await fits(page)
  await sheet.getByRole('button', { name: 'Share' }).click()
  await fits(page)
})

test('the counts on a profile', async ({ page }) => {
  await quickAccount(page)
  await page.goto('/profile/me'); await wide(page, 0.14)
  await expect(page.locator('.pf2-counts')).toBeVisible()
  await fits(page)
  await page.locator('.pf2-counts').screenshot({ path: `${process.env.SHOTS || 'test-results'}/counts-${test.info().project.name}.png` })
})
