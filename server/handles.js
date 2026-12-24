// ── Usernames (@handles) ────────────────────────────────────────────
// A username is how people find, mention and link to someone
// (voidaj.com/u/<name>, and the QR on their VOIDAJ ID points at it), so two
// people must never share one. It used to be made from the first name alone,
// so every "Grace" became @grace. Now the automatic one is made unique:
//   @grace  →  @grace_ojion  →  @grace_ojion2  →  @grace_ojion3 …
// and the database refuses a second one regardless of capitals
// (server/db.js: users_handle_unique).
import crypto from 'crypto'
import q from './db.js'
import { usernameBlocked } from './content-filter.js'

// 3 to 20 letters, numbers, underscores and full stops (Nuel, Dec 4). A full
// stop sits between two other characters, never first, last or doubled, so
// "@ada." at the end of a sentence still means @ada.
export const USERNAME_RE = /^(?=.{3,20}$)[a-z0-9_]+(\.[a-z0-9_]+)*$/
export const USERNAME_RULE = '3–20 letters, numbers, underscores or full stops (a full stop can’t be first, last or doubled)'
// How often a member can change their own username (Nuel, Dec 4: "allow
// users to change their usernames, with reasonable limits").
export const CHANGE_LIMIT = { max: 3, days: 30 }

// When this member can next change their username, or 0 if they can now.
export async function nextChangeAt(userId, t = Date.now()) {
  const span = CHANGE_LIMIT.days * 86400000
  const rows = await q.all(`SELECT created_at FROM handle_history WHERE user_id = ? AND actor_id = ? AND action = 'changed' AND created_at > ?
    ORDER BY created_at DESC LIMIT ?`, userId, userId, t - span, CHANGE_LIMIT.max)
  return rows.length < CHANGE_LIMIT.max ? 0 : Number(rows[rows.length - 1].created_at) + span
}

// Letters and digits only, accents removed ("Zoë" → "zoe").
const clean = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')
const fit = (s) => (s.length < 3 ? (s + '000').slice(0, 3) : s.slice(0, 20))

export async function usernameTaken(h, exceptId = null) {
  const handle = `@${String(h).toLowerCase()}`
  const row = exceptId
    ? await q.get('SELECT 1 FROM users WHERE LOWER(handle) = ? AND id <> ? LIMIT 1', handle, exceptId)
    : await q.get('SELECT 1 FROM users WHERE LOWER(handle) = ? LIMIT 1', handle)
  return !!row
}

// ── Reserved usernames (Nuel, Nov 27) ───────────────────────────────
// Names nobody can claim at sign-up: they'd let someone pass as staff or as
// VOIDAJ itself, or interfere with how the platform works. The team can
// add more from Admin → Usernames (reserved_handles); these are built in.
export const RESTRICTED = [
  'admin', 'administrator', 'root', 'system', 'support', 'help', 'helpdesk', 'verified', 'verify', 'security',
  'official', 'everyone', 'here', 'all', 'staff', 'team', 'moderator', 'mod', 'mods', 'owner', 'founder', 'ceo',
  'voidaj', 'voidajhq', 'voidajteam', 'voidajsupport', 'voidajofficial', 'voidajverify',
  'api', 'app', 'www', 'mail', 'email', 'noreply', 'null', 'undefined', 'anonymous', 'unknown', 'deleted',
  'settings', 'privacy', 'terms', 'legal', 'billing', 'payments', 'abuse', 'report', 'reports', 'safety', 'trust',
  'home', 'explore', 'chats', 'chat', 'jobs', 'quickjobs', 'events', 'communities', 'businesses', 'badges', 'hub',
]
// Words that may not appear anywhere in a username, even with extra
// letters or look-alike digits around them ("v0idaj_support", "the_admin").
const PROTECTED_WORDS = ['voidaj', 'admin', 'moderator', 'official', 'verified', 'support']
const LOOKALIKE = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's' }
export const skeleton = (h) => String(h || '').toLowerCase().replace(/^@/, '').replace(/[0-9@$]/g, (c) => LOOKALIKE[c] ?? c).replace(/[^a-z]/g, '').replace(/l/g, 'i')

// Why a username can't be claimed by this person, or '' if it can.
export async function reservedReason(h, userId = null) {
  const name = String(h || '').toLowerCase().replace(/^@/, '')
  const row = await q.get('SELECT category, assigned_to FROM reserved_handles WHERE handle = ?', name)
  if (row) return row.assigned_to && row.assigned_to === userId ? '' : 'That username is reserved.'
  if (RESTRICTED.includes(name)) return 'That username is reserved.'
  if (usernameBlocked(name)) return 'That username has language VOIDAJ doesn’t allow.'
  const sk = skeleton(name)
  if (PROTECTED_WORDS.some((w) => sk.includes(skeleton(w)))) return 'That username is too close to an official VOIDAJ name.'
  return ''
}

// The first free username for this name, with the "@".
export async function uniqueHandle(name) {
  const parts = String(name || '').trim().split(/\s+/).map(clean).filter(Boolean)
  const first = parts[0] || 'member'
  const last = parts.length > 1 ? parts[parts.length - 1] : ''
  const bases = [fit(first)]
  if (last) bases.push(fit(`${first}_${last}`))
  const free = async (h) => !(await usernameTaken(h)) && !(await reservedReason(h))
  for (const b of bases) if (await free(b)) return `@${b}`
  const root = bases[bases.length - 1].slice(0, 17)
  for (let n = 2; n < 1000; n++) {
    const h = `${root}${n}`
    if (await free(h)) return `@${h}`
  }
  return `@member${crypto.randomInt(100000, 999999)}`
}

// Same name, different people, and two sign-ups at the same instant can
// still pick the same free username. The database refuses the second, and
// this tries again with the next one.
export const isHandleClash = (e) => e?.code === '23505' && String(e.constraint || '').includes('handle')

// "toronto" and "TORONTO" become "Toronto"; anything already mixed
// ("McLean", "São Paulo") is left as typed.
export function tidyCity(v) {
  const t = String(v || '').trim().replace(/\s+/g, ' ').slice(0, 60)
  if (!t || (t !== t.toLowerCase() && t !== t.toUpperCase())) return t
  return t.toLowerCase().replace(/(^|[\s\-'’.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
}
