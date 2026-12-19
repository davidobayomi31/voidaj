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

console.log(failed ? `\n${failed} check(s) failed` : '\nAll live checks passed')
process.exit(failed ? 1 : 0)
