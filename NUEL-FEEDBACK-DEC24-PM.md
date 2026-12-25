# Nuel's feedback, 24 December (day and evening)

Read through 8:06 PM. Branch `fix/signin-layout-snow`.

## Built
- Sign-in: being away never closes an account, and the ways a new account got stuck are fixed.
- Layout: pop-ups can no longer be drawn under the feed's tabs. The check on every release looks for things drawn on top of each other.
- Follower, following and connection counts leave out deleted accounts.
- Delete a private group for everyone (its owner).
- ID check comes first, then verification.
- Followers-only posts show why they can't be loomed.
- Community icons have names, and fold.
- "Works at" on the profile.
- Notifications: the card opens the exact thing, the face opens the person.
- A beating point where you are, when you open the map.
- Featured business: a different one each day, promoted ones first, words under the picture.
- Snow background, 1 December to 21 January, every year.
- Badge making is part of the paid plans, one each. Badges made before stay.
- Subscriptions: Basic, Pro and Business Pro from one list of allowances (`server/plans.js`), all editable in Admin → Prices & Plans, new plans can be added there. Usage, remaining room, extra room, insights, business performance and business teams.

## Decided
- No profile screenshot feature: phones already take screenshots.
- "See map" going away on scroll is right on phones.

## Needs a founder
- Two prices that couldn't be typed in before this release: extra room (a community, event, job or service) and the 7% ticket rate. The other prices are saved on the live site.
- Then switch limits on in Admin → Prices & Plans.
- Automatic renewal: plans are paid for once and don't renew by themselves.

## Not built yet
- Privacy & Safety section: who sees each profile detail, message approval, Restrict, read receipts, search and suggestion visibility, deactivating an account, separate marketing notifications.
- Allowances for live streaming and media storage.
- Job disputes tab looks squashed in the dashboard; My jobs tab colour.

## Later the same evening (6:22 to 8:06 PM), built
Everything from Dec 21 on was read again; only these are new.
- 6:42 PM: ignore the "Verified ID" / "Verified ID Pro" request. Dropped.
- 6:27 PM: first social post is a photo, GIF or short video to attach the link to. Don't show our special features on it.
- 7:21 and 7:24 PM, ticket commission: 5% standard, 7% when VOIDAJ also provides extra ticketing and event management, negotiated rates for approved large organisers and special events, 0% for free events. The commission comes out of the organiser's money (8:05 PM: "Organizer"). Special rates, for an organiser or one event, are set by founders in Admin → Prices & Plans.
- 7:40 PM, the real plan numbers:

| | Basic | Pro | Business Pro |
|---|---|---|---|
| Price a month | Free | 1,500 naira | 5,000 naira |
| Communities | 1 | 5 | 10 |
| Active events | 2 | 10 | 25 |
| Active jobs | 2 | 10 | 30 |
| Active services | 2 | 10 | 30 |
| Business profiles | 1 | 3 | 5 |
| Public post stays up | 90 days | 365 days | 365 days |
| Photos on a post | 5 | 10 | 10 |
| Included promotions a month | 0 | 0 | 1, up to 7 days |
| Analytics | No | Personal | Business |
| Team | No | No | Yes |

- Pro and Business Pro membership badges: worded pills, so they don't look like verification.
- Digital card and profile colours (Pro, Business Pro); business page colour and a pinned listing (Business Pro). They stop showing when the plan ends and come back with it.
- Longest free promotion is set from the dashboard, 7 days to start with.
- 8:05 PM: Nuel had already typed in the monthly and yearly plan prices, adverts, promotions and the 5%.
