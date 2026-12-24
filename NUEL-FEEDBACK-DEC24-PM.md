# Nuel's feedback, 24 December (day and evening)

Read twice, through 6:04 PM. Branch `fix/signin-layout-snow`.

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
- Subscriptions: Basic, Pro and Business from one list of allowances (`server/plans.js`), all editable in Admin → Prices & Plans, new plans can be added there. Usage, remaining room, extra room, insights, business performance and business teams.

## Decided
- No profile screenshot feature: phones already take screenshots.
- "See map" going away on scroll is right on phones.

## Needs a founder
- Prices, and the real allowances. The starting numbers are suggestions, because no numbers were given.
- Then switch limits on in Admin → Prices & Plans.
- Automatic renewal: plans are paid for once and don't renew by themselves.

## Not built yet
- Privacy & Safety section: who sees each profile detail, message approval, Restrict, read receipts, search and suggestion visibility, deactivating an account, separate marketing notifications.
- Allowances for live streaming and media storage.
- "Verified ID" and "Verified ID Pro" as two choices on a job.
- Job disputes tab looks squashed in the dashboard; My jobs tab colour.
