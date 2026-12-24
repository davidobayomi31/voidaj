# Plans and prices: what needs a price (Dec 18)

> **Update, Dec 24:** plans, adverts, promoted listings and tickets are built.
> Prices are typed in at Founder Dashboard → Money → Prices & Plans. What each
> plan gives today is what the Plan page in Settings lists; the table below is
> the full wish list. Payments are one-off (a month or a year), not recurring.
> Still to build: Keep Active renewal, ID card, priority verification.

From Nuel's three-tier spec (Dec 6: Free / Pro / Business Pro, "doesn't
necessarily need to be implemented immediately"), his request for a list of
Pro features (Dec 6) and "the list of things you need price for" (Dec 11).
**Nothing here is charged yet.** Prices are for Nuel to fill in; once they're
set, each item is built on the Paystack flow that's already in the code.

## The three plans
| | Free | Pro (people) | Business Pro |
|---|---|---|---|
| Profile, posts, communities, events, chats | ✅ | ✅ | ✅ |
| Quick Jobs (post and apply) | ✅ | ✅ | ✅ |
| Public post lifespan (Keep Active) | 90 days, then archive | Longer (e.g. 1 year) or renew any post | Longer, plus pinned posts |
| Verification badge | Request (free review) | Priority review | Business verification included |
| Photos per post | 5 | 10 | 10 |
| Video length | 60 s | 3 min | 3 min |
| Profile insights (who viewed, post reach) | – | ✅ | ✅ |
| Job applications highlighted | – | ✅ | – |
| Business page, listings, offers | Basic | – | Full, with analytics |
| Adverts | Pay per advert | Discount | Monthly credit |
| VOIDAJ Plus badge | – | ✅ | ✅ |

## Things that need a price (Nuel, Dec 11)
| Item | Unit | Price (₦) |
|---|---|---|
| Pro plan | per month / per year | ___ |
| Business Pro plan | per month / per year | ___ |
| Advert run | per 7 / 14 / 30 days | ___ |
| Promoted listing (job, service, event, business) | per 7 days | ___ |
| Keep Active renewal (one public post, another 90 days) | per post | ___ |
| VOIDAJ ID card (physical or premium digital) | one-off | ___ |
| Event ticketing fee (once ticketing is built) | % or flat per ticket | ___ |
| Priority verification | one-off | ___ |

## How each becomes real
1. Paystack live (see `PAYSTACK-SETUP.md`).
2. A `plans` table with each plan's benefits as numbers (the Limits page in
   the Founder Dashboard already lists the ones the site enforces), so a
   price or benefit change is a setting, not a code change.
3. Subscriptions use Paystack Plans (recurring); one-off items use the same
   checkout the event funds and Quick Jobs already use.
4. Revenue is recorded automatically in Founder Dashboard → Revenue & Finance.
