// Nuel's list of Dec 24 to 27: chats, statuses, profiles, Home and Explore.
import { readFileSync } from 'fs'
import { test, expect, quickAccount } from './helpers.js'

const shot = (page, name, info) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}-${info.project.name}.png` }) : null)
const clip = readFileSync(new URL('./fixtures/clip.webm', import.meta.url))
const me = async (page) => (await (await page.request.get('/api/auth/me')).json()).user
async function second(browser, baseURL, name) {
  const context = await browser.newContext({ baseURL }); await context.addInitScript(() => { try { localStorage.setItem('voidaj_tour_done', '1') } catch { /* private mode */ } }); const page = await context.newPage()
  await quickAccount(page, { name })
  return { context, page, user: await me(page) }
}
const send = async (from, to, body) => { const r = await from.request.post(`/api/messages/${to.id}`, { data: { body } }); expect(r.ok(), await r.text()).toBeTruthy() }

test('delete a message for everyone, one for me, then the whole chat', async ({ page, browser, baseURL }, info) => {
  await quickAccount(page)
  const mine = await me(page)
  const other = await second(browser, baseURL, 'Chat Friend')
  await send(other.page, mine, 'Theirs to hide')
  await send(page, other.user, 'Sent by mistake')
  await page.goto(`/chats?dm=${other.user.id}`)
  await page.locator('.dm-bubble', { hasText: 'Sent by mistake' }).click()
  await page.locator('.dm-menu').getByRole('button', { name: 'Delete' }).click()
  await shot(page, 'chat-delete', info)
  await page.getByRole('button', { name: 'Delete for everyone' }).click()
  await expect(page.getByText('You deleted this message')).toBeVisible()
  await page.locator('.dm-bubble', { hasText: 'Theirs to hide' }).click()
  await page.locator('.dm-menu').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('button', { name: 'Delete for everyone' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Delete for me' }).click()
  await expect(page.getByText('Theirs to hide')).toHaveCount(0)
  await other.page.goto(`/chats?dm=${mine.id}`)
  await expect(other.page.getByText('This message was deleted')).toBeVisible()
  await expect(other.page.locator('.dm-bubble', { hasText: 'Theirs to hide' })).toBeVisible()
  await page.getByRole('button', { name: 'Chat info' }).click()
  await page.getByRole('button', { name: 'Delete chat' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete chat' }).click()
  await expect(page.locator('.dm-item', { hasText: 'Chat Friend' })).toHaveCount(0)
  await other.context.close()
})

test('a video status plays, is seen by a follower, and a profile has its own Message button', async ({ page, browser, baseURL }, info) => {
  await quickAccount(page, { name: 'Vera Video' })
  const mine = await me(page)
  const biz = await page.request.post('/api/businesses', { data: { name: 'Vera Films', category: 'other', city: 'Lagos' } })
  expect(biz.ok(), await biz.text()).toBeTruthy()
  await page.goto('/home')
  await page.getByRole('button', { name: 'Add a status' }).first().click()
  await page.locator('.status-composer input[type="file"]').setInputFiles({ name: 'clip.webm', mimeType: 'video/webm', buffer: clip })
  await expect(page.locator('.status-preview video')).toBeVisible({ timeout: 20_000 })
  await page.locator('.status-composer textarea').fill('On set today')
  await shot(page, 'status-composer', info)
  await page.getByRole('button', { name: 'Share status' }).click()
  await expect(page.locator('.story-name', { hasText: 'Your status' })).toBeVisible()

  const fan = await second(browser, baseURL, 'Fan Person')
  await fan.page.goto(`/profile/${mine.id}`)
  await expect(fan.page.locator('.pf-business')).toContainText('Vera Films')
  await expect(fan.page.locator('.pf2-actions > a', { hasText: 'Message' })).toBeVisible()
  await shot(fan.page, 'profile-other', info)
  await fan.page.getByRole('button', { name: 'Follow', exact: true }).click()
  await expect(fan.page.getByRole('button', { name: 'Following', exact: true })).toBeVisible()
  await fan.page.goto('/home')
  await fan.page.locator('.story', { hasText: 'Vera' }).click()
  const video = fan.page.locator('.story-stage video')
  await expect(video).toBeVisible()
  await expect(fan.page.locator('.story-text')).toContainText('On set today')
  await shot(fan.page, 'status-video', info)
  // One copy only: a shared key once added another (and its sound) on every tick.
  await fan.page.waitForTimeout(800)
  expect(await video.count()).toBeLessThanOrEqual(1)
  await fan.context.close()
})

test('Home numbers switch between the city and the country, and Explore has its picks', async ({ page }, info) => {
  await quickAccount(page, { city: 'Ibadan' })
  // Something to pick from, whatever the other tests have made so far.
  expect((await page.request.post('/api/communities', { data: { name: `Picks ${Date.now()}`, tags: ['testing'] } })).ok()).toBeTruthy()
  await page.goto('/home')
  const scope = page.getByRole('group', { name: 'What the numbers cover' })
  await expect(scope.getByRole('button', { name: 'Ibadan' })).toHaveAttribute('aria-pressed', 'true')
  await scope.getByRole('button', { name: 'Nigeria' }).click()
  await expect(page.getByRole('navigation', { name: /on in Nigeria/ })).toBeVisible()
  await shot(page, 'home-numbers', info)
  await page.goto('/explore')
  await expect(page.locator('.xp-picks')).toBeVisible()
  await page.locator('.xp-picks').scrollIntoViewIfNeeded()
  await shot(page, 'explore-picks', info)
  if (info.project.name.includes('phone')) {
    await page.goto('/communities?tab=discover')
    await page.getByRole('button', { name: 'Profile menu' }).last().click()
    await expect(page.locator('.me-sheet')).toBeVisible()
    await page.waitForTimeout(400)
    await shot(page, 'side-menu', info)
  }
})
