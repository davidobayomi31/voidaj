// Settings → Payments: type to find a bank, and only a listed one counts.
import { test, expect, quickAccount } from './helpers.js'

test('typing finds a bank, and one that can’t be paid says so', async ({ page }) => {
  await quickAccount(page)
  let sent = null
  await page.route('**/api/payments/me', (r) => r.fulfill({ json: { enabled: true, payout: null, pendingPayout: null, card: null } }))
  await page.route('**/api/payments/banks', (r) => r.fulfill({ json: { banks: [{ code: '044', name: 'Access Bank' }, { code: '058', name: 'Guaranty Trust Bank' }, { code: '50211', name: 'Kuda Bank' }, { code: '057', name: 'Zenith Bank' }] } }))
  await page.route('**/api/payments/payout', (r) => { sent = r.request().postDataJSON(); return r.fulfill({ json: { enabled: true, payout: null, pendingPayout: { bankName: 'Guaranty Trust Bank', last4: '6789', accountName: 'BOLA TEST' } } }) })
  await page.goto('/settings/payments')
  const bank = page.getByRole('combobox', { name: 'Bank' })
  await page.getByPlaceholder('0123456789').fill('0123456789')
  await page.getByLabel('Legal name (as on your bank account)').fill('Bola Test')

  await bank.fill('TD Canada')
  await expect(page.getByText(/Banks in Canada, the US and other countries can’t be paid yet/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()

  await bank.fill('gtb')
  await expect(page.getByRole('option')).toHaveText(['Guaranty Trust Bank'])
  await page.getByRole('option', { name: 'Guaranty Trust Bank' }).click()
  await expect(bank).toHaveValue('Guaranty Trust Bank')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText(/We emailed you a 6-digit code/)).toBeVisible()
  expect(sent).toEqual({ bankCode: '058', accountNumber: '0123456789', legalName: 'Bola Test' })
})

test('the keyboard can pick a bank, and changing the text clears it', async ({ page }) => {
  await quickAccount(page)
  await page.route('**/api/payments/me', (r) => r.fulfill({ json: { enabled: true, payout: null, pendingPayout: null, card: null } }))
  await page.route('**/api/payments/banks', (r) => r.fulfill({ json: { banks: [{ code: '044', name: 'Access Bank' }, { code: '057', name: 'Zenith Bank' }] } }))
  await page.goto('/settings/payments')
  const bank = page.getByRole('combobox', { name: 'Bank' })
  await page.getByPlaceholder('0123456789').fill('0123456789')
  await page.getByLabel('Legal name (as on your bank account)').fill('Zee Person')
  await bank.click()
  await bank.press('ArrowDown')
  await bank.press('Enter')
  await expect(bank).toHaveValue('Zenith Bank')
  await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled()
  await bank.fill('Zen')
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
})
