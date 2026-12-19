# What you need to do, step by step (Dec 18)

Claude can't type keys, passwords or bank details, so these steps are yours.
Do them **in this order**: the keys go into Vercel first, then you deploy
once, then you check.

---

## 1. Accept the Xcode licence (2 minutes)
Git on this Mac stops working until this is done.
1. Open **Terminal** (Spotlight: ⌘ Space, type "Terminal", Enter).
2. Type `sudo xcodebuild -license` and press Enter.
3. Type your Mac password (nothing shows while you type) and press Enter.
4. Press **Space** until you reach the end of the text, type `agree`, press Enter.
5. Check it: git only works inside the project folder, so go there first. Type
   `cd ~/Desktop/interact-space` and press Enter, then type `git status` and press Enter.
   You should see `On branch feat/events-on-map` and a long list of changed files (that's
   expected: it's this session's work, not yet committed).
   If you run `git status` without the `cd`, you'll get "fatal: not a git repository".
   That's not a problem with the licence; you're just in the wrong folder.

---

## 2. Supabase: copy the two storage values (5 minutes)
These stop photos and videos from eating the Supabase bandwidth.
1. Go to **supabase.com** → sign in → open the project **ellueoafqqrtmlyfjzii**.
2. Left sidebar, bottom: **Project Settings** (gear icon) → **API Keys**
   (on older layouts: **API**).
3. **`SUPABASE_URL`:** there is nothing to look up or open. It's just this text,
   which you paste into Vercel in step 4: `https://ellueoafqqrtmlyfjzii.supabase.co`
   (the `ellueoafqqrtmlyfjzii` part is your project ID, also in the browser address).
   Don't type it into the address bar; it isn't a web page.
4. **`SUPABASE_SERVICE_ROLE_KEY`:** on the same **API Keys** page, scroll down to
   **Secret keys**. Supabase's new key system has no label called "service_role": use
   the key named `default` that starts with `sb_secret_…`. Click **Reveal** if it's
   hidden, then the copy icon. If there is no secret key, click **New secret key**.
   Ignore the "Legacy API keys" notice.
   - Never paste this key into chat, the code or the browser. Only Vercel.
5. Keep the tab open for step 4.

---

## 3. Paystack: webhook and secret key (10 minutes)
Your Paystack account is already activated (Live mode is on, a Live secret key
exists, and a payout account is set up). Check the payout account is the one
you want: **Settings → Payouts**. Skip any "activate the business" step.

### 3a. Add the webhook (Live mode)
1. Left menu → **Developers** → **Webhooks**.
2. Click **Add webhook URL**.
3. **Choose events**: tick all of them (the site ignores the ones it doesn't use),
   or at least everything starting with `charge`, plus the refund and transfer
   events. Click next.
4. **Name**: type `VOIDAJ site`. **Destination URL**: paste
   `https://voidaj.com/api/paystack/webhook`
5. Click **Add webhook URL**.
   - Paystack may show an error now, because voidaj.com still runs the old code.
     Save it anyway; it works after the deploy (step 5).
6. Leave **Live callback URL** empty (Developers → API configuration). Each
   payment sends its own return page.

### 3b. Copy the secret key
1. **Developers** → **API configuration**, the row **Live secret key**.
2. Click the eye icon to reveal it, then copy it (`sk_live_…`). This is
   `PAYSTACK_SECRET_KEY` for step 4.
3. Never paste it into chat. It goes only into Vercel.
4. The **Webhook signing secret** (`whsec_…`) on the same page is a different
   value. You don't need it; the site checks Paystack's signature with the secret key.

### 3c. Test first without real money (optional)
Live mode uses real money. To test with fake money, switch the **Live mode**
toggle (top right) **off**, go to Developers → API configuration, copy the
**Test secret key** (`sk_test_…`) and use it in step 4 instead. Paystack keeps
separate webhooks for each mode, so add the webhook again in Test mode, and
again in Live mode when you switch back. Test card: 4084 0840 8408 4081, any
future expiry, CVV 408, PIN 0000, OTP 123456.
If you go live straight away, test with ₦100 only.

---

## 4. Vercel: add the keys (10 minutes)
1. Go to **vercel.com** → sign in → open the project **interact-space**
   (the one serving voidaj.com).
2. Top tabs: **Settings** → left menu **Environment Variables**.
3. For each row below, click **Add New**, type the **Key**, paste the
   **Value**, tick **Production** (and **Preview** if you want test
   deploys to have it too), then click **Save**:

| Key | Value |
|---|---|
| `SUPABASE_URL` | `https://ellueoafqqrtmlyfjzii.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | the service_role key from step 2 (tick **Sensitive**) |
| `PAYSTACK_SECRET_KEY` | the `sk_live_…` key from 3b (or `sk_test_…` if you chose to test first) (tick **Sensitive**) |
| `FOUNDER_EMAILS` | Nuel's and your sign-in emails, separated by a comma, no spaces, e.g. `nuel@example.com,david@example.com` |

4. Don't touch the ones already there (`CRON_SECRET`, `DATABASE_URL`,
   `JWT_SECRET`, `RESEND_API_KEY` and the rest).

**Instead of `FOUNDER_EMAILS`**, you can make Nuel a founder straight in the
database: Supabase → **SQL Editor** → **New query** → paste
`UPDATE users SET is_founder = 1 WHERE id = 'u-3c634ab2';` → **Run**. It
should say "1 row affected". (The emails way is better: it survives if he
ever makes a new account with the same email.)

---

## 5. Deploy (15 minutes)
Nothing from Dec 3 onwards is live yet. The new code goes live when it
reaches the `main` branch on GitHub, because Vercel builds `main` by itself.
1. Tell Claude **"commit the app changes"**. It commits to a new branch and
   leaves out `ads/`, the two `.mov` videos and the agreement PDF.
2. Tell Claude **"push and open a PR"**, or do it yourself on
   **github.com/davidobayomi31/voidaj** → **Pull requests** → **New**.
3. Read the PR, then click **Merge pull request** → **Confirm merge**.
4. On Vercel → **Deployments**, wait for the new one to show **Ready**
   (about 2 minutes).
   - If you added the variables *after* the deploy started: the newest
     deployment → **⋯** → **Redeploy**.

---

## 6. Check it worked (10 minutes)
Open each link or page and compare:

| Check | Where | You should see |
|---|---|---|
| Payments on | `https://voidaj.com/api/payments/config` | `"enabled":true` |
| Cron green | github.com/davidobayomi31/voidaj → **Actions** → **Payments cron** → **Run workflow** | a green tick after about a minute |
| Old media moved | Supabase → SQL Editor: `SELECT count(*) FROM posts WHERE media::text LIKE '%data:%';` | the number drops to 0 over a few cron runs |
| Admin code | voidaj.com/admin | "Confirm it's you" → **Email me a code** → enter the 6 digits from your inbox |
| Money tab | voidaj.com/admin → **Finance** | Nuel sees everything; you see it read-only |
| A test payment | Settings → Payments: add a bank account (worker) and a card (poster, use the test card), post a ₦100 paid Quick Job, hire, mark done | the charge appears in Paystack → **Transactions** |
| Webhook | Paystack → Developers → Webhooks → click your webhook → **Event history** | events with a `200` reply |

When the test payment works and Paystack has approved the business,
switch Paystack to Live mode, add the webhook there (3a), swap `PAYSTACK_SECRET_KEY` in Vercel for the
`sk_live_…` key, and redeploy.

---

## 7. The Facebook link (1 minute)
On Dec 16 Nuel forwarded VOIDAJ's Instagram (@voidaj__), X (@voidaj_connect)
and the name of the Facebook page ("Voidaj"), **but no link to the Facebook
page**. The footer and About page show Instagram and X; Facebook is hidden
until we have its address.
1. Open the VOIDAJ page on Facebook (or ask Nuel for it).
2. Copy the address from the browser bar. It looks like
   `https://www.facebook.com/voidaj` or `https://www.facebook.com/profile.php?id=…`.
3. Send it to Claude. It goes in `src/social.js`.

---

## 8. Optional, recommended: Cloudflare R2 for photos and videos ("the merge") (20 minutes)
This is what Nuel's Dec 18 reel shows: Supabase for the data, Cloudflare for
the files. R2 has **no download (egress) fees**, so photos and videos can't
run up a bandwidth bill again. The code is ready; it switches on when these
settings exist. If you do this, step 2's Supabase keys become a fallback.
1. Go to **dash.cloudflare.com** → sign up or sign in (free plan is fine).
2. Left menu → **R2 Object Storage** → **Create bucket** → name it `media`,
   location **Automatic** → **Create bucket**. (R2 may ask for a card for
   billing; the free tier covers 10 GB of storage and has no egress fees.
   Enter that yourself.)
3. **Public address.** In the bucket → **Settings** → **Public access**:
   - Best, if voidaj.com's DNS is on Cloudflare: **Custom Domains** →
     **Connect domain** → `media.voidaj.com`.
   - Otherwise: **R2.dev subdomain** → **Allow access**, and copy the
     `https://pub-….r2.dev` address.
   That address is `R2_PUBLIC_URL`.
4. **CORS** (lets the phone upload straight to R2). Bucket → **Settings** →
   **CORS policy** → **Add CORS policy** → paste and save:
   ```json
   [{ "AllowedOrigins": ["https://voidaj.com", "https://www.voidaj.com"],
      "AllowedMethods": ["PUT", "GET"],
      "AllowedHeaders": ["content-type", "cache-control", "x-upsert"],
      "MaxAgeSeconds": 3600 }]
   ```
5. **Keys.** R2 overview page → **Manage R2 API Tokens** (or **API** →
   **Manage API tokens**) → **Create API token** → permission **Object Read &
   Write**, bucket **media** only → **Create**. Copy the **Access Key ID** and
   the **Secret Access Key** (shown once). Your **Account ID** is on the R2
   overview page, right side.
6. **Vercel** → Settings → Environment Variables → Production, add:

| Key | Value |
|---|---|
| `R2_ACCOUNT_ID` | the Account ID |
| `R2_ACCESS_KEY_ID` | the Access Key ID (tick **Sensitive**) |
| `R2_SECRET_ACCESS_KEY` | the Secret Access Key (tick **Sensitive**) |
| `R2_BUCKET` | `media` |
| `R2_PUBLIC_URL` | the address from step 3, e.g. `https://media.voidaj.com` |

7. Redeploy (Deployments → newest → **⋯** → **Redeploy**).
8. Check: post a photo on voidaj.com, right-click it → **Open image in new
   tab**: the address should start with your `R2_PUBLIC_URL`.
