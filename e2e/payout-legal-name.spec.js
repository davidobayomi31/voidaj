// Settings → Payments: a legal name for the bank account, kept apart from the
// profile name (Nuel, Dec 24). On every screen size, phones included.
import { test, expect, quickAccount } from './helpers.js'

const LABEL = 'Legal name (as on your bank account)'
const banks = { banks: [{ code: '058', name: 'Guaranty Trust Bank' }] }

// Nothing on the page sticks out sideways on a phone.
const fitsScreen = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)

test('a new bank account needs a legal name, and a mismatch is pointed out', async ({ page }) => {
  await quickAccount(page)
  let sent = null
  await page.route('**/api/payments/me', (r) => r.fulfill({ json: { enabled: true, payout: null, pendingPayout: null, card: null } }))
  await page.route('**/api/payments/banks', (r) => r.fulfill({ json: banks }))
  await page.route('**/api/payments/payout', (r) => {
    sent = r.request().postDataJSON()
    return r.fulfill({ json: { enabled: true, payout: null, card: null, pendingPayout: { bankName: 'Guaranty Trust Bank', last4: '6789', accountName: 'OKONKWO CHIDI', legalName: sent.legalName, confirmed: false, nameMatches: false } } })
  })
  await page.goto('/settings/payments')
  const continueBtn = page.getByRole('button', { name: 'Continue' })
  await page.getByRole('combobox', { name: 'Bank' }).fill('Guaranty')
  await page.getByRole('option', { name: 'Guaranty Trust Bank' }).click()
  await page.getByPlaceholder('0123456789').fill('0123456789')
  await expect(page.getByText(/It stays private: it isn’t shown on your profile/)).toBeVisible()
  // A single name isn't enough.
  await page.getByLabel(LABEL).fill('Kemi')
  await expect(continueBtn).toBeDisabled()
  await page.getByLabel(LABEL).fill('Kemi Adeyemi')
  await expect(continueBtn).toBeEnabled()
  expect(await fitsScreen(page)).toBe(true)
  await continueBtn.click()
  await expect(page.getByText(/We emailed you a 6-digit code/)).toBeVisible()
  await expect(page.getByText(/doesn’t match the legal name you entered \(Kemi Adeyemi\)/)).toBeVisible()
  expect(sent).toEqual({ bankCode: '058', accountNumber: '0123456789', legalName: 'Kemi Adeyemi' })
  expect(await fitsScreen(page)).toBe(true)
})

test('a bank account added before legal names were asked for gets a reminder that doesn’t block anything', async ({ page }) => {
  await quickAccount(page)
  const payout = { bankName: 'Guaranty Trust Bank', accountName: 'AKINYEDE BOLUWATIFE EMMANUEL', last4: '4321', legalName: '' }
  let sent = null
  await page.route('**/api/payments/me', (r) => r.fulfill({ json: { enabled: true, payout, pendingPayout: null, card: null } }))
  await page.route('**/api/payments/payout/legal-name', (r) => {
    sent = r.request().postDataJSON()
    return r.fulfill({ json: { enabled: true, payout: { ...payout, legalName: sent.legalName }, pendingPayout: null, card: null } })
  })
  await page.goto('/settings/payments')
  await expect(page.getByText(/Add your legal name, so we can check that/)).toBeVisible()
  // The rest of the page still works: the account can be changed as before.
  await expect(page.getByRole('button', { name: 'Change' })).toBeVisible()
  expect(await fitsScreen(page)).toBe(true)
  await page.getByLabel(LABEL).fill('Boluwatife Akinyede')
  await page.getByRole('button', { name: 'Save legal name' }).click()
  await expect(page.getByText('Legal name: Boluwatife Akinyede')).toBeVisible()
  await expect(page.getByText(/Add your legal name, so we can check that/)).toBeHidden()
  expect(sent).toEqual({ legalName: 'Boluwatife Akinyede' })
  // It can be corrected later.
  await page.getByRole('button', { name: 'Edit name' }).click()
  await expect(page.getByLabel(LABEL)).toHaveValue('Boluwatife Akinyede')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByLabel(LABEL)).toBeHidden()
  expect(await fitsScreen(page)).toBe(true)
})
