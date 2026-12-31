// ── VOIDAJ database ──────────────────────────────────────────────────
// Postgres. Owns everything dynamic: accounts, membership, posts,
// threaded comments, votes, connections, reports, jobs, chats and ads.
//
// This replaced a single-file SQLite database. Serverless hosts give a
// function no persistent disk, so the data had to move somewhere that
// outlives a single request. Every read below is therefore async.
import pg from 'pg'
import { activePlan, infoOf, frameOf } from './plan-time.js'
import { entitlementsFor } from './plans.js'
import { attachDatabasePool } from '@vercel/functions'
import crypto from 'crypto'
import { featuresFor } from './countries.js'
import { SUPABASE_ROOT_CA } from './supabase-ca.js'
import { VERIFICATION_IS_REAL } from './verification.js'
import { samplesShown, realUser } from './samples.js'
import { canSeePost, loomTitle } from './post-access.js'
import { allows } from './privacy.js'
import { LEVELS, journeySettings } from './journey-rules.js'
import { batch, byId, listsById, counts, zero } from './batch.js'

// pg hands back BIGINT and NUMERIC as strings, to protect values too large
// for a JS number. Here they are only millisecond timestamps, counts and a
// star average — all of which the app does arithmetic on — so parse them.
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v))) // int8
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v))) // numeric

const url = process.env.DATABASE_URL
if (!url) {
  throw new Error(
    'DATABASE_URL is not set. Copy .env.example to .env and point it at a Postgres database ' +
    '(locally: postgres://postgres@127.0.0.1:5432/voidaj).',
  )
}

const isLocal = /@(localhost|127\.0\.0\.1|\[::1\])/.test(url)
const isSupabase = /@[^/@]*\.supabase\.(com|co)[:/]/.test(url)

// Managed Postgres requires TLS; a local cluster has none. Supabase signs its
// certificates with a private root, so Node needs that root handed to it or
// the connection dies with SELF_SIGNED_CERT_IN_CHAIN — supplying it keeps
// full verification on, which turning verification off would not.
const sslOptions = () => {
  if (isLocal) return false
  if (process.env.PGSSL_NO_VERIFY === '1') return { rejectUnauthorized: false }
  if (isSupabase) return { ca: SUPABASE_ROOT_CA, rejectUnauthorized: true }
  return { rejectUnauthorized: true }
}

export const pool = new pg.Pool({
  connectionString: url,
  // See sslOptions above. PGSSL_NO_VERIFY=1 remains the escape hatch for a
  // host whose chain Node still doesn't recognise — it keeps the connection
  // encrypted but stops verifying who is on the other end.
  ssl: sslOptions(),
  // Serverless functions come and go; don't hold a large idle pool open.
  max: Number(process.env.PG_POOL_MAX || 5),
  idleTimeoutMillis: 5_000,
  connectionTimeoutMillis: 15_000,
})
// Vercel pauses a copy of the server between requests, and a paused copy
// never gets to close its idle connections. Several updates in a row left
// enough of them open to fill the pooler (200), and live requests failed
// (Dec 24). This keeps a copy awake just long enough to let go of them. It
// does nothing outside Vercel.
attachDatabasePool(pool)

// The queries below are written with SQLite-style "?" placeholders because
// that is how they were first written and they read better; Postgres wants
// $1, $2… so translate on the way through. No query here contains a literal
// "?" inside a string, which is what would make this unsafe.
const toPg = (sql) => {
  let n = 0
  return sql.replace(/\?/g, () => `$${++n}`)
}

// The query surface the rest of the server uses. `get` returns one row or
// undefined, `all` returns an array, `run` reports how many rows changed.
// When the database is briefly full (the hosted pooler's client limit, Dec 3:
// "max client connections reached" made profiles fail on Explore), wait a
// moment and try again rather than failing the request straight away.
const FULL = (e) => /EMAXCONN|too many (clients|connections)|remaining connection slots/i.test(e?.message || '') || e?.code === '53300'
const TRIES = 6 // about 5 seconds in all
export async function whenFree(work) {
  for (let attempt = 1; ; attempt++) {
    try { return await work() } catch (e) {
      if (!FULL(e) || attempt >= TRIES) throw e
      await new Promise((r) => setTimeout(r, 150 * 2 ** (attempt - 1) + Math.random() * 100))
    }
  }
}
const query = (sql, args) => whenFree(() => pool.query(toPg(sql), args))
export const q = {
  get: async (sql, ...args) => (await query(sql, args)).rows[0],
  all: async (sql, ...args) => (await query(sql, args)).rows,
  run: async (sql, ...args) => ({ changes: (await query(sql, args)).rowCount }),
}

// ── Schema ───────────────────────────────────────────────────────────
// Booleans stay INTEGER 0/1 rather than becoming Postgres BOOLEAN: the
// whole app already reads them as `!!row.x` and writes 0/1, and changing
// that would have meant touching every route for no behavioural gain.
// Timestamps are BIGINT because they are Date.now() milliseconds.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  password_hash TEXT,
  name TEXT NOT NULL,
  handle TEXT,
  title TEXT,
  city TEXT DEFAULT 'Lagos',
  area TEXT,
  color TEXT DEFAULT '#D8A63A',
  bio TEXT DEFAULT '',
  interests TEXT DEFAULT '[]',
  goals TEXT DEFAULT '[]',
  skills TEXT DEFAULT '[]',
  privacy TEXT DEFAULT 'neighborhood',
  onboarded INTEGER DEFAULT 0,
  is_seed INTEGER DEFAULT 0,
  created_at BIGINT,
  id_verified INTEGER DEFAULT 0,
  verified_at BIGINT,
  job_skills TEXT DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS communities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tagline TEXT,
  description TEXT,
  scope TEXT,
  city TEXT,
  accent TEXT,
  icon TEXT,
  tags TEXT DEFAULT '[]',
  rules TEXT DEFAULT '[]',
  member_count INTEGER DEFAULT 0,
  trending INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS memberships (
  user_id TEXT NOT NULL,
  community_id TEXT NOT NULL,
  role TEXT DEFAULT 'member',
  created_at BIGINT,
  PRIMARY KEY (user_id, community_id)
);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  pinned INTEGER DEFAULT 0,
  hidden INTEGER DEFAULT 0,
  base_score INTEGER DEFAULT 0,
  created_at BIGINT
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  parent_id TEXT,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  hidden INTEGER DEFAULT 0,
  base_score INTEGER DEFAULT 0,
  created_at BIGINT
);

CREATE TABLE IF NOT EXISTS votes (
  user_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  value INTEGER NOT NULL,
  PRIMARY KEY (user_id, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS connections (
  user_id TEXT NOT NULL,
  other_id TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (user_id, other_id)
);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  community_id TEXT,
  reason TEXT,
  status TEXT DEFAULT 'open',
  action TEXT,
  created_at BIGINT,
  resolved_at BIGINT,
  resolver_id TEXT
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  poster_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT DEFAULT '',
  area TEXT,
  city TEXT DEFAULT 'Lagos',
  budget TEXT,
  verified_only INTEGER DEFAULT 0,
  status TEXT DEFAULT 'open',
  created_at BIGINT
);

CREATE TABLE IF NOT EXISTS job_interests (
  job_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (job_id, user_id)
);

CREATE TABLE IF NOT EXISTS dm_messages (
  id TEXT PRIMARY KEY,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at BIGINT,
  read INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  community_id TEXT,
  creator_id TEXT NOT NULL,
  accent TEXT DEFAULT '#4A90E8',
  created_at BIGINT
);

CREATE TABLE IF NOT EXISTS chat_members (
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (chat_id, user_id)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at BIGINT
);

CREATE TABLE IF NOT EXISTS ratings (
  user_id TEXT NOT NULL,
  community_id TEXT NOT NULL,
  stars INTEGER NOT NULL,
  review TEXT DEFAULT '',
  created_at BIGINT,
  PRIMARY KEY (user_id, community_id)
);

CREATE TABLE IF NOT EXISTS ads (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  business_name TEXT NOT NULL,
  tagline TEXT DEFAULT '',
  cta_label TEXT DEFAULT 'Learn more',
  accent TEXT DEFAULT '#D8A63A',
  emoji TEXT DEFAULT '✨',
  active INTEGER DEFAULT 0,
  created_at BIGINT
);

CREATE TABLE IF NOT EXISTS live_streams (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  title TEXT NOT NULL,
  started_at BIGINT,
  ended_at BIGINT,
  viewer_count INTEGER DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_posts_community ON posts(community_id);
CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id);
CREATE INDEX IF NOT EXISTS idx_votes_target ON votes(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_members_user ON memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_jobs_category ON jobs(category);
CREATE INDEX IF NOT EXISTS idx_dm_pair ON dm_messages(from_id, to_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_chat ON chat_messages(chat_id);

-- Location privacy: 'exact' | 'city-only' | 'hidden'. 'neighborhood' is a
-- retired option; rows that still hold it are treated as 'exact'.
ALTER TABLE users ALTER COLUMN privacy SET DEFAULT 'city-only';

-- Public portfolio on the main profile.
ALTER TABLE users ADD COLUMN IF NOT EXISTS portfolio TEXT DEFAULT '[]';

-- Applicants track where each application stands.
ALTER TABLE job_interests ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'applied';
ALTER TABLE job_interests ADD COLUMN IF NOT EXISTS status_at BIGINT;
ALTER TABLE job_interests ADD COLUMN IF NOT EXISTS note TEXT DEFAULT '';

-- Voices: extra, separately shareable versions of a member's profile
-- (a work voice, a creative voice...). The main profile is the first voice;
-- these rows are the additional ones.
CREATE TABLE IF NOT EXISTS voices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  handle TEXT UNIQUE NOT NULL,
  headline TEXT DEFAULT '',
  sections TEXT DEFAULT '[]',
  content TEXT DEFAULT '{}',
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_voices_user ON voices(user_id);

-- Presence: when a member last did anything, for the green "active" dot.
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at BIGINT;

-- Members can start communities. Moderators can add rules of their own,
-- which sit beside the community's standing rules.
ALTER TABLE communities ADD COLUMN IF NOT EXISTS created_by TEXT;
ALTER TABLE communities ADD COLUMN IF NOT EXISTS created_at BIGINT;
ALTER TABLE communities ADD COLUMN IF NOT EXISTS mod_rules TEXT DEFAULT '[]';

-- Events members create inside a community. The seeded demo events still
-- live in the frontend catalog; these are the real ones.
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL,
  creator_id TEXT NOT NULL,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  time TEXT DEFAULT '',
  venue TEXT DEFAULT '',
  description TEXT DEFAULT '',
  attending INTEGER DEFAULT 1,
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_events_community ON events(community_id);

-- Roles: owner > admin > moderator > member. Whoever started a community
-- owns it; before roles existed they were recorded as its moderator.
UPDATE memberships m SET role = 'owner' FROM communities c
  WHERE c.id = m.community_id AND c.created_by = m.user_id AND m.role = 'moderator';

-- When a role was last given by an owner or admin. Moderators with no such
-- record got the role from the retired demo rule ("the first community you
-- join, you moderate"), so they go back to being members. Seeded personas
-- keep the moderator roles the demo data gives them.
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS role_set_at BIGINT;
UPDATE memberships m SET role = 'member' FROM users u
  WHERE u.id = m.user_id AND m.role = 'moderator' AND m.role_set_at IS NULL AND COALESCE(u.is_seed, 0) = 0;

-- Moderation history: every action a community's staff takes, so owners
-- can see what happened and who did it.
CREATE TABLE IF NOT EXISTS mod_log (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  target_user_id TEXT,
  summary TEXT DEFAULT '',
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_mod_log_community ON mod_log(community_id, created_at);

-- Settings (VOIDAJ-Blueprint.md §10). Contact details, one JSON blob of
-- preferences, and a token version: bumping it signs out every session.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS settings TEXT DEFAULT '{}';
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at BIGINT;

-- Every sign-in, so members can see where their account is being used.
CREATE TABLE IF NOT EXISTS login_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  at BIGINT,
  user_agent TEXT DEFAULT '',
  ip TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_login_events_user ON login_events(user_id, at);

-- "Report a problem" from Settings → Help & Support.
CREATE TABLE IF NOT EXISTS support_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  kind TEXT DEFAULT 'problem',
  body TEXT NOT NULL,
  page TEXT DEFAULT '',
  created_at BIGINT
);

-- Photos, short camera videos and voice messages on posts and in chats.
-- A JSON list of { kind, type, src, ... }; src is an inline data URL for
-- now (placeholder until real object storage is wired up).
ALTER TABLE posts ADD COLUMN IF NOT EXISTS media TEXT DEFAULT '[]';
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS media TEXT DEFAULT '[]';
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS media TEXT DEFAULT '[]';

-- Verified jobs. How a job earns this isn't settled yet; for now a job is
-- verified when this flag is set or its poster is ID-verified.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS verified INTEGER DEFAULT 0;

-- Cover photos: a public link into the Supabase Storage bucket (see
-- server/storage.js), or a bundled /images/ path. Empty means none.
ALTER TABLE communities ADD COLUMN IF NOT EXISTS cover TEXT DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS cover TEXT DEFAULT '';
-- How long a community or event stays up before it comes down (Nuel, Nov 21). NULL means no end.
ALTER TABLE communities ADD COLUMN IF NOT EXISTS expires_at BIGINT;
ALTER TABLE events ADD COLUMN IF NOT EXISTS expires_at BIGINT;

-- Social links on a profile: a JSON list of { kind, value }, where value
-- is a handle (instagram, x, …) or a full https link (website, other).
ALTER TABLE users ADD COLUMN IF NOT EXISTS socials TEXT DEFAULT '[]';

-- Admins (the CEO and whoever he trusts) can open /admin: every account,
-- sign-up numbers and a CSV download. Set by hand in the database.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin INTEGER DEFAULT 0;

-- The company's own accounts (Wix, Supabase, Vercel…): which login
-- controls each service, who owns it, what it costs. Never passwords —
-- those live in a password manager. Admins only.
CREATE TABLE IF NOT EXISTS company_accounts (
  id TEXT PRIMARY KEY,
  service TEXT NOT NULL,
  purpose TEXT DEFAULT '',
  login TEXT DEFAULT '',
  url TEXT DEFAULT '',
  owner TEXT DEFAULT '',
  plan TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at BIGINT,
  updated_at BIGINT
);

-- Interact Space is now VOIDAJ: retitle members who never changed the
-- default headline.
UPDATE users SET title = 'New citizen of VOIDAJ' WHERE title = 'New citizen of Interact Space';

-- Ads belong to a city. 'local' ads show to people looking at that city;
-- 'universal' ones show everywhere (the rail's Local / Universal switch).
ALTER TABLE ads ADD COLUMN IF NOT EXISTS city TEXT DEFAULT 'Lagos';
ALTER TABLE ads ADD COLUMN IF NOT EXISTS reach TEXT DEFAULT 'local';
-- Ad requests are reviewed by a person before they go live (server/ads.js).
-- Rows from before this existed stay live.
ALTER TABLE ads ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'live';
ALTER TABLE ads ADD COLUMN IF NOT EXISTS contact_email TEXT DEFAULT '';
ALTER TABLE ads ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT '';
ALTER TABLE ads ADD COLUMN IF NOT EXISTS link TEXT DEFAULT '';
ALTER TABLE ads ADD COLUMN IF NOT EXISTS logo TEXT DEFAULT '';
ALTER TABLE ads ADD COLUMN IF NOT EXISTS cover TEXT DEFAULT '';
ALTER TABLE ads ADD COLUMN IF NOT EXISTS review_note TEXT DEFAULT '';
ALTER TABLE ads ADD COLUMN IF NOT EXISTS reviewed_at BIGINT;
-- A short silent video instead of the cover photo (Nuel, Dec 20).
ALTER TABLE ads ADD COLUMN IF NOT EXISTS video TEXT DEFAULT '';
-- An advert's run ends by itself (Nuel, Dec 6: "I thought they stay for given time then go down?").
ALTER TABLE ads ADD COLUMN IF NOT EXISTS ends_at BIGINT;
-- Jobs that need more than one person (Nuel, Dec 11). Each hire is its own
-- job (own agreement and payment); the open places carry on in a copy that
-- shares group_id with the first.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS workers_needed INTEGER DEFAULT 1;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS group_id TEXT;
-- Dec 18: tickets, notices, verification requests, policies, admin codes,
-- Keep Active (server/dec18.js).
ALTER TABLE support_requests ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'open';
ALTER TABLE support_requests ADD COLUMN IF NOT EXISTS media TEXT DEFAULT '[]';
ALTER TABLE support_requests ADD COLUMN IF NOT EXISTS reply TEXT DEFAULT '';
ALTER TABLE support_requests ADD COLUMN IF NOT EXISTS fixed_at BIGINT;
CREATE TABLE IF NOT EXISTS notices (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, body TEXT DEFAULT '', link TEXT DEFAULT '',
  created_at BIGINT, read_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_notices_user ON notices(user_id, created_at);
CREATE TABLE IF NOT EXISTS verification_requests (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL, target_id TEXT DEFAULT '', profession TEXT DEFAULT '',
  why TEXT DEFAULT '', links TEXT DEFAULT '[]', document TEXT DEFAULT '', status TEXT DEFAULT 'pending', note TEXT DEFAULT '',
  created_at BIGINT, decided_at BIGINT, decided_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_vreq_status ON verification_requests(status, created_at);
ALTER TABLE users ADD COLUMN IF NOT EXISTS verified_kinds TEXT DEFAULT '[]';
ALTER TABLE communities ADD COLUMN IF NOT EXISTS verified INTEGER DEFAULT 0;
ALTER TABLE events ADD COLUMN IF NOT EXISTS verified INTEGER DEFAULT 0;
CREATE TABLE IF NOT EXISTS policies (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT DEFAULT '', version INTEGER DEFAULT 1, updated_at BIGINT, updated_by TEXT
);
CREATE TABLE IF NOT EXISTS admin_codes (
  user_id TEXT PRIMARY KEY, code_hash TEXT, expires_at BIGINT, tries INTEGER DEFAULT 0
);
ALTER TABLE posts ADD COLUMN IF NOT EXISTS active_until BIGINT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS expiry_noticed INTEGER DEFAULT 0;
-- The unpaid "Pay and go live" button used to switch any ad on. Anything
-- that was switched on that way and never reviewed is left as it was; new
-- requests start as 'pending' with active = 0.

-- Posts don't have to live in a community any more (Nuel, Oct 26):
-- 'public' posts are for everyone, 'city' posts for people in the
-- author's city, 'community' posts stay inside their community.
ALTER TABLE posts ALTER COLUMN community_id DROP NOT NULL;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS audience TEXT DEFAULT 'community';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS city TEXT DEFAULT '';

-- Events too (Nuel, Oct 28: "post an event without going through
-- community route"). Same three audiences as posts; city is where the
-- creator lives, so My City can place public and city events.
ALTER TABLE events ALTER COLUMN community_id DROP NOT NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS audience TEXT DEFAULT 'community';
ALTER TABLE events ADD COLUMN IF NOT EXISTS city TEXT DEFAULT '';

-- Followers are anyone who follows you, one way. Connections (the
-- existing table) are the people you've picked out — Nuel: "selected
-- people from the mass".
CREATE TABLE IF NOT EXISTS follows (
  follower_id TEXT NOT NULL,
  followee_id TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX IF NOT EXISTS follows_followee ON follows (followee_id);

-- Status: a photo or a line of text that disappears after 24 hours.
CREATE TABLE IF NOT EXISTS statuses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  image TEXT DEFAULT '',
  text TEXT DEFAULT '',
  bg TEXT DEFAULT '',
  city TEXT DEFAULT '',
  created_at BIGINT,
  expires_at BIGINT
);
CREATE INDEX IF NOT EXISTS statuses_live ON statuses (expires_at);
CREATE TABLE IF NOT EXISTS status_views (
  status_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (status_id, user_id)
);

-- A profile photo and a cover photo (links, like community covers).
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS cover TEXT DEFAULT '';

-- Going to an event. event_id is text so it covers both events members
-- make (the events table) and the city calendar that ships with the app.
CREATE TABLE IF NOT EXISTS event_rsvps (
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (event_id, user_id)
);

-- Quick Jobs: when it's needed, whether it can be done remotely, and
-- whether the poster takes offers. Anyone offering can name their own
-- price (Nuel: "in case of price there should be a 'make an offer'").
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS timing TEXT DEFAULT 'Flexible';
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS remote INTEGER DEFAULT 0;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS open_to_offers INTEGER DEFAULT 1;
ALTER TABLE job_interests ADD COLUMN IF NOT EXISTS offer TEXT DEFAULT '';
ALTER TABLE job_interests ADD COLUMN IF NOT EXISTS offer_note TEXT DEFAULT '';
UPDATE jobs SET timing = 'Today' WHERE timing = 'Flexible' AND category IN ('plumbing', 'appliance-repair', 'electrical') AND poster_id IN (SELECT id FROM users WHERE COALESCE(is_seed, 0) = 1);
UPDATE jobs SET timing = 'This weekend' WHERE timing = 'Flexible' AND category IN ('moving', 'painting', 'cleaning') AND poster_id IN (SELECT id FROM users WHERE COALESCE(is_seed, 0) = 1);
UPDATE jobs SET remote = 1 WHERE category IN ('tech-support', 'tutoring') AND remote = 0 AND poster_id IN (SELECT id FROM users WHERE COALESCE(is_seed, 0) = 1);

-- Where a conversation started (Nuel: "make it known where someone is
-- communicating to you from… from a community, for a job, about an
-- event"). JSON: { kind, id, title, sub, image, link }.
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS context TEXT DEFAULT '';
-- Disappearing messages (Nuel, Dec 20): a timer either person sets for the
-- conversation; messages sent while it's on vanish when it runs out.
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS expires_at BIGINT;
CREATE TABLE IF NOT EXISTS dm_vanish (
  a_id TEXT NOT NULL,
  b_id TEXT NOT NULL,
  seconds INTEGER NOT NULL DEFAULT 0,
  set_by TEXT,
  set_at BIGINT,
  PRIMARY KEY (a_id, b_id)
);

-- The bell on a profile (Nuel, Dec 5): get a notification whenever that
-- one account posts, without having to follow them.
-- Communities that approve new members (Nuel, Dec 5: "accept or decline a
-- join request"). A request waits here until the staff answer it.
ALTER TABLE communities ADD COLUMN IF NOT EXISTS needs_approval INTEGER DEFAULT 0;
CREATE TABLE IF NOT EXISTS join_requests (
  user_id TEXT NOT NULL,
  community_id TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (user_id, community_id)
);

CREATE TABLE IF NOT EXISTS user_bells (
  user_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (user_id, target_id)
);

-- The VOIDAJ engagement system (Nuel's mockup v2.0, Nov 2):
--   Spark  — a reaction, one per person per post, of five kinds.
--   Loom   — spreading a post: a new post that carries the original.
-- Take is a comment and Stash is a save, so they need nothing new here.
-- Existing likes carry over as plain Sparks.
CREATE TABLE IF NOT EXISTS post_sparks (
  post_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'spark',
  created_at BIGINT,
  PRIMARY KEY (post_id, user_id)
);
INSERT INTO post_sparks (post_id, user_id, kind, created_at)
  SELECT target_id, user_id, 'spark', 0 FROM votes WHERE target_type = 'post' AND value = 1
  ON CONFLICT DO NOTHING;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS loom_of TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS edited_at BIGINT;
CREATE INDEX IF NOT EXISTS idx_posts_loom ON posts(loom_of);
ALTER TABLE users ADD COLUMN IF NOT EXISTS notifications_seen_at BIGINT;
-- Who has seen a post (in a feed or opened), once each: the view count
-- under every post (Nuel, Dec 5: "Show amount of views on things").
CREATE TABLE IF NOT EXISTS post_seen (
  post_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  seen_at BIGINT,
  PRIMARY KEY (post_id, user_id)
);

-- Badges a member made themselves (Badging → Create).
CREATE TABLE IF NOT EXISTS custom_badges (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  style TEXT NOT NULL DEFAULT 'violet',
  hidden INTEGER DEFAULT 0,
  created_at BIGINT
);
-- Nuel, Nov 28: people can upload their own picture for a badge they make.
ALTER TABLE custom_badges ADD COLUMN IF NOT EXISTS image TEXT DEFAULT '';

-- Citizen level (New Citizen → Resident → … → City Icon), kept on the
-- user so names in lists can show it without recounting. Badges a member
-- has chosen to hide from their profile.
ALTER TABLE users ADD COLUMN IF NOT EXISTS citizen_level INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS hidden_badges TEXT DEFAULT '[]';

-- The same list as a read-only "spreadsheet" in Supabase's Table Editor
-- (schema "admin", view "ceo_users"). It leaves out password hashes and
-- private settings, and sits outside the public schema so Supabase's Data
-- API never serves it.
CREATE SCHEMA IF NOT EXISTS admin;
CREATE OR REPLACE VIEW admin.ceo_users AS
  SELECT u.name, u.handle AS username, u.email, u.phone, u.city, u.area,
    to_timestamp(u.created_at / 1000.0) AS joined,
    to_timestamp(u.last_seen_at / 1000.0) AS last_active,
    (COALESCE(u.id_verified, 0) = 1) AS id_verified,
    (COALESCE(u.onboarded, 0) = 1) AS finished_signup,
    (SELECT COUNT(*) FROM memberships m WHERE m.user_id = u.id) AS communities,
    (SELECT COUNT(*) FROM posts p WHERE p.author_id = u.id) AS posts,
    (SELECT COUNT(*) FROM jobs j WHERE j.poster_id = u.id) AS jobs_posted,
    (SELECT COUNT(*) FROM job_interests ji WHERE ji.user_id = u.id) AS jobs_offered_on,
    (COALESCE(u.is_seed, 0) = 1) AS sample_account
  FROM users u
  WHERE u.deleted_at IS NULL
  ORDER BY (COALESCE(u.is_seed, 0) = 1), u.created_at DESC;

-- Sign in with Google / Apple (Nuel, Nov 9): each provider's own id for
-- the person, so they land in the same account every time.
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS apple_sub TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub ON users (google_sub) WHERE google_sub IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_apple_sub ON users (apple_sub) WHERE apple_sub IS NOT NULL;

-- Business on VOIDAJ (Nuel's mockup, Nov 8; routes in server/business.js):
-- a business profile, its listings, followers, reviews and promotions.
CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  description TEXT DEFAULT '',
  city TEXT DEFAULT 'Lagos',
  area TEXT DEFAULT '',
  logo TEXT DEFAULT '',
  cover TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  website TEXT DEFAULT '',
  hours TEXT DEFAULT '',
  verified INTEGER DEFAULT 0,
  views INTEGER DEFAULT 0,
  enquiries INTEGER DEFAULT 0,
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS businesses_owner ON businesses (owner_id);
CREATE TABLE IF NOT EXISTS business_listings (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'product',
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  price BIGINT,
  status TEXT DEFAULT '',
  image TEXT DEFAULT '',
  area TEXT DEFAULT '',
  views INTEGER DEFAULT 0,
  enquiries INTEGER DEFAULT 0,
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS business_listings_biz ON business_listings (business_id);
CREATE TABLE IF NOT EXISTS business_follows (
  business_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (business_id, user_id)
);
CREATE TABLE IF NOT EXISTS business_reviews (
  business_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  stars INTEGER NOT NULL,
  body TEXT DEFAULT '',
  created_at BIGINT,
  PRIMARY KEY (business_id, user_id)
);
CREATE TABLE IF NOT EXISTS business_promotions (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  goal TEXT NOT NULL,
  audience TEXT NOT NULL,
  days INTEGER NOT NULL,
  budget INTEGER NOT NULL,
  reach_low INTEGER,
  reach_high INTEGER,
  views_at_start INTEGER DEFAULT 0,
  enquiries_at_start INTEGER DEFAULT 0,
  starts_at BIGINT,
  ends_at BIGINT
);
CREATE INDEX IF NOT EXISTS business_promotions_live ON business_promotions (ends_at);

-- Nuel, Nov 11–12. One category list shared by events and communities
-- (server/categories.js). Events can be in person, online or hybrid, have
-- a capacity (extra people go on a waitlist), and people can say Going or
-- Interested. Who you are on an attendee list is private unless you choose
-- to show it ("Default: Private attendance").
ALTER TABLE events ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE events ADD COLUMN IF NOT EXISTS format TEXT DEFAULT 'in-person';
ALTER TABLE events ADD COLUMN IF NOT EXISTS capacity INTEGER;
ALTER TABLE communities ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE event_rsvps ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'going';
ALTER TABLE event_rsvps ADD COLUMN IF NOT EXISTS visible INTEGER DEFAULT 0;
CREATE TABLE IF NOT EXISTS event_reports (
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT DEFAULT '',
  created_at BIGINT,
  PRIMARY KEY (event_id, user_id)
);

-- Jobs & Services (Nuel's notes, Nov 9 and 12): a listing is a Job ("I
-- need someone") or a Service ("I can do this for you"), and is Paid work,
-- Volunteering, Free help or a Skill exchange; work is Local, Remote or
-- Hybrid. Payments stay between the two people at launch.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS kind TEXT DEFAULT 'job';
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS opportunity TEXT DEFAULT 'paid';
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS arrangement TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS exchange TEXT DEFAULT '';

-- Referrals raise your citizen level (Nuel, Nov 12: "the more people they
-- refer the bar increases to a new status"). Age is asked before anything
-- else; the minimum is 16 for now (Nuel, Nov 10).
ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_date TEXT;
-- Nuel, Dec 5: a tick box ("I'm 16 or older") instead of a date of birth.
ALTER TABLE users ADD COLUMN IF NOT EXISTS age_confirmed_at BIGINT;
CREATE INDEX IF NOT EXISTS users_referred_by ON users (referred_by);
-- Referral unlocks (David, Dec 23; server/unlocks.js). The unlock tier
-- someone has reached (0 to 4), kept on the user like citizen_level so
-- lists can show the gold ring without recounting, and the custom title
-- that Resident unlocks.
ALTER TABLE users ADD COLUMN IF NOT EXISTS unlock_tier INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS custom_title TEXT DEFAULT '';
-- "Works at" on the profile (Nuel, Dec 24).
ALTER TABLE users ADD COLUMN IF NOT EXISTS works_at TEXT DEFAULT '';
-- Which referral unlocks are actually locked (David, Dec 23: "we're just
-- new", so they start open). One row per unlock; no row means open to
-- everyone. Admins switch them in Dashboard Settings -> Referral unlocks.
CREATE TABLE IF NOT EXISTS unlock_settings (
  id TEXT PRIMARY KEY,
  locked INTEGER DEFAULT 0,
  updated_by TEXT,
  updated_at BIGINT
);

-- Nov 12 plan (PLAN-NOTES-AND-GLOBAL.md). Security: attempt limits, email
-- confirmation codes, blocking. Accounts that existed before email codes
-- (and Google/Apple ones, whose provider confirmed the email) count as
-- confirmed; a new account has a code waiting until it's typed in.
CREATE TABLE IF NOT EXISTS rate_hits (key TEXT NOT NULL, at BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS rate_hits_key_at ON rate_hits (key, at);
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_confirmed_at BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_code TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_code_expires BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_code_tries INTEGER DEFAULT 0;
UPDATE users SET email_confirmed_at = COALESCE(created_at, 0) WHERE email_confirmed_at IS NULL AND email_code IS NULL
  AND COALESCE(created_at, 0) < 1794846655000; -- 16 Nov 2026, when email codes were added: this runs again with every change here
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id TEXT NOT NULL,
  blocked_id TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (blocker_id, blocked_id)
);

-- Outside Nigeria: a country on accounts and on what they create, a time
-- zone on events and a currency on paid jobs and services.
ALTER TABLE users ADD COLUMN IF NOT EXISTS country TEXT DEFAULT 'NG';
ALTER TABLE events ADD COLUMN IF NOT EXISTS country TEXT DEFAULT 'NG';
ALTER TABLE events ADD COLUMN IF NOT EXISTS timezone TEXT DEFAULT 'Africa/Lagos';
ALTER TABLE communities ADD COLUMN IF NOT EXISTS country TEXT DEFAULT 'NG';
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS country TEXT DEFAULT 'NG';
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'NGN';

-- Events note: co-hosts and moderators, invite-only events (rsvp status
-- 'requested' until a host approves, 'invited' when a host asks someone),
-- announcements, and an Event Circle group chat.
ALTER TABLE events ADD COLUMN IF NOT EXISTS invite_only INTEGER DEFAULT 0;
ALTER TABLE events ADD COLUMN IF NOT EXISTS updated_at BIGINT;
CREATE TABLE IF NOT EXISTS event_hosts (
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT DEFAULT 'cohost',
  added_at BIGINT,
  PRIMARY KEY (event_id, user_id)
);
CREATE TABLE IF NOT EXISTS event_announcements (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS event_announcements_event ON event_announcements (event_id, created_at);
ALTER TABLE chats ADD COLUMN IF NOT EXISTS event_id TEXT;
-- Who put someone in a private group (NULL when they joined or made it).
ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS added_by TEXT;

-- Jobs & Services note: the poster shortlists and hires, an agreement is
-- written down, the job moves Open → Worker selected → In progress →
-- Completed, both sides review each other, and either can raise a dispute.
-- Services can be paused.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS worker_id TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS status_at BIGINT;
CREATE TABLE IF NOT EXISTS job_agreements (
  job_id TEXT PRIMARY KEY,
  poster_id TEXT NOT NULL,
  worker_id TEXT NOT NULL,
  price TEXT DEFAULT '',
  terms TEXT DEFAULT '',
  created_at BIGINT,
  accepted_at BIGINT
);
CREATE TABLE IF NOT EXISTS job_reviews (
  job_id TEXT NOT NULL,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  body TEXT DEFAULT '',
  created_at BIGINT,
  PRIMARY KEY (job_id, from_id)
);
CREATE INDEX IF NOT EXISTS job_reviews_to ON job_reviews (to_id);
CREATE TABLE IF NOT EXISTS job_disputes (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT DEFAULT '',
  status TEXT DEFAULT 'open',
  created_at BIGINT
);
-- ID checks reviewed by a person (server/id-checks.js). The photos and
-- the typed name are wiped the moment a check is decided.
CREATE TABLE IF NOT EXISTS id_checks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  doc_type TEXT NOT NULL,
  legal_name TEXT,
  document TEXT,
  selfie TEXT,
  status TEXT DEFAULT 'pending',
  reason TEXT DEFAULT '',
  reviewer_id TEXT,
  reviewed_at BIGINT,
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS id_checks_user ON id_checks (user_id, created_at);
-- Services (server/services.js): proof-of-work photos and availability.
-- Usernames must be unique, whatever the capitals. Until now they were made
-- from the first name alone, so duplicates exist. In each group the account
-- that is really in use keeps the name (admin, finished onboarding, most
-- communities and posts, seen most recently, then the oldest); the others get
-- a short suffix. Then the rule is enforced.
UPDATE users u SET handle = LEFT(u.handle, 15) || '_' || RIGHT(u.id, 4)
  FROM (
    SELECT x.id, ROW_NUMBER() OVER (
      PARTITION BY LOWER(x.handle)
      ORDER BY COALESCE(x.is_admin, 0) DESC, COALESCE(x.onboarded, 0) DESC,
        (SELECT COUNT(*) FROM memberships m WHERE m.user_id = x.id) + (SELECT COUNT(*) FROM posts p WHERE p.author_id = x.id) DESC,
        COALESCE(x.last_seen_at, 0) DESC, COALESCE(x.created_at, 0), x.id) AS rn
    FROM users x WHERE x.handle IS NOT NULL
  ) r
  WHERE u.id = r.id AND r.rn > 1;
CREATE UNIQUE INDEX IF NOT EXISTS users_handle_unique ON users (LOWER(handle)) WHERE handle IS NOT NULL;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS availability TEXT DEFAULT '';
-- A business belongs to a country, not just a city, so its page doesn't say
-- "Nigeria" for everyone. Existing ones are the owner's country.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS country TEXT;
-- "Other" businesses can name their own category (Nuel, Nov 28).
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS category_other TEXT;
-- The example adverts named Nigerian districts; they now read the same anywhere.
UPDATE ads SET tagline = 'Northern fabrics, tailored to order' WHERE business_name = 'Arewa Threads' AND tagline = 'Northern fabrics, tailored in Abuja';
UPDATE ads SET tagline = 'Gyms, classes and coaching' WHERE business_name = 'Capital Fitness' AND tagline = 'Gyms in Wuse and Garki';
UPDATE ads SET tagline = 'The best suya, grilled fresh' WHERE business_name = 'Garden City Grills' AND tagline LIKE 'Port Harcourt%';
UPDATE ads SET tagline = 'Spices, ground fresh' WHERE business_name = 'Kano Spice House' AND tagline = 'Spices from Kurmi market';
UPDATE businesses b SET country = COALESCE((SELECT u.country FROM users u WHERE u.id = b.owner_id), 'NG') WHERE b.country IS NULL;
-- What kind of profile someone chose in onboarding (Nuel, Oct 14 + Nov 18).
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_type TEXT DEFAULT 'individual';
-- Collecting funds for an event (Nuel, Nov 21: "we can collect funds for events").
-- The host turns it on; people pay through Paystack straight to the host's bank
-- account (the same subaccount job payments use). VOIDAJ never holds the money.
ALTER TABLE events ADD COLUMN IF NOT EXISTS fund_open INTEGER DEFAULT 0;
ALTER TABLE events ADD COLUMN IF NOT EXISTS fund_goal BIGINT;
ALTER TABLE events ADD COLUMN IF NOT EXISTS fund_note TEXT DEFAULT '';
-- Where the venue is, looked up once (server/geocode.js), for the map.
ALTER TABLE events ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE events ADD COLUMN IF NOT EXISTS lon DOUBLE PRECISION;
ALTER TABLE events ADD COLUMN IF NOT EXISTS geo_q TEXT;
CREATE TABLE IF NOT EXISTS event_contributions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  payer_id TEXT NOT NULL,
  payee_id TEXT NOT NULL,
  amount BIGINT NOT NULL,
  fee BIGINT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  reference TEXT UNIQUE,
  status TEXT DEFAULT 'pending',
  created_at BIGINT,
  paid_at BIGINT
);
CREATE INDEX IF NOT EXISTS event_contributions_event ON event_contributions (event_id, status);
-- A sign-up waiting for its emailed code. The account is only made once the
-- code is confirmed (Nuel, Nov 21: "email confirmation before any account creation").
CREATE TABLE IF NOT EXISTS pending_signups (
  email TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  birth_date TEXT,
  country TEXT,
  ref TEXT,
  code_hash TEXT,
  code_expires BIGINT,
  tries INTEGER DEFAULT 0,
  created_at BIGINT
);
-- Posts a member has chosen not to see (Nuel, Nov 22: post actions like hide and delete).
-- Photos kept in the database when no Supabase Storage bucket is set up
-- (Nuel, Nov 27: "I'm still not able to upload photos"). The browser has
-- already shrunk each one to a few hundred KB; served from /api/images/:id.
CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  data BYTEA NOT NULL,
  folder TEXT DEFAULT '',
  owner_id TEXT,
  created_at BIGINT
);
-- Reactions on a status (Nuel, Nov 27: "missing a few things like
-- reactions, takes"). One per person per status; replies go to the chat.
CREATE TABLE IF NOT EXISTS status_reactions (
  status_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (status_id, user_id)
);
-- Usernames held back from ordinary sign-up (Nuel, Nov 27: "a reserved
-- username system before public registration fully opens"). category is
-- restricted | official | place | premium. assigned_to is set when the
-- team hands one to a chosen account.
CREATE TABLE IF NOT EXISTS reserved_handles (
  handle TEXT PRIMARY KEY,
  category TEXT NOT NULL DEFAULT 'official',
  note TEXT DEFAULT '',
  assigned_to TEXT,
  created_by TEXT,
  created_at BIGINT
);
-- Every username change, by the member or the team.
CREATE TABLE IF NOT EXISTS handle_history (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  handle TEXT,
  old_handle TEXT,
  action TEXT NOT NULL,
  actor_id TEXT,
  note TEXT DEFAULT '',
  created_at BIGINT
);
CREATE TABLE IF NOT EXISTS hidden_posts (
  user_id TEXT NOT NULL,
  post_id TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (user_id, post_id)
);
-- Gender, optional, and whether it shows on the profile (Nuel, Nov 21).
ALTER TABLE users ADD COLUMN IF NOT EXISTS gender TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS gender_public INTEGER DEFAULT 0;
CREATE TABLE IF NOT EXISTS service_photos (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  src TEXT NOT NULL,
  position INTEGER DEFAULT 0,
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS service_photos_job ON service_photos (job_id, position);
-- Until now the badge was self-assigned. Accounts that already have it keep
-- it (David, Nov 19: the ten live members stay verified). New badges only come
-- from an approved ID check; an admin can still remove one in Admin > ID checks.
-- Quick Job payments with Paystack (server/payments.js). VOIDAJ takes no cut
-- and never holds the money: the worker has a Paystack subaccount, and the
-- poster's saved card is charged straight to it when the job is done.
CREATE TABLE IF NOT EXISTS payout_accounts (
  user_id TEXT PRIMARY KEY,
  subaccount_code TEXT NOT NULL,
  bank_code TEXT,
  bank_name TEXT,
  account_name TEXT,
  last4 TEXT,
  created_at BIGINT
);
CREATE TABLE IF NOT EXISTS payment_cards (
  user_id TEXT PRIMARY KEY,
  authorization_code TEXT NOT NULL,
  email TEXT NOT NULL,
  brand TEXT,
  last4 TEXT,
  exp TEXT,
  bank TEXT,
  created_at BIGINT
);
CREATE TABLE IF NOT EXISTS job_payments (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  payer_id TEXT NOT NULL,
  payee_id TEXT NOT NULL,
  amount BIGINT NOT NULL,
  fee BIGINT NOT NULL,
  currency TEXT NOT NULL,
  reference TEXT UNIQUE,
  status TEXT DEFAULT 'awaiting',
  failure TEXT DEFAULT '',
  created_at BIGINT,
  paid_at BIGINT
);
CREATE INDEX IF NOT EXISTS job_payments_job ON job_payments (job_id, created_at);
-- Card checks (a small charge that is refunded) the server has started,
-- so a returning reference can be tied to the person who started it.
CREATE TABLE IF NOT EXISTS payment_setups (
  reference TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  job_id TEXT,
  created_at BIGINT,
  done_at BIGINT
);
ALTER TABLE job_agreements ADD COLUMN IF NOT EXISTS amount BIGINT;
ALTER TABLE job_agreements ADD COLUMN IF NOT EXISTS currency TEXT;
ALTER TABLE job_agreements ADD COLUMN IF NOT EXISTS fee BIGINT;
-- Keeping both sides honest on paid jobs (server/job-safety.js).
-- A payment row is one charge: the job itself, a part paid up front, or a
-- cancellation fee. Failed charges are retried by themselves (Uber-style),
-- and the poster is reminded before an automatic charge.
ALTER TABLE job_payments ADD COLUMN IF NOT EXISTS kind TEXT DEFAULT 'job';
ALTER TABLE job_payments ADD COLUMN IF NOT EXISTS attempts INTEGER DEFAULT 0;
ALTER TABLE job_payments ADD COLUMN IF NOT EXISTS next_try_at BIGINT;
ALTER TABLE job_payments ADD COLUMN IF NOT EXISTS reminded INTEGER DEFAULT 0;
ALTER TABLE job_payments ADD COLUMN IF NOT EXISTS was_due INTEGER DEFAULT 0;
ALTER TABLE job_payments ADD COLUMN IF NOT EXISTS how TEXT DEFAULT '';
ALTER TABLE job_payments ADD COLUMN IF NOT EXISTS evidence TEXT;
ALTER TABLE job_payments ADD COLUMN IF NOT EXISTS chargeback_at BIGINT;
ALTER TABLE job_payments ADD COLUMN IF NOT EXISTS chargeback_status TEXT;
-- An agreement can include a part paid when the work starts, and a count
-- of "please fix this" rounds the poster has asked for.
ALTER TABLE job_agreements ADD COLUMN IF NOT EXISTS upfront BIGINT;
ALTER TABLE job_agreements ADD COLUMN IF NOT EXISTS change_rounds INTEGER DEFAULT 0;
-- A fingerprint of the card (Paystack's signature), to spot one card on
-- several accounts, and a keyed hash of the payout account number.
ALTER TABLE payment_cards ADD COLUMN IF NOT EXISTS signature TEXT;
ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS account_hash TEXT;
-- Changing where you get paid needs a code from your email and only takes
-- effect 24 hours later; until then payments go to the old account and
-- the change can be cancelled.
CREATE TABLE IF NOT EXISTS payout_changes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  bank_code TEXT NOT NULL,
  bank_name TEXT,
  account_name TEXT,
  last4 TEXT,
  account_number TEXT,
  account_hash TEXT,
  subaccount_code TEXT,
  code_hash TEXT,
  code_expires BIGINT,
  tries INTEGER DEFAULT 0,
  confirmed_at BIGINT,
  effective_at BIGINT,
  applied_at BIGINT,
  cancelled_at BIGINT,
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS payout_changes_user ON payout_changes (user_id, created_at);
-- Stripe, for paid jobs in Canadian and US dollars (server/stripe.js). Only
-- Stripe's own ids and what's safe to show (brand, last four digits).
CREATE TABLE IF NOT EXISTS stripe_cards (
  user_id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  payment_method TEXT,
  brand TEXT,
  last4 TEXT,
  exp TEXT,
  country TEXT,
  signature TEXT,
  created_at BIGINT
);
CREATE TABLE IF NOT EXISTS stripe_accounts (
  user_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL UNIQUE,
  country TEXT NOT NULL,
  ready INTEGER DEFAULT 0,
  submitted INTEGER DEFAULT 0,
  bank_name TEXT,
  last4 TEXT,
  created_at BIGINT
);
ALTER TABLE payment_setups ADD COLUMN IF NOT EXISTS session_id TEXT;
-- The member's legal name, as it's written on their bank account (Nuel, Dec 24).
-- Profiles use display names and nicknames, so the check that the bank
-- account is theirs compares the bank's name with this one instead. Never
-- shown on profiles: only the member sees it, in Settings → Payments, and the
-- team sees it in a payment check's note.
ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS legal_name TEXT;
ALTER TABLE payout_changes ADD COLUMN IF NOT EXISTS legal_name TEXT;
-- Everything that happens on a job, with who did it and from where: the
-- record the team uses for disputes and to answer a bank chargeback.
CREATE TABLE IF NOT EXISTS job_events (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  user_id TEXT,
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  at BIGINT
);
CREATE INDEX IF NOT EXISTS job_events_job ON job_events (job_id, at);
-- Photos of the finished work, and evidence attached to a problem report.
-- Kept in the database and shown only to the two people and the team.
CREATE TABLE IF NOT EXISTS job_photos (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  dispute_id TEXT,
  src TEXT NOT NULL,
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS job_photos_job ON job_photos (job_id, created_at);
-- A new price either side proposes once work is agreed; the other accepts.
CREATE TABLE IF NOT EXISTS job_price_changes (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  by_id TEXT NOT NULL,
  price TEXT,
  amount BIGINT NOT NULL,
  note TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  created_at BIGINT,
  answered_at BIGINT
);
CREATE INDEX IF NOT EXISTS job_price_changes_job ON job_price_changes (job_id, created_at);
-- No-shows: the poster says the worker never came. Counts on the worker's
-- record unless the team overturns it.
CREATE TABLE IF NOT EXISTS job_no_shows (
  job_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  reported_by TEXT NOT NULL,
  overturned INTEGER DEFAULT 0,
  created_at BIGINT
);
-- Problem reports: what kind, the other side's answer, and how it ended.
ALTER TABLE job_disputes ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'other';
ALTER TABLE job_disputes ADD COLUMN IF NOT EXISTS response TEXT;
ALTER TABLE job_disputes ADD COLUMN IF NOT EXISTS responded_at BIGINT;
ALTER TABLE job_disputes ADD COLUMN IF NOT EXISTS outcome TEXT;
ALTER TABLE job_disputes ADD COLUMN IF NOT EXISTS paid_amount BIGINT;
ALTER TABLE job_disputes ADD COLUMN IF NOT EXISTS unfounded INTEGER DEFAULT 0;
ALTER TABLE job_disputes ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE job_disputes ADD COLUMN IF NOT EXISTS resolved_at BIGINT;
ALTER TABLE job_disputes ADD COLUMN IF NOT EXISTS resolver_id TEXT;
-- Things the team should look at: the same card or bank on two accounts,
-- two accounts on one connection, a chargeback.
CREATE TABLE IF NOT EXISTS risk_flags (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  other_id TEXT,
  job_id TEXT,
  kind TEXT NOT NULL,
  detail TEXT DEFAULT '',
  created_at BIGINT,
  cleared_at BIGINT,
  cleared_by TEXT
);
CREATE INDEX IF NOT EXISTS risk_flags_open ON risk_flags (cleared_at, created_at);
-- The Founder Dashboard (Nuel, Dec 3; server/founder.js). Founders are set
-- by FOUNDER_EMAILS or given access by another founder.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_founder INTEGER DEFAULT 0;
-- Money in and out, entered by a founder. Amounts in kobo (or cents).
CREATE TABLE IF NOT EXISTS finance_entries (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  category TEXT NOT NULL,
  amount BIGINT NOT NULL,
  currency TEXT DEFAULT 'NGN',
  occurred_on TEXT NOT NULL,
  settled INTEGER DEFAULT 1,
  note TEXT DEFAULT '',
  created_by TEXT,
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS finance_entries_day ON finance_entries (occurred_on);
-- Sensitive admin actions: money changes, exports, access changes.
CREATE TABLE IF NOT EXISTS admin_audit (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  at BIGINT
);
CREATE INDEX IF NOT EXISTS admin_audit_at ON admin_audit (at);
-- One row per meaningful action, for the dashboard. No content, ever.
CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  user_id TEXT,
  category TEXT,
  city TEXT,
  country TEXT,
  at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS analytics_events_name_at ON analytics_events (name, at);
-- Suspend and ban (Nuel, Dec 3; server/admin-safety.js). A ban also puts
-- the username in reserved_handles with category 'banned'.
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_at BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_reason TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_by TEXT;
ALTER TABLE events ADD COLUMN IF NOT EXISTS removed_at BIGINT;
-- Paused by the VOIDAJ team (Nuel, Dec 27), for communities and events.
ALTER TABLE events ADD COLUMN IF NOT EXISTS suspended_at BIGINT;
ALTER TABLE events ADD COLUMN IF NOT EXISTS suspended_reason TEXT;
ALTER TABLE events ADD COLUMN IF NOT EXISTS cover_fit TEXT DEFAULT '';
ALTER TABLE communities ADD COLUMN IF NOT EXISTS suspended_at BIGINT;
ALTER TABLE communities ADD COLUMN IF NOT EXISTS suspended_reason TEXT;
-- When the team was last told a check is waiting (server/id-checks.js).
ALTER TABLE id_checks ADD COLUMN IF NOT EXISTS reminded_at BIGINT;
-- Forgot password (Dec 3): a separate emailed code.
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_code TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_code_expires BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_code_tries INTEGER DEFAULT 0;
-- Posts you opened, for "Recently viewed" (Dec 3). One row per person and post.
CREATE TABLE IF NOT EXISTS post_views (
  user_id TEXT NOT NULL,
  post_id TEXT NOT NULL,
  viewed_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS post_views_recent ON post_views (user_id, viewed_at);
-- Uploads into the images table arrive in pieces (server/storage.js): the
-- size it will be, and whether every piece has arrived. Videos and voice
-- notes are kept here too when no Supabase Storage bucket is set up.
ALTER TABLE images ADD COLUMN IF NOT EXISTS size BIGINT;
ALTER TABLE images ADD COLUMN IF NOT EXISTS complete INTEGER DEFAULT 1;
-- Developers (DEV_EMAILS, or given by a founder) see the money pages too
-- (David, Dec 18: "let dev also see the money tab").
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_dev INTEGER DEFAULT 0;
CREATE TABLE IF NOT EXISTS banned_emails (
  email TEXT PRIMARY KEY,
  user_name TEXT DEFAULT '',
  reason TEXT DEFAULT '',
  created_by TEXT,
  created_at BIGINT
);
-- ── Dec 24 ──
-- The badge or level someone shows on their photo.
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_badge TEXT DEFAULT '';
-- Posts: where it's about, a category, and takes (replies) switched off.
-- audience can also be 'followers' (server/post-access.js).
ALTER TABLE posts ADD COLUMN IF NOT EXISTS location TEXT DEFAULT '';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS takes_off INTEGER DEFAULT 0;
-- Communities: no chat rooms, only staff can post, and whether people who
-- haven't joined an open community see its latest chat. Rooms used to say
-- they were only for their members, so nothing said before this column
-- existed is ever shown.
ALTER TABLE communities ADD COLUMN IF NOT EXISTS chat_off INTEGER DEFAULT 0;
ALTER TABLE communities ADD COLUMN IF NOT EXISTS staff_posts INTEGER DEFAULT 0;
ALTER TABLE communities ADD COLUMN IF NOT EXISTS preview_off INTEGER DEFAULT 0;
ALTER TABLE communities ADD COLUMN IF NOT EXISTS preview_from BIGINT;
UPDATE communities SET preview_from = (EXTRACT(EPOCH FROM now()) * 1000)::bigint WHERE preview_from IS NULL;
-- Events: when it ends, and tickets (server/tickets.js).
ALTER TABLE events ADD COLUMN IF NOT EXISTS end_time TEXT DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS paid INTEGER DEFAULT 0;
CREATE TABLE IF NOT EXISTS event_ticket_types (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  price BIGINT NOT NULL DEFAULT 0,
  quantity INTEGER,
  position INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1,
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS event_ticket_types_event ON event_ticket_types (event_id);
CREATE TABLE IF NOT EXISTS event_tickets (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  event_id TEXT NOT NULL,
  type_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  purchase_id TEXT,
  created_at BIGINT,
  used_at BIGINT,
  used_by TEXT
);
CREATE INDEX IF NOT EXISTS event_tickets_event ON event_tickets (event_id, user_id);
CREATE INDEX IF NOT EXISTS event_tickets_user ON event_tickets (user_id);
-- Chats (server/chat-extras.js).
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS reply_to TEXT;
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS edited_at BIGINT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS reply_to TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS edited_at BIGINT;
CREATE TABLE IF NOT EXISTS message_reactions (
  kind TEXT NOT NULL,
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (kind, message_id, user_id)
);
-- Advert sizes and the pop-up (server/ad-sizes.js).
ALTER TABLE ads ADD COLUMN IF NOT EXISTS size TEXT DEFAULT '';
ALTER TABLE ads ADD COLUMN IF NOT EXISTS details TEXT DEFAULT '';
CREATE TABLE IF NOT EXISTS site_settings (
  id TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- Where towns and areas are, for the map (server/map.js). Looked up once;
-- lat is NULL when it couldn't be found.
CREATE TABLE IF NOT EXISTS geo_spots (
  key TEXT PRIMARY KEY,
  lat DOUBLE PRECISION,
  lon DOUBLE PRECISION,
  at BIGINT
);
-- Purchases waiting for a founder to look (server/pay-safety.js).
CREATE TABLE IF NOT EXISTS payment_holds (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  item_id TEXT DEFAULT '',
  amount BIGINT NOT NULL,
  label TEXT DEFAULT '',
  reason TEXT DEFAULT '',
  status TEXT DEFAULT 'waiting',
  decided_by TEXT,
  decided_at BIGINT,
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS payment_holds_user ON payment_holds (user_id, created_at);
-- Polls on posts (server/polls.js): the choices sit on the post, one vote each.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS poll TEXT DEFAULT '';
ALTER TABLE communities ADD COLUMN IF NOT EXISTS photo TEXT DEFAULT '';
-- What people type in a live room. Gone when the room ends.
CREATE TABLE IF NOT EXISTS live_said (
  id TEXT PRIMARY KEY,
  stream_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  body TEXT NOT NULL,
  at BIGINT
);
CREATE INDEX IF NOT EXISTS live_said_room ON live_said (stream_id, at);
-- Saved drafts and scheduled posts (server/drafts.js). state: draft,
-- scheduled, or posting for the moment it's going up.
CREATE TABLE IF NOT EXISTS post_drafts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'draft',
  data TEXT NOT NULL,
  publish_at BIGINT,
  problem TEXT DEFAULT '',
  created_at BIGINT,
  updated_at BIGINT
);
CREATE INDEX IF NOT EXISTS post_drafts_user ON post_drafts (user_id);
CREATE INDEX IF NOT EXISTS post_drafts_due ON post_drafts (publish_at) WHERE state = 'scheduled';

CREATE TABLE IF NOT EXISTS poll_votes (
  post_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  choice INTEGER NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (post_id, user_id)
);
-- Deleting messages (server/chat-extras.js): for everyone (the words and
-- pictures go, a "deleted" line stays), or only from your own view.
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS deleted_at BIGINT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS deleted_at BIGINT;
CREATE TABLE IF NOT EXISTS message_hidden (
  kind TEXT NOT NULL,
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (kind, message_id, user_id)
);
ALTER TABLE statuses ADD COLUMN IF NOT EXISTS video TEXT DEFAULT '';
CREATE TABLE IF NOT EXISTS chat_prefs (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  muted INTEGER DEFAULT 0,
  archived_at BIGINT,
  PRIMARY KEY (user_id, kind, chat_id)
);
-- When you deleted the chat: anything older is gone from your view.
ALTER TABLE chat_prefs ADD COLUMN IF NOT EXISTS cleared_at BIGINT;
-- Prices, plans and purchases (server/pricing.js). Amounts are in kobo;
-- ticket_percent is in hundredths of a percent.
CREATE TABLE IF NOT EXISTS prices (
  id TEXT PRIMARY KEY,
  amount BIGINT NOT NULL,
  updated_by TEXT,
  updated_at BIGINT
);
CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  payee_id TEXT,
  kind TEXT NOT NULL,
  item_id TEXT DEFAULT '',
  amount BIGINT NOT NULL,
  fee BIGINT NOT NULL DEFAULT 0,
  share BIGINT NOT NULL DEFAULT 0,
  currency TEXT DEFAULT 'NGN',
  status TEXT NOT NULL,
  label TEXT DEFAULT '',
  meta TEXT DEFAULT '{}',
  created_at BIGINT,
  paid_at BIGINT
);
CREATE INDEX IF NOT EXISTS purchases_user ON purchases (user_id, created_at);
CREATE INDEX IF NOT EXISTS purchases_item ON purchases (kind, item_id, status);
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_until BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_noticed INTEGER DEFAULT 0;
-- Subscriptions (server/plans.js): time waiting after the current plan, and
-- whether they've said they won't renew.
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_queue TEXT DEFAULT '[]';
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_cancelled INTEGER DEFAULT 0;
-- What they paid for it in, and where the card was from (server/pricing.js).
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_currency TEXT DEFAULT '';
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS card_country TEXT DEFAULT '';
ALTER TABLE ads ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'NGN';
ALTER TABLE users ADD COLUMN IF NOT EXISTS chat_style TEXT DEFAULT '';
-- The look a paid plan lets them pick for their digital card and profile,
-- and for a business page, with one listing pinned to the top.
ALTER TABLE users ADD COLUMN IF NOT EXISTS card_style TEXT DEFAULT '';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS style TEXT DEFAULT '';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS pinned_listing TEXT DEFAULT '';
-- Ticket commission that isn't the standard one, for an organiser or a single
-- event. kind: 'managed' (VOIDAJ helps run it, priced in prices) or 'agreed'
-- (percent, in hundredths).
CREATE TABLE IF NOT EXISTS ticket_rates (
  scope TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  percent INTEGER,
  note TEXT DEFAULT '',
  created_by TEXT,
  created_at BIGINT,
  PRIMARY KEY (scope, ref_id)
);
-- What a founder changed about a plan, or a plan they added. The row
-- '_limits' is the switch for enforcing limits (on_sale = 1 means on), and
-- '_ticket_share' for taking ticket commission from the organiser.
CREATE TABLE IF NOT EXISTS plan_settings (
  id TEXT PRIMARY KEY,
  name TEXT DEFAULT '',
  blurb TEXT DEFAULT '',
  rank INTEGER DEFAULT 5,
  on_sale INTEGER DEFAULT 0,
  gives TEXT DEFAULT '{}',
  updated_by TEXT,
  updated_at BIGINT
);
-- Extra room bought on its own, for a month or a year.
CREATE TABLE IF NOT EXISTS extra_slots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  entitlement TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 1,
  until BIGINT NOT NULL,
  created_at BIGINT
);
CREATE INDEX IF NOT EXISTS extra_slots_user ON extra_slots (user_id, until);
-- People who help run a business page.
CREATE TABLE IF NOT EXISTS business_team (
  business_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at BIGINT,
  PRIMARY KEY (business_id, user_id)
);
-- Adverts: how long and where, chosen by the advertiser, and what it cost
-- when they asked. reach: 'universal', 'country', 'region' or 'city'
-- ('local' is the older name for a city advert).
ALTER TABLE ads ADD COLUMN IF NOT EXISTS days INTEGER;
ALTER TABLE ads ADD COLUMN IF NOT EXISTS country TEXT DEFAULT '';
ALTER TABLE ads ADD COLUMN IF NOT EXISTS region TEXT DEFAULT '';
ALTER TABLE ads ADD COLUMN IF NOT EXISTS price BIGINT;
ALTER TABLE ads ADD COLUMN IF NOT EXISTS paid_at BIGINT;
ALTER TABLE business_promotions ADD COLUMN IF NOT EXISTS via TEXT DEFAULT '';
-- A job or service its owner paid to bump up (server/pricing.js): when, and
-- until when it stays above the others.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS bumped_at BIGINT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS bumped_until BIGINT;
-- The business a service was posted as. '' means "as myself"; NULL means
-- nobody was asked (services from before Dec 30).
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS business_id TEXT;
CREATE INDEX IF NOT EXISTS jobs_business ON jobs (business_id) WHERE business_id IS NOT NULL;
-- Extras bought by the month, { id: until } (server/plan-time.js), and what
-- they let someone pick. profile_style is NULL until they choose one apart
-- from their card's.
ALTER TABLE users ADD COLUMN IF NOT EXISTS addons TEXT DEFAULT '{}';
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_style TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS decor TEXT DEFAULT '';
-- Live rooms (server/live.js): what kind, when the host's page last checked
-- in, and who has asked to speak, may speak, or was taken out.
ALTER TABLE live_streams ADD COLUMN IF NOT EXISTS kind TEXT DEFAULT 'video';
ALTER TABLE live_streams ADD COLUMN IF NOT EXISTS host_seen_at BIGINT;
CREATE TABLE IF NOT EXISTS live_people (
  stream_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  state TEXT NOT NULL,
  at BIGINT,
  PRIMARY KEY (stream_id, user_id)
);
-- Pausing or deleting your own account (server/account-care.js). Both set
-- suspended_at too, so every list that leaves out suspended people leaves
-- these out; paused_at says it was their choice, delete_after when it goes.
ALTER TABLE users ADD COLUMN IF NOT EXISTS paused_at BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS delete_after BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_until BIGINT;
-- Recently deleted: what was removed, as it was, until purge_at. The row
-- stays afterwards (without the content) as the record of what happened.
CREATE TABLE IF NOT EXISTS recently_deleted (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  item_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  deleted_by TEXT NOT NULL,
  title TEXT DEFAULT '',
  data TEXT DEFAULT '',
  state TEXT NOT NULL DEFAULT 'waiting',
  deleted_at BIGINT NOT NULL,
  purge_at BIGINT NOT NULL,
  closed_at BIGINT,
  closed_by TEXT
);
CREATE INDEX IF NOT EXISTS recently_deleted_owner ON recently_deleted (owner_id, state);
CREATE INDEX IF NOT EXISTS recently_deleted_due ON recently_deleted (purge_at) WHERE state = 'waiting';
-- Warnings, feature blocks and suspensions (server/enforcement.js).
CREATE TABLE IF NOT EXISTS enforcement (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  features TEXT DEFAULT '[]',
  reason TEXT DEFAULT '',
  note TEXT DEFAULT '',
  starts_at BIGINT NOT NULL,
  ends_at BIGINT,
  lifted_at BIGINT,
  lifted_by TEXT,
  created_by TEXT NOT NULL,
  email_hash TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS enforcement_user ON enforcement (user_id, starts_at);
CREATE INDEX IF NOT EXISTS enforcement_email ON enforcement (email_hash) WHERE email_hash <> '';
-- Handing over a community, business or event (server/handover.js). One open
-- offer at a time for each; the rest is its history.
CREATE TABLE IF NOT EXISTS handovers (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  item_id TEXT NOT NULL,
  title TEXT DEFAULT '',
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  note TEXT DEFAULT '',
  stay INTEGER DEFAULT 0,
  status TEXT NOT NULL,
  reasons TEXT DEFAULT '[]',
  team_note TEXT DEFAULT '',
  decided_by TEXT,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  closed_at BIGINT
);
CREATE UNIQUE INDEX IF NOT EXISTS handovers_open ON handovers (kind, item_id) WHERE status IN ('offered', 'review');
CREATE INDEX IF NOT EXISTS handovers_from ON handovers (from_id, created_at);
CREATE INDEX IF NOT EXISTS handovers_to ON handovers (to_id, created_at);
-- Discount codes, renewals people agreed to, and plans the team gave
-- (Nuel, Dec 24 and 27; server/plan-money.js). A renewal keeps the card's
-- token from Paystack, never the card, with the words they agreed to.
CREATE TABLE IF NOT EXISTS discount_codes (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, percent INTEGER DEFAULT 0, amount BIGINT DEFAULT 0, covers TEXT DEFAULT '[]', plans TEXT DEFAULT '[]',
  most INTEGER DEFAULT 0, first_only INTEGER DEFAULT 0, starts_at BIGINT, ends_at BIGINT, active INTEGER DEFAULT 1, note TEXT DEFAULT '', by_id TEXT, created_at BIGINT
);
CREATE TABLE IF NOT EXISTS code_uses (
  code_id TEXT NOT NULL, user_id TEXT NOT NULL, purchase_id TEXT, off BIGINT DEFAULT 0, status TEXT NOT NULL, card TEXT, at BIGINT, PRIMARY KEY (code_id, user_id)
);
CREATE INDEX IF NOT EXISTS code_uses_purchase ON code_uses (purchase_id);
CREATE TABLE IF NOT EXISTS plan_renewals (
  user_id TEXT PRIMARY KEY, plan TEXT NOT NULL, period TEXT NOT NULL, amount BIGINT NOT NULL, currency TEXT NOT NULL,
  authorization_code TEXT NOT NULL, email TEXT NOT NULL, brand TEXT, last4 TEXT, status TEXT NOT NULL, words TEXT, agreed_at BIGINT NOT NULL,
  reminded_at BIGINT, next_at BIGINT, tries INTEGER DEFAULT 0, grace_from BIGINT, error TEXT DEFAULT '', reference TEXT, charging_at BIGINT, stop_after INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS plan_gifts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, plan TEXT NOT NULL, days INTEGER NOT NULL, reason TEXT, by_id TEXT, at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS plan_gifts_user ON plan_gifts (user_id, plan);
-- How many times an unfinished checkout has been looked up with Paystack.
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS checks INTEGER DEFAULT 0;
CREATE INDEX IF NOT EXISTS purchases_pending ON purchases (created_at) WHERE status = 'pending';
-- VOIDAJ Journey (Nuel, Dec 27; server/journey.js). An invited person the
-- team should look at before they count, and what was decided; what each
-- person has earned; and each reward they've been given, with what it was
-- worth that day, so changing a reward never changes one already given.
CREATE TABLE IF NOT EXISTS invite_checks (
  user_id TEXT PRIMARY KEY, inviter_id TEXT NOT NULL, flags TEXT DEFAULT '[]', at BIGINT,
  decision TEXT, reason TEXT, by_id TEXT, decided_at BIGINT
);
CREATE INDEX IF NOT EXISTS invite_checks_inviter ON invite_checks (inviter_id);
CREATE TABLE IF NOT EXISTS journey_earned (
  user_id TEXT NOT NULL, achievement_id TEXT NOT NULL, points INTEGER DEFAULT 0, at BIGINT NOT NULL,
  revoked_at BIGINT, reason TEXT, by_id TEXT, PRIMARY KEY (user_id, achievement_id)
);
CREATE TABLE IF NOT EXISTS journey_grants (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, reward_id TEXT NOT NULL, source TEXT NOT NULL,
  name TEXT NOT NULL, type TEXT NOT NULL, of_id TEXT, amount INTEGER, days INTEGER DEFAULT 0, uses INTEGER DEFAULT 0, worth INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ready', used INTEGER DEFAULT 0, used_on TEXT DEFAULT '[]',
  at BIGINT NOT NULL, claimed_at BIGINT, until BIGINT, closed_at BIGINT, reason TEXT, by_id TEXT,
  UNIQUE (user_id, reward_id, source)
);
CREATE INDEX IF NOT EXISTS journey_grants_reward ON journey_grants (reward_id, status);
-- What rewards give right now, worked out from the grants: tools with when
-- each ends, and the frame they wear. Kept apart from what people paid for.
ALTER TABLE users ADD COLUMN IF NOT EXISTS perks TEXT DEFAULT '{}';
ALTER TABLE users ADD COLUMN IF NOT EXISTS journey_at BIGINT DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS journey_told INTEGER;
ALTER TABLE users ADD COLUMN IF NOT EXISTS journey_hold TEXT DEFAULT '';
-- Emails founders send to a group, and what happened to each (server/mailings.js).
CREATE TABLE IF NOT EXISTS mailings (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  heading TEXT DEFAULT '',
  preheader TEXT DEFAULT '',
  body TEXT NOT NULL,
  link TEXT DEFAULT '',
  link_label TEXT DEFAULT '',
  audience TEXT NOT NULL,
  trigger_on TEXT DEFAULT '',
  trigger_days INTEGER DEFAULT 0,
  send_at BIGINT,
  created_by TEXT,
  created_at BIGINT NOT NULL,
  started_at BIGINT,
  finished_at BIGINT
);
CREATE TABLE IF NOT EXISTS mailing_sends (
  mailing_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL,
  at BIGINT NOT NULL,
  sent_at BIGINT,
  resend_id TEXT,
  PRIMARY KEY (mailing_id, user_id)
);
CREATE INDEX IF NOT EXISTS mailing_sends_resend ON mailing_sends (resend_id);
CREATE INDEX IF NOT EXISTS mailing_sends_sent ON mailing_sends (sent_at);
CREATE INDEX IF NOT EXISTS mailing_sends_user ON mailing_sends (user_id);
-- Questions a few at a time and their answers (server/asks.js).
CREATE TABLE IF NOT EXISTS ask_questions (
  id TEXT PRIMARY KEY,
  place TEXT NOT NULL,
  words TEXT NOT NULL,
  many INTEGER DEFAULT 1,
  options TEXT NOT NULL,
  after_days INTEGER DEFAULT 0,
  every_days INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS ask_answers (
  user_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  picked TEXT NOT NULL,
  added TEXT DEFAULT '[]',
  at BIGINT NOT NULL,
  PRIMARY KEY (user_id, question_id)
);
-- Notices around the site and who agreed to which words (server/site-notes.js).
CREATE TABLE IF NOT EXISTS site_notes (
  id TEXT PRIMARY KEY,
  place TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT DEFAULT '',
  body TEXT NOT NULL,
  active INTEGER DEFAULT 1,
  version INTEGER DEFAULT 1,
  created_at BIGINT NOT NULL,
  updated_at BIGINT
);
CREATE TABLE IF NOT EXISTS note_acks (
  note_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  words TEXT NOT NULL,
  at BIGINT NOT NULL,
  PRIMARY KEY (note_id, version, user_id)
);
CREATE INDEX IF NOT EXISTS note_acks_user ON note_acks (user_id);
-- Notifications someone controls (server/alerts.js): devices signed up for
-- them, when the list was last cleared, and the summary email.
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  agent TEXT DEFAULT '',
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs (user_id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS notifications_cleared_at BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS summary_every TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS summary_at BIGINT;
ALTER TABLE event_rsvps ADD COLUMN IF NOT EXISTS reminded_at BIGINT;
-- Privacy choices (server/privacy.js): '' is open, else 'members' or 'connections'.
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_scope TEXT DEFAULT '';
CREATE TABLE IF NOT EXISTS user_mutes (
  user_id TEXT NOT NULL,
  other_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, other_id)
);
-- A new email address waiting for its code (server/guard.js). The account
-- keeps its current address until the code comes back.
CREATE TABLE IF NOT EXISTS email_changes (
  user_id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  code_expires BIGINT NOT NULL,
  tries INTEGER DEFAULT 0,
  created_at BIGINT NOT NULL
);
-- Every time a job payment was sent to Paystack (server/payments.js): a card
-- charge or a payment page. All are kept, so money is always matched to its
-- job, whichever one it arrives on.
CREATE TABLE IF NOT EXISTS job_payment_refs (
  reference TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL,
  how TEXT NOT NULL,
  amount BIGINT NOT NULL,
  fee BIGINT NOT NULL,
  status TEXT DEFAULT 'open',
  url TEXT,
  created_at BIGINT NOT NULL,
  closed_at BIGINT
);
CREATE INDEX IF NOT EXISTS job_payment_refs_payment ON job_payment_refs (payment_id);
-- Stripe's own ids for that attempt: its payment page, and the charge.
ALTER TABLE job_payment_refs ADD COLUMN IF NOT EXISTS session_id TEXT;
ALTER TABLE job_payment_refs ADD COLUMN IF NOT EXISTS intent_id TEXT;
`

// ── Roles ────────────────────────────────────────────────────────────
// Owner, admin and moderator are a community's staff: all three can
// moderate. Rank decides who can change whose role.
export const ROLE_RANK = { member: 0, moderator: 1, admin: 2, owner: 3 }
export const STAFF_ROLES = ['owner', 'admin', 'moderator']
export const STAFF_SQL = "('owner', 'admin', 'moderator')"
export const isStaff = (role) => STAFF_ROLES.includes(role)

// Run once per cold start, and only once even if several requests race to
// be first — every caller awaits the same promise.
//
// On Vercel several copies of the server start at once, and each used to
// run the whole SCHEMA at the same moment. Once SCHEMA had UPDATEs and
// ALTERs in it the copies locked each other out ("deadlock detected") and
// every request failed (Oct 28). So now:
//   1. SCHEMA's fingerprint is stored in schema_meta. If the database is
//      already on this version, a cold start skips SCHEMA entirely.
//   2. Otherwise one copy at a time applies it, inside a transaction that
//      holds an advisory lock; the others wait, see the new version, and skip.
const SCHEMA_VERSION = crypto.createHash('sha256').update(SCHEMA).digest('hex').slice(0, 16)
const SCHEMA_LOCK = 7104201
let ready = null
export function init() {
  if (!ready) {
    ready = applySchema().catch((e) => {
      ready = null // let the next request retry
      throw e
    })
  }
  return ready
}

async function applySchema() {
  const client = await whenFree(() => pool.connect())
  const current = async () =>
    (await client.query('SELECT version FROM schema_meta WHERE id = 1')).rows[0]?.version
  try {
    try {
      await client.query('CREATE TABLE IF NOT EXISTS schema_meta (id INTEGER PRIMARY KEY, version TEXT, applied_at BIGINT)')
    } catch (e) {
      // Two copies creating it at the same instant: the other one won.
      if (e.code !== '23505' && e.code !== '42P07') throw e
    }
    if ((await current()) === SCHEMA_VERSION) return
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock($1)', [SCHEMA_LOCK])
    if ((await current()) !== SCHEMA_VERSION) {
      await client.query(SCHEMA)
      await client.query(`INSERT INTO schema_meta (id, version, applied_at) VALUES (1, $1, $2)
        ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, applied_at = EXCLUDED.applied_at`, [SCHEMA_VERSION, Date.now()])
    }
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

// Run several writes as one unit on a single connection, so a failure
// half-way leaves nothing behind (used by the seeder).
export async function transaction(fn) {
  const client = await whenFree(() => pool.connect())
  const runner = {
    get: async (sql, ...a) => (await client.query(toPg(sql), a)).rows[0],
    all: async (sql, ...a) => (await client.query(toPg(sql), a)).rows,
    run: async (sql, ...a) => ({ changes: (await client.query(toPg(sql), a)).rowCount }),
  }
  try {
    await client.query('BEGIN')
    const out = await fn(runner)
    await client.query('COMMIT')
    return out
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

const json = (v, fallback = []) => { try { return JSON.parse(v) } catch { return fallback } }

export function timeAgo(ts) {
  const s = Math.max(1, Math.floor((Date.now() - ts) / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60); if (m < 60) return `${m}m`
  const h = Math.floor(m / 60); if (h < 24) return `${h}h`
  const d = Math.floor(h / 24); if (d < 7) return `${d}d`
  const w = Math.floor(d / 7); if (w < 5) return `${w}w`
  return `${Math.floor(d / 30)}mo`
}

// ── User serialization ───────────────────────────────────────────────
// What location a member has agreed to show others.
export function visibleLocation(row) {
  const privacy = row.privacy || 'city-only'
  if (privacy === 'hidden') return { city: null, area: null }
  if (privacy === 'city-only') return { city: row.city, area: null }
  return { city: row.city, area: row.area } // 'exact', and retired 'neighborhood'
}

// Someone who did anything in the last few minutes counts as active.
export const ACTIVE_WINDOW_MS = 5 * 60 * 1000
export const isActive = (row) => !!row?.last_seen_at && Date.now() - row.last_seen_at < ACTIVE_WINDOW_MS

// ── Citizen levels and badges ────────────────────────────────────────
// Everyone starts as an Explorer (first called New Citizen) (Nuel, Oct 29: "when this
// goes what comes next?"). Points come from taking part; each level is a
// step up the city. The default title follows the level; a title someone
// wrote themselves is left alone.
export const DEFAULT_TITLE = 'New citizen of VOIDAJ'
// The levels themselves are in server/journey-rules.js: founders can change
// them (VOIDAJ Journey, Dec 28).
export { LEVELS }
export const levelTitle = (n) => `${LEVELS[Math.min(Math.max(n || 0, 0), LEVELS.length - 1)].name} of VOIDAJ`

// The top level used to be the end of the road: the bar filled and stayed full
// for good. Past it the ladder keeps going in numbered tiers, so there is
// always a next step to climb.
const PRESTIGE_STEP = 600
const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
  [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
function roman(n) {
  let out = ''
  for (const [v, s] of ROMAN) while (n >= v) { out += s; n -= v }
  return out
}

// A tier at or beyond the last named level: Ambassador, Ambassador II, …
function prestige(tier) {
  const top = LEVELS[LEVELS.length - 1]
  return {
    ...top,
    level: top.level + tier,
    tier: tier + 1,
    at: top.at + tier * PRESTIGE_STEP,
    name: tier === 0 ? top.name : `${top.name} ${roman(tier + 1)}`,
    blurb: top.blurb,
  }
}

// Where a points total sits on the ladder, and what comes next. `next` is
// never null now, so the progress bar always has something to fill toward.
// `invites` is how many counted invites they have, the other way up.
export function ladderFor(points, invites = 0) {
  const top = LEVELS[LEVELS.length - 1]
  const level = LEVELS.findLast((l) => points >= l.at || (l.invites > 0 && invites >= l.invites)) || LEVELS[0]
  if (level.level < top.level) {
    const next = LEVELS[level.level + 1]
    return { level: { ...level, tier: 1 }, next: next.level === top.level ? prestige(0) : { ...next, tier: 1 } }
  }
  const tier = Math.max(0, Math.floor((points - top.at) / PRESTIGE_STEP))
  // Past the top it's points only.
  return { level: prestige(tier), next: { ...prestige(tier + 1), invites: 0 } }
}
// How far along to the next level, by whichever way is closer.
const part = (have, from, to) => (to > from ? (have - from) / (to - from) : 0)
export const ladderProgress = (points, invites, level, next) =>
  Math.round(100 * Math.min(1, Math.max(0, part(points, level.at, next.at), next.invites ? part(invites, level.invites || 0, next.invites) : 0)))

// What each kind of taking part is worth. `verified` is deliberately absent
// while the badge is self-assigned — it was worth 20 points, which anyone
// could help themselves to (see server/verification.js).
// Doing one small thing over and over stops adding up after a while (MOST),
// so points follow taking part and not spam (Nuel, Dec 27).
const MOST = { posts: 60, takes: 100, sparksGiven: 100, looms: 20, communities: 15, jobsPosted: 20 }
const POINTS = { referrals: 10, posts: 5, takes: 2, sparksGiven: 1, sparksGot: 1, looms: 3, communities: 3, communitiesBuilt: 25, eventsHosted: 12, jobsDone: 10, jobsPosted: 4, followers: 1,
  ...(VERIFICATION_IS_REAL ? { verified: 20 } : {}) }

// Badges anyone can earn, and how.
export const ORIGIN_LIMIT = 1000
export const BADGES = [
  // Nuel, Nov 28: "The Origin, Founding 1,000", for the first 1,000 people
  // to join. Demo (seed) accounts never count towards the 1,000.
  { id: 'origin', name: 'The Origin', style: 'origin', how: 'One of the first 1,000 members of VOIDAJ', test: (s) => s.memberNo > 0 && s.memberNo <= ORIGIN_LIMIT },
  { id: 'early-explorer', name: 'Early Explorer', style: 'green', how: 'Joined VOIDAJ in its first year', test: (s) => s.joinedYear <= 2026 },
  // Only a badge once it means something; a self-assigned one claiming
  // "Had your ID checked" would be a false statement on a profile.
  ...(VERIFICATION_IS_REAL ? [{ id: 'verified', name: 'Verified', style: 'blue', how: 'Had your ID checked', test: (s) => s.verified }] : []),
  { id: 'first-post', name: 'First Words', style: 'teal', how: 'Shared your first post', test: (s) => s.posts >= 1 },
  { id: 'top-contributor', name: 'Top Contributor', style: 'silver', how: 'Shared 10 or more posts', test: (s) => s.posts >= 10 },
  { id: 'thinker', name: 'Hot Take', style: 'orange', how: 'Shared 10 or more takes', test: (s) => s.takes >= 10 },
  { id: 'supporter', name: 'Supporter', style: 'red', how: 'Sparked 20 or more posts', test: (s) => s.sparksGiven >= 20 },
  { id: 'connector', name: 'Joined In', style: 'violet', how: 'Joined 3 or more communities', test: (s) => s.communities >= 3 },
  { id: 'community-builder', name: 'Community Builder', style: 'gold', how: 'Started a community on VOIDAJ', test: (s) => s.communitiesBuilt >= 1 },
  { id: 'event-host', name: 'Event Host', style: 'red', how: 'Hosted an event', test: (s) => s.eventsHosted >= 1 },
  { id: 'weaver', name: 'Weaver', style: 'violet', how: 'Loomed 5 posts across VOIDAJ', test: (s) => s.looms >= 5 },
  { id: 'trusted-hand', name: 'Trusted Hand', style: 'orange', how: 'Got hired for a quick job', test: (s) => s.jobsDone >= 1 },
  { id: 'well-known', name: 'Well Known', style: 'gold', how: 'Reached 25 followers', test: (s) => s.followers >= 25 },
  { id: 'recruiter', name: 'Recruiter', style: 'teal', how: 'Brought an active friend to VOIDAJ', test: (s) => s.referrals >= 1 },
  { id: 'ambassador', name: 'Crew Builder', style: 'gold', how: 'Brought 10 active friends to VOIDAJ', test: (s) => s.referrals >= 10 },
]

// Friends someone brought to VOIDAJ (David, Dec 23). Everyone who signed up
// from their invite link has `joined`; only an `active` one counts towards
// levels and unlocks: they've confirmed their email and joined in during
// their first days, as founders set it (VOIDAJ Journey). One that looks like
// the inviter's own second account waits as `checking` until the team has
// looked. That stops a pile of throwaway sign-ups counting.
// Email confirmation only applies where codes can be sent (the same test
// as guard.confirmRequired, repeated here because guard.js imports this file).
export const confirmNeeded = () => !!(process.env.RESEND_API_KEY || '').trim() || process.env.REQUIRE_EMAIL_CONFIRM === '1'
const DID = {
  post: 'EXISTS (SELECT 1 FROM posts x WHERE x.author_id = u.id AND x.hidden = 0 AND x.created_at <= u.created_at + ?)',
  community: 'EXISTS (SELECT 1 FROM memberships x WHERE x.user_id = u.id AND x.created_at <= u.created_at + ?)',
  take: 'EXISTS (SELECT 1 FROM comments x JOIN posts p ON p.id = x.post_id WHERE x.author_id = u.id AND p.author_id <> u.id AND x.hidden = 0 AND x.created_at <= u.created_at + ?)',
  event: "EXISTS (SELECT 1 FROM event_rsvps x WHERE x.user_id = u.id AND x.status = 'going' AND x.created_at <= u.created_at + ?)",
  job: 'EXISTS (SELECT 1 FROM job_interests x WHERE x.user_id = u.id AND x.created_at <= u.created_at + ?)',
}
const invitedBy = batch(async (ids) => {
  const { rules } = await journeySettings(q)
  const does = rules.does.filter((d) => DID[d])
  return listsById(ids, await q.all(`SELECT u.referred_by, u.id, u.email, u.created_at, (u.email_confirmed_at IS NOT NULL OR ?) AS confirmed,
      ${does.map((d) => `(${DID[d]})::int`).join(' + ') || '0'} AS did, c.flags, c.decision, c.reason, c.at AS checked_at
    FROM users u LEFT JOIN invite_checks c ON c.user_id = u.id AND c.inviter_id = u.referred_by
    WHERE u.referred_by = ANY(?) AND u.deleted_at IS NULL AND u.suspended_at IS NULL AND COALESCE(u.is_seed, 0) = 0
    ORDER BY u.created_at DESC`, !confirmNeeded(), ...does.map(() => rules.days * 86400000), ids), 'referred_by')
})
export async function friendsOf(userId) {
  const { rules } = await journeySettings(q)
  const rows = await invitedBy(userId)
  const ready = (r) => r.confirmed && r.did >= rules.need
  // Looked at once, when they'd first count.
  if (rules.check) for (const r of rows) if (r.flags == null && ready(r)) r.flags = await checkInvite(userId, r, rules)
  return rows.map((r) => ({ id: r.id, at: r.created_at, flags: json(r.flags || '[]'), decision: r.decision || '', reason: r.reason || '',
    state: r.decision === 'no' ? 'refused' : !ready(r) ? (Date.now() > r.created_at + rules.days * 86400000 && r.did < rules.need ? 'late' : 'waiting') : r.decision !== 'ok' && json(r.flags || '[]').length ? 'checking' : 'counted' }))
}
// The same inbox written another way: name+2@…, and dots in Gmail.
export const inbox = (email) => {
  const [name = '', host = ''] = String(email || '').toLowerCase().split('@')
  const plain = name.split('+')[0]
  return /^(gmail|googlemail)\.com$/.test(host) ? `${plain.replace(/\./g, '')}@gmail.com` : `${plain}@${host}`
}
const LOCAL = "('', '::1', '127.0.0.1', '::ffff:127.0.0.1')"
async function checkInvite(inviterId, friend, rules) {
  const flags = []
  const others = await q.all('SELECT id, email FROM users WHERE id = ? OR (referred_by = ? AND id <> ?)', inviterId, inviterId, friend.id)
  if (others.some((o) => o.email && inbox(o.email) === inbox(friend.email))) flags.push('inbox')
  if (await q.get(`SELECT 1 AS x FROM login_events a JOIN login_events b ON b.ip = a.ip AND b.user_agent = a.user_agent
    WHERE a.user_id = ? AND b.user_id = ? AND a.ip NOT IN ${LOCAL} AND a.user_agent <> '' LIMIT 1`, friend.id, inviterId)) flags.push('device')
  const { n } = await q.get(`SELECT COUNT(DISTINCT u.id)::int AS n FROM login_events a JOIN login_events b ON b.ip = a.ip JOIN users u ON u.id = b.user_id
    WHERE a.user_id = ? AND a.ip NOT IN ${LOCAL} AND u.referred_by = ? AND ABS(u.created_at - ?) < 86400000`, friend.id, inviterId, friend.created_at)
  if (n >= rules.burst) flags.push('burst')
  const value = JSON.stringify(flags)
  await q.run('INSERT INTO invite_checks (user_id, inviter_id, flags, at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET inviter_id = excluded.inviter_id, flags = excluded.flags', friend.id, inviterId, value, Date.now())
  return value
}
export async function friendCounts(userId) {
  const all = await friendsOf(userId)
  const n = (state) => all.filter((f) => f.state === state).length
  return { joined: all.length, active: n('counted'), checking: n('checking') }
}

// Each count a journey needs, for everyone on the page in one question.
const tally = (from, who, where = '') => batch(async (ids) => counts(await q.all(`SELECT ${who} AS id, COUNT(*)::int AS n FROM ${from} WHERE ${who} = ANY(?) ${where} GROUP BY ${who}`, ids)), zero)
const DONE = {
  posts: tally('posts', 'author_id', 'AND hidden = 0 AND loom_of IS NULL'),
  takes: tally('comments', 'author_id', 'AND hidden = 0'),
  sparksGiven: tally('post_sparks', 'user_id'),
  sparksGot: tally('post_sparks s JOIN posts p ON p.id = s.post_id', 'p.author_id', 'AND s.user_id <> p.author_id'),
  looms: tally('posts', 'author_id', 'AND loom_of IS NOT NULL'),
  communities: tally('memberships', 'user_id'),
  communitiesBuilt: tally('memberships', 'user_id', "AND role = 'owner'"),
  eventsHosted: tally('events', 'creator_id'),
  jobsDone: tally('job_interests', 'user_id', "AND status = 'hired'"),
  jobsPosted: tally('jobs', 'poster_id'),
  followers: tally('follows', 'followee_id'),
}
const badgesMade = batch(async (ids) => listsById(ids, await q.all('SELECT * FROM custom_badges WHERE owner_id = ANY(?) ORDER BY created_at DESC', ids), 'owner_id'))
const achieved = batch(async (ids) => listsById(ids, await q.all('SELECT * FROM journey_earned WHERE user_id = ANY(?) AND revoked_at IS NULL ORDER BY at', ids), 'user_id'))
// Your place in the queue of real members, counting deleted accounts too,
// so a number is never handed out twice.
const placeInQueue = batch(async (ids) => counts(await q.all(`SELECT me.id, COUNT(*)::int AS n FROM users me JOIN users u
  ON COALESCE(u.is_seed, 0) = 0 AND (u.created_at < me.created_at OR (u.created_at = me.created_at AND u.id <= me.id)) WHERE me.id = ANY(?) GROUP BY me.id`, ids)), zero)

export async function journey(row) {
  const id = row.id
  const { achievements, rules } = await journeySettings(q) // the levels too
  const [done, referrals, custom, got, memberNo] = await Promise.all([
    Promise.all(Object.entries(DONE).map(async ([k, count]) => [k, await count(id)])).then(Object.fromEntries),
    friendCounts(id).then((f) => f.active), // active friends only (Dec 23)
    badgesMade(id),
    achieved(id),
    row.is_seed ? 0 : placeInQueue(id),
  ])
  const earnedPoints = got.reduce((sum, g) => sum + g.points, 0)
  const stats = { ...done, referrals,
    verified: !!row.id_verified, memberNo, joinedYear: new Date(row.created_at || Date.now()).getFullYear() }
  const points = Object.entries(POINTS).reduce((sum, [k, w]) => sum + (k === 'verified' ? (stats.verified ? w : 0) : Math.min(stats[k] || 0, MOST[k] ?? Infinity) * w), 0) + earnedPoints
  const { level, next } = ladderFor(points, referrals)
  if ((row.citizen_level ?? 0) !== level.level) {
    await q.run('UPDATE users SET citizen_level = ? WHERE id = ?', level.level, id)
  }
  const hidden = new Set(json(row.hidden_badges))
  const earned = BADGES.filter((b) => b.test(stats)).map(({ test, ...b }) => ({ ...b, earned: true, hidden: hidden.has(b.id),
    ...(b.id === 'origin' ? { how: `Founding member #${memberNo} of the first ${ORIGIN_LIMIT.toLocaleString('en')}` } : {}) }))
  // Each Journey achievement is a badge too (server/journey.js).
  for (const g of got) {
    const a = achievements.find((x) => x.id === g.achievement_id)
    if (a) earned.push({ id: `j-${a.id}`, name: a.name, style: a.style, how: a.how, journey: a.group, earned: true, hidden: hidden.has(`j-${a.id}`) })
  }
  return {
    points, level: { ...level, title: levelTitle(level.level) }, next,
    toNext: Math.max(0, next.at - points),
    invitesToNext: next.invites ? Math.max(0, next.invites - referrals) : null,
    progress: ladderProgress(points, referrals, level, next), inviteDays: rules.days,
    levels: LEVELS, stats,
    badges: earned,
    canMakeBadge: custom.length < (await entitlementsFor(row)).badges,
    custom: custom.map((c) => ({ id: c.id, name: c.name, style: c.style, image: c.image || '', hidden: !!c.hidden, custom: true, how: 'Made by you' })),
    catalog: BADGES.map(({ test, ...b }) => ({ ...b, earned: earned.some((e) => e.id === b.id) })),
  }
}

// Pure — no database access — so it stays synchronous.
// Someone who keeps their profile to members or connections is only a name,
// a username and a photo wherever the reader isn't known; their own page
// asks for the rest with `full` once it has checked (server/privacy.js).
const hideMore = (row) => ({ ...row, privacy: 'hidden', bio: '', interests: '[]', goals: '[]', skills: '[]', portfolio: '[]', socials: '[]', cover: '', gender_public: 0, works_at: '' })
export function publicUser(row, { full = false } = {}) {
  if (!row) return null
  if (row.profile_scope && !full) return publicUser(hideMore(row), { full: true })
  const { gives } = infoOf(row)
  const { online } = readSettings(row).show
  return {
    active: online && isActive(row), lastSeenAt: online ? row.last_seen_at ?? null : null,
    id: row.id, name: row.name, handle: row.handle,
    // Built-in sample accounts, so their pages can ask search engines not to list them.
    ...(row.is_seed ? { sample: true } : {}),
    title: row.title === DEFAULT_TITLE && row.citizen_level ? levelTitle(row.citizen_level) : row.title,
    citizenLevel: row.citizen_level ?? 0,
    // Referral unlocks (server/unlocks.js): the custom title Resident
    // unlocks (only settable once unlocked), and a gold ring round the
    // photo for Connectors.
    customTitle: row.custom_title || '', worksAt: row.works_at || '',
    // A frame from a Journey reward, or the gold ring that comes with Connector.
    ...(frameOf(row) ? { ring: frameOf(row) } : (row.unlock_tier ?? 0) >= 4 ? { ring: 'gold' } : {}),
    ...visibleLocation(row), color: row.color, bio: row.bio,
    interests: json(row.interests), goals: json(row.goals), skills: json(row.skills),
    portfolio: json(row.portfolio),
    socials: json(row.socials),
    photo: row.photo || '', cover: row.cover || '',
    // Only shown when the owner chose to show it.
    gender: row.gender_public ? (row.gender || '') : '',
    idVerified: !!row.id_verified,
    // Badges given when a verification request is approved (dec18.js):
    // 'account', 'business', 'pro:<trade>'. Join date gives the years badge.
    verifiedKinds: json(row.verified_kinds), joinedAt: row.created_at ? Number(row.created_at) : null,
    // The badge or level they chose to show on their photo (PUT /api/me/photo-badge).
    photoBadge: json(row.photo_badge || 'null', null),
    // A paid plan's Plus badge (server/pricing.js). Not a verification.
    ...(activePlan(row).plan && gives.planBadge ? { plus: activePlan(row).plan, plusName: infoOf(row).name } : {}),
    ...(row.card_style && gives.cardStyles ? { look: row.card_style } : {}),
    ...((row.profile_style ?? row.card_style) && gives.profileStyles ? { profileLook: row.profile_style ?? row.card_style } : {}),
    ...(row.decor && gives.decor ? { decor: row.decor } : {}),
    // Country follows the same "hidden" location setting as city.
    country: row.privacy === 'hidden' ? null : (row.country || 'NG'),
  }
}

// Preferences a member can change in Settings. Stored values are merged
// over these, so a new preference needs no migration.
export const DEFAULT_SETTINGS = {
  messages: 'everyone', // who can message you: 'everyone' | 'connections' | 'nobody'
  // When true you are left out of the Find people directory on Quick Jobs and
  // your work skills stay yours alone. Job history has always been private.
  workPrivate: false,
  // Hear about new levels, achievements and rewards (VOIDAJ Journey).
  journeyNews: true,
  // Others don't see your Activity tab unless you switch it on (Nuel, Nov 27).
  activityPublic: false,
  // Who can see and reach you (server/privacy.js). `profile` is 'everyone',
  // 'members' or 'connections'; the rest 'everyone', 'connections' or 'nobody'.
  who: { profile: 'everyone', connect: 'everyone', invites: 'everyone', tags: 'everyone', takes: 'everyone', looms: 'everyone' },
  show: { online: true, receipts: true, connections: true, communities: true, search: true, suggested: true, personal: true, localAds: true },
  notify: { messages: true, jobs: true, community: true, events: true, push: true },
  // Emails you can switch off. News is off until someone asks for it; what an
  // account can't do without (codes, receipts, warnings) isn't listed here.
  email: { jobs: true, posts: true, news: false },
  // What Notifications leaves out (a plan tool, src/noticeKinds.js).
  noticeFilter: { off: [], from: 'everyone', communities: [] },
  // Phone notifications by kind (only what they chose themselves), quiet
  // hours, a pause, the summary email, a sound, and what they've muted
  // (server/alerts.js).
  push: {}, quiet: { on: false, from: '22:00', to: '07:00' }, pauseUntil: 0, summary: 'off', sound: false,
  mute: { communities: [], events: [] },
  reduceMotion: false,
  largeText: false,
  language: 'en',
  theme: 'dark', // 'system' | 'light' | 'dark' — dark by default, like the mockups
  accent: 'mono', // colour theme: 'mono' | 'blue' | 'violet' | 'green' | 'orange' | 'rose'
}
export function readSettings(row) {
  const s = json(row?.settings, {})
  const notify = { ...DEFAULT_SETTINGS.notify, ...(s.notify || {}) }
  // Job emails had no switch of their own until Dec 28: switching jobs off
  // stopped them, and still does until the email switch is touched.
  return { ...DEFAULT_SETTINGS, ...s, notify, who: { ...DEFAULT_SETTINGS.who, ...s.who }, show: { ...DEFAULT_SETTINGS.show, ...s.show }, mute: { ...DEFAULT_SETTINGS.mute, ...s.mute }, email: { ...DEFAULT_SETTINGS.email, jobs: notify.jobs, ...(s.email || {}), summary: !!s.summary && s.summary !== 'off' } }
}

const AGE_ASKED_FROM = Date.UTC(2026, 10, 19, 16, 0, 0)
const num = (v) => Number(v) || 0

// How long a new email address waits for its code before it's forgotten.
export const EMAIL_CHANGE_MS = 24 * 60 * 60 * 1000

// The full "me" object the frontend keeps as the current user.
export async function selfUser(row) {
  if (!row) return null
  const [communities, connections, following, followers, credits, newEmail] = await Promise.all([
    q.all('SELECT community_id AS id, role FROM memberships WHERE user_id = ?', row.id),
    q.all(`SELECT c.other_id FROM connections c JOIN users u ON u.id = c.other_id WHERE c.user_id = ? AND u.deleted_at IS NULL AND ${realUser('u')}`, row.id),
    q.all(`SELECT f.followee_id FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ? AND u.deleted_at IS NULL AND ${realUser('u')}`, row.id),
    q.get(`SELECT COUNT(*)::int AS n FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? AND u.deleted_at IS NULL AND ${realUser('u')}`, row.id),
    q.all("SELECT type, SUM(uses - used)::int AS n FROM journey_grants WHERE user_id = ? AND status = 'active' AND used < uses AND (until IS NULL OR until > ?) GROUP BY type", row.id, Date.now()),
    q.get('SELECT email FROM email_changes WHERE user_id = ? AND created_at > ?', row.id, Date.now() - EMAIL_CHANGE_MS),
  ])
  return {
    ...publicUser(row, { full: true }),
    city: row.city, area: row.area,
    privacy: row.privacy === 'neighborhood' ? 'exact' : row.privacy,
    onboarded: !!row.onboarded,
    communities: communities.map((c) => c.id),
    // Every community you're staff in (owner, admin or moderator).
    moderatorOf: communities.filter((c) => isStaff(c.role)).map((c) => c.id),
    roles: Object.fromEntries(communities.map((c) => [c.id, c.role])),
    connections: connections.map((r) => r.other_id),
    following: following.map((r) => r.followee_id),
    followerCount: followers?.n ?? 0,
    jobSkills: json(row.job_skills),
    // Private to the member themselves — never in publicUser.
    email: row.email, phone: row.phone || '',
    settings: readSettings(row),
    createdAt: row.created_at, profileType: row.profile_type || 'individual',
    gender: row.gender || '', genderPublic: !!row.gender_public,
    isAdmin: !!row.is_admin,
    hasPassword: !!row.password_hash,
    linked: { google: !!row.google_sub, apple: !!row.apple_sub },
    // Asked once, when an account is made (Google and Apple sign-ups don't
    // give a date of birth up front). Accounts that existed before this
    // went live on 19 Nov 2026 are never asked at sign-in, and neither are
    // sample accounts.
    needsAge: !row.birth_date && !row.age_confirmed_at && !row.is_seed && num(row.created_at) >= AGE_ASKED_FROM,
    country: row.country || 'NG',
    features: featuresFor(row.country || 'NG'),
    emailConfirmed: !!row.email_confirmed_at || !!row.is_seed,
    // A new address they've asked for, still waiting for its code.
    emailPending: newEmail?.email || '',
    plan: activePlan(row).plan, planUntil: activePlan(row).until,
    // What the composer and the digital card need to know about the plan.
    chatLook: infoOf(row).gives.chatStyles ? row.chat_style || '' : '', planGives: infoOf(row).gives,
    // Single-use Journey rewards they've claimed, by kind (server/journey.js).
    credits: Object.fromEntries(credits.map((c) => [c.type, c.n])),
  }
}

const usersById = batch(async (ids) => byId(await q.all('SELECT * FROM users WHERE id = ANY(?)', ids)))
// Everyone who asks gets their own copy, so nobody changes someone else's.
export const getUserById = async (id) => {
  if (typeof id !== 'string') return q.get('SELECT * FROM users WHERE id = ?', id)
  const row = await usersById(id)
  return row && { ...row }
}
export const getUserByEmail = (email) => q.get('SELECT * FROM users WHERE email = ?', String(email).toLowerCase())
// Sign in with an email or a username (Nuel, Dec 20). Handles are stored
// with their @, and "nuel" or "@nuel" both work.
export const getUserByLogin = (login) => {
  const v = String(login || '').trim()
  if (v.includes('@') && !v.startsWith('@')) return getUserByEmail(v)
  const handle = '@' + v.replace(/^@+/, '')
  return handle.length > 1 ? q.get('SELECT * FROM users WHERE LOWER(handle) = LOWER(?) AND deleted_at IS NULL', handle) : Promise.resolve(null)
}

// ── Post / comment serialization with live scores ────────────────────
// Everything on a page asks for these at once, and each goes to the database
// as one question (server/batch.js).
const votesOn = Object.fromEntries(['post', 'comment'].map((type) => [type, {
  mine: batch(async (ids, viewer) => counts(await q.all('SELECT target_id AS id, value FROM votes WHERE user_id = ? AND target_type = ? AND target_id = ANY(?)', viewer, type, ids), 'value'), zero),
  score: batch(async (ids) => counts(await q.all('SELECT target_id AS id, SUM(value) AS n FROM votes WHERE target_type = ? AND target_id = ANY(?) GROUP BY target_id', type, ids)), zero),
}]))
const myVote = async (viewerId, type, id) => (viewerId ? votesOn[type].mine(id, viewerId) : 0)
const scoreOf = (type, id) => votesOn[type].score(id)
const takeCount = batch(async (ids, viewer) => counts(await q.all(`SELECT post_id AS id, COUNT(*) AS n FROM comments
  WHERE post_id = ANY(?) AND hidden = 0 AND ${TAKE_SHOWN('comments')} GROUP BY post_id`, ids, viewer, viewer)), zero)
const loomCount = batch(async (ids) => counts(await q.all('SELECT loom_of AS id, COUNT(*) AS n FROM posts WHERE loom_of = ANY(?) AND hidden = 0 GROUP BY loom_of', ids)), zero)
const seenCount = batch(async (ids) => counts(await q.all('SELECT post_id AS id, COUNT(*) AS n FROM post_seen WHERE post_id = ANY(?) GROUP BY post_id', ids)), zero)
const postById = batch(async (ids) => byId(await q.all('SELECT * FROM posts WHERE id = ANY(?)', ids)))
const communityBit = batch(async (ids) => byId(await q.all('SELECT id, name, accent, cover FROM communities WHERE id = ANY(?)', ids)))
const sparkKinds = batch(async (ids) => listsById(ids, await q.all('SELECT post_id, kind, COUNT(*) AS n FROM post_sparks WHERE post_id = ANY(?) GROUP BY post_id, kind', ids), 'post_id'))
const mySpark = batch(async (ids, viewer) => counts(await q.all('SELECT post_id AS id, kind FROM post_sparks WHERE user_id = ? AND post_id = ANY(?)', viewer, ids), 'kind'), () => null)

export const SPARK_KINDS = ['spark', 'insight', 'support', 'fire', 'relate']

// The Sparks on a post: how many of each kind, and which one is yours.
// base_score keeps the demo posts' starting numbers.
async function sparksFor(row, viewerId) {
  const [rows, mine] = await Promise.all([
    sparkKinds(row.id),
    viewerId ? mySpark(row.id, viewerId) : null,
  ])
  const byKind = Object.fromEntries(rows.map((r) => [r.kind, r.n]))
  const total = Math.max(0, (row.base_score || 0) + rows.reduce((n, r) => n + r.n, 0))
  return { total, byKind, mine: mine || null }
}

// A poll's choices with their votes. You see the numbers once you've voted,
// or if it's your own.
export async function pollOf(row, viewerId) {
  const options = json(row.poll)
  if (!options.length) return null
  const votes = await q.all('SELECT choice, COUNT(*)::int AS n, BOOL_OR(user_id = ?) AS mine FROM poll_votes WHERE post_id = ? GROUP BY choice', viewerId || '', row.id)
  const mine = votes.find((v) => v.mine)?.choice ?? null
  const open = mine !== null || viewerId === row.author_id
  return { mine, total: votes.reduce((n, v) => n + v.n, 0), options: options.map((text, i) => ({ text, votes: open ? votes.find((v) => v.choice === i)?.n || 0 : null })) }
}

// A take by someone the post's author restricted is only seen by the two of
// them (server/privacy.js). Takes the viewer's id twice.
export const TAKE_SHOWN = (c) => `(${c}.author_id = ? OR NOT EXISTS (SELECT 1 FROM posts rp JOIN user_mutes rm ON rm.user_id = rp.author_id AND rm.kind = 'restrict'
  WHERE rp.id = ${c}.post_id AND rm.other_id = ${c}.author_id AND rp.author_id <> ?))`
export async function serializePost(row, viewerId, { nested = false } = {}) {
  const [authorRow, takes, score, mine, sparks, looms, original, views] = await Promise.all([
    getUserById(row.author_id),
    takeCount(row.id, viewerId || ''),
    scoreOf('post', row.id),
    myVote(viewerId, 'post', row.id),
    sparksFor(row, viewerId),
    loomCount(row.id),
    // A Loom carries the post it spreads (one level deep).
    row.loom_of && !nested ? postById(row.loom_of) : null,
    seenCount(row.id).catch(zero),
  ])
  const author = publicUser(authorRow) || { id: row.author_id, name: 'Unknown', color: '#888' }
  const community = row.community_id ? await communityBit(row.community_id) : null
  const originalUp = !!original && !original.hidden && original.audience !== 'followers' && await canSeePost(original, viewerId)
  return {
    activeUntil: row.active_until ? Number(row.active_until) : null, archived: Number(row.hidden) === 3,
    id: row.id, communityId: row.community_id, title: row.loom_of && !originalUp ? loomTitle(row.title) : row.title, body: row.body,
    audience: row.audience || 'community', city: row.city || '',
    editedAt: row.edited_at ? Number(row.edited_at) : null,
    location: row.location || '', category: row.category || null, takesOff: !!row.takes_off || !(await allows(authorRow, viewerId, 'takes')), loomOff: row.author_id !== viewerId && readSettings(authorRow).who.looms === 'nobody',
    ...(row.poll ? { poll: await pollOf(row, viewerId) } : {}),
    community: community ? { id: community.id, name: community.name, accent: community.accent, cover: community.cover || '' } : null,
    media: json(row.media), pinned: !!row.pinned, hidden: !!row.hidden, author,
    score: row.base_score + score,
    myVote: mine,
    commentCount: takes, createdAt: row.created_at, ago: timeAgo(row.created_at),
    sparks, loomCount: looms, views: Number(views),
    loomOf: originalUp ? await serializePost(original, viewerId, { nested: true }) : row.loom_of ? { missing: true } : null,
  }
}

export async function serializeComment(row, viewerId) {
  const [authorRow, score, mine] = await Promise.all([
    getUserById(row.author_id),
    scoreOf('comment', row.id),
    myVote(viewerId, 'comment', row.id),
  ])
  const author = publicUser(authorRow) || { id: row.author_id, name: 'Unknown', color: '#888' }
  return {
    id: row.id, postId: row.post_id, parentId: row.parent_id, body: row.hidden ? '' : row.body,
    hidden: !!row.hidden, author,
    score: row.base_score + score,
    myVote: mine,
    createdAt: row.created_at, ago: timeAgo(row.created_at), replies: [],
  }
}

// Build a threaded comment tree, each level sorted best-voted first.
export async function threadForPost(postId, viewerId) {
  // A removed or deleted account's takes aren't shown at all: it's as if
  // they were never there (replies under them move up a level).
  const rows = await q.all(`SELECT c.* FROM comments c JOIN users u ON u.id = c.author_id
    WHERE c.post_id = ? AND u.deleted_at IS NULL AND ${TAKE_SHOWN('c')} ORDER BY c.created_at ASC`, postId, viewerId || '', viewerId || '')
  const blocked = viewerId
    ? new Set((await q.all('SELECT blocked_id AS id FROM user_blocks WHERE blocker_id = ? UNION SELECT blocker_id AS id FROM user_blocks WHERE blocked_id = ?', viewerId, viewerId)).map((r) => r.id))
    : new Set()
  // Takes from someone on either side of a block show as hidden, so replies
  // under them still make sense.
  const serialized = await Promise.all(rows.map(async (r) => {
    const c = await serializeComment(r, viewerId)
    return blocked.has(r.author_id) ? { ...c, body: '', blocked: true } : c
  }))
  const nodes = new Map()
  rows.forEach((r, i) => nodes.set(r.id, serialized[i]))
  const roots = []
  rows.forEach((r) => {
    const node = nodes.get(r.id)
    if (r.parent_id && nodes.has(r.parent_id)) nodes.get(r.parent_id).replies.push(node)
    else roots.push(node)
  })
  const sortRec = (list) => {
    list.sort((a, b) => b.score - a.score || a.createdAt - b.createdAt)
    list.forEach((n) => sortRec(n.replies))
  }
  sortRec(roots)
  return roots
}

const noRows = () => ({ n: 0, avg: 0 })
const communityRating = batch(async (ids) => byId(await q.all('SELECT community_id AS id, COUNT(*) AS n, AVG(stars) AS avg FROM ratings WHERE community_id = ANY(?) GROUP BY community_id', ids)), noRows)
const communityLive = batch(async (ids) => byId(await q.all('SELECT community_id AS id, COUNT(*) AS n FROM live_streams WHERE community_id = ANY(?) AND ended_at IS NULL AND host_seen_at > ? GROUP BY community_id', ids, Date.now() - 180000)), noRows)
const communityMembers = batch(async (ids) => byId(await q.all(`SELECT m.community_id AS id, COUNT(*) AS n FROM memberships m JOIN users u ON u.id = m.user_id
  WHERE m.community_id = ANY(?) AND ${realUser('u')} AND u.deleted_at IS NULL GROUP BY m.community_id`, ids)), noRows)
// What the viewer is to a community: a member, a rater, waiting to be let in.
const myPlace = {
  role: batch(async (ids, viewer) => byId(await q.all('SELECT community_id AS id, role FROM memberships WHERE user_id = ? AND community_id = ANY(?)', viewer, ids))),
  rating: batch(async (ids, viewer) => byId(await q.all('SELECT community_id AS id, stars, review FROM ratings WHERE user_id = ? AND community_id = ANY(?)', viewer, ids))),
  asked: batch(async (ids, viewer) => byId(await q.all('SELECT community_id AS id FROM join_requests WHERE user_id = ? AND community_id = ANY(?)', viewer, ids))),
}
export async function serializeCommunity(row, viewerId) {
  const [membership, agg, liveRow, realMembers, mine, requested] = await Promise.all([
    viewerId
      ? myPlace.role(row.id, viewerId)
      : Promise.resolve(null),
    communityRating(row.id),
    communityLive(row.id),
    // With sample content hidden, the member count is real members only:
    // the stored count includes the sample accounts and made-up numbers.
    samplesShown() ? Promise.resolve(null)
      : communityMembers(row.id),
    viewerId
      ? myPlace.rating(row.id, viewerId)
      : Promise.resolve(null),
    viewerId
      ? myPlace.asked(row.id, viewerId)
      : Promise.resolve(null),
  ])
  return {
    expiresAt: row.expires_at == null ? null : Number(row.expires_at), ended: row.expires_at != null && Number(row.expires_at) <= Date.now(),
    id: row.id, name: row.name, tagline: row.tagline, description: row.description,
    scope: row.scope, city: row.city, accent: row.accent, icon: row.icon, cover: row.cover || '', photo: row.photo || '',
    tags: json(row.tags), rules: json(row.rules), modRules: json(row.mod_rules), memberCount: realMembers ? Number(realMembers.n) : row.member_count, userMade: !!row.created_by,
    category: row.category || null, country: row.country || 'NG',
    createdBy: row.created_by ?? null,
    ...(row.suspended_at ? { suspended: true, suspendedReason: row.suspended_reason || '' } : {}),
    trending: !!row.trending,
    joined: !!membership, role: membership?.role ?? null,
    chatOff: !!row.chat_off, staffPosts: !!row.staff_posts, chatPreview: !row.needs_approval && !row.preview_off && !row.chat_off,
    needsApproval: !!row.needs_approval, requested: !membership && !!requested,
    rating: { avg: Math.round(agg.avg * 10) / 10, count: agg.n, mine: mine?.stars ?? 0 },
    live: liveRow.n > 0,
  }
}

// ── Jobs ─────────────────────────────────────────────────────────────
// Bumped up listings first, the latest bump at the top, then the newest.
export const bumpedFirst = () => `CASE WHEN bumped_until > ${Date.now()} THEN bumped_at ELSE 0 END DESC, created_at DESC`
export const bumpedUntil = (row) => (Number(row.bumped_until) > Date.now() ? Number(row.bumped_until) : null)

const jobInterest = batch(async (ids) => byId(await q.all("SELECT job_id AS id, COUNT(*) AS n, COUNT(*) FILTER (WHERE offer <> '') AS offers FROM job_interests WHERE job_id = ANY(?) GROUP BY job_id", ids)), () => ({ n: 0, offers: 0 }))
const myInterest = batch(async (ids, viewer) => byId(await q.all('SELECT job_id AS id, offer, offer_note FROM job_interests WHERE user_id = ? AND job_id = ANY(?)', viewer, ids)))
// The business a service was posted as, while whoever posted it still owns
// the business or is on its team. Leaving the team takes the name off.
const jobBusiness = batch(async (ids) => new Map((await q.all(`SELECT j.id AS job_id, b.id, b.name FROM jobs j JOIN businesses b ON b.id = j.business_id
  JOIN users o ON o.id = b.owner_id AND o.deleted_at IS NULL AND o.suspended_at IS NULL
  WHERE j.id = ANY(?) AND (b.owner_id = j.poster_id OR EXISTS (SELECT 1 FROM business_team t WHERE t.business_id = b.id AND t.user_id = j.poster_id))`, ids))
  .map((r) => [r.job_id, { id: r.id, name: r.name }])), () => null)
export const businessOfJob = (row) => (row.business_id ? jobBusiness(row.id) : null)

export async function serializeJob(row, viewerId) {
  const isPoster = viewerId && viewerId === row.poster_id
  const [posterRow, interest, mineRow, offers, business] = await Promise.all([
    getUserById(row.poster_id),
    jobInterest(row.id),
    viewerId
      ? myInterest(row.id, viewerId)
      : Promise.resolve(null),
    // The poster sees who offered and for how much.
    isPoster
      ? q.all(`SELECT u.*, ji.offer, ji.offer_note, ji.created_at AS offered_at FROM job_interests ji JOIN users u ON u.id = ji.user_id
          WHERE ji.job_id = ? ORDER BY ji.created_at DESC`, row.id)
      : Promise.resolve(null),
    businessOfJob(row),
  ])
  const poster = publicUser(posterRow) || { id: row.poster_id, name: 'Unknown', color: '#888' }
  return {
    id: row.id, title: row.title, category: row.category, description: row.description,
    area: row.area, city: row.city, budget: row.budget, verifiedOnly: !!row.verified_only,
    verified: !!row.verified || !!posterRow?.id_verified,
    timing: row.timing || 'Flexible', remote: !!row.remote, openToOffers: row.open_to_offers !== 0,
    kind: row.kind === 'service' ? 'service' : 'job', opportunity: row.opportunity || 'paid',
    arrangement: row.arrangement || (row.remote ? 'remote' : 'local'), exchange: row.exchange || '',
    country: row.country || 'NG', currency: row.currency || 'NGN', workerId: row.worker_id || null, statusAt: row.status_at || row.created_at,
    workersNeeded: Math.max(1, Number(row.workers_needed) || 1), groupId: row.group_id || null,
    status: row.status, poster, business, interested: interest.n, offerCount: interest.offers,
    iInterested: !!mineRow, myOffer: mineRow?.offer || '', myOfferNote: mineRow?.offer_note || '',
    offers: offers ? offers.map((o) => ({ user: publicUser(o), offer: o.offer || '', note: o.offer_note || '', ago: timeAgo(o.offered_at) })) : undefined,
    createdAt: row.created_at, ago: timeAgo(row.created_at), bumpedUntil: bumpedUntil(row),
  }
}

// Which messages someone still sees: not ones they deleted for themselves,
// nor anything from before they deleted the chat.
export const SEEN_DM = `created_at > COALESCE((SELECT p.cleared_at FROM chat_prefs p WHERE p.user_id = ? AND p.kind = 'dm' AND p.chat_id = CASE WHEN from_id = ? THEN to_id ELSE from_id END), 0)
  AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.kind = 'dm' AND h.message_id = dm_messages.id AND h.user_id = ?)`
export const SEEN_GROUP = `created_at > COALESCE((SELECT p.cleared_at FROM chat_prefs p WHERE p.user_id = ? AND p.kind = 'group' AND p.chat_id = chat_messages.chat_id), 0)
  AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.kind = 'group' AND h.message_id = chat_messages.id AND h.user_id = ?)`
// What a chat list shows for the newest message.
export const lastLine = (m) => (m?.deleted_at ? 'Message deleted' : m?.body || mediaLabel(m?.media))

// ── Chats (group chats, distinct from public Communities) ─────────────
export async function serializeChat(row, viewerId) {
  const [countRow, memberRow, last] = await Promise.all([
    q.get('SELECT COUNT(*) AS n FROM chat_members WHERE chat_id = ?', row.id),
    viewerId
      ? q.get('SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?', row.id, viewerId)
      : Promise.resolve(null),
    q.get(`SELECT body, media, created_at, deleted_at FROM chat_messages WHERE chat_id = ? AND ${SEEN_GROUP} ORDER BY created_at DESC LIMIT 1`, row.id, viewerId || '', viewerId || ''),
  ])
  return {
    id: row.id, name: row.name, description: row.description, communityId: row.community_id, eventId: row.event_id || null,
    accent: row.accent, memberCount: countRow.n, joined: !!memberRow, createdAt: row.created_at,
    // What's said in a room is only for the people in it.
    lastMessage: last && memberRow ? lastLine(last) : null, lastAt: last?.created_at ?? row.created_at,
  }
}

export async function serializeChatMessage(row) {
  const author = publicUser(await getUserById(row.sender_id)) || { id: row.sender_id, name: 'Unknown', color: '#888' }
  return { id: row.id, chatId: row.chat_id, body: row.body, media: json(row.media), author, createdAt: row.created_at, ago: timeAgo(row.created_at) }
}

// Pure — no database access.
export function serializeDm(row) {
  return {
    id: row.id, fromId: row.from_id, toId: row.to_id, body: row.body, media: json(row.media),
    context: row.context ? json(row.context, null) : null,
    createdAt: row.created_at, ago: timeAgo(row.created_at), read: !!row.read,
    // Disappearing messages: when it goes for good.
    expiresAt: row.expires_at ? Number(row.expires_at) : null,
  }
}

// What an inbox shows for a message that is only an attachment.
export function mediaLabel(media) {
  const list = json(media)
  if (!list.length) return ''
  const kinds = new Set(list.map((m) => m.kind))
  if (kinds.has('audio')) return 'Voice message'
  if (kinds.has('video')) return 'Video'
  return list.length > 1 ? `${list.length} photos` : 'Photo'
}

// ── Ads ──────────────────────────────────────────────────────────────
// Pure — no database access.
export function serializeEvent(row) {
  return {
    id: row.id, communityId: row.community_id, creatorId: row.creator_id,
    title: row.title, date: row.date, time: row.time, venue: row.venue,
    description: row.description, attending: row.attending, cover: row.cover || '', coverFit: row.cover_fit === 'contain' ? 'contain' : 'cover',
    ...(row.suspended_at ? { suspended: true, suspendedReason: row.suspended_reason || '' } : {}),
    audience: row.audience || 'community', city: row.city || '',
    category: row.category || null, format: row.format || 'in-person', capacity: row.capacity ?? null,
    country: row.country || 'NG', timezone: row.timezone || 'Africa/Lagos', inviteOnly: !!row.invite_only,
    endTime: row.end_time || '', paid: !!row.paid,
    updatedAt: row.updated_at || null, createdAt: row.created_at == null ? null : Number(row.created_at),
    lat: row.lat ?? null, lon: row.lon ?? null,
    expiresAt: row.expires_at == null ? null : Number(row.expires_at), ended: row.expires_at != null && Number(row.expires_at) <= Date.now(),
  }
}

export function serializeAd(row) {
  return {
    id: row.id, businessName: row.business_name, tagline: row.tagline,
    ctaLabel: row.cta_label, accent: row.accent, emoji: row.emoji,
    city: row.city || 'Lagos', reach: row.reach || 'local', country: row.country || '', region: row.region || '', days: row.days || null, size: row.size || '', details: row.details || '',
    logo: row.logo || '', cover: row.cover || '', video: row.video || '', link: row.link || '', status: row.status || 'live',
    active: !!row.active, ownerId: row.owner_id, createdAt: row.created_at, endsAt: row.ends_at ? Number(row.ends_at) : null,
  }
}

export const parseJson = json
export default q

// ── How long something stays up ──────────────────────────────────────
// Nuel, Nov 21: "People can choose how long they want a community or event
// before it goes down." Communities run from the day they start; an event
// stays up for the chosen time after its date. No choice means no end.
const DAY = 24 * 60 * 60 * 1000
export const KEEP_UP = { '1w': 7, '1m': 30, '3m': 90, '6m': 180, '1y': 365 }
export function expiryFor(choice, fromMs = Date.now()) {
  const days = KEEP_UP[choice]
  return days ? fromMs + days * DAY : null
}
