# Nuel's feedback, 24 December, 8:22 to 10:44 PM

Read through 10:58 PM. Branch `feat/listing-renewals`.

## Built
- One more business page can be priced and sold like the other extra room (1,000 suggested).
- Bump up a job or service for 30 days. Its owner pays once and it goes above the others, marked "Bumped up"; bumping again moves it back to the top and adds 30 days. Listings don't expire on VOIDAJ, so this is what "renew" does. Not on sale until a founder saves the two prices (200 suggested).
- Four extras sold one month at a time: digital card design, profile theme, decorative badge, event analytics (500, 500, 300, 500 suggested). Pro and Business Pro include them. When the month ends they stop showing; the choice is kept. Not on sale until a founder saves each price. They don't renew by themselves.
- Jobs for verified pros are open to paying members too. New ones say "Pros and members", and the poster sees who is ID checked and who isn't. Jobs posted before this stay ID checked only.

The long spec below isn't built yet.

## Clear
- 10:44 PM: Extra room in Admin → Prices has no box for one more business page ("No spot for business"). Our gap: `businesses` isn't marked as sold in `server/plans.js`.
- 8:22 PM, extra room: event 500, community 1,000, business profile 1,000, job 300, service 300 (naira).
- 8:24 PM: renew (bump up) a job or service listing for 30 days, 200 each.
- 8:24 PM, one-off extras: premium digital card design 500, premium profile theme 500, decorative profile badge 300, advanced event analytics 500.

## The long spec, 8:35 PM: "Operational Management & Platform Control Requirements"
The message is cut off at "Read more" partway through part 3, so the rest is unread.
1. One system for allowances: plan, bought extras, free allowances given by an admin, temporary benefits. Tracks use, what's left, start and end dates. Set in the dashboard, enforced on the server.
2. Subscriptions: upgrades and downgrades, monthly and yearly, automatic renewal where authorised, cancelling, reminders, grace periods, failed payments, no double payments, free subscriptions, discounts, payment history, credit when upgrading part-way. Ending a plan deletes nothing; sold tickets stay manageable.
3. Extras without a plan: events, communities, business profiles, jobs and services, personal profiles, event and community capacity, admins and co-hosts. (Cut off here.)

## To ask
- The prices in the 10:44 PM screenshot differ from the 8:22 PM message: event 300 against 500, community 500 against 1,000, service 250 against 300. Which are right?
- 8:39 PM, "Access to verified pro jobs", sent as a reply to the plan pictures: should it be a benefit of the paid plans? Today it depends on being a checked professional, not on paying.
- The one-off extras at 8:24 PM: paid once and kept, or by the month?
- A message at 9:05 PM was deleted.

## Seen on the live site (checked after the messages)
- The prices from the 10:44 PM screenshot are the ones saved. Plan limits are still off, so extra room isn't on sale yet.
- The Standard ticket commission is now saved as 7%, not 5%, and the box for events VOIDAJ helps run is empty. As it stands, every paid event without a special rate is charged 7%.

## Nuel's answers, 10:57 and 10:58 PM
- Verified pro jobs: "Yes they get by paying". Built, with the label changed so it doesn't claim everyone was checked.
- Extra room: it wasn't about the prices, only that an extra business couldn't be bought. That's built.
- Ticket commission is 7% as standard (David, later that night), replacing the 5% from earlier on Dec 24. The live site already has 7%.
- The card design, profile theme, decorative badge and event analytics are paid every month (David). Built.
