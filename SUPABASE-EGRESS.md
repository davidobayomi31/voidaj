# Supabase egress: what went wrong and the fix (Dec 18)

## Root cause
Photos, videos and voice notes were saved **inside the rows themselves** as
base64 text (`posts.media`, `dm_messages.media`, `chat_messages.media`,
`ads.cover/logo`, `service_photos.src`). Supabase Storage was never used:
the project had no buckets at all.

So every time someone opened Home, the feed, Services or a chat, Postgres
sent those megabytes to Vercel, and Vercel sent them on to the browser. That
counts as Supabase egress (and Vercel "Fast Origin Transfer", which paused
deployments on Dec 12). Measured on Dec 18:

| Where | Rows with inline files | Size |
|---|---|---|
| posts.media | 12 | 6.2 MB |
| ads cover/logo | 3 | 2.0 MB |
| service_photos | 5 | 2.5 MB |
| dm_messages | 1 | 0.05 MB |

A single feed load could pull ~6 MB. An open DM also downloaded the whole
thread every 5 seconds, photos included.

## The fix
- **A file is stored once and rows keep a link.** New uploads go
  (a) straight from the browser to Supabase Storage through a signed link, when
  the server has the Storage key, or (b) to the `images` table in pieces of
  ≤3 MB. See `server/storage.js` and `src/upload.js`.
- **Files are cached for a year.** `/api/images/<id>.<ext>` answers with
  `Cache-Control: public, max-age=31536000, s-maxage=31536000, immutable`,
  so Vercel's CDN and browsers keep them. Each file leaves Postgres about
  once, not on every view. Videos are served in ranges (≤4 MB each).
- **Posts refuse files they didn't store.** `cleanMedia` stores any inline
  file on the way in and refuses links from elsewhere.
- **Old inline files move out on their own.** The hourly payments cron
  (`/api/cron/payments`) calls `moveInlineMedia()`, which moves 20 rows per
  table each run into stored files and leaves links behind. All of today's
  data will be moved within an hour of deploying.
- **Lighter polling.** DM and group threads send the latest 200 messages,
  not the whole history. The Live polls pause while the tab is hidden.
- **Videos show a cover picture** (`poster`) and only download on play
  (`preload="none"`).

## What you need to do (once)
The `media` bucket already exists in Supabase (public, 50 MB limit). To turn
on direct uploads, so big videos never pass through Vercel, add these in
**Vercel → voidaj → Settings → Environment Variables (Production)**:

- `SUPABASE_URL` = `https://ellueoafqqrtmlyfjzii.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY` = Supabase → Project Settings → API Keys →
  `service_role` / secret key. **Never put this one in the browser or in Git.**

Without them everything still works (files go to the `images` table and are
cached by Vercel's CDN); with them, uploads go straight to Storage.

## Checking it worked
- Supabase → Reports → Egress should fall from the next day on.
- This should return 0 rows once the cron has run a couple of times:
  ```sql
  select count(*) from posts where media like '%;base64,%';
  ```

## The merge: Supabase + Cloudflare R2 (Nuel's reel, Dec 18)
The reel Nuel sent ("Before you add an upload button: uploads can take over
your app", with the Supabase and Cloudflare logos) is the same lesson, one
step further: keep the **database on Supabase** and put the **files on
Cloudflare R2**, which charges nothing for downloads. The code now does
this as soon as the R2 settings are in Vercel (`server/storage.js`):
- Uploads go straight from the phone to R2 with a 10-minute signed link.
- Files are served from R2's own address (best: `media.voidaj.com`, cached
  by Cloudflare), so Supabase and Vercel carry none of that traffic.
- Order of preference: R2 → Supabase Storage → the database. Old links
  keep working.
- Setup: `docs/YOUR-TODO-STEPS.md`, step 8.
