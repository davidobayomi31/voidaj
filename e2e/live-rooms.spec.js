// The Live tab of a community (Dec 25). LiveKit's keys aren't set in these
// tests, so an open room is faked up to the point of going in.
import { test, expect, quickAccount, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

async function tidy(page, name) {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(await page.evaluate(overlapProblems, {})).toEqual([])
}
async function community(page) {
  await quickAccount(page)
  const res = await page.request.post('/api/communities', { data: { name: `Live club ${unique()}`, tags: ['music'] } })
  expect(res.ok(), await res.text()).toBeTruthy()
  return (await res.json()).community
}
const me = async (page) => (await (await page.request.get('/api/auth/me')).json()).user

test('says live rooms are coming until they are switched on, then offers to start one', async ({ page }) => {
  const c = await community(page)
  await page.goto(`/community/${c.id}?tab=live`)
  await expect(page.getByText('Live rooms are coming soon.')).toBeVisible()
  await page.route(`**/api/communities/${c.id}/live`, (r) => r.fulfill({ json: { stream: null, ready: true } }))
  await page.route(`**/api/communities/${c.id}/live/start`, (r) => r.fulfill({ status: 409, json: { error: 'Someone is already live in this community. You can go live when they finish.' } }))
  await page.reload()
  await page.getByRole('radio', { name: 'Audio only' }).click()
  await expect(page.getByText(/ask to use your microphone\./)).toBeVisible()
  await page.getByRole('textbox', { name: 'What’s it about?' }).fill('Friday questions')
  await page.getByRole('button', { name: 'Go live' }).scrollIntoViewIfNeeded()
  await tidy(page, 'live-start')
  await page.getByRole('button', { name: 'Go live' }).click()
  await expect(page.getByRole('alert')).toContainText('Someone is already live')
})

test('shows who is live, opens the room, and says so if it has ended', async ({ page }) => {
  const c = await community(page)
  const host = { ...(await me(page)), id: 'u-other', name: 'Ngozi Eze' }
  const stream = { id: 'live-x', title: 'Friday questions and a very long title about starting a small business', kind: 'video', community: { id: c.id, name: c.name }, host, startedAt: Date.now(), viewerCount: 12 }
  await page.route(`**/api/communities/${c.id}/live`, (r) => r.fulfill({ json: { stream, ready: true } }))
  await page.route('**/api/live/live-x', (r) => r.fulfill({ json: { stream, canRun: false, mine: null, speakers: [], asking: [] } }))
  let answer
  await page.route('**/api/live/live-x/join', async (r) => { await new Promise((done) => { answer = done }); await r.fulfill({ status: 410, json: { error: 'This room has ended.', ended: true } }) })
  await page.goto(`/community/${c.id}?tab=live`)
  await expect(page.getByText('12 people here')).toBeVisible()
  await page.getByRole('button', { name: 'Join the room' }).scrollIntoViewIfNeeded()
  await tidy(page, 'live-door')
  await page.getByRole('button', { name: 'Join the room' }).click()
  await expect(page.getByText('Ngozi Eze · Host')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ask to speak' })).toBeDisabled()
  await page.getByRole('button', { name: 'Leave' }).scrollIntoViewIfNeeded()
  await tidy(page, 'live-room')
  answer()
  await expect(page.getByRole('status').filter({ hasText: 'This room has ended.' })).toBeVisible()
})
