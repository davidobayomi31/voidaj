// Run after a deploy:  node scripts/smoke-prod.mjs [https://voidaj.com]
// Read-only checks against the live site. No keys needed, nothing is changed.
// Exits 1 if any check fails, so it can sit in a workflow.
const BASE = (process.argv[2] || 'https://voidaj.com').replace(/\/$/, '')
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'
let failed = 0
const get = (path, init = {}) => fetch(BASE + path, { redirect: 'manual', ...init, headers: { 'user-agent': BROWSER, ...(init.headers || {}) } })
async function check(name, fn) {
  try { const msg = await fn(); console.log(`ok    ${name}${msg ? ` (${msg})` : ''}`) } catch (e) { failed++; console.log(`FAIL  ${name}: ${e.message}`) }
}
const expectStatus = (r, want) => { if (r.status !== want) throw new Error(`got ${r.status}, wanted ${want}`) }

await check('home page loads', async () => { const r = await get('/'); expectStatus(r, 200); if (!(await r.text()).includes('<div id="root"')) throw new Error('no app shell') })
await check('health: database ok', async () => {
  const r = await get('/api/health'); expectStatus(r, 200); const j = await r.json()
  if (!j.ok || !j.db?.ok) throw new Error(JSON.stringify(j)); return `commit ${j.commit}`
})
await check('payments cron answers 401 without the secret (not 403/404)', async () => expectStatus(await get('/api/cron/payments', { headers: { 'user-agent': 'curl/8.5.0' } }), 401))
await check('Paystack webhook refuses an unsigned call', async () => expectStatus(await get('/api/paystack/webhook', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }), 401))
await check('payments are switched on', async () => { const j = await (await get('/api/payments/config')).json(); if (!j.enabled) throw new Error('PAYSTACK_SECRET_KEY missing or wrong on Vercel') })
await check('payment routes need sign-in', async () => expectStatus(await get('/api/payments/me'), 401))
await check('globe lists cities', async () => { const r = await get('/api/globe'); expectStatus(r, 200); if (!Array.isArray((await r.json()).cities)) throw new Error('no cities') })
await check('year page route serves the app', async () => expectStatus(await get('/year'), 200))
await check('policies are public', async () => expectStatus(await get('/api/policies'), 200))
await check('year data needs sign-in', async () => expectStatus(await get('/api/me/year'), 401))
await check('admin tools need sign-in', async () => expectStatus(await get('/api/admin/tickets'), 401))

// ── Feed and posting (David, Dec 23: both have broken after deploys) ──
const feedShape = (posts) => {
  if (!Array.isArray(posts)) throw new Error('no posts list')
  const bad = posts.find((p) => typeof p?.id !== 'string' || typeof p?.author?.name !== 'string' || !Array.isArray(p?.media))
  // Which fields, never what's in the post: this can end up in a public issue.
  if (bad) throw new Error(`a post is missing fields Home needs: ${[typeof bad?.id !== 'string' && 'id', typeof bad?.author?.name !== 'string' && 'author name', !Array.isArray(bad?.media) && 'media'].filter(Boolean).join(', ')}`)
  return `${posts.length} posts`
}
await check('feed loads for guests', async () => { const r = await get('/api/feed'); expectStatus(r, 200); return feedShape((await r.json()).posts) })
await check('Following tab answers for guests', async () => { const r = await get('/api/feed?tab=following'); expectStatus(r, 200); feedShape((await r.json()).posts) })
await check('statuses load for guests', async () => { const r = await get('/api/statuses'); expectStatus(r, 200); if (!Array.isArray((await r.json()).groups)) throw new Error('no groups') })
await check('home page route serves the app', async () => expectStatus(await get('/home'), 200))
await check('sharing a status needs sign-in', async () => expectStatus(await get('/api/statuses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }), 401))

// Signed-in checks, only when a test account is set (GitHub → Settings →
// Secrets and variables → Actions: VOIDAJ_SMOKE_EMAIL and VOIDAJ_SMOKE_PASSWORD,
// an ordinary account made for this, never an admin). Nothing is posted: an
// empty status is sent, which a signed-in member gets a 400 for ("Add a photo
// or write something.") and a signed-out one a 401 ("Sign in to do that.").
// So a red check here is exactly the "signed in but can't post" bug.
const SMOKE_EMAIL = process.env.SMOKE_EMAIL
const SMOKE_PASSWORD = process.env.SMOKE_PASSWORD
if (SMOKE_EMAIL && SMOKE_PASSWORD) {
  let cookie = ''
  const json = { 'content-type': 'application/json' }
  const asMember = (path, init = {}) => get(path, { ...init, headers: { ...(init.headers || {}), cookie } })
  await check('test account signs in', async () => {
    const r = await get('/api/auth/login', { method: 'POST', headers: json, body: JSON.stringify({ email: SMOKE_EMAIL, password: SMOKE_PASSWORD }) })
    expectStatus(r, 200)
    cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ')
    if (!cookie.includes('is_token=')) throw new Error('no session cookie came back')
  })
  if (cookie) {
    await check('signed-in member is seen as signed in', async () => { const j = await (await asMember('/api/auth/me')).json(); if (!j.user?.id) throw new Error('/api/auth/me says signed out') })
    await check('feed loads for a signed-in member', async () => { const r = await asMember('/api/feed'); expectStatus(r, 200); return feedShape((await r.json()).posts) })
    await check('signed-in member gets past the sign-in check when posting a status', async () => {
      const r = await asMember('/api/statuses', { method: 'POST', headers: json, body: '{}' })
      if (r.status === 401) throw new Error('got 401 "Sign in to do that." while signed in')
      expectStatus(r, 400)
    })
    await check('still signed in afterwards', async () => { const j = await (await asMember('/api/auth/me')).json(); if (!j.user?.id) throw new Error('the session was dropped') })
    await asMember('/api/auth/logout', { method: 'POST' }).catch(() => {})
  }
} else {
  console.log('skip  signed-in checks (set VOIDAJ_SMOKE_EMAIL and VOIDAJ_SMOKE_PASSWORD to turn them on)')
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll live checks passed')
process.exit(failed ? 1 : 0)
