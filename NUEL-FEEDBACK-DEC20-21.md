# Nuel feedback — Dec 19 evening to Dec 21 (40 messages)

Status key: [ ] open · [x] built · [?] question for Nuel/David

## Saturday Dec 19 (from 6:26 PM, after NUEL-FEEDBACK-DEC19.md)
1. [x] **See map button** — give it its own standout colour and move it to the side; people should be able to update their location from that spot.
2. [x] **Ad request: "Couldn't save that file. Try again in a moment."** when uploading the ad image (Gods eye ad).
3. [x] **Mobile "You" menu** — take out the Alerts tile. Move Admin, Moderation, Tour and "Where do I find" up into the tile grid at the top. Leave Settings and Sign out in the list below.
4. [x] **Desktop sidebar** — "Something is wrong here, we need to do this properly. Take those out": remove My Communities, My Jobs, My Businesses, My Services and My Collections from the sidebar.
5. [x] Verification "what should be verified" dropdown — he liked it ("big hug"). Nothing to do.
6. [x] **Deleted accounts** — their businesses/posts still show (Explore businesses grid). Hide everything owned by a deleted account.
7. [x] The ads slide: approved. It works on bigger screens too.
8. [x] **Ads: allow a short video** (no audio, just display) as well as photos, for more revenue. ("And I still can upload videos" — [?] probably means he *can't* yet.)
9. [ ] **Year globe → main map**: "I wish this was our main map. Ditch Your Year on VOIDAJ but keep the features that show active, saved and promoted things."
10. [?] When do we need prices and subscription plan packages?
11. [?] If someone already has a business, how does advertising work? Maybe a "promote this post" option, because usually they want one of their posts pushed around (example: Pastriesbydee sponsored cake post).
12. [x] (optional, "we don't have to do it") Make the You-menu tiles a WhatsApp-style icon grid (Photos/Camera/Location layout).

## Sunday Dec 20
13. [x] **Disappearing messages** in chat (our own design is fine).
14. [x] The site was down briefly, then came back up. Nothing to do.
15. [x] **Sign in with username** as well as email.
16. [?] **Forgot password** link missing on the sign-in page.
17. [x] Home screen with the Adverts strip: approved.
18. [?] **"Show on map" feature** (he said he is implementing it; check that it exists or build it).
19. [x] **Verified badge not showing** on a verified user's card in the Explore people list (Toluwanimi Akinyede).
20. [x] **Edit profile**: the profile photo upload fails with "Couldn't save that file", and the profile-photo circle wrongly says "Add a cover photo".
21. [x] **ID check**: suspend the ID-document upload. Replace it with a liveness check (look up/down/left/right on camera) that an admin then reviews.

## Monday Dec 21 (1:41 AM to 3:39 AM)
22. [x] **Camera & Media Studio** spec (long; "Read more" cut off). He says he doesn't need most of it; it's just ideas. Build a basic version: camera capture, simple photo edits, and preview before posting. Full text pasted Dec 21: it asks for phases plus a cost and timeline estimate before development. Estimate written in "Camera Studio and VOIDAJ Live: scope, timeline and costs" (https://claude.ai/artifact/9fdfKhdSgcjUrTc2Ajb2K8). Phase 1 left: pause, camera grid, video trim, cover, text, before/after, drafts, admin limits (15-18 days).
23. [x] **Explore people**: group people by interest categories, then "Others".
24. [x] **Explore**: two search bars on the page ("Double"). Keep one.
25. [x] **Forwarding**: let people forward jobs, services, events, profiles and communities into chats, groups and communities.
26. [ ] **VOIDAJ Live**: community audio and video rooms spec (long; "Read more" cut off). Big feature: needs a realtime/WebRTC provider. Full text pasted Dec 21; scoped in the same estimate doc (https://claude.ai/artifact/9fdfKhdSgcjUrTc2Ajb2K8): Phase 1 20-22 days, LiveKit Cloud recommended (~$50/month at launch). [?] Waiting on Nuel's decisions listed in the doc, and the fee (agreement 2.4).

## What was built (Dec 21)
- 1: See map is gold and sits on the right. When the map is open, an "Update my location" button links to Settings → Preferences.
- 2, 20: if the bucket (R2 or Supabase) refuses an upload, the server now falls back to the database instead of failing, and the browser retries through the server. The profile-photo circle now says "Add a photo".
- 3, 12: phone sheet tiles are Communities, Jobs, Businesses, Services, Moderation, Admin, Find… and Tour. Alerts is gone. The list below has only Settings and Sign out.
- 4: the computer profile menu no longer lists My Communities, Jobs, Businesses, Services or Notifications.
- 6: deleting an account now removes its businesses (and their listings, follows, reviews and promotions), ads and statuses, and hides its posts. The hourly cron cleans up accounts deleted before this fix, and Explore Businesses skips deleted owners.
- 8: an advert can include a silent video of up to 15 seconds that loops over the cover (`ads.video` column).
- 13: disappearing messages in direct chats: a clock button sets Off, 24 hours, 7 days or 90 days for both people (`dm_vanish` table, `dm_messages.expires_at`). The cron deletes expired messages.
- 15: sign in with an email or a username (`@handle` or `handle`).
- 19: person cards show the blue check and ID shield.
- 21: ID photos are paused. Verification is now a recorded liveness video (look straight, up, down, left, right). Admin watches it beside the profile photo, and it's deleted on decision.
- 22: the photo editor has Crop / Filters (7) / Adjust (light, contrast, colour) tabs. The camera already did capture, flip, zoom and video.
- 23: Explore → People is grouped by each person's first interest, then Others.
- 24: the top-bar search icon is hidden on Explore.
- 25: a "Send in chat" button on jobs, services, events, communities and profiles (in the ••• menu) sends the link to any DM or joined group or community chat. It shows there as a link card.

## Still open / decisions
- Re-checked Dec 21, 8:26 AM: no new messages after 3:39 AM.
- 9: make the globe the main map and drop Your Year. This is a big Home redesign, so it needs David's go-ahead.
- 16: the forgot-password link is in the sign-in form (Auth.jsx) and shows locally. Ask Nuel which screen he was on.
- 18: Nuel said *he* is implementing "show on map". Confirm what he means (pins for businesses or jobs?).
- 26: VOIDAJ Live audio and video rooms need a realtime media provider (LiveKit, Daily, Agora), which is a cost and account decision.
- 10, 11: prices and subscription plans; a "promote this post" option for businesses.
- 8: "And I still can upload videos": check whether he meant *can't*.
- Privacy and Terms still describe ID photos plus a selfie. The legal copy needs updating for the liveness check.
