# Paystack live test: step by step (about 30 minutes, ₦100 of real money)

You need **two people with two different bank accounts**: the site refuses a job
where the worker's bank account is in the poster's name (anti-fraud). Use David as
the **poster** (pays) and Nuel as the **worker** (gets paid). Use two browsers or
a laptop and a phone.

Keep these open the whole time:
- Paystack dashboard (Live mode on): **Transactions** and **Developers → Webhooks → VOIDAJ site → Event history**
- voidaj.com signed in as each person

---

## Part 1: worker sets up a bank account (Nuel, 3 minutes)
1. voidaj.com → **Settings → Payments**.
2. Under the bank account part, **choose the bank**, type the 10-digit account number.
   - ✅ The account holder's name appears (Paystack checked it with the bank).
3. Check email for the 6-digit code, type it in, save.
   - ✅ It says the account is saved. A first account works at once; a *change* later waits 24 hours.

## Part 2: poster saves a card (David, 3 minutes)
1. **Settings → Payments → Add a card**. You go to Paystack's own page.
2. Pay the **₦50 card check** with your real card (OTP from your bank).
   - ✅ Back on VOIDAJ: "Card saved. The ₦50 check is being returned to your card."
   - ✅ Paystack → Transactions: a ₦50 payment, then a refund on it.
   - ✅ Webhooks → Event history: `charge.success` with **200**.

## Part 3: post, apply, hire (both, 5 minutes)
1. David: **Quick Jobs → post a job** with price **₦100** (paid job, NGN).
2. Nuel: open the job → **I’m interested**.
3. David: on the job, Nuel shows as an applicant → **Hire** → confirm ₦100.
   - ✅ The total shown is ₦100 + a small Paystack fee. Nuel gets exactly ₦100.
4. Nuel: **Accept and start**.
   - ✅ Stage shows **In progress** for both.

## Part 4: finish and get paid (both, 5 minutes)
1. Nuel: **Mark completed** (add a photo if asked) → send.
   - ✅ David gets "the worker marked it done" (bell + email).
2. David: **Mark completed** to confirm.
   - ✅ The card is charged right away. Job shows **Paid**.
   - ✅ Paystack → Transactions: a ₦100 + fee payment, split to Nuel's subaccount.
   - ✅ Event history: a new `charge.success` with **200**.
3. Next working day: Nuel's bank receives **₦100** (Paystack settles T+1).

## Part 5: the safety nets (optional, 10 minutes)
- **Auto-charge:** repeat Parts 3–4 but David does *not* confirm. After 48 hours
  the hourly cron charges the card (reminders go out at 24h and 4h before).
- **Declined card fallback:** if the charge fails, David sees **Try my card again**
  and **Pay another way** (a Paystack page). Paying there marks the job paid
  through the webhook.
- **Refund:** Paystack → Transactions → the ₦100 payment → **Refund**. Check it
  shows in Refunds. (A refund is done in Paystack, not on VOIDAJ.)

---

## If something goes wrong
| What you see | Likely cause | Fix |
|---|---|---|
| "Payments aren't switched on yet" | `PAYSTACK_SECRET_KEY` missing on Vercel | Add it (Secret, Production), redeploy |
| Card page won't open / "Invalid key" | Test key in Live mode, or a typo | Copy the **Live secret key** again |
| Bank name never appears | Wrong account number or bank | Check both; Paystack must resolve the name |
| "same person" / hire refused | Worker's bank is in the poster's name | Use two different people's accounts |
| "new account limit" | New accounts have a hiring cap | Use a small amount (₦100 is fine) |
| Paid on Paystack but VOIDAJ still says due | Webhook not reaching the site | Event history: look for non-200; check the URL is `https://voidaj.com/api/paystack/webhook` |

Quick health check any time (no login needed):

```
npm run smoke:prod
```
