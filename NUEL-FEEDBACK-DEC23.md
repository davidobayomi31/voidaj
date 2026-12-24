# Nuel feedback: Dec 22 (4:10 PM) to Dec 23 (5:47 PM)

Read in WhatsApp on Dec 23, 2026. Picks up after NUEL-FEEDBACK-DEC22.md. This repo is public, so personal messages and account details are left out.

Status key: [x] built · [PR] built, waiting in an open pull request · [ ] not built · [?] needs an answer

## Reported and already handled
1. [x] **Dec 22, 4:10 PM: "signed in but can't make posts".** The status box said "Sign in to do that." Fixed in PR #28 (signed-out screens). Nuel confirmed at 3:41 AM that it works.
2. [x] **3:41 AM: can't upload a profile photo.** The upload fallback on this branch covers it (Dec 20 item 20). It isn't live until this branch is merged.
3. [PR] **1:54 AM: no "Forgot password?" on the sign-in page.** PR #32.
4. [PR] **1:55 AM: Camera Studio, "whatever is easy that we can start with".** PR #33: trim, cover and text.
5. [x] **3:47 AM: suggest people while typing @name.** PR #34, now also on this branch. @ finds people by username, first name or surname, people you know first; # lists popular hashtags. Works in posts, community posts, takes, replies and loom notes. Not in chats, statuses or event descriptions yet.
6. [x] **3:48 AM: New event, the Start time box runs past the edge on iPhone.** PR #34, now also on this branch.
7. [x] **9:51 AM: See map overlaps the city name.** Moved to the right on this branch (Dec 20 item 1). It isn't live until this branch is merged.

## From the rest of the day
8. [x] **6:15 AM: the phone "You" menu comes in from the right** instead of up from the bottom.
9. [?] **6:23 AM: the Chat page and its bottom bar** feel different from the other pages; "maybe we get a new design bar". David answered "We did", so check whether anything is left.
10. [ ] **6:24 AM and 3:10 PM: Messaging System Requirements, "and chat settings".** Full list below.
11. [ ] **11:29 to 11:31 AM: Offer a service opens as a pop-up; it should be a full page like Start a community.** Same for posting a job and creating an event.
12. [x] **11:32 AM: "post should always be properly centered".** Read as: nothing off-centre in the forms or feed. The Offer a service boxes and day buttons stay inside the form, and the feed ad lines up with the posts. Check with Nuel that this is what was meant.
13. [x] **12:54 PM: remove "voidaj.com/u/"** from the Pick your username step. It says "This is yours: @name".
14. [x] **2:55 PM: a different landing photo.** Visitors now see only Lagos and Enugu photos.
15. [x] **5:47 PM: redesign the ad in the feed.** Picture first with an "Advert" label, then the business, its line and one wide button. No ".com".

## Found on the way (David, Dec 23)
- [x] **Sign-up page with VOIDAJ set to light:** the Terms and Privacy links and the main button were near-black on black, and the Country box was white. The card now keeps its dark colours in both themes.
- [x] **Face checks ask for the emailed admin code** before anyone can see, approve or remove one, like the rest of the dashboard.
- [x] **Group chats are invite-only.** Only people in a group can find or read it; anyone in it can add people, and its owner can remove them. Community chats are for that community's members.
- [x] **Privacy and Terms describe the face video** instead of ID photos. Unreviewed videos are now cleared by the hourly job, so the 14-day promise holds.

## Content, not code
16. [ ] **3:43 to 4:36 AM: first social post.** He wants a strong photo now, videos in the new year. He sent promotional copy (tagline "Connect. Discover. Grow.", six speaking lines) and a sample poster. David pasted the full copy on Dec 23; it also has ten video scripts, listed below.
17. [ ] **3:40 AM: he likes the earlier ads, with small tweaks.** The reworked ads (new voices, music, timing) are in `ads/`.

### The ten video scripts (each a different speaker, place and style)
1. What is VOIDAJ? Confident introduction, 30 to 40 seconds.
2. Not just another social platform. Casual, 25 to 35 seconds.
3. For business owners. Professional, 25 to 35 seconds.
4. For opportunity seekers. Motivational, 25 to 35 seconds.
5. Communities. Friendly and energetic, 25 to 35 seconds.
6. Jobs and services. Informative, 25 to 35 seconds.
7. Events and experiences. Exciting, 20 to 30 seconds.
8. The bigger picture. Thought-provoking, 30 to 40 seconds.
9. First-time discovery. A natural recommendation, 20 to 30 seconds.
10. The official campaign video. Cinematic and premium, 40 to 50 seconds.

Production notes: natural delivery, not read from a script; VOIDAJ branding at the start or end; show real features where possible; finish on the name and "Connect. Discover. Grow." The full wording is in the WhatsApp message (Dec 23, 4:01 AM).

## Messaging System Requirements (item 10), as sent
David pasted the full message on Dec 23.
1. Core: one-to-one and group chats; text, image, video and voice notes; replies, forwarding and reactions; editing and deletion; timestamps and delivery status.
2. Contextual: start a chat from profiles, business listings, jobs and services, communities, events, shared posts and map listings, and keep a reference to where it started.
3. Privacy: message requests, block and report, read receipt choice, online visibility, last seen, group invitation controls, mute and archive.
4. Personalisation: wallpapers, light and dark chat, pinned conversations, saved messages, message search.
5. Technical: real-time delivery, secure access, sound database relationships, media storage, pagination, notifications, phone and desktop.
6. Approach: core messaging, contextual chats, privacy and media sharing first. Voice and video calls, disappearing messages and other advanced features can come later. It must scale and use the same single VOIDAJ account.

### What exists today (read from the code, Dec 23)
| Part | Already there | Missing |
|---|---|---|
| Core | One-to-one and group chats; text, photos, videos, voice notes; sending posts, services and so on into a chat; times; sent, delivered and read ticks (one-to-one) | Replies, reactions, editing, deleting, forwarding a message, ticks in groups |
| Contextual | Chats from profiles, businesses, jobs, services, communities, events, posts and the map, with a card showing where it started | Nothing found |
| Privacy | Message requests, blocking, who can message you | Read receipt choice, online and last-seen choices, group invitations, mute, archive |
| Personalisation | The app's light and dark modes; searching chats by name | Wallpapers, pinned chats, saved messages, searching inside messages |
| Technical | Only the people in a one-to-one chat can read it; media in storage | Instant delivery (an open one-to-one chat checks every 5 seconds, a group doesn't refresh by itself), loading older than the latest 200 |

Disappearing messages, which the plan puts in a later phase, are already built.

## Merging with the referral unlocks (PR #30)
Both branches had built disappearing messages and photo filters. Now there is one of each:
- **Disappearing messages:** the per-chat timer (Off, 24 hours, 7 days, 90 days) stays, and setting it follows the admin's "Disappearing messages" lock, which is off by default. Anyone in the chat can switch it off. The per-message switch is gone.
- **Photo editor:** the Crop, Filters and Adjust tabs stay, using PR #30's eight filters and their lock. Adjust now changes the saved photo on older iPhones too.
