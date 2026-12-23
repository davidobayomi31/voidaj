# Nuel feedback: Dec 21 (afternoon) to Dec 22

Read in WhatsApp on Dec 22, 2026. Picks up after the 3:39 AM VOIDAJ Live spec in NUEL-FEEDBACK-DEC20-21.md.

## Monday Dec 21
- 1:39 PM: a message Nuel deleted. Nothing to do.

## Tuesday Dec 22
1. [?] **7:59 AM: lock features behind referrals.** He sent a screenshot of the citizen levels (Neighbour of VOIDAJ, 93 pts to Local Voice) and "Invite friends, rise faster", with the caption: to make it fun, lock some features and unlock them when people refer others. Needs a decision: which features to lock, and how many referrals (or which level) unlocks each one.
2. [x] **12:04 PM: keep Your Year.** He replied to his own earlier "I wish this was our main map and just ditch the your year" (Dec 21 item 9): it only looked weak because it isn't active yet, so leave it as it is now and maybe add to it later. Item 9 is closed; no Home redesign.
3. [x] **1:07 PM: "Remove search icon" + "Bug"**, on a phone screenshot of the signed-out landing page with the Events / Open jobs / Communities tiles circled.
4. [?] **2:24 PM: first social media post.** "We want to post our first social media posts... it could be just a picture or something." He is asking David for ideas. This is a content question, not a code change.

## What was built (Dec 22)
- 3 (bug): the members' four-number grid (`.hero-x-side .hero-x-stats`, 4 columns) also matched the visitors' three tiles. That left an empty fourth column and squeezed "Meetups and classes" into "Work and services". The visitor tiles now get three equal columns, and their sub-lines wrap instead of running into each other (`src/plan-nov12.css`). Checked at 375px: three 94px columns with no overflow.
- 3 (search icon): signed-out visitors no longer see the search icon in the top bar (`src/App.jsx`). Members still have it on every page except Explore.

## Still open / decisions
- 1: which features to lock behind referrals, and the thresholds.
- 3: the search icon is hidden for every visitor on every page. If Nuel meant a different search icon, ask him which one.
- 4: ideas for the first social post (the ads/ folder already has phone ad visuals that could be reused).
- Carried over from Dec 20-21: 10, 11 (prices, plans, promote a post), 16 (forgot password screen), 18 (show on map), 26 (VOIDAJ Live provider and fee), the liveness legal copy, and item 8 ("I still can upload videos").

## Suggestion for item 1: what to unlock with referrals (draft for David and Nuel)
Rules:
- Only lock extras, never the basics. Posting, chat, jobs, events, joining communities, reporting and safety settings stay open to everyone. Locking those would empty a young network.
- Every unlock is "invite N friends **or** reach level X", so people with no friends on VOIDAJ yet aren't stuck.
- A friend counts only once they have confirmed their email and reached Resident (25 pts). This stops fake sign-ups farming unlocks. Today `referrals` counts every sign-up with `referred_by`.
- Show the locked items with a lock and "Invite 1 more friend to unlock" on the Badges page and wherever the feature appears.

| Friends | or level | Unlocks | Why this one |
|---|---|---|---|
| 1 | Resident | More photo filters (keep 3 open; the other 4 of the 7 unlock) and a custom profile title | Cheap, visible and fun; the first win comes fast |
| 3 | Neighbour | Disappearing messages, and status/story extras (longer video, music) | Nice to have; nobody needs them on day one |
| 5 | Local Voice | Start a community | Also cuts spam communities from brand-new accounts |
| 5 | Local Voice | One free 24-hour post or business promotion each month | Gives people a taste of the paid promotion |
| 10 (Ambassador) | Community Pillar | Host VOIDAJ Live rooms first (when Live ships), and a gold profile ring | Ties the top badge to the biggest new feature |

Avoid locking anything people pay for through Paystack. Use referrals as a free *sample* of paid features, not a way around paying for them.
