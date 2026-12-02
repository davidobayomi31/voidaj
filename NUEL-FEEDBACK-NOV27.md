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
