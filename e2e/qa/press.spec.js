// Presses everything, page by page. See robot.js.
import { test as base } from '@playwright/test'
import { quickAccount } from '../helpers.js'
import { Robot, local, record, sql, world } from './robot.js'

const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('**/_vercel/**', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: '' }))
    await page.addInitScript(() => { try { localStorage.setItem('voidaj_tour_done', '1') } catch { /* private mode */ } })
    await use(page)
  },
})
// The moving stars and maps, drawn over and over with no graphics card, took
// most of the computer's time.
test.use({ contextOptions: { reducedMotion: 'reduce' } })
test.skip(!local, 'only on a throwaway site')
// Home has some 80 buttons, and Safari's engine is slow on GitHub.
test.setTimeout(10 * 60_000)
test.afterEach(({}, info) => record(info)) // eslint-disable-line no-empty-pattern

const GROUPS = {
  'home and feed': () => [['/home', { frame: true }], '/post/:post', '/drafts', '/saved', '/favorites'],
  explore: () => ['/explore', '/map', '/businesses', '/suggestions', '/tag/lagos'],
  communities: () => ['/communities', '/communities/new', '/community/:community'],
  events: () => ['/events', '/events/new', '/event/:event', '/event/:event/manage', '/tickets'],
  jobs: () => ['/jobs', '/jobs?job=:theirJob', '/jobs?job=:job', '/jobs/new', '/services', '/services/new'],
  business: () => ['/business/:business', '/business/:business/edit', '/business/:business/promote', '/business/new', '/adverts', '/adverts/new'],
  'people and chat': () => ['/profile/me', '/profile/:them', '/chats', '/chats?dm=:them', '/notifications', '/activity', '/handovers', '/id'],
  'journey and extras': () => ['/journey', '/journey?tab=invite', '/journey?tab=earn', '/journey?tab=rewards', '/badges', '/year', '/guide', '/add', '/vision', '/about', '/accessibility'],
  'settings one': () => ['account', 'privacy', 'notifications', 'verification', 'payments', 'plan', 'appearance'].map((s) => `/settings/${s}`),
  'settings two': () => ['/settings', ...['standing', 'security', 'preferences', 'help', 'terms', 'data'].map((s) => `/settings/${s}`)],
}
// Each page is a test of its own, so they run side by side and a slow page
// holds up nothing else.
for (const [name, pages] of Object.entries(GROUPS)) {
  for (const p of pages()) {
    const [path, o] = Array.isArray(p) ? p : [p, {}]
    test(`${name}: ${path}`, async ({ page, browser }, info) => {
      const w = await world(page, browser, info)
      const ids = { post: w.post.id, community: w.community.id, event: w.event.id, job: w.job.id, theirJob: w.theirJob.id, business: w.business.id, them: w.theirId }
      const robot = new Robot(page)
      await robot.page_(path.replace(/:([a-zA-Z]+)/g, (_, k) => ids[k]), o)
      robot.done(path, info)
    })
  }
  test(`${name}: the links`, async ({ page, browser }, info) => {
    const w = await world(page, browser, info)
    const ids = { post: w.post.id, community: w.community.id, event: w.event.id, job: w.job.id, theirJob: w.theirJob.id, business: w.business.id, them: w.theirId }
    const robot = new Robot(page)
    for (const p of pages()) await robot.collect([p].flat()[0].replace(/:([a-zA-Z]+)/g, (_, k) => ids[k]))
    await robot.follow()
    robot.done(`${name} links`, info)
  })
}

const ADMIN = {
  one: ['overview', 'users', 'users&tool=members', 'users&tool=usernames', 'users&tool=trends', 'users&tool=emails', 'geo', 'engagement', 'community', 'community&tool=manage', 'business', 'jobs', 'ads', 'ads&tool=approvals', 'finance', 'prices'],
  two: ['safety', 'safety&tool=reports', 'safety&tool=tickets', 'safety&tool=verify', 'safety&tool=bans', 'safety&tool=deleted', 'safety&tool=handovers', 'safety&tool=ids', 'safety&tool=disputes', 'platform', 'reports', 'settings&tool=access', 'settings&tool=site', 'settings&tool=alerts', 'settings&tool=notices', 'settings&tool=questions', 'settings&tool=policies', 'settings&tool=limits', 'settings&tool=unlocks', 'settings&tool=map', 'settings&tool=footer', 'settings&tool=accounts'],
}
for (const t of Object.values(ADMIN).flat()) {
  test(`founder dashboard: ${t}`, async ({ page }, info) => {
    const a = await quickAccount(page, { name: 'Boss Founder' })
    await sql('UPDATE users SET is_admin = 1, is_founder = 1 WHERE email = $1', [a.email])
    const robot = new Robot(page)
    await robot.page_(`/admin?tab=${t}`, { most: 40 })
    robot.done(`founder ${t}`, info)
  })
}
const OUT = ['/home', '/auth', '/auth?mode=login', '/terms', '/privacy', '/about', '/explore', '/events', '/communities', '/jobs', '/businesses', '/guide']
for (const p of OUT) {
  test(`signed out: ${p}`, async ({ page }, info) => {
    const robot = new Robot(page)
    await robot.page_(p, { frame: p === '/home' })
    robot.done(`signed out ${p}`, info)
  })
}
test('signed out: the links', async ({ page }, info) => {
  const robot = new Robot(page)
  for (const p of OUT) await robot.collect(p)
  await robot.follow()
  robot.done('signed out links', info)
})
