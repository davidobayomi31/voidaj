// A price typed as a sentence squeezed the job's title one letter wide on
// phones (Nuel, Dec 28: "Is this a bug?").
import { test, expect, quickAccount, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

const shot = async (page, name) => {
  if (process.env.SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` }) }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(await page.evaluate(overlapProblems, {})).toEqual([])
}
for (const [what, budget] of [['a sentence', 'Event coordinaton - 100,000 (negotiable)'], ['one long word', '100000'.repeat(9)]]) {
  test(`a job’s title keeps its room when the price is ${what}`, async ({ page, browser }) => {
    await quickAccount(page)
    const title = `Promotions and Event Coordination ${unique()}`
    const made = await page.request.post('/api/jobs', { data: { title, category: 'painting', budget } })
    expect(made.ok()).toBe(true)
    const { job } = await made.json()
    const other = await browser.newContext(test.info().project.use)
    const them = await other.newPage()
    await quickAccount(them)
    await them.goto('/jobs')
    const card = them.locator('.job-row', { hasText: title }).first()
    await card.scrollIntoViewIfNeeded()
    const [row, main] = [await card.boundingBox(), await card.locator('.job-row-main').boundingBox()]
    expect(main.width).toBeGreaterThan(row.width * 0.3)
    expect(row.height).toBeLessThan(260)
    await shot(them, `job-price-${what.replace(/ /g, '-')}`)
    // The narrow card beside Home on computers: the price has its own line.
    if (test.info().project.name === 'desktop') {
      await them.goto('/home')
      const side = them.locator('.home-side-card .job-price').first()
      await expect(side).toBeVisible()
      expect((await side.locator('xpath=..').boundingBox()).width).toBeGreaterThan(150)
    }
    await them.goto(`/jobs?job=${job.id}`)
    const go = them.getByRole('button', { name: /^Do it for/ })
    await go.scrollIntoViewIfNeeded()
    const [btn, box] = [await go.boundingBox(), await them.getByRole('dialog').boundingBox()]
    expect(btn.x + btn.width).toBeLessThanOrEqual(box.x + box.width)
    const line = await them.getByRole('dialog').locator('li', { hasText: 'open to offers' }).evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().right })
    expect(line).toBeLessThanOrEqual(box.x + box.width)
    await shot(them, `job-open-${what.replace(/ /g, '-')}`)
    await other.close()
  })
}
