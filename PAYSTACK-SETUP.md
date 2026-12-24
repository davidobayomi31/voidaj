# Paystack: switching on real payments (Dec 18)

> **Update, Dec 24:** payments are switched on in production. The steps below
> are kept for reference. Apple Pay is turned on in the Paystack dashboard, not
> in our code: checkouts show every payment method enabled there.

## Where things stand
- **Code: done end to end** (`server/payments.js`, tests in
  `test/payments.test.js`, all passing): workers add a bank account (it
  becomes a Paystack subaccount, with a 24-hour wait on changes); posters
  save a card with a refunded ₦50 check; finished jobs are charged and split
  straight to the worker; the hourly cron confirms, reminds and retries;
  the webhook verifies Paystack's signature; chargebacks are flagged.
- **Production has payments switched OFF.** `https://voidaj.com/api/payments/config`
  answers `{"enabled":false}` because `PAYSTACK_SECRET_KEY` isn't in Vercel
  (checked with `vercel env ls production`).
- **The nightly "Payments cron: All jobs have failed" email.** The site's
  anti-scraper filter answered the GitHub Action's `curl` with 403 before
  the route could check its secret. Fixed in `server/index.js` (cron and
  health paths are exempt; they check their own secret) and the workflow
  now sends its own User-Agent. It stops failing once this branch is
  deployed. GitHub already has `CRON_SECRET` and `PAYMENTS_CRON_URL`, and
  Vercel has `CRON_SECRET`; they must be the same value.

## What you need to do (Claude can't enter keys, passwords or bank details)
1. **Paystack dashboard → Settings → Business / Compliance.** Finish
   activation (business details, CAC/ID, and the settlement bank account
   for VOIDAJ). Paystack must approve this before live keys work.
2. **Settings → API Keys & Webhooks** (Live mode):
   - **Webhook URL:** `https://voidaj.com/api/paystack/webhook`
   - **Callback URL:** can stay empty (each payment sends its own:
     back to the job, the card page or the event).
   - Copy the **Live Secret Key** (`sk_live_…`).
3. **Vercel → interact-space → Settings → Environment Variables → Production:**
   - `PAYSTACK_SECRET_KEY` = the live secret key
   - optional: `PAYSTACK_CURRENCIES` = `NGN` (the default)
   - optional fee overrides if Paystack's pricing for you differs:
     `PAYSTACK_FEE_PERCENT` (1.5), `PAYSTACK_FEE_FLAT` (10000 kobo = ₦100),
     `PAYSTACK_FEE_CAP` (200000 kobo = ₦2,000)
   Then redeploy (Deployments → ⋯ → Redeploy).
4. **Check it end to end** (a real card and a real bank account, small
   amounts):
   - `https://voidaj.com/api/payments/config` → `{"enabled":true,…}`
   - Worker: Settings → Payments → add bank account (name check shows).
   - Poster: save a card (₦50 check, refunded).
   - Post a paid Quick Job for ₦100, hire the worker, mark it done →
     the charge appears in Paystack → Transactions with the split to the
     worker's subaccount.
   - Paystack → Settings → Webhooks → "Test" should get `200`.
   - GitHub → Actions → Payments cron → Run workflow → green.

## Test mode first (recommended)
Do steps 2–4 with the **Test** keys (`sk_test_…`) on a Vercel *Preview*
environment first. Paystack's test cards (e.g. 4084 0840 8408 4081, any
future date, CVV 408, PIN 0000, OTP 123456) run the whole flow with no
real money.

## Founders in production (Money tab)
Production has no founders yet: `FOUNDER_EMAILS` isn't set in Vercel and no
account has `is_founder = 1`. Pick one:
- Vercel → Settings → Environment Variables → `FOUNDER_EMAILS` = Nuel's and
  David's sign-in emails, comma-separated, then redeploy; or
- Supabase → SQL editor: `UPDATE users SET is_founder = 1 WHERE id = 'u-3c634ab2';` (Nuel)

The developer accounts already have `is_dev = 1`, so they see the Money tab
read-only.
