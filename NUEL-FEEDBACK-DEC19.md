# Nuel's feedback, Dec 19 (3 screen-recording videos + screenshots)

Frames were extracted at 2 per second and read one by one.

## Fixed
- **"Two backs"** (screenshot, 8:17): in a chat thread there was a "Back" pill from the page bar AND the thread's own arrow. The page bar is now hidden on /chats.

## Seen in the videos (fixed later the same day: items 1, 2, 3 and the Sign out one in the next list)
1. **Home feed (video 7:14)** — a landscape photo is shown inside a tall black box (huge empty black area above/below). Multi-photo posts (1/3 carousel) overlap other slides while scrolling and cover the For You tabs. Needs media box sized to the photo ratio.
2. **Community page (video 7:32, Surulere runners)** — the Discussions/Chat/Events/Live/Members tab strip flickers, goes blank for seconds, and scrolls sideways on its own (active tab cut off). Tab strip should be one stable sticky row.
3. **Explore (video 7:30)** — header (Explore title, Explore businesses, search) stays/jumps when chips on the red line are tapped; chip row slides sideways; the "Explore everything" tip pops in late (12.5s) and shoves the whole page down. His captions: "Somethings should not be here" and "Green should change anytime you tap on the things on the red line".
4. **Home adverts card** (8:19): "I'm having design issues with this… how we are gonna work this properly" — adverts block is large and sits above For You/Following/Nearby.
5. **Old brand text**: community rules in saved data say "Interact Space Charter" (code/seed already says VOIDAJ Charter, so this is stored data). Moderator title shows "FounDER CEO".

## Questions for David / Nuel
- Explore: what exactly should change in the green area when a red-line chip is tapped (hide the header and search? scroll to the results?).
- Adverts: smaller, one line, or moved below the tabs?

## More from the chat (read in full, Dec 19)
- 7:25 "that map should be a separate outstanding colour ... move that see map ... people can update their location from that spot" — SET ASIDE (David: ignore for now).
- 7:25 "When are the sample accounts and jobs gonna be removed" — DONE: hidden, not deleted (see below).
- 7:37 "some things are the way they are cuz it's web and it will be different in app" — noted, no action.
- 8:11 "This was hidden when I was checking it out" (You sheet: Sign out was cut off) — FIXED, sheet is tighter and Sign out stays pinned.
- 8:14 / 10:36–10:40 "Somethings should not be here" = the green dots on **Activity** and **Badges** in the You sheet. David asked Nuel where they should go instead; he said activity and badges. He answered: they're already on the profile, "Try to avoid double placements". DONE: Activity, Badges, VOIDAJ ID and Stash are out of the You menu.
- 10:39 "This are just my notices on my phone I'll get to my laptop soon" — more to come.

## Fixed Dec 19 (after the video review)
- Phone adverts are slim bars; tap opens the full ad. Page widens when the desktop adverts hide on scroll.
- Explore shortcut follows the tab ("Explore events", "Explore jobs & services", ...).
- Feed photos: all photo/video styles now live in `src/media.css` only, guarded by `test/media-css.test.js`. Multi-photo posts use one square frame for every slide; the strip is its own layer so iPhone Safari can't leave it stuck on screen.
- Sideways rows (Community tabs, chips, rails, photo strips): all 25 now lock vertical scrolling, guarded by `test/sideways-rows.test.js`. The open Community tab slides into view.
- Pre-release feed check: `npm run test:feed` (part of `npm run prerelease`) opens the feed in Chrome on a phone and a computer size with wide, tall, 3- and 4-photo posts, and fails if posts overlap, photos spill over other posts, slides differ in height, or a sideways row scrolls up and down.

## Sample (demo) content hidden, not deleted (Dec 19)
- One switch: `SHOW_SAMPLES=on` (server) / `VITE_SHOW_SAMPLES=on` (app) brings it back. Off by default, so the live site shows none of it. Nothing was deleted.
- Hidden: sample accounts (search, @ suggestions, people suggestions, Companion), their posts, statuses, jobs, services and businesses, the built-in communities (and their made-up member counts; every community now shows its real member count), the demo events, and the example adverts (with no real adverts the slot says "Your business here").
- Admin: user counts on the dashboards already left sample accounts out. The overview's post/event/community/business/job counts now do too. Members list hides them unless "Show sample accounts" is ticked.
- Guarded by `test/samples.test.js` (fails if any of it shows with the switch off).
