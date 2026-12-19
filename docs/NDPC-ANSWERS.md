# NDPC answers: how VOIDAJ handles personal data (Dec 18)

For Nuel's NDPC questionnaires (Dec 5: the 8 Paystack integration questions,
and the personal-data questionnaire). Both messages were cut off behind "Read
more" in WhatsApp, so the answers are grouped by topic. Match them to the
form's numbering. Everything here is checked against the code as of Dec 18.

## Quick yes / no
| Question | Answer |
|---|---|
| Do you collect personal data? | **Yes**: name, email, phone (optional), city/area, date of birth or an over-16 confirmation, profile photo, what members post, sign-in records (time, device, IP) |
| Do you collect sensitive data (health, religion, biometrics)? | **No.** ID photos for ID verification are only stored where that feature is on, are seen by admins only, and are deleted after the decision |
| Do you collect children's data? | **No.** Sign-up requires being 16 or over (age gate) |
| Is there a privacy policy? | **Yes**: /privacy, plus Founder Dashboard → Settings → Policies |
| Is consent obtained? | **Yes**: Terms and Privacy accepted at sign-up; location and notifications are asked for by the browser |
| Can users see / download / delete their data? | **Yes**: Settings → Data (download, delete account) |
| Can users correct their data? | **Yes**: Settings → Account / Preferences |
| Is data sold or shared for advertising? | **No** |
| Cookies? | **One** sign-in cookie (`is_token`, httpOnly) and one admin cookie after the two-step code. No advertising or tracking cookies. Vercel Analytics is cookieless |
| Is data encrypted in transit? | **Yes**: HTTPS everywhere (Vercel), and TLS to the database |
| Is data encrypted at rest? | **Yes**: Supabase (AWS eu-west-1) encrypts storage at rest |
| Passwords hashed? | **Yes**: bcrypt |
| Where is data stored? | Supabase Postgres in the EU (Ireland, eu-west-1); the site runs on Vercel (Dublin region) |
| Is there a Data Protection Officer? | **To decide**: name one person (Nuel or David) and put their contact in the Privacy Policy |
| Breach procedure? | **To write**: who is told, within 72 hours, how members are informed. Recommended: add it as a policy under Founder Dashboard → Policies |

## Security checklist (Nuel, Dec 6)
| Item | Status |
|---|---|
| Password hashing | ✅ bcrypt |
| Password reset security | ✅ 6-digit emailed code, expires, rate-limited per IP (server/index.js `/api/auth/forgot`) |
| Email verification | ✅ code sent at sign-up; unconfirmed accounts can't post adverts or message strangers |
| Login limits | ✅ repeated wrong passwords are slowed down (server/guard.js) |
| MFA for admins | ✅ new: emailed 6-digit code before the admin dashboard opens, 12-hour session |
| Session expiry | ✅ signed session cookie; signed out after 7 days away (`AWAY_SIGNOUT_DAYS`) |
| Account recovery | ✅ forgot-password flow; Google/Apple sign-in for those accounts |
| Audit log | ✅ money changes, exports, removals, verification decisions, access changes |
| Scraper protection | ✅ known scraping tools refused, signed-out API reads rate-limited |

## Paystack integration (8 questions)
1. **What data goes to Paystack?** The payer's email, amount, currency and a
   reference; for workers, their bank and account number (to create a
   subaccount). Card numbers are typed on Paystack's own page, never on VOIDAJ.
2. **Do you store card details?** **No.** Only Paystack's reusable
   authorization code, card brand and last 4 digits.
3. **Do you hold customer money?** **No.** Charges are split straight to the
   worker's subaccount; VOIDAJ takes no cut.
4. **How are webhooks secured?** HMAC-SHA512 signature checked against the
   secret key on every webhook; repeats are ignored.
5. **Where are keys kept?** In Vercel environment variables, never in code
   or the browser.
6. **Refunds / disputes?** The ₦50 card check is refunded automatically;
   disputes are flagged to the team and the poster can't hire again until it's
   settled.
7. **Who can see payment records?** The two people on the job, and admins.
   Founders (and the developer, read-only) see the company finances.
8. **PCI DSS?** Covered by Paystack (card data never touches VOIDAJ, which
   keeps VOIDAJ to the lightest SAQ-A scope).

## Retention
- Public timeline posts: 90 days on the feed, then the owner's archive
  (Keep Active). Community and private posts: until deleted.
- Unfinished uploads: 24 hours. Verification documents: until decided.
- Deleted accounts: removed from public view at once.
