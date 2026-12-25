// Bumping up a job or service (Dec 24), as its owner. Payments are off in
// these tests, so the price, the checkout and the bump itself are faked.
import { test, expect, quickAccount, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

const DAY = 86400000
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` }) }

for (const kind of ['job', 'service']) {
  test(`bump up a ${kind} and see that it worked`, async ({ page }) => {
    await quickAccount(page)
    const title = `Painting ${unique()}`
    const made = kind === 'job'
      ? (await (await page.request.post('/api/jobs', { data: { title, category: 'painting', budget: '5,000' } })).json()).job
      : (await (await page.request.post('/api/services', { data: { title, category: 'painting', price: '5,000' } })).json()).service
    let bumpedUntil = null
    const change = (url, edit) => page.route(url, async (route) => {
      const res = await route.fetch()
      const body = await res.json()
      edit(body)
      await route.fulfill({ response: res, json: body })
    })
    const mark = (x) => { if (x?.id === made.id) x.bumpedUntil = bumpedUntil }
    await change('**/api/prices', (b) => { b.prices = { bump_job: 20000, bump_service: 20000 } })
    await change(/\/api\/jobs(\/[^/?]+)?(\?|$)/, (b) => { mark(b.job); b.jobs?.forEach(mark) })
    await change(/\/api\/services(\/|\?|$)/, (b) => { mark(b.service); b.services?.forEach(mark) })
    const back = kind === 'job' ? `/jobs?job=${made.id}` : `/services?view=mine&s=${made.id}`
    await page.route('**/api/jobs/*/bump', (route) => route.fulfill({ json: { url: `${back}&paystack=bump&reference=vjb-test`, total: 20000 } }))
    let checks = 0
    await page.route('**/api/payments/verify', (route) => { checks += 1; bumpedUntil = Date.now() + 30 * DAY; return route.fulfill({ json: { ok: true, kind: 'bump' } }) })

    await page.goto(back)
    const buy = page.getByRole('button', { name: 'Bump up for ₦200' })
    await buy.scrollIntoViewIfNeeded()
    await shot(page, `bump-${kind}-before`)
    expect(await page.evaluate(overlapProblems, {})).toEqual([])
    await buy.click()
    await expect(page.getByText(`Payment received. Your ${kind} is bumped up.`)).toBeVisible()
    await expect(page.getByText(/^Bumped up until /)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Bump again for ₦200' })).toBeVisible()
    await expect(page).not.toHaveURL(/paystack|reference/)
    expect(checks).toBe(1)
    await page.getByRole('button', { name: 'Bump again for ₦200' }).scrollIntoViewIfNeeded()
    await shot(page, `bump-${kind}-after`)
    expect(await page.evaluate(overlapProblems, {})).toEqual([])
    await page.goto(kind === 'job' ? '/jobs' : '/services')
    const card = page.locator(kind === 'job' ? '.job-row' : '.svc-card').filter({ hasText: title })
    await expect(card.getByText('Bumped up')).toBeVisible()
    await card.scrollIntoViewIfNeeded()
    await shot(page, `bump-${kind}-list`)
  })
}

test('nothing about bumping shows while it has no price', async ({ page }) => {
  await quickAccount(page)
  const { job } = await (await page.request.post('/api/jobs', { data: { title: `Quiet ${unique()}`, category: 'painting', budget: '5,000' } })).json()
  await page.goto(`/jobs?job=${job.id}`)
  await expect(page.getByRole('dialog', { name: job.title })).toBeVisible()
  await expect(page.getByText(/bump/i)).toHaveCount(0)
})
