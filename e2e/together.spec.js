// Old and new features used together (David, Dec 28: "there was a lot of
// things added, it might interfere with old code"). Each part has its own
// tests; these check what one does to the others.
import { test, expect, quickAccount, unique, signInInPage } from './helpers.js'

const post = async (p, body, more = {}) => { const r = await p.request.post('/api/posts', { data: { audience: 'public', body, ...more } }); expect(r.ok(), await r.text()).toBeTruthy(); return (await r.json()).post }
const inFeed = (p, text) => p.locator('.feed-list article.feed-post', { hasText: text })
const meId = async (p) => (await (await p.request.get('/api/auth/me')).json()).user.id
async function second(browser, info) {
  const ctx = await browser.newContext(info.project.use)
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('voidaj_tour_done', '1'))
  return { page: p, me: await quickAccount(p, { name: `Chidi Pause${unique()}` }) }
}

test('a paused account disappears everywhere, and comes back whole', async ({ page, browser }, info) => {
  test.setTimeout(120_000)
  await quickAccount(page)
  const { page: p, me } = await second(browser, info)
  const id = await meId(p); const tag = unique()
  const made = await post(p, `Paused person’s post ${tag}`)
  const mine = await post(page, `My own post ${tag}`)
  const send = async (url, data) => { const r = await p.request.post(url, { data }); expect(r.ok(), `${url} ${await r.text()}`).toBeTruthy(); return r.json() }
  await send(`/api/posts/${mine.id}/comments`, { body: `A take from them ${tag}` })
  await send('/api/jobs', { title: `Paused job ${tag}`, category: 'painting', budget: '5000' })
  await send('/api/services', { title: `Paused service ${tag}`, category: 'painting', price: '5000' })
  await send('/api/businesses', { name: `Paused shop ${tag}`, category: 'food' })
  await send('/api/events', { title: `Paused event ${tag}`, date: '2035-06-01', time: '18:00', place: 'Yaba' })
  await send(`/api/messages/${await meId(page)}`, { body: `Hello from them ${tag}` })
  await page.request.post(`/api/posts/${made.id}/spark`, { data: { kind: 'fire' } })

  const places = [[`/profile/${id}`, `Paused person’s post ${tag}`], ['/jobs', `Paused job ${tag}`], ['/services', `Paused service ${tag}`], ['/businesses', `Paused shop ${tag}`], ['/events', `Paused event ${tag}`]]
  const seen = async (path, text, there) => {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    if (there) await expect.soft(page.getByText(text).first(), `${path} shows it`).toBeVisible()
    else await expect.soft(page.getByText(text), `${path} hides it`).toHaveCount(0)
  }
  for (const [path, text] of places) await seen(path, text, true)
  expect((await p.request.post('/api/me/pause', { data: { password: me.password } })).ok()).toBeTruthy()
  for (const [path, text] of places) await seen(path, text, false)
  // Pages that point at them still open, and say something sensible.
  for (const path of [`/profile/${id}`, `/post/${made.id}`, `/post/${mine.id}`, '/chats', `/chats?dm=${id}`, '/notifications', '/activity', '/saved']) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    await expect.soft(page.getByText('This page didn’t load.'), path).toHaveCount(0)
    expect.soft(await page.evaluate(() => document.body.innerText.match(/\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date/)?.[0] || ''), path).toBe('')
  }
  await signInInPage(p, me.email)
  await expect(p.getByText('Welcome back. Your account is visible again.')).toBeVisible()
  for (const [path, text] of places) await seen(path, text, true)
  const back = (await (await page.request.get(`/api/posts/${made.id}`)).json()).post
  expect(back.sparks.total).toBe(1)
  await p.context().close()
})

test('a deleted post leaves the feed, the Stash and its Looms, and comes back with its Sparks', async ({ page, browser }, info) => {
  await quickAccount(page)
  const { page: p } = await second(browser, info)
  const text = `Here then gone ${unique()}`
  const made = await post(p, text)
  await page.request.post(`/api/posts/${made.id}/spark`, { data: { kind: 'fire' } })
  await page.request.post(`/api/posts/${made.id}/comments`, { data: { body: 'Nice one' } })
  expect((await page.request.post(`/api/posts/${made.id}/loom`, { data: { target: 'feed', note: 'Look at this' } })).ok()).toBeTruthy()
  await page.goto('/home')
  await expect(inFeed(page, text).first()).toBeVisible()
  expect((await p.request.delete(`/api/posts/${made.id}`)).ok()).toBeTruthy()
  await page.reload()
  await page.waitForLoadState('networkidle')
  await expect(page.getByText(text)).toHaveCount(0)
  await p.goto('/settings/data')
  await p.locator('li', { hasText: 'Here then gone' }).getByRole('button', { name: 'Restore' }).click()
  await expect(p.getByText('Post restored.')).toBeVisible()
  await page.reload()
  await expect(inFeed(page, text).first()).toBeVisible()
  const back = (await (await page.request.get(`/api/posts/${made.id}`)).json()).post
  expect([back.sparks.total, back.commentCount, back.loomCount]).toEqual([1, 1, 1])
  await p.context().close()
})

test('a post you make and then delete stays gone when you change tabs', async ({ page }) => {
  await quickAccount(page)
  await page.goto('/home')
  await page.getByRole('button', { name: /What.s happening in/ }).click()
  const text = `Posted by mistake ${unique()}`
  await page.locator('form.feed-composer textarea').fill(text)
  await page.locator('form.feed-composer').getByRole('button', { name: 'Post' }).click()
  await inFeed(page, text).getByRole('button', { name: 'Post actions' }).click()
  await inFeed(page, text).getByRole('button', { name: 'Delete post' }).click()
  await page.getByRole('menu').getByRole('button', { name: 'Yes, delete it' }).click()
  await expect(inFeed(page, text)).toHaveCount(0)
  await page.getByRole('tab', { name: /Following/ }).click()
  await page.waitForLoadState('networkidle')
  await page.getByRole('tab', { name: 'For you' }).click()
  await page.waitForLoadState('networkidle')
  await expect(page.locator('.feed-post.skeleton')).toHaveCount(0)
  await expect(inFeed(page, text)).toHaveCount(0)
})

test('one busy person you blocked doesn’t empty your feed', async ({ page, browser }, info) => {
  await quickAccount(page)
  const { page: p } = await second(browser, info)
  const text = `Worth reading ${unique()}`
  await post(page, text)
  // For one community the two of them share, so other tests' feeds stay theirs.
  const { community } = await (await p.request.post('/api/communities', { data: { name: `Noisy ${unique()}` } })).json()
  expect((await page.request.post(`/api/communities/${community.id}/join`)).ok()).toBeTruthy()
  for (let i = 0; i < 32; i++) await post(p, `Noise ${i} from ${text}`.replace('Worth reading', 'the loud'), { audience: 'community', communityId: community.id })
  const id = await meId(p)
  expect((await page.request.post(`/api/users/${id}/block`)).ok()).toBeTruthy()
  await page.goto('/home')
  await expect(inFeed(page, text)).toBeVisible()
  await expect(inFeed(page, `from ${text.replace('Worth reading', 'the loud')}`)).toHaveCount(0)
  await p.context().close()
})

test('the feed shows each post once, newest first, and edits reach other people', async ({ page, browser }, info) => {
  await quickAccount(page)
  const { page: p } = await second(browser, info)
  const tag = unique()
  const made = []
  for (const n of ['one', 'two', 'three']) made.push(await post(p, `Order ${n} ${tag}`))
  await page.goto('/home')
  await expect(inFeed(page, tag)).toHaveCount(3)
  expect((await inFeed(page, tag).allInnerTexts()).map((t) => t.match(/Order (\w+)/)[1])).toEqual(['three', 'two', 'one'])
  expect((await p.request.patch(`/api/posts/${made[0].id}`, { data: { body: `Order edited ${tag}` } })).ok()).toBeTruthy()
  await page.reload()
  await expect(inFeed(page, `Order edited ${tag}`)).toBeVisible()
  await inFeed(page, `Order edited ${tag}`).getByRole('button', { name: 'Post actions' }).click()
  await page.getByRole('menu').getByRole('button', { name: /Hide/ }).click()
  await page.reload()
  await expect(inFeed(page, tag)).toHaveCount(2)
  await p.context().close()
})
