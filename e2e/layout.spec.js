// Nothing should run past the edge of the screen, or past the edge of the
// sheet or card it sits in (David, Dec 23: the New event sheet's Start time
// box ran past the right edge on an iPhone). Every main page and every
// sheet or form, at Android phone, iPhone and desktop sizes.
//
// Three checks on each screen:
//   1. The page: no element reaches past the screen's left or right edge,
//      unless something scrolls or clips it on purpose (photo strips, tab
//      rows that swipe sideways).
//   2. Forms and sheets: no box, button or field sticks out of the form,
//      sheet, dialog or card around it.
//   3. Nothing is drawn on top of anything else (scripts/layout-check.mjs):
//      a pop-up is above everything, and no button or words sit on other words.
// All problems on all screens are listed together, so one run shows them.
import { test, expect, quickAccount, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

const layoutProblems = async (page) => [...await overflowProblems(page), ...await page.evaluate(overlapProblems, {})]

async function overflowProblems(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const out = []
    const name = (el) => {
      let s = el.tagName.toLowerCase()
      if (el.id) s += `#${el.id}`
      const cls = [...el.classList].slice(0, 3).join('.')
      if (cls) s += `.${cls}`
      const label = el.getAttribute('aria-label') || el.getAttribute('placeholder') || (el.innerText || '').trim().slice(0, 30)
      return label ? `${s} "${label.replace(/\s+/g, ' ')}"` : s
    }
    const shown = (el) => {
      const r = el.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) return false
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false
      if (el.closest('[aria-hidden="true"], .auth-trap, .sr-only, .visually-hidden')) return false
      return true
    }
    // Something between the element and the page scrolls or clips sideways.
    const clippedSideways = (el) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const ox = getComputedStyle(p).overflowX
        if (ox !== 'visible') return p
      }
      return null
    }
    const inSwipeRow = (el) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (['auto', 'scroll'].includes(getComputedStyle(p).overflowX)) return true
      }
      return false
    }
    const all = [...document.body.querySelectorAll('*')]
    // 1. Past the screen's edges.
    if (document.documentElement.scrollWidth > vw + 1) out.push(`the page scrolls sideways (${document.documentElement.scrollWidth}px wide on a ${vw}px screen)`)
    for (const el of all) {
      if (!shown(el)) continue
      const cs = getComputedStyle(el)
      if (cs.position === 'fixed' && el.getBoundingClientRect().right > vw + 1 && cs.transform !== 'none') continue // a sheet sliding in or out
      const r = el.getBoundingClientRect()
      if (r.right <= vw + 1 && r.left >= -1) continue
      // Inside a row that swipes sideways (cards, chips, photos): fine, as
      // long as the row itself stays on the screen (it's checked on its own).
      if (inSwipeRow(el)) continue
      const clip = clippedSideways(el)
      if (clip) {
        const c = clip.getBoundingClientRect()
        if (c.right <= vw + 1 && c.left >= -1) continue // clipped inside the screen on purpose
      }
      out.push(`${name(el)} runs past the screen edge (${Math.round(r.left)} to ${Math.round(r.right)} on a ${vw}px screen)`)
    }
    // 2. Out of its form, sheet, dialog or card.
    const holders = 'form, [role="dialog"], [role="alertdialog"], .modal-card, .sheet, .card, .feed-composer, .event-form'
    for (const el of document.body.querySelectorAll('input, select, textarea, button, .job-form-row, .ef-field')) {
      if (!shown(el)) continue
      const holder = el.parentElement?.closest(holders)
      if (!holder || !shown(holder)) continue
      if (getComputedStyle(holder).overflowX !== 'visible' && holder.scrollWidth > holder.clientWidth + 1) {
        out.push(`${name(holder)} scrolls sideways because of ${name(el)}`)
        continue
      }
      const r = el.getBoundingClientRect()
      const h = holder.getBoundingClientRect()
      if (r.right > h.right + 1 || r.left < h.left - 1) {
        out.push(`${name(el)} sticks out of ${name(holder)} by ${Math.round(Math.max(r.right - h.right, h.left - r.left))}px`)
      }
    }
    return [...new Set(out)].slice(0, 15)
  })
}

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(400) // entrance animations
  // On a slow machine the account menu was still measured while sliding in,
  // even after waiting for it. So anything that ends is moved to its end
  // (looping ones never do), and what's measured is where it comes to rest.
  await page.evaluate(() => {
    for (const a of document.getAnimations()) {
      if (a.effect?.getComputedTiming().endTime !== Infinity) { try { a.finish() } catch { /* already gone */ } }
    }
  })
}

const SIGNED_OUT = ['/home', '/auth', '/auth?mode=login', '/terms', '/privacy', '/about', '/explore', '/events', '/communities', '/jobs']
const SIGNED_IN = ['/home', '/explore', '/communities', '/events', '/jobs', '/services', '/businesses', '/map', '/accessibility', '/drafts', '/chats', '/notifications',
  '/settings', '/profile/me', '/badges', '/saved', '/communities/new', '/business/new', '/add', '/id', '/activity', '/tickets', '/adverts', '/adverts/new', '/settings/plan']
const SHEETS = [
  { name: 'new post', open: async (page) => { await page.goto('/home'); await page.getByRole('button', { name: /What.s happening in/ }).click() } },
  { name: 'new post (Hub)', open: async (page) => { await page.goto('/add?pick=post') } },
  { name: 'new event', open: async (page) => { await page.goto('/events/new') } },
  { name: 'new event, filled in', open: async (page) => {
    await page.goto('/events/new')
    await page.getByLabel('Event title').fill('Cake dinner night')
    await page.getByLabel('Date', { exact: true }).fill('2035-12-30')
    await page.getByLabel('Time', { exact: true }).fill('18:00')
    await page.getByLabel('End time', { exact: true }).fill('21:30')
    await page.getByRole('radio', { name: 'Tickets' }).click()
    await page.getByRole('button', { name: 'Another kind of ticket' }).click()
  } },
  { name: 'new job', open: async (page) => { await page.goto('/jobs/new') } },
  { name: 'offer a service', open: async (page) => { await page.goto('/services/new') } },
  { name: 'sign-up form', signedOut: true, open: async (page) => {
    await page.goto('/auth'); await page.getByRole('checkbox', { name: /or older/ }).check(); await page.getByRole('button', { name: 'Continue with email' }).click()
  } },
  { name: 'sign-in form', signedOut: true, open: async (page) => { await page.goto('/auth?mode=login'); await page.getByRole('button', { name: 'Continue with email' }).click() } },
  { name: 'forgot password', signedOut: true, open: async (page) => {
    await page.goto('/auth?mode=login'); await page.getByRole('button', { name: 'Continue with email' }).click(); await page.getByRole('button', { name: 'Forgot password?' }).click()
  } },
  // Pop-ups over the page: the ones inside a post or a card were drawn under
  // the feed's tabs (Nuel, Dec 24).
  { name: 'edit post', open: async (page) => {
    await page.goto('/home')
    const post = page.locator('.feed-post', { hasText: page.layoutPost }).first()
    await post.getByRole('button', { name: 'Post actions' }).click()
    await post.getByRole('button', { name: 'Edit post' }).click()
    await expect(page.getByRole('dialog', { name: 'Edit post' })).toBeVisible()
  } },
  { name: 'followers', open: async (page) => { await page.goto('/profile/me'); await page.locator('.pf2-stats button', { hasText: 'Followers' }).click(); await expect(page.locator('.modal-backdrop')).toBeVisible() } },
  { name: 'edit profile', open: async (page) => { await page.goto('/profile/me'); await page.getByRole('button', { name: 'Edit profile' }).click(); await expect(page.locator('.modal-backdrop')).toBeVisible() } },
  { name: 'account menu', open: async (page) => { await page.goto('/home'); await page.getByRole('button', { name: 'Profile menu' }).filter({ visible: true }).first().click() } },
]

test('nothing runs past the screen edge on pages people can see signed out', async ({ page }) => {
  test.setTimeout(120_000)
  for (const path of SIGNED_OUT) {
    await page.goto(path)
    await settle(page)
    expect.soft(await layoutProblems(page), `signed out, ${path}`).toEqual([])
  }
})

test('nothing runs past the screen edge on the main pages, signed in', async ({ page }) => {
  test.setTimeout(180_000)
  await quickAccount(page)
  for (const path of SIGNED_IN) {
    await page.goto(path)
    await settle(page)
    expect.soft(await layoutProblems(page), `signed in, ${path}`).toEqual([])
  }
})

// The greeting ran under "See map" for people with a longer first name.
test('a long name and city fit on Home, your profile and chats', async ({ page }) => {
  await quickAccount(page, { name: 'Oluwaseunfunmilayo Adebayo-Williamson', city: 'Port Harcourt' })
  for (const path of ['/home', '/profile/me', '/chats', '/settings']) {
    await page.goto(path)
    await settle(page)
    expect.soft(await layoutProblems(page), `long name, ${path}`).toEqual([])
  }
})

// A title with one very long word ran into the price (voidaj.com, Dec 25).
test('a long word in a job title stays clear of the price', async ({ page }) => {
  await quickAccount(page)
  const title = `Need a photographerandvideographerforwedding ${unique()}`
  const made = await page.request.post('/api/jobs', { data: { title, category: 'plumbing', budget: '250,000', currency: 'NGN' } })
  expect(made.ok(), await made.text()).toBeTruthy()
  await page.goto('/jobs')
  await expect(page.getByRole('link', { name: title }).first()).toBeVisible()
  await settle(page)
  expect(await layoutProblems(page)).toEqual([])
})

test('nothing in a sheet or form sticks out of it, signed in', async ({ page }) => {
  test.setTimeout(180_000)
  await quickAccount(page)
  page.layoutPost = `Something to edit ${unique()}`
  expect((await page.request.post('/api/posts', { data: { audience: 'public', body: page.layoutPost } })).ok()).toBeTruthy()
  for (const sheet of SHEETS.filter((x) => !x.signedOut)) {
    await sheet.open(page)
    await settle(page)
    expect.soft(await layoutProblems(page), sheet.name).toEqual([])
  }
})

test('nothing in a sign-in form sticks out of it', async ({ page }) => {
  for (const sheet of SHEETS.filter((x) => x.signedOut)) {
    await sheet.open(page)
    await settle(page)
    expect.soft(await layoutProblems(page), sheet.name).toEqual([])
  }
})
