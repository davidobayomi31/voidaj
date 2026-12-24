// Someone wants to do your job: it's on the bell, and it opens the job.
import { test, expect, quickAccount } from './helpers.js'

test('a job’s poster sees who wants to do it, and can hire from there', async ({ page, browser, baseURL }) => {
  await quickAccount(page)
  const { job } = await (await page.request.post('/api/jobs', { data: { title: 'Fix a kitchen tap', category: 'plumbing', budget: '5,000', currency: 'NGN' } })).json()
  const ctx = await browser.newContext({ baseURL })
  const other = await ctx.newPage()
  const worker = await quickAccount(other)
  expect((await other.request.post(`/api/jobs/${job.id}/interest`)).ok()).toBeTruthy()

  await page.goto('/notifications')
  const row = page.getByText(`${worker.name} wants to do your job “Fix a kitchen tap”`)
  await expect(row).toBeVisible()
  await row.click()
  await expect(page).toHaveURL(new RegExp(`job=${job.id}`))
  await expect(page.getByText('Applicants (1)')).toBeVisible()
  await ctx.close()
})
