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
| 1:58 PM | Verification types (email, phone, personal ID…) | The message is cut off after "2. Personal Identity Verification". Needs the full text. |
| 1:11 PM | "Do more on my admin page", notes sent on iMessage | Not in WhatsApp. Needs pasting. |
| 1:27 AM | Status viewer missing reactions and takes | Not built yet: reply and react on a status. |
| 1:20 AM | "There is an issue here" (Join event / Interested buttons) | The screenshot doesn't show what's wrong. Ask him. |
| 1:42 AM | The "Re: profile" card in a chat could be smaller | Not built yet. |
| 1:07 AM / 1:18 AM | A smaller location bar; a spot for collections like badges | Not clear which screen. Ask him. |
| 8:14 AM | Only a pop-up when sending a message | Likely covered by the live message alerts commit (bf90630). Ask him to check again. |
| 7:43 AM | Layout idea video; "maps and explore linked together" | Idea, not a request yet. |

## Questions for Nuel (answer, no code)

- 1:15 AM / 2:02 AM / 8:18 AM: bank and ID details. Whoever owns the business fills them in directly on Paystack (dashboard.paystack.com), not over WhatsApp.
- 1:41 PM: security level against bad people and hackers.
- 2:27 AM: business accounts linked on a profile (not yet).
- 7:43 AM / 7:46 AM: video layout idea, "maps and explore linked together", some things overlapping.
