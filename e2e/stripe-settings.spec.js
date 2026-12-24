// Settings → Payments with Stripe on: one country at a time, bank and card.
import { test, expect, quickAccount } from './helpers.js'

const me = (over = {}) => ({
  enabled: true, paystack: true, currencies: ['NGN', 'CAD', 'USD'], payout: null, pendingPayout: null, card: null, ...over,
  stripe: { countries: ['CA', 'US'], card: null, payout: null, ...over.stripe },
})
const fits = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

test('picking Canada swaps in Stripe’s bank and card steps', async ({ page }, info) => {
  await quickAccount(page)
  let sent = null
  await page.route('**/api/payments/me', (r) => r.fulfill({ json: me() }))
  await page.route('**/api/payments/banks', (r) => r.fulfill({ json: { banks: [{ code: '044', name: 'Access Bank' }] } }))
  await page.route('**/api/payments/stripe/account', (r) => { sent = r.request().postDataJSON(); return r.fulfill({ json: { url: '/settings/payments?country=CA' } }) })
  await page.goto('/settings/payments?country=NG')
  await expect(page.getByRole('combobox', { name: 'Bank' })).toBeVisible()
  await page.getByRole('button', { name: 'Canada' }).click()
  await expect(page.getByRole('combobox', { name: 'Bank' })).toHaveCount(0)
  await expect(page.getByText(/both have to be from the country the job is priced in/)).toBeVisible()
  await expect(page.getByText('Use a Canadian card. Nothing is charged to save it.')).toBeVisible()
  await expect(page.getByText(/₦50/)).toHaveCount(0)
  await fits(page)
  await page.screenshot({ path: info.outputPath('canada.png') })
  await page.getByRole('button', { name: 'Add your bank account' }).click()
  await expect.poll(() => sent).toEqual({ country: 'CA' })
})

test('coming back from Stripe shows the bank, and a card from elsewhere is explained', async ({ page }, info) => {
  await quickAccount(page)
  const done = me({ stripe: { payout: { country: 'CA', ready: true, submitted: true, bankName: 'TEST BANK', last4: '6789' }, card: { brand: 'visa', last4: '4242', exp: '08/30', country: 'US' } } })
  await page.route('**/api/payments/me', (r) => r.fulfill({ json: done }))
  await page.route('**/api/payments/stripe/sync', (r) => r.fulfill({ json: done }))
  await page.goto('/settings/payments?stripe=back')
  await expect(page.getByText('TEST BANK')).toBeVisible()
  await expect(page.getByText(/This isn’t a Canadian card/)).toBeVisible()
  await expect(page).not.toHaveURL(/stripe=/)
  await fits(page)
  await page.screenshot({ path: info.outputPath('back.png') })
})
