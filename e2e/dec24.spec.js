// The Dec 24 build, used the way people would: a ticketed event, an answer
// and a reaction in a chat, a post with its extra details, and an open
// community that shows its latest chat to someone who hasn't joined.
import { test, expect, quickAccount, unique, openComposer } from './helpers.js'

async function second(browser, baseURL) {
  const context = await browser.newContext({ baseURL })
  await context.addInitScript(() => { try { localStorage.setItem('voidaj_tour_done', '1') } catch { /* private mode */ } })
  const page = await context.newPage()
  const me = await quickAccount(page)
  const user = (await (await page.request.get('/api/auth/me')).json()).user
  return { page, me, user, context }
}

test('host an event with tickets, get one, and check it in', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000)
  await quickAccount(page)
  const title = `Jollof class ${unique()}`
  await page.goto('/add?pick=event')
  await expect(page).toHaveURL(/\/events\/new/)
  await page.getByLabel('Event title').fill(title)
  await page.getByLabel('Category').selectOption({ index: 1 })
  await page.getByLabel('Date', { exact: true }).fill('2035-12-30')
  await page.getByLabel('Time', { exact: true }).fill('18:00')
  await page.getByLabel('End time', { exact: true }).fill('21:30')
  await page.getByRole('radio', { name: 'Tickets' }).click()
  await page.getByLabel('Price (₦)').fill('0')
  await page.getByLabel('How many').fill('20')
  await page.getByRole('button', { name: /^(Create|Post) event/ }).click()
  await expect(page).toHaveURL(/\/event\/ev/)
  await expect(page.getByText(/6:00 PM – 9:30 PM/).first()).toBeVisible()
  const path = new URL(page.url()).pathname

  const guest = await second(browser, baseURL)
  await guest.page.goto(path)
  await guest.page.getByRole('button', { name: 'Get ticket', exact: true }).click()
  await expect(guest.page.getByText('You’re going. Your ticket codes')).toBeVisible()
  const code = (await guest.page.locator('.tk-codes b').first().textContent()).trim()
  await guest.page.goto('/tickets')
  await expect(guest.page.getByText(code)).toBeVisible()
  await guest.context.close()

  await page.goto(`${path}/manage`)
  await page.getByLabel('Ticket code').fill(code.toLowerCase())
  await page.getByRole('button', { name: 'Check in' }).click()
  await expect(page.getByText(/is in\. Regular ticket/)).toBeVisible()
  await page.getByLabel('Ticket code').fill(code)
  await page.getByRole('button', { name: 'Check in' }).click()
  await expect(page.getByText(/already/i)).toBeVisible()
})

test('reply, react, edit, mute and archive in a chat', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000)
  await quickAccount(page)
  const mine = (await (await page.request.get('/api/auth/me')).json()).user
  const other = await second(browser, baseURL)
  const sent = await other.page.request.post(`/api/messages/${mine.id}`, { data: { body: 'Are you coming on Friday?' } })
  expect(sent.ok(), await sent.text()).toBeTruthy()

  await page.goto(`/chats?dm=${other.user.id}`)
  await page.locator('.dm-bubble', { hasText: 'Are you coming on Friday?' }).click()
  await page.getByRole('button', { name: 'Reply', exact: true }).click()
  await page.getByLabel('Message', { exact: true }).fill('Yes, at 6')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const answer = page.locator('.dm-row.mine').last()
  await expect(answer.locator('.dm-quote')).toContainText('Are you coming on Friday?')

  await page.locator('.dm-bubble', { hasText: 'Are you coming' }).click()
  await page.getByRole('button', { name: 'Heart' }).click()
  await expect(page.getByRole('button', { name: 'Heart, 1' })).toBeVisible()

  await page.locator('.dm-bubble', { hasText: 'Yes, at 6' }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Message', { exact: true }).fill('Yes, at 7')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.dm-bubble', { hasText: 'Yes, at 7' })).toBeVisible()
  await expect(page.getByText('Edited')).toBeVisible()
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('')

  await page.getByRole('button', { name: 'Chat info' }).click()
  await page.getByRole('button', { name: 'Mute', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Unmute' })).toBeVisible()
  await page.getByRole('button', { name: 'Archive', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Move to chats' })).toBeVisible()
  await page.goto('/chats')
  await expect(page.locator('.dm-item')).toHaveCount(0)
  await page.getByRole('button', { name: 'All chats' }).click()
  await page.getByRole('button', { name: 'Archived' }).click()
  await expect(page.locator('.dm-item')).toHaveCount(1)
  await other.context.close()
})

test('the New message list only shows people you know, until you search', async ({ page, browser, baseURL }) => {
  await quickAccount(page)
  const stranger = await second(browser, baseURL)
  await page.goto('/chats')
  await page.getByRole('button', { name: 'New message' }).first().click()
  await expect(page.getByText(/People you chat with or connect with show up here/)).toBeVisible()
  await page.getByPlaceholder('Search by name or @username').fill(stranger.me.name)
  await expect(page.locator('.dm-person', { hasText: stranger.me.name })).toBeVisible()
  await stranger.context.close()
})

test('a post can have a place, and its takes switched off', async ({ page }) => {
  await quickAccount(page)
  await page.goto('/home')
  const form = await openComposer(page)
  const body = `Street food tour ${unique()}`
  await form.locator('textarea').first().fill(body)
  await form.getByRole('radio', { name: /Followers/ }).click()
  await form.getByRole('button', { name: /More options/ }).click()
  await form.getByLabel('Location').fill('Balogun Market, Lagos')
  await form.getByLabel('Let people leave takes').uncheck()
  await form.getByRole('button', { name: 'Post', exact: true }).click()
  const post = page.locator('article, .feed-post').filter({ hasText: body }).first()
  await expect(post).toContainText('Balogun Market, Lagos')
  await expect(post).toContainText('Followers')
  // Followers-only posts can't be loomed, and the button says why.
  await post.getByRole('button', { name: /^Loom/ }).click()
  await expect(page.getByText('This post is for followers only, so it can’t be loomed')).toBeVisible()
})

test('a slow chat list never undoes a mute', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000)
  await quickAccount(page)
  const mine = (await (await page.request.get('/api/auth/me')).json()).user
  const other = await second(browser, baseURL)
  expect((await other.page.request.post(`/api/messages/${mine.id}`, { data: { body: 'Hello' } })).ok()).toBeTruthy()
  await other.context.close()
  await page.goto(`/chats?dm=${other.user.id}`)
  await expect(page.locator('.dm-pane, .dm-thread').getByText('Hello').last()).toBeVisible()
  await page.waitForLoadState('networkidle')
  // The next list is read from the server now, but lands only after the mute.
  let land
  const landed = new Promise((ok) => { land = ok })
  let slow = 0
  await page.route((u) => u.pathname === '/api/messages', async (route) => {
    if (slow++) return route.continue()
    const old = await route.fetch()
    await landed
    await route.fulfill({ response: old })
  })
  await page.getByPlaceholder('Type a message…').fill('Hi')
  await page.keyboard.press('Enter')
  await expect.poll(() => slow).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Chat info' }).click()
  await page.getByRole('button', { name: 'Mute', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Unmute' })).toBeVisible()
  land()
  await page.waitForTimeout(800)
  await expect(page.getByRole('button', { name: 'Unmute' })).toBeVisible()
})
