// A community's page and live room, laid out like Nuel's mock-up (Dec 25).
import { test, expect, quickAccount, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

const shot = async (page, name, { menu = false } = {}) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  // An open menu is meant to sit on top of things.
  if (!menu) expect(await page.evaluate(overlapProblems, {})).toEqual([])
}
const px = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test('a community page: post, poll, filter, photos, about, members', async ({ page }) => {
  await quickAccount(page, { name: 'Ada Owner' })
  const c = (await (await page.request.post('/api/communities', { data: { name: `Makers ${unique()}`, tagline: 'People who make things, and help each other sell them.', description: 'We meet monthly.', tags: ['business'] } })).json()).community
  await page.goto(`/community/${c.id}`)
  await expect(page.getByRole('tab')).toHaveText(['Feed', 'Chat', 'Live', 'Events', 'Media', 'About', 'Manage'])
  await expect(page.locator('.cm-actions')).toContainText('Invite')
  await expect(page.locator('.cm-kind')).toContainText('1 member')
  await page.waitForTimeout(600)
  await shot(page, 'community-empty')

  const box = page.getByRole('textbox', { name: 'Share something with the community' })
  await box.fill('First post here, no title needed')
  await page.locator('.cm-composer input[type="file"]').first().setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: px })
  await expect(page.getByRole('button', { name: 'Post', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(page.locator('.feed-post')).toContainText('First post here')
  await expect(page.locator('.feed-post .cm-role')).toHaveText('Owner')

  await page.getByRole('button', { name: 'Poll', exact: true }).click()
  await page.getByRole('textbox', { name: 'Your question' }).fill('Where next?')
  await page.getByRole('textbox', { name: 'Choice 1' }).fill('Yaba')
  await expect(page.getByRole('button', { name: 'Post', exact: true })).toBeDisabled()
  await page.getByRole('textbox', { name: 'Choice 2' }).fill('Lekki')
  await shot(page, 'community-poll-write')
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  const poll = page.getByRole('group', { name: 'Poll' })
  await poll.getByRole('button', { name: /Lekki/ }).click()
  await expect(poll).toContainText('100%')
  await expect(poll).toContainText('1 vote')
  await page.evaluate(() => window.scrollTo(0, 0))
  await shot(page, 'community-feed')
  await poll.scrollIntoViewIfNeeded()
  await shot(page, 'community-poll')

  await page.getByRole('combobox', { name: 'Which posts' }).selectOption('polls')
  await expect(page.locator('.feed-post')).toHaveCount(1)
  await page.getByRole('tab', { name: 'Media' }).click()
  await expect(page.locator('.cm-media a')).toHaveCount(1)
  await page.getByRole('tab', { name: 'About' }).click()
  await expect(page.getByText('We meet monthly.')).toBeVisible()
  await shot(page, 'community-about')
  await page.locator('.cm-kind button').click()
  await expect(page.locator('.member-tile')).toContainText('Ada Owner')
  await page.getByRole('button', { name: 'More', exact: true }).first().click()
  await expect(page.getByRole('menuitem', { name: 'Members' })).toBeVisible()
  await shot(page, 'community-menu', { menu: true })
})

test('the live room has the picture, the people, the chat and one row of buttons', async ({ page }) => {
  await quickAccount(page)
  const c = (await (await page.request.post('/api/communities', { data: { name: `Live club ${unique()}`, tags: ['music'] } })).json()).community
  const person = (id, name) => ({ id, name, color: '#D8A63A' })
  const stream = { id: 'live-x', title: 'Friday questions', kind: 'video', community: { id: c.id, name: c.name }, host: person('u-h', 'Ngozi Eze'), startedAt: Date.now(), viewerCount: 12 }
  const room = { stream, canRun: false, mine: null, speakers: [person('u-1', 'Bola Ade'), person('u-2', 'Chidi Obi')], asking: [], said: [{ id: 's1', body: 'Good evening', at: Date.now(), user: person('u-1', 'Bola Ade') }] }
  await page.route(`**/api/communities/${c.id}/live`, (r) => r.fulfill({ json: { stream, ready: true } }))
  await page.route('**/api/live/live-x', (r) => r.fulfill({ json: room }))
  await page.route('**/api/live/live-x/join', () => {}) // stays "Joining…"
  await page.route('**/api/live/live-x/say', (r) => r.fulfill({ json: { said: [...room.said, { id: 's2', body: r.request().postDataJSON().body, at: Date.now(), user: person('me', 'Me') }] } }))
  await page.goto(`/community/${c.id}?tab=live`)
  await page.getByRole('button', { name: 'Join the room' }).click()
  await expect(page.locator('.lr-row .lr-tile')).toHaveCount(2)
  await page.locator('.live-room').scrollIntoViewIfNeeded()
  await shot(page, 'live-new')
  await page.getByRole('button', { name: 'Chat', exact: true }).click()
  await expect(page.getByText('Good evening')).toBeVisible()
  await page.getByRole('textbox', { name: 'Message the room' }).fill('Hello all')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('Hello all')).toBeVisible()
  await page.getByRole('textbox', { name: 'Message the room' }).scrollIntoViewIfNeeded()
  await shot(page, 'live-chat')
  await page.getByRole('button', { name: 'Leave' }).click()
  await expect(page.getByRole('button', { name: 'Join the room' })).toBeVisible()
})
