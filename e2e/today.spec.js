// The TODAY badge said "today" on tomorrow's events, went away at noon on the
// day itself, and sat under the Interested button (Dec 28).
import { test, expect, quickAccount, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

test('TODAY is on today’s events only, all day, clear of the Interested button', async ({ page }) => {
  await quickAccount(page)
  // Three in the afternoon, wherever this runs.
  const noon = new Date(); noon.setHours(15, 0, 0, 0)
  await page.clock.setFixedTime(noon)
  const day = (n) => { const d = new Date(noon); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const tag = unique()
  for (const [name, n] of [['Tonight', 0], ['Tomorrow', 1]]) {
    const r = await page.request.post('/api/events', { data: { title: `${name} ${tag}`, date: day(n), time: '23:30', place: 'Yaba' } })
    expect(r.ok(), `${name}: ${r.status()}`).toBe(true)
  }
  await page.goto('/events')
  const card = (name) => page.locator('.ev-card', { hasText: `${name} ${tag}` })
  await expect(card('Tonight')).toBeVisible()
  await expect(card('Tonight').getByText('TODAY')).toBeVisible()
  await expect(card('Tomorrow')).toBeVisible()
  await expect(card('Tomorrow').getByText('TODAY')).toHaveCount(0)
  expect((await page.evaluate(overlapProblems, {})).filter((p) => /TODAY/.test(p))).toEqual([])
  await card('Tonight').screenshot({ path: `${process.env.SHOTS || 'test-results'}/today-${test.info().project.name}.png` })
})
