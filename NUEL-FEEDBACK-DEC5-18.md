# Nuel's chat, Dec 5 (8:00 PM) – Dec 18

Read in full on WhatsApp, from where `NUEL-FEEDBACK-NOV27.md` stopped (Dec 5, 8:28 PM,
the verification spec and the age tick box, both already built). Messages about
money between David and Nuel are left out on purpose.

Nothing in this file is live yet: production still runs the Dec 3 version until this branch is deployed.

Status key: **Built** = done in this round · **Planned** = designed here, needs a
decision or money first · **Answer** = a question, no code · **Can't read** = needs David.

---

## 1. Direct website changes (bugs and requests Nuel typed himself)

| When | What Nuel said / showed | Status |
|---|---|---|
| Dec 5, 11:37 PM | Admin → Ads (Put back / Take down): "Can I have delete also" | **Built**: Delete button on every advert in Admin → Ads, with a confirm box |
| Dec 6, 3:10–3:18 AM | Ads: "I thought they stay for given time then go down?" | **Built**: an advert's run ends on its end date and it leaves Home by itself (no manual take-down needed) |
| Dec 5, 11:44 PM | Hub → My jobs → "Jobs you've posted" (green circle): "I tap but doesn't open" | **Built**: every row in "Jobs you've posted" opens the job |
| Dec 6, 12:41 AM | Settings → Verification says "ID verification isn't available in your country yet": "I wanna change my account to Nigeria how do I go about it?" | **Built**: the country can already be changed in Settings → Preferences → Location; the Verification page now links straight there |
| Dec 6, 2:10 AM | "I was informed the forgot password function is not available" | **Built, not live**: the forgot-password flow (emailed code, then a new password) is in the code from Dec 3 but was never deployed, so production doesn't have it. It goes live with this deploy |
| Dec 6, 3:44 AM | Create menu (Event, Job, Service, Community, Business, crossed out): "Let have image representing what it's about but still with the colour concept cuz that's one of the ways to easily distinguish in notifications" | **Built**: each create card has a picture for what it is, on the card's own colour |
| Dec 6, 4:09 AM | Home top search bar circled: "Delete search" | **Built**: the search pill is gone from the top of Home on phones (search stays in Explore) |
| Dec 6, 2:39 PM + Dec 7, 3:15 AM | Adverts card: "more distinctive design for this for mobile and pc"; sent an X (Twitter) sponsored video post: "This is how our design concept kinda look like" | **Built**: adverts now also appear inside the feed as a "Sponsored" post (big picture, name, line, button), like the X example (after the 4th post, then every 8th) |
| Dec 6, 4:09 AM | "What slide animation are we using and how does it affect the number that goes on there" | **Answer**: it's a cross-fade every 6 s; the dots under it are one per live advert, so the number is just how many adverts are running |
| Dec 7, 3:14 AM | Feed video post shows a black box | **Built (fix)**: videos show their first frame as a cover and only load when you press play |
| Dec 10, 3:54 PM | Photo of a laptop: "There is no slide for computers" | **Built**: posts with several photos get left/right arrows on computers (swipe still works on phones) |
| Dec 10, 4:30 PM | "Any thing that don't have data just put like be the first or start your own kinda thing especially local communities" | **Built**: empty lists say "Be the first…" with a button to start one: events and jobs are new; communities near you, the city feed, services and businesses already had it |
| Dec 10, 3:30 PM | "Try to give extra tours on other things people open for now" | **Built**: a short first-visit tip on Explore, Hub, Chats, Communities and Jobs (once per page, can be skipped) |
| Dec 11, 3:57 PM | "In jobs you can choose to accept another worker for same job if it requires multiple persons" | **Built**: a job can say how many people it needs (up to 20); each hire keeps the rest of the applicants in an open copy of the job until it's full |
| Dec 11, 4:08 PM | Sent the VJ mark: "Make it smooth and use it this is our official VOIDAJ logo" | **Built**: redrawn as a clean vector (`public/voidaj-mark.svg`) and used for the favicon and the phone home-screen icon. The header logo was not changed |
| Dec 14, 12:25–12:26 PM | Desktop adverts rail → "Business pages are coming soon, this is a preview built from Lady B's ad": "This adverts can be anything... must not necessarily be a business stuff" | **Built**: an advert's button goes to the link the advertiser gave (any site, or a VOIDAJ post/event, which opens inside the app) |
| Dec 16, 12:05 AM / 9:43 AM | Forwarded Instagram (@voidaj__), X (@voidaj_connect) and Facebook (Voidaj) | **Built**: Instagram and X are in the footer and on the About page. **Facebook is missing**: the forward had no page link; add it in `src/social.js` |
| Dec 17, 6:09 PM | Profile ••• menu: "Share profile url also" | **Built**: "Share profile" in the menu (phone share sheet, or copy link) |
| Dec 17, 6:39 PM | "I'd like to see how you made it to show up when someone shares like an event or community, circle and jobs to like chats or feed" | **Built**: shared links to events, communities, jobs and profiles show as a card (picture, title, button) inside chats and posts, and as a preview on WhatsApp/X (Open Graph tags) |

## 2. Specs Nuel pasted from his AI agents

| When | Spec | Status |
|---|---|---|
| Dec 5, 10:53 PM | NDPC: Paystack integration questions (8 questions) | **Answer**: written in `docs/NDPC-ANSWERS.md` |
| Dec 5, 11:22 PM | NDPC: personal data collection questionnaire (31+ questions, "just need yes or no") | **Answer**: `docs/NDPC-ANSWERS.md` (the end of his message was cut off behind "Read more"; answered what was visible) |
| Dec 6, 12:59 AM | Three-tier subscriptions: Free / Pro / Business Pro. "doesn't necessarily need to be implemented immediately" | **Planned**: plan table with configurable benefits in `docs/PLANS-AND-PRICING.md`; no payments yet. He also asked David for a list of Pro features (Dec 6, 12:51 AM) and "the list of things you need price for" (Dec 11, 7:41 AM, incl. the VOIDAJ ID): both in that doc |
| Dec 6, 2:23 AM | Manual verification request: short application (profile link, category, why, public links), admin email on each request, approve / decline / ask for more, history, audit log, **no mandatory ID** | **Built**: Settings → Verification → "Request verification" form; Admin → Safety → Verification queue with Approve / Decline / Ask for more info; email to the team; every decision logged |
| Dec 7, 1:17 PM + 10:18 PM | Two types: one for jobs (**Verified Pro**, profession-specific documents where the trade needs them) and one for VOIDAJ in general | **Built**: the same form has a "Verified Pro" option with a profession; the trades that need a licence (electrician, medical, lawyer, driver…) ask for a document; documents are private to admins and deleted after the decision |
| Dec 8, 6:32 AM | Community and event verification badges also requestable | **Built**: request type "Community" / "Event" on the same form |
| Dec 18 (David) | Keep "verified" (a real person, against scams) apart from Nuel's "verified" (Instagram's check) | **Built**: green shield **ID checked** = photo ID and selfie checked, a real person; blue seal **Verified** = the requested badge for notable accounts and businesses, no ID needed. Both show next to names (feed, profile, chats, jobs, admin), and Settings → Verification and the Terms explain the difference |
| Dec 14, 12:32 PM | Badge list: Account verification, Business verification, Verified worker Pro, VOIDAJ Plus, VOIDAJ year | **Built**: the first three are given on approval; "VOIDAJ year" (1 yr, 2 yrs…) is automatic from join date; VOIDAJ Plus waits for the paid plan |
| Dec 7, 8:18 AM | Upload rules: 1–5 photos (JPG/PNG/WebP), compressed, preview/remove/reorder/crop; 1 video ≤ 60 s; GIFs in posts but not profile/cover; progress, cancel, retry; "keep it lightweight… storage and bandwidth implications" | **Built**: 5 photos max, reorder, edit and remove before posting, 60 s video cap, GIFs accepted, an upload bar with progress and Cancel. **Not built**: a Retry button (send again instead), and blocking GIFs on profile/cover. Video size: up to 50 MB once Supabase Storage keys are on Vercel (see `SUPABASE-EGRESS.md`); 4 MB until then. Storage/bandwidth answer is in `SUPABASE-EGRESS.md` |
| Dec 8, 5:58 AM | Explore categories: People, Businesses, Events, Jobs & Services, Communities, each with sub-sections ("Read more" cut the rest) | **Built**: Explore has People, Businesses (new), Events, Jobs & Services (renamed) and Communities tabs. **Not built**: the sub-sections, which were in the part of his message hidden behind "Read more" |
| Dec 9, 10:15 AM → Dec 10, 9:01 AM → Dec 11 | **Keep Active**: profile is permanent; public timeline posts have a lifespan, owner is told before it ends, can renew (paid) or let it go to archive; "Anyone that wants to post… will see how long the post has"; "not everything is publicly created" | **Built (free part)**: the composer says "Active for 90 days"; the owner sees "N days left" on their own public posts; owner gets a notice 7 days before; it then moves to their archive (not deleted) and can be brought back from Settings → Data → Archived posts. Community posts never expire. Posts made before this deploy get no end date. **Paid renewal waits** for prices (on Dec 9 he said "don't consider it yet", on Dec 10 "I think we go ahead") |
| Dec 11, 7:50 AM | "include all measures you have taken into any of the required policies… or include a place in my dashboard where I can update all that" | **Built**: Founder Dashboard → Policies: each policy (privacy, data retention, security…) with its text, version and date, editable by founders. **Not yet:** the public /privacy and /terms pages still show their own text, not this |
| Dec 11, 7:55 AM | "list of things that need limits to fill in" | **Built**: Founder Dashboard → Limits: the numbers the site enforces (photos per post, video length, post lifespan, paid-job caps…) listed in one place |
| Dec 6, 1:42 / 1:49 PM | Security checklist photo ("Please tick and let me know what we have") and "We need to check: password hashing, reset security, email verification, login limits, MFA for admins, session expiry and recovery" | **Answer + built**: ticked list in `docs/NDPC-ANSWERS.md`. **Built:** two-step sign-in for admins (emailed 6-digit code before /admin opens, lasts 12 hours; on automatically because email sending is set up) |

## 3. Things he saw on Instagram / X / TikTok (inspiration)

| When | What | What we take from it |
|---|---|---|
| Dec 7, 3:15 AM | X sponsored video post (Marvel) | In-feed sponsored post design (built, above) |
| Dec 11, 4:08 PM | Bing result for "voidaj" with the VJ logo | Logo (built) |
| Dec 16, 9:43 AM | Video of an interactive globe ("Where did sports take you this year? drag and tap") "See this 😏" | **Built**: `/year` ("Your year on VOIDAJ", in the You menu and on your profile): a dotted globe like his video, with a photo pin for each city your year touched (events, communities, connections). Drag to spin, tap a pin to fly there and see what happened, with a "1/5 explored" counter. Signed out or empty, it shows where VOIDAJ members are |
| Dec 18, 7:46 AM | Reel "Before you add an upload button: Uploads can take over your app" | Exactly the egress problem: fixed (see `SUPABASE-EGRESS.md`) |
| Dec 18, 3:21 PM | "The merge feature 😏" (about the reel he sent at 7:46 AM, Supabase + Cloudflare logos) | **Built in code**: Supabase keeps the database, Cloudflare R2 holds the photos and videos (no download fees). Switches on once the R2 keys are in Vercel (`docs/YOUR-TODO-STEPS.md`, step 8) |

## 4. Questions he asked (answers, no code)

- Dec 5, 8:40 PM "Vercel is just temporary right? Or it's part of the system?" → Vercel hosts the site (pages + API); Supabase holds the data. Both stay.
- Dec 5, 10:48 PM "Paying each other for jobs: you'll have to show me… is it an optional thing?" → Optional: only Quick Jobs with a price use it, only once Paystack is live. Walkthrough in `PAYSTACK-SETUP.md`.
- Dec 6, 3:07 AM "How does live work… can people properly go live?" → Placeholder for now (David said so).
- Dec 6, 2:05 PM "We don't collect cookies right? Or do we?" → One sign-in cookie (needed to stay signed in) and no ad/tracking cookies. Vercel Analytics is cookieless. In `docs/NDPC-ANSWERS.md`.
- Dec 6, 3:36 AM badge "Upload your own picture": "What the decision on this?" → Keep it, but uploaded badge pictures go through the same report flow; admins can remove one.
- Dec 10, 9:02 AM "When would app be ready?" → David: end of February.
- Dec 11 / 12: Supabase egress warning and "This deployment is temporarily paused" → caused by photos/videos stored inside the database; fixed in code (see `SUPABASE-EGRESS.md`).

## 5. Can't read: David please listen

- Dec 10, 9:53 AM forwarded voice note (1:31)
- Dec 10, 3:26 PM forwarded voice note (1:19)
- "Read more" cut-offs: end of the NDPC questionnaire (Dec 5), end of Explore categories (Dec 8), end of Keep Active "Storage Management" (Dec 9).

## 6. David's own promises in the chat

- Dec 10, 3:28 PM: "I'll make a ticket system, so people can write down or even give voice message on the problem, we see it on admin and fix it and they get a notification that it's fixed" → **Built**: Settings → Help & Support → "Report a problem" (text, photo, voice note); Admin → Tickets (open / fixed); the person gets a notification when it's marked fixed.
- Dec 13, 10:53 PM (Nuel) "Let's be able to do event ticketing at some point" → **Planned** (needs Paystack live first).

## 7. Not built this round (honest list)

- Paid Keep Active renewal, VOIDAJ Plus, the Pro / Business Pro plans: wait for prices (`docs/PLANS-AND-PRICING.md`) and live Paystack.
- Event ticketing: waits for Paystack live.
- The two forwarded voice notes (Dec 10): David has to listen.
- Making Nuel a founder in production: set `FOUNDER_EMAILS` in Vercel (or run the one-line SQL in `PAYSTACK-SETUP.md`); until then only the developer flag sees the Money tab.

## 8. Missed in the first read (found Dec 19, re-reading Dec 5–18)

| When | What Nuel said / showed | Status |
|---|---|---|
| Dec 5, 1:48 PM | "Show amount of views on things" | **Built (Dec 19)**: an eye and a number under every post. Each member counts once, when half the post has been on their screen briefly or when they open it. Your own views don't count |
| Dec 5, 8:00 PM | Chats page screenshot: "Search bar / Slide arrows should not overlap / Back should get a new design" | **Built (Dec 19)**: on phones the arrows sat on the first circle and the "+" sat on "Add status" (a phone tap-area rule stopped them floating). Fixed; phones swipe the row, so the arrows show only with a mouse. Back is now a round chevron with the page name, not an outlined pill |
| Dec 5, 10:34 / 10:47 AM | "Give a tour around profiles" / "Would you like to go to your profile or explore" | **Built (Dec 19)**: the tour has a "Your profile" step and ends with "Where to first?": My profile / Explore |
| Dec 5, 11:07 AM | "In business add the option for someone to sponsor" | **Skipped** (David, Dec 19): unclear, ask Nuel |
| Dec 5, 9:42 AM | "Notifications still not showing you got new" | **Built (Dec 19)**: the bell only counted unread messages. It now also counts new follows, connections, sparks, looms and takes since you last opened Notifications (on every device) |
| Dec 5, 1:08 PM | "Bug": top of a profile cut off on his laptop | **Checked (Dec 19)**: looks right at 1366×768; couldn't reproduce |
| Dec 5, 12:26 PM | Sign-in page photos: "use our own photos... so it relates to what it says" | **Skipped** (David, Dec 19): waiting for Nuel's photos |
| Dec 18, 7:46 AM | Reel "Before you add an upload button: Uploads can take over your app" | **Built (Dec 19)**: every upload's first bytes must match its type (a web page called "photo.jpg" is refused); only JPG, PNG, WebP, GIF, MP4/MOV/WebM and voice-note types; SVG and HTML refused; size limits per kind; files served with `nosniff` and a sandbox so they can never run as a page; R2 upload links now lock the file type. Photos are re-encoded in the browser (strips location data); videos aren't re-encoded |
| Dec 16 | Facebook page | **Skipped** (David, Dec 19): still no link |

No message from Dec 5 to 18 asks for real photos on badges. The closest are Dec 6, 3:44 AM
(Create menu: "image representing what it's about but still with the colour concept", built)
and Dec 5, 12:26 PM (sign-in page photos, above).
