# Nuel's feedback, Nov 27 (12:46 AM – 2:52 PM)

Read from the WhatsApp chat with Nuel, every message today. Earlier commits on Nov 27 covered part of it; this file lists everything and where each one stands.

Not readable from the chat: his long "verification on VOIDAJ" message (1:58 PM, cut off after "2. Personal Identity Verification"), and the admin-page notes he sent on iMessage/Instagram (1:11 PM). Those need pasting.

## Already done in earlier commits today

| Time | Nuel said | Where it landed |
|---|---|---|
| 12:46 AM | Use the street map as the Home card background | Street map behind the Home hero, See map button |
| 1:05 AM | "Explore businesses" can go on the side panel | Businesses in the side panel |
| 1:58 AM / 7:59 AM | Profile in the bottom bar and the avatar menu: one has to go | One profile button |
| 2:17 AM | Type in a category suggestion | Typed business category under Other |
| 2:19 AM | Business form issue | Roomier description |
| 1:54 AM / 8:06 AM | People cards: only Profile and Badges | Simpler people cards |
| 8:03 AM | Creating an event made no progress; easier date and time | Easier event time, say what's missing |
| 8:36 AM | "Sponsored" should say Advert; show it on phones | Adverts on phones |
| 9:14 AM | The Origin badge for the first 1,000 | The Origin badge |
| 10:11 AM | Usernames unique | Already unique (case-insensitive) |
| 10:58 AM | Lines between chats; status on Chats | Chats gets lines and status |
| 11:00 AM | Let people upload their own badge picture | Badge picture upload |
| 11:06 AM / 12:37 PM | Searching for people doesn't work | People search finds real members |
| 12:38 PM | Events on the map | Events on the Home map |
| 12:49 PM | Send someone's profile to someone | Send a profile in chat |
| 12:53 PM | Quick Jobs: hard to know there's something below | Quick Jobs jumps to results |

## Built in this round

| # | Time | Nuel said | What changed |
|---|---|---|---|
| 1 | 2:31 PM | "I'm still not able to upload photos" | No Supabase keys on Vercel, so every upload was refused. Photos now save in the database (`images` table) and are served from `/api/images/:id`; Supabase is used automatically if its keys are added later. Covers profile photo, cover, badges, communities, events, businesses and statuses. |
| 2 | 2:52 PM | "Places is not working properly" | Tapping Lagos / Ibadan / Abuja went to Home, which ignored the choice. Home now shows that city (map, greeting, events), with a "Back to Lagos" button. |
| 3 | 1:31 PM | Desktop top bar: only notifications and search | Removed Create from the top bar (still in the side panel's Add Hub and on Home). The avatar was already gone. |
| 4 | 1:11 AM / 1:33 AM | Others shouldn't see someone's activity; turn it off and on | Activity is private by default. Your own Activity tab has an "Only me / Everyone" switch. |
| 5 | 1:24 PM | Like comments too | Heart button on every take, with a count. Liked takes rank higher. |
| 6 | 1:39 AM | Blocking made no difference | Blocking now also: stops follows and connections, hides people from search and statuses, hides their takes, marks the chat "Blocked" with an Unblock button, and the blocked person sees they can't reply. |
| 7 | 1:44 PM | Arrows to slide through statuses | Left / right arrows on the status row (Chats and Home), shown only when there's more that way. |
| 8 | 1:22 AM | Tap an event's place to go to the map | The venue on an event page opens Google Maps. |
| 9 | 1:40 PM | Admin: delete accounts | Remove button on Admin → Members (not for admins or yourself). Removes the account and takes down its posts and takes. Sample accounts are already hidden by default and newest sign-ups are first. |

## Still open

| Time | Nuel said | Why it's open |
|---|---|---|
| 1:58 PM | VOIDAJ Verify (full spec below) | A plan to agree with Nuel before building. |
| 1:11 PM | "Do more on my admin page", notes sent on iMessage | Not in WhatsApp. Needs pasting. |
| 1:20 AM | "There is an issue here" (Join event / Interested buttons) | The screenshot doesn't show what's wrong. Ask him. |
| 1:42 AM | The "Re: profile" card in a chat could be smaller | Already done: chats started from a profile no longer show the card. |
| 1:07 AM / 1:18 AM | A smaller location bar; a spot for collections like badges | Not clear which screen. Ask him. |
| 8:14 AM | Only a pop-up when sending a message | Likely covered by the live message alerts commit (bf90630). Ask him to check again. |
| 7:43 AM | Layout idea video; "maps and explore linked together" | Idea, not a request yet. |

## Questions for Nuel (answer, no code)

- 1:15 AM / 2:02 AM / 8:18 AM: bank and ID details. Whoever owns the business fills them in directly on Paystack (dashboard.paystack.com), not over WhatsApp.
- 1:41 PM: security level against bad people and hackers.
- 2:27 AM: business accounts linked on a profile (not yet).
- 7:43 AM / 7:46 AM: video layout idea, "maps and explore linked together", some things overlapping.

## VOIDAJ Verify (Nuel, 1:58 PM, pasted by David)

Nuel's summary of how verification should work. Nothing is built from it yet.

1. **Basic account:** email by code or link (required at sign-up, already the case); phone by code, required only to unlock some activities.
2. **Personal identity:** government ID, a live selfie with face match, through a third-party provider. Gives an "Identity Verified" badge. Optional for most people, required for higher-risk activities.
3. **Business:** registration details, the owner or representative verified, documents if needed. Gives a separate "Business Verified" badge.
4. **Professional:** identity, plus certificates or licences, confirmed independently where possible. Can come later.
5. **Across features:** profiles, Business & Skills, Jobs & Services, events, communities, VOIDAJ Digital Cards, promotions and adverts. Verify once and reuse it everywhere.
6. **Admin:** see requests and their status; approve, reject or ask for more; suspend or revoke; handle appeals; choose which activities need which level; see history and suspicious activity; change requirements without a rebuild.
7. **Providers:** Smile ID, Prembly, Dojah or similar. Must work across countries and their ID types. Compare the cost per check first.
8. **Privacy:** the provider holds documents and biometrics; VOIDAJ keeps only the result and a reference. ID numbers are never shown publicly.
9. **Badges:** verification badges stay separate from achievement, early-member, subscription, reputation and other badges. Paying never makes someone verified. Tapping a badge explains what was checked.

**Where VOIDAJ is today:** email codes before sign-up are done. ID checks are a manual review (ID photo and selfie, approved or rejected under Admin → IDs), with revoke. There's no phone check, no business or professional verification, and no third-party provider yet.

# Nov 27 evening – Nov 28 morning (8:35 PM – 5:44 AM)

## Built

| Time | Nuel said | What changed |
|---|---|---|
| 12:46 AM | Change the name font on the Home card | The name in "Good morning, Nuel" is in the same type as the line, not italic serif. |
| 12:46 AM | Remove Create | Gone from the Home card (it's still in the side panel's Add Hub and the bottom bar). |
| 12:46 AM | Connections and followers only | The profile panel on the Home card shows Connections and Followers. |
| 12:46 AM | Suggest what the fourth box is for | Businesses in that city, next to Events, Open jobs and Communities. |
| 12:46 AM | When you slide up, the map should reduce to an icon beside search | Once you scroll past the map, a map icon appears next to the search bar; tapping it scrolls back up with the map in full view. |
| 5:44 AM | Tap any username to get to their profile | Names and photos on the post page, on takes and on business reviews now open the profile (the feed already did). |
| 11:38 PM / 11:45 PM | Reserved usernames and a username section on the dashboard | Built-in blocked names (admin, support, verified, voidaj, everyone…), look-alikes refused (v0idaj, adm1n), and Admin → Usernames: check availability, reserve (restricted / official / place / premium), release, give a name to an account, and see the history of every change. |

## Still open

| Time | Nuel said | Why it's open |
|---|---|---|
| 11:38 PM / 11:45 PM | Username Reservation and Protection System (four categories) | Both messages are cut off after "1. Restricted Usernames". The other three categories may need changes to the ones above. |
| 12:01 AM | VOIDAJ Master Developer Checklist | Cut off. Needs pasting. |
| 5:42 AM | Event page: the empty blue cover and "Interested" circled, "Can move it to anywhere tho there" | Not clear what should move where. Ask him. |

## Answered in chat, no code

- 8:35 PM: the tester invite message can go out (David: yes).
- 8:53 PM: Paystack can wait until the updates are done (David: by morning).

# Nov 28 afternoon (2:05 PM – 4:03 PM)

## Built

| Time | Nuel said | What changed |
|---|---|---|
| 4:03 PM | The Adverts strip on Home: "make this stand out a bit, either by colour or a different design" | The phone Adverts panel is now a warm amber card with an "Adverts" pill, a "Local businesses near you" line, amber Advert tags and a solid "Advertise your business" button. It has a dark-mode version too. |

## Still open

| Time | Nuel said | Why it's open |
|---|---|---|
| 2:05 PM | "Might have to change it from community to circle" | The name appears in about 300 places in the app (menus, buttons, pages, notifications). Waiting for a firm yes before renaming. Web addresses (/communities) would stay the same. |

# Nov 29 (2:16 PM – 6:19 PM)

## Built

| Time | Nuel said | What changed |
|---|---|---|
| 3:10 PM | "Can we also introduce first time navigation tutorial" | A short tour the first time someone lands on Home after setting up: it spotlights Home, Explore, Add Hub, Chat, You, then search and notifications, one at a time (Next / Back / Skip). It shows once per device; "Take the tour" in the profile menu replays it. |
| 3:13 PM | "A spot that show all active friends at the moment" | An "Active now" card under the statuses on Home: people you're connected to or follow who were online in the last few minutes. Tap one to message them. Refreshes every minute, never shows someone across a block. |
| 4:06 PM | "Allow the option to input a category ... just in case it's not part of initial suggestions" | Events and communities: pick "Other (type your own)" and a box opens to type it. It shows on the card in their own words and is filed under Other in the filters. (Businesses already had this.) |
| 4:28 PM | Explore: "keep it but a more distinctive view ... news sections and like hot this week" | Explore now opens with a ranked **Hot this week** list (most sparks, takes and looms in the last 7 days; "Hot right now" when the week is quiet), a **News in {city}** section of the newest posts as headlines, and coloured icons on every section heading. Trending, Suggested, Places and Popular stay. |
| 4:41 PM | Profile: "Abuja 🇨🇦", "I think there is a bug here" | His phone guessed Canada at sign-up, so the flag was Canada's. The flag now follows the city when we know where it is (Abuja → 🇳🇬), otherwise the country picked. |
| 4:41 PM | Notifications: "Can I get a more defined design" | Sections are a row of chips you can swipe (with counts, always visible). Notifications are grouped into Today / This week / Earlier, each card has a coloured edge for where it came from, a clearer label, the time, and an arrow. |
| 6:19 PM | Google Search Console: "Duplicate without user-selected canonical" | Every page now tells Google its one address (`<link rel="canonical">` on voidaj.com, no trailing slash, no `?tab=`). After deploying, use "Validate fix" in Search Console. |

## Still open

| Time | Nuel said | Why it's open |
|---|---|---|
| 4:08 PM | "Business accounts and service accounts go under review before approval but we would have to talk about this cuz it only affect certain types of like health" | His words: to discuss first. Which categories need review (health, and what else?), and whether they're hidden until approved or shown with a "Pending review" label. |
| Nov 28, 2:05 PM | Community → Circle | Still waiting for a firm yes (about 300 places in the app). |

# Dec 1 (5:07 PM – 5:51 PM)

## Built

| Time | Nuel said | What changed |
|---|---|---|
| 5:44 PM / 5:49 PM | "When would I have a new admin dashboard display?" "And mobile view also right?" | Admin opens on a new **Overview**: member count (with this week and online now), joined today, active this week, ID verified; a **Needs you** list (ID checks, adverts and job disputes waiting, each one tap away, or "All clear"); a 14-day sign-ups chart; totals for posts, events, communities, businesses and open jobs; newest and most involved members. On computers the sections are a menu down the left (People / Business / Safety / Insights) with red counts on anything waiting. On phones the menu is a row of chips that stays at the top, and Members shows as cards with a remove button instead of a wide table. |
| 5:51 PM | Home search bar and map: "The two cannot show at the same time.... One should appear when the other disappears" | On phones the search bar stays hidden while the map is on screen. Once the map scrolls away, the search bar slides in at the top with a map button beside it. Tapping the map button scrolls back up and hides the bar again. |
| 5:07 PM | "We should force login after being away from the platform" | Anyone who hasn't used VOIDAJ for 7 days has to sign in again. The number of days can be changed with the `AWAY_SIGNOUT_DAYS` setting on Vercel (0 turns it off). |
| 5:07 PM | "We don't want someone or people stealing our product" | When signed out, known scraping tools and AI crawlers are refused the app's data, and one address reading very fast while signed out is slowed down. Members and normal browsers aren't affected. |

## Questions for Nuel

- Is 7 days right for the forced sign-in, or does he want it shorter (e.g. 1 day) or longer?

# Dec 2 (4:33 AM – 12:39 PM)

## Built

| Time | Nuel said | What changed |
|---|---|---|
| 4:33 AM | Screenshot of the footer with "PARTICIPATE" circled: "Grow" | The slogan is now **Connect. Discover. Grow.** everywhere it appears: the footer, the sign-in page, Home for signed-out visitors and the badge share message. (Read as "replace Participate with Grow"; to check with him.) |

## Already built, not live yet

These are on the `feat/events-on-map` branch (PR #20), and voidaj.com is built from `main`. They go live when the PR is merged.

| Time | Nuel said | Where it is |
|---|---|---|
| 8:29 AM | "I also found out there is no reply feature on stories" | Built Nov 27: under someone else's status you can react with an emoji or type a reply, and it arrives in their chat with the status attached. |
| 10:33 AM / 12:39 PM | "Are you seeing the numbers" ... "Like people that have joined" | The new admin Overview (Dec 1) shows total members, joined today and this week, active this week, online now and a 14-day sign-ups chart. |

## Noted, nothing to build

| Time | Nuel said | Note |
|---|---|---|
| 4:44 AM | The made-up communities on the landing page: "At what point can this data change to only real ones 😂" | Agreed (12:36 PM, 12:39 PM): leave them for now and delete the made-up ones once real communities come in. |
| 10:34 AM | "Let me know when you have an update so I can get people to refer other people" | Tell him once PR #20 is live. |
| 10:35 AM | "My business registration will soon be active and I will send you the details" | Waiting on him. |
| 12:38 PM | "I wasn't able to check things properly on my phone" | Answers "dashboard mobile view or mobile view in general": he meant phones in general. |
| 12:55 PM | "So... did u get a hang of how you will deal with the map features" | A question for David to answer. Built so far: the search bar and map take turns on phones (Dec 1), events on the Home map, the map shrinking to an icon beside search, Places opening that city's map. Not built: his Nov 28 idea of linking the map and Explore together. |

## Questions for Nuel

- Footer: did he mean "Connect. Discover. Grow." (Participate → Grow)?

# Dec 2 (3:40 PM) – Dec 3 (6:25 AM)

## Built (Dec 3)

| Time | Nuel said | What changed |
|---|---|---|
| 4:05 PM | Header search icon circled on Home: "Take that one out" | Home no longer shows the search icon in the top bar; its own search bar is right below. Other pages keep the icon. |
| 6:31 PM | "Separate connections from the three ... follow and connect separately ... move (...) to a corner" | Profile: Posts · Followers · Following in one box, Connections in its own box beside it; **Follow** and **Connect** are two buttons; the ••• menu (Message, Send profile, Save, Block) sits in the top-right corner of the card. |
| 10:15 PM | "Image or video content should be square" | Feed photos and videos show in a square frame (cropped to fit); tapping a photo still opens all of it. Messages and small previews keep their own shape. |
| Dec 3 4:21 AM | Event form: category, venue address for Google/Apple Maps, "no statement on what the box is for" | Every box on the event form has a label ("Event name", "What type of event?", "How many people can come?", "Venue address", "About the event"...). The venue asks for the full address and shows "Check it: Google Maps · Apple Maps" links; the event page now offers Apple Maps next to the Google Maps link. |

## Still open (to build)

| Time | Nuel said | What it needs |
|---|---|---|
| 3:52 PM – 5:06 PM | "I checked and there was no spot for account suspension" ... admin people list "only says delete" | Admin can **suspend** a member (reversible; they can't sign in or post) as well as delete. David asked "suspend instead of delete or add delete to that"; Nuel: "Add". Keep both. |
| 4:33 PM | Typing "@femi" in the composer: "a thing should show so I can confirm it's the right account I'm mentioning" | @mention suggestions while typing: a small list of matching people (photo, name, @handle) to pick from. |
| 4:33 PM / 5:06 PM | "Also allow # tags" ... "The way hashtags used in insta" | #tags already turn into links in posts. Check they work end to end (tap a tag → posts with it) and maybe suggest tags while typing like Instagram. |
| 5:51 PM | Photo of the first-time tour on desktop: "Wanted to show you this" | Probably fine; check the tour card on desktop sits well (it overlaps the sidebar logo in his photo). |
| 6:54 PM | Photo of "Start a community": "There should be a spot that says open circle or locked... some where people would have to be accepted, like request to join" | Community form gets **Open / Locked**. Locked = request to join, admins approve. |
| 7:08 PM / 7:10 PM | Long spec: "1. Create a Post — Fast creation" (fields: what's on your mind required; photos/videos, category, location optional; who can see it Public/Followers/Private default Public; allow Takes default on; tag people or communities) then "2. Create a Community — Structured creation"... "Please use this to edit questions asked before creating certain things" | Rework the create forms to match his spec. **Message is cut off at "Read more"; need the full text.** |
| Dec 3 4:27 – 4:36 AM | "I did like some things in the previous dashboard" ... "The Founder Dashboard should contain: Overview, Users & Growth, Engagement & Content, Communities & Events, Business & Skills, Jobs & Services, Advertisements & Promotions, Revenue & Finance, Geographic Analytics, Safety & Moderation, Platform Performance, Reports & Exports, Dashboard Settings" | Admin dashboard sections to match this list. **Also cut off at "Read more"; need the full text.** |
| Dec 3 6:25 AM | Screen recording "Bug found": chat with arnold eze on a phone | Can't play the video from here. The still shows the chat page with the site footer ("Connect. Discover. Grow.") under the message box; likely the footer or page scrolling showing inside chat on phones. **Confirm with Nuel/David.** |

## Noted, nothing to build

| Time | Nuel said | Note |
|---|---|---|
| 3:40 – 3:51 PM | "Okay cool" ... "I seen them" ... "Wow cool" | Reply to David's "all updates should be live now". |
| 5:57 – 6:51 PM | "Bro I want to do something cool..." then "something about having multiple accounts but I'll keep that aside" | Parked by Nuel. |
| Dec 3 2:34 AM | "Good luck in your exams" | — |

## Questions for Nuel / David

- Paste the full 7:08 PM (Create a Post / Create a Community) and 4:36 AM (Founder Dashboard) messages; WhatsApp won't expand "Read more" from the background.
- What does the 6:25 AM "Bug found" video show?
- Square or rectangle for post media? (4:5 portrait like Instagram is a common middle ground.)

# Dec 3 (8:16 AM – 3:47 PM)

## Built (Dec 3, afternoon)

| Time | Nuel / David said | What changed |
|---|---|---|
| 11:56 AM | "Company name has been registered: VOIDAJ digital limited" + new footer mockup | Footer: **Connect. Discover. Grow.**, **About · Terms · Privacy · Community Guidelines · Help**, "VOIDAJ is operated by VOIDAJ DIGITAL LIMITED, a company registered in Nigeria." and "© 2026 VOIDAJ DIGITAL LIMITED. All rights reserved." New public **About** page with a Help section; Community Guidelines opens the Charter in the Terms. Terms' legal operator is VOIDAJ Digital Limited (`src/company.js`). The footer no longer shows under Chats. |
| 12:40 PM / 3:44 PM | "If you tap on a post it doesn't open to see more" ... "I tried with a real account did not work" | Tapping anywhere on a post card (not a button, link or photo) opens the full post, not just Take. Tapping a photo still opens the photo. |
| 3:46 PM | "Even the advert also" | Adverts open when tapped: a real advert opens its link or its page; the built-in examples (Kola Foods, Adire by Funke…) open "Advertise your business". |
| 12:42 PM | Home tab circled: "Should tap to return to top" | Tapping Home (or the logo) while on Home scrolls to the top and loads the newest posts, like Instagram/TikTok. Other tabs scroll to the top. |
| 1:57 PM | "Include dislike in the replies" | 👎 next to Like on takes and replies; disliked takes sink. |
| 2:05 PM | "take down that akinyede estates" | No longer seeded; removed from the database when the server starts. Admins get **Take down** on any business page. |
| 6:25 AM video + David | Light mode: "users can't see what they are writing" in a DM | The site never told the browser it was in light mode, so on a phone set to dark mode typed text was white on the white box. Fixed for the whole site. Scanned 140 text boxes on 21 pages in light and dark mode (phone in dark mode): none hard to read. The status reply box had its own version (white box, white text): fixed. |
| David | "be able to send a reply to stories" | Replies existed, but tapping into the box let the status carry on and skip ahead, losing what you typed. The status now stays paused while you reply. |
| 9:06 AM | Events "just the way explore is ... new event, upcoming, Hot, You might like, Friends are going" | Upcoming now opens with rows: **New events, Hot, Friends are going** (people you follow who chose to show they're going), **You might like**, then **All upcoming**. |
| 8:16 AM | "Can we also look event to feed?" | Already there: Home's feed has a "Happening in [city]" row after the second post (members' events first). Now it also shows when there are fewer than two posts. |
| 4:36 AM (full text pasted by David) | The Founder Dashboard spec | **Phase 1 built.** Admin is now the Founder Dashboard with all 13 sections (old tools moved inside them), Today / 7 / 30 / 90 days / custom range, country and city filters, every number compared with the period before. Revenue & Finance is **founders only** (FOUNDER_EMAILS, or given by another founder): record revenue, expenses, refunds and money put in; profit is kept apart from cash received, cash paid, available funds and money owed; month-by-month chart; CSV export. Audit log for money changes, exports, removed members and access changes. Action tracking (posts, sparks, takes, looms, stashes, joins, RSVPs, job inquiries, reports, ad views and taps, business views) runs from now on; never what anyone wrote. |

| 3:21 PM (Ayo, VIS First Circle) | "is there anything in place to flag fake events, scam job opportunities ... identify impersonator accounts?" | **Report this listing** on every job and service (Scam or fraud, Asks for money up front, Fake or misleading listing, Asks to pay or talk outside VOIDAJ…), and **Report [name]** in a profile's ⋯ menu (Fake account or pretending to be someone, Scam, Harassment, Spam, Looks under age…). They go to the VOIDAJ team: Admin → Safety & Moderation → **Reports**, grouped by listing or person, with Take down listing / Dealt with / Nothing wrong. Counted under "Needs you" on the overview. |

| 12:56 – 1:05 PM | "light mode is too light ... a kind of design like whatsapp" (not his exact sample) | Light mode's page is a soft blue-grey (#EEF1F7) with VOIDAJ's own faint doodle pattern (our icons and the V, `scripts/make-doodle.py` → `public/patterns/`); cards stay white. Chats show the doodles more, like WhatsApp. Dark mode gets the same doodles, fainter. |
| 3:48 – 3:50 PM | Status reply box: "It's supposed to say 'send a reply'" | Placeholder is now **Send a reply**. |
| 4:10 – 4:12 PM | Home: "They should not all slide together" | Side columns (Home's People / Jobs near you / Communities, profile card, business card, Quick Jobs and thread sidebars, community sidebar, settings menu) now stay in place and scroll on their own; the feed scrolls with the page. Phones unchanged (columns stack there). |
| David | Remove the word-by-word caption on the sign-up photos | Removed. |

| 4:12 / 5:32 PM | Home card photo: "Bug" ... "business kinda went past line" | The four numbers (Events, Open jobs, Communities, Businesses) needed 381px in a 360px panel, so Businesses stuck out. They now share the width equally with room to spare; on phones the labels drop the capitals so all four fit in one row. The map's © OpenStreetMap credit is no longer covered on phones. |

| David, Dec 3 evening | Explore → People → Profile: "We couldn't find that person"; only the badges opened it | Not a missing person: the live database ran out of connections ("max client connections reached, limit: 200"). Each person card asked for its badges separately (40 at once). Now one request covers all the cards, the server waits and retries when the database is briefly full, and a profile that fails to load says "Try again" instead of "couldn't find". |
| David | A message after following, bottom-left, gone in 7 seconds; at the top on phones | Follow: "You're now following Eva" (or "You unfollowed Eva"); Connect: "Invitation sent to Eva" (or "Removed Eva from your connections"). Bottom-left beside the menu on a computer, at the top on a phone; gone after 7 seconds or with ×. |

| David | Phone: the "You" menu "covers the whole page" | On phones it's now a sheet from the bottom: your name (opens your profile), your things as tiles (ID, Communities, Jobs, Businesses, Services, Stash, Badges, Alerts), then Admin / Tour / Settings / Sign out. Tap outside to close. Computers keep the dropdown. |
| 5:37 – 5:43 PM | "Suspending accounts ... take down something ... if I tap delete ... the email or username should be blacklisted ... I'm asking you how it works" | **Built:** In Admin → Members each person has **Suspend** (can't sign in, open sessions end, profile/posts/takes/open jobs hidden; Unsuspend brings it all back), **Ban** (removes the account and blocks its email and username from coming back) and **Remove** (as before). Admin → Safety → **Suspended & banned** lists them, with Unsuspend and Lift ban. Admins also get **Take down (admin)** on any post and any event. Admins can't be suspended or banned; every action is in the audit log. |


# Dec 3 (5:51 PM – 6:33 PM)

| Time | Nuel / David said | What changed / note |
|---|---|---|
| David | Continue with Apple asks to sign in to "Narrows" | Not code: Apple shows the name from the Apple Developer account's Services ID (APPLE_CLIENT_ID) / its primary App ID, which belongs to the Narrows project. Fix in developer.apple.com (steps given to David). |
| David | The "© OpenFreeMap / OpenStreetMap" bar on the Home map: remove or hide it | Folded to a small (i) in the corner that opens the credit when tapped (the licence needs the credit somewhere). |
| 5:57 PM | "If someone forgot password?" | Built: **Forgot password?** on sign-in → email a 6-digit code → set a new password (signs out other sessions). Same answer whether or not the email has an account. |
| 5:59 – 6:09 PM | Sign-in: full photo background with the card overlaid | David explained the split layout works better on phones; Nuel: "Your way is better". Nothing to build. |
| 6:03 PM | Video "Bug" (Home feed on a phone) | Can't play videos from here. **Ask Nuel what it shows.** |
| 6:09 PM | Chats: search box circled; "It's that white bar in the middle" | Fixed: the input inside the search pill was painted white (the site-wide input style outranked it). That style is now a default every box can override; rescanned 20 pages light/dark. |
| 6:09 PM | Create Business: "Where you are" circled; "It's in the line" | Fixed: Safari drew the section titles on the card's top border (fieldset legends). They're plain headings now. |
| 6:19 PM | "Someone has to report it first ohh I see okay okay" | Answered by the suspend/ban reply. |
| 6:21 PM | "Thinking of changing community to circle" | **Decision for Nuel/David:** rename "Community" to "Circle" everywhere? |
| 6:31 PM | Create a badge: "this is a pro feature but I should still have it ... cool for now" | Badge creation is free for everyone now. When it becomes paid, admins/founders keep it free. |
| 6:33 PM | Profile photo with the level number circled: "people can choose to be by their profile photo circle" | **To build:** let people pick which badge shows on their profile photo ring. |

| David | "How can we make the pages seem less compact ... on mobile" | **Mobile pass, part 1 (phones only):** small icons and text links (Report, Save, Reply, See all, the reaction arrow…) get an invisible ~44px tap area; chips, tabs and small buttons are 40px tall; more space between cards; post text 16px; Report moved into each post's ⋯ menu; Spark/Take/Loom/Stash always fit across. Small tap targets: Home 84→20, Events 37→2, Quick Jobs 45→2, profile 19→5, Explore 20→9. No page scrolls sideways (16 checked). **Next:** fewer things at once on Home (fold rows into "See more"), sheets instead of small pop-ups. |

| David | See recently viewed posts and posts you liked | New **Your activity** page (You menu → My Activity): **Recently viewed** (posts you opened) and **Sparked**. Only you see it. |
| David | Feed: tell what you've seen from what's new, like Instagram | Home puts new posts first, then **"You're all caught up"**, then posts you've already seen (a post counts as seen after a second mostly on screen; remembered on this device). The order doesn't shift while you scroll. |
| David | Notify me about posts I commented on, and communities | Notifications now include new takes on posts you took on (after your take) and new posts in communities you're in (Settings → Notifications → Communities turns that off). Phone push notifications wait for the app. |
| David | Light mode by default | New visitors get light. Anyone who picked a theme keeps it. (The old setting was saved as "dark" for everyone, so it's ignored; only real choices count.) |
| David | Home side column a bit skinnier | 260–320px (was 300–380px); job cards there put the price under the title so they stay readable. |
| David | "Hot this week" — is it really the most popular? | It wasn't: it ignored Sparks and used an old vote score (every post showed 0). Now ranked by Sparks + 2×takes + 3×looms over posts from the last 7 days, and shows the spark count. Popular Posts the same. |
| David | Terms/Privacy say "you/your" | Correct as is: "you" is the member, "we" is the company. Added a line to both saying "VOIDAJ, we, us, our" means VOIDAJ Digital Limited and "you" means the person using VOIDAJ. Still worth adding the RC number and registered address when you have them. |

| David | Profile card cut off at the top (photo half hidden) | Caused by making side columns scroll on their own: the profile and business cards became their own scrolling box. They scroll with the page again; only Home's side column scrolls on its own. |

| David | "What happened to the map?" on Home (profile city "Totonto, Canada") | The map only showed for an exact city match, so a typo meant a photo instead. Now a small typo finds the city ("Totonto" → Toronto, shown spelled right), and a city we don't know at all gets a map of the country. |

## Dec 4 (Nuel, 10:05 AM – 5:48 PM). Read in full, not built yet

| Time | Nuel said | Plan |
|---|---|---|
| 10:07 AM | "I will drop changes for wrap up" / "I am just one licence step away from letting you prepare the app" | Waiting on his changes and the Apple licence (app store build). |
| 12:09 PM | Job page photo: "Rating a worker after service and rating someone who gives out the job after job" | **To build:** after a job is finished, the poster rates the worker and the worker rates the poster. |
| 12:11 PM | You menu sheet: "jobs and services communities and circles that way you can add a spot for event so there are both 4 in a row" | Merge Jobs + Services into one tile, add Events, so both rows have 4. (My reading; confirm.) |
| 12:14 PM | Map credit line circled: "Does that have to be there" | OpenStreetMap's licence requires it. It is already folded into a small "i". David told him it is removed/updated live Monday. |
| 12:14 PM | Appearance settings: "At some point we will have multiple colour backgrounds" | Noted for later (more themes). |
| 12:14 PM | Jobs "Applied" list: "Can we have a different view to this... i like all the details just the view is not sitting right" | **To build:** a tidier Applied/follow-up card layout. |
| 1:08 PM | Home stories circle "Former": "So what's the idea behind deleted accounts again?" | David: Former was deleted, yes. A deleted account's story ring should not stay. Check. |
| 1:08 PM | Post menu: "Can someone edit a post?" | **Built.** ⋯ menu → Edit post (your own posts only, not looms). Change words and photos; the post then says "· edited". |
| 1:40 PM | (David) AI user guide idea | Later: an assistant that tells people how to do things and links to the page. |
| 2:01 PM | Composer thumbnail circled: "Photo preview and edit" | **Built.** Photos in the post box and edit box show large (one photo nearly full size, tall screenshots whole; several in a grid), with remove and "Make first". Crop is not built. |
| 2:05 PM | Home "See map" button circled: "Move this or give a different look" | **To build:** move or restyle the See map button. |
| 2:06 PM | "I think it doesn't handle screenshot photos view properly" | **Built.** Tall photos (phone screenshots) now show whole in the feed instead of a square crop. Ordinary photos stay square; tap still opens full size. |
| 3:35 PM | "Let people allow notifications from specific accounts" | **To build:** a bell on profiles: notify me when this person posts. |
| 3:38 PM | "maybe on the last update before you go for exams delete all sample accounts" | **Needs David's go-ahead:** deleting sample accounts on the live site is permanent. |
| 3:39 PM | "And send me the things you had for me for adverts" | Send him the advert files (ads/ folder). |
| 4:08 / 4:29 PM | Purple and green VOIDAJ artwork. "Please refine and use where u see fit retain colours" | Brand backgrounds. David asked "what is this for?" and there is no answer yet. |

## Dec 4 evening and Dec 5 (Nuel, 6:06 PM – 1:08 PM). Read in full, not built yet

| Time | Nuel said | Notes / plan |
|---|---|---|
| 6:14 PM | "How about video uploads?" | Videos are limited to about 12 MB, shown square. Ask what he means (longer videos? upload progress?). |
| 6:27 PM | **VOIDAJ username rules** (cut off at "Read more"): 3–20 characters; letters, numbers, `_` and `.`; no spaces; unique; case-insensitive; people can change it with sensible limits; block reserved names (VOIDAJ, official, impersonation, protected terms) | Today's rule is 3–30 characters (`HANDLE_RE`), so **tighten to 20**; reserved names exist (admin list). Check the change limit. **Need the rest of the message (Read more): please paste it.** |
| 9:54 PM | Post with "Message" circled: "Remove messages and put follow" | **To build:** on posts and takes, replace the small "Message" link beside the name with Follow. |
| 7:33 AM | On "idea behind deleted accounts": "All uploads should be taken down ... the only thing is the account will say former member if someone was previously chatting" | **Changes today's rule:** now deleting an account keeps posts and takes as "Former member". He wants posts, takes and uploads removed; only chats keep "Former member". Terms, Privacy and Settings text also say posts stay. **Needs your OK.** |
| 9:24 AM | "I can't see where someone can delete a created circle or community" | **To build:** owner can delete a community (with a confirm). |
| 9:25 AM | "You should be able to accept or decline a join request to a community also" | **To build:** communities where joining needs approval, with Accept / Decline for the owner. Today everyone joins instantly. |
| 9:42 AM | "Notifications still not showing you got new" | **To check:** the unread dot/count on the bell. |
| 10:34 / 10:47 AM | "And give a tour to around profiles" / "Would you like to go to you profiles or explore" | **To build:** the first-run tour ends by asking whether to go to your profile or Explore, and tours profiles. |
| 11:07 AM | "And in business add the option for someone to sponsor" | **To build (unclear):** a "Sponsor this business" option. Ask: who pays whom? |
| 11:59 AM | Guest page "Communities to join" (African Startup Network 18,452 members, Naija Devs, Balogun Makers): "We would need to take all this down" | **To build:** remove the sample communities and fake member counts from the sign-in page. |
| 12:26 / 12:29 PM | Sign-in page photo (plumber): "We have to use our own photos now.... I'll send them if I can find some" / "So it relates to what it says." | Waiting for his photos. |
| 1:05 PM | Explore → People: "List of people should be in categories" | **To build:** group people (by city, profession or badge?). Ask which categories. |
| 1:08 PM | "Bug": a profile (Henrietta Akinyede) with the top of the profile looking cut off | Photo of a laptop screen. Need to reproduce; ask which screen size. |

(Nuel's 7:14 AM "If I have money this week..." and his games message are about your pay, not VOIDAJ.)

## Founder Dashboard: not built yet (said on the page)

- Appeals (suspending is built).
- Marketing / review / revenue team roles; two-factor sign-in.
- Page-load speed, bandwidth and hosting cost per service; average sessions; confirmed event attendance.
- Ad and promotion revenue recorded automatically: needs adverts/promotions to be paid for in the app. Until then the founder enters them under Revenue & Finance.
- Excel export is CSV (opens in Excel).
- **Set `FOUNDER_EMAILS` on Vercel** (Nuel's and David's emails) or nobody sees the finances.

## Questions for Nuel / David

- 3:45 PM: David asked "the only one it does that for is fake posts, do u want me to take those out?" and Nuel said "Yes". Take the sample posts off the live site?
- 2:33 PM "load orientation": newest first at the top of feeds (more as you scroll down), newest at the bottom in chats. Is that what he wants?


## Dec 5 build round (David: "continue with the build")

| What | Status |
|---|---|
| "Are you sure?" box for sign out, sign out other devices, leave community, unfollow | Built (`ConfirmHost.jsx`) |
| Message on a post becomes Follow | Built (post page) |
| Sample communities and suggestions hidden; "Be the first to start one" card | Built (only user-made communities show) |
| Usernames 3–20 characters | Built (rest of Nuel's rules still needed) |
| No nudity or slurs: text filter on posts, takes, DMs, group chats | Built for **text** (`server/content-filter.js`, extend with BLOCKED_WORDS). Photos and videos are NOT scanned: needs an image-moderation service |
| Delivered / read ticks in DMs and job chats | Already there (grey ✓✓ delivered, blue read) |
| Bell on profiles: notify me when this account posts | Built (`user_bells`) |
| User guide: "Where do I find…?" | Built as an on-device guide at /guide (You menu). Not an LLM, so nothing is sent out |
| Bigger photo preview before sending in DMs, community chat and community posts | Built (same preview as the feed). Editing a sent DM isn't built |
| Admin delete acts as if the account was never there | Checked. Fixed gaps: their takes still showed, and their business, events, statuses, streams and ads stayed up. Now removed on admin delete and ban. Suspend/ban already tested (`suspend-ban.test.js`) |

## Dec 5 evening (8:23 – 8:28 PM): verification spec and age tick box

| Nuel's point | Status |
|---|---|
| Email verified at sign-up | Already there when RESEND_API_KEY is set: the account isn't made until the emailed code is entered |
| ID only if you ask for Verified status (NIN, passport, driver's licence) | Already there (also voter's card) |
| Reviewed securely; user sees pending / approved / rejected | Already there (admin-only review). Now also shows a reference number, and an "expired" state |
| Don't keep ID images; keep only outcome, date, reference, status | Photos and name deleted the moment it's decided (already). **New:** while waiting they're stored encrypted (set `ID_PHOTO_KEY` on Vercel), and unreviewed ones are deleted after 14 days |
| Restricted to authorised people | Admins only (already) |
| Tell users why and how | Privacy page updated (encryption, 14 days, reference) |
| Verified badge only after approval; admins can manage it | Already there (approve / reject / revoke) |
| Third-party ID API later; phone OTP later | Not built (by design). The check is in one file (`server/id-checks.js`) so a provider can be swapped in |
| "Just a tick box that I'm above 16" | **Built.** Sign-up, Google/Apple first sign-in all ask for a tick, not a date of birth. Privacy page updated |

## Community owner tools (Dec 5 asks)

| What | Status |
|---|---|
| Owner can delete a community | Built: Manage tab → Delete, with a confirm box |
| Accept or decline join requests | Built: "Approve new members" when starting a community or in Manage; requests list with Accept / Decline; staff get a notification |
