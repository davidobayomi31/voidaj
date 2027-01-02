// ── Authentication ───────────────────────────────────────────────────
// Email + password accounts. Passwords are bcrypt-hashed; sessions are a
// signed JWT delivered in an httpOnly cookie so the token is never exposed
// to page JavaScript.
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { getUserById } from './db.js'

const SECRET = process.env.JWT_SECRET || 'voidaj-dev-secret-change-me'
const COOKIE = 'is_token'
const MAX_AGE = 30 * 24 * 3600 * 1000 // 30 days
const IS_PRODUCTION = !!process.env.VERCEL || process.env.NODE_ENV === 'production'

export const hashPassword = (pw) => bcrypt.hashSync(pw, 10)
// Accounts made with Google or Apple have no password hash: nothing matches.
export const checkPassword = (pw, hash) => !!hash && bcrypt.compareSync(pw, hash)

// `version` is the user's token_version: raising it in the database signs
// out every session issued before (Settings → Security → sign out others).
export function issueSession(res, userId, version = 0) {
  const token = jwt.sign({ uid: userId, v: version || 0 }, SECRET, { expiresIn: '30d' })
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', maxAge: MAX_AGE, path: '/',
    // Over HTTPS the session cookie should never be sent in the clear.
    // Local development is plain http://localhost, where Secure would stop
    // the cookie being stored at all.
    secure: IS_PRODUCTION,
  })
}

// Which button this browser last signed in with ('email', 'google' or
// 'apple'), for the "Last used" tag. The page reads it, and it stays after
// signing out, which is when it's needed.
export function rememberSignIn(res, method) {
  res.cookie('voidaj_last_signin', method, { sameSite: 'lax', maxAge: 365 * 24 * 3600 * 1000, path: '/', secure: IS_PRODUCTION })
}

export function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/' })
}

// Away too long → sign in again (Nuel, Dec 1: "force login after being
// away from the platform"). Anyone signed in is marked as seen at least
// once a minute (server/index.js), so a session whose owner hasn't been
// around for this long is ended and the cookie cleared. AWAY_SIGNOUT_DAYS
// changes it; 0 switches it off.
const awayDays = Number(process.env.AWAY_SIGNOUT_DAYS ?? 7)
export const AWAY_SIGNOUT_MS = awayDays > 0 ? awayDays * 24 * 3600 * 1000 : 0
// Signing in counts as being here. `signedInAt` is when this session was
// made: without it, someone away for over a week signed in, still looked
// "away" on the very next request, and was signed out again every time
// (found Dec 24).
export const awayTooLong = (row, signedInAt = 0, at = Date.now()) => !!AWAY_SIGNOUT_MS && !!row?.last_seen_at
  && at - Math.max(Number(row.last_seen_at), signedInAt || 0) > AWAY_SIGNOUT_MS
// A session used after this long gets a fresh 30 days (GET /api/auth/me), so
// someone who is here often is never signed out by the cookie running out.
const RENEW_AFTER_MS = 24 * 3600 * 1000

// Populate req.userRow (or null) from the session cookie on every request.
export async function attachUser(req, res, next) {
  req.userRow = null
  req.userId = null
  const token = req.cookies?.[COOKIE]
  if (token) {
    try {
      const { uid, v = 0, iat = 0 } = jwt.verify(token, SECRET)
      const row = await getUserById(uid)
      // A suspended account is signed out (server/admin-safety.js).
      if (row && !row.deleted_at && !row.suspended_at && (row.token_version || 0) === v) {
        if (awayTooLong(row, iat * 1000)) clearSession(res)
        else { req.userRow = row; req.userId = uid; req.sessionIsOld = Date.now() - iat * 1000 > RENEW_AFTER_MS }
      }
    } catch { /* invalid/expired token → treated as logged out */ }
  }
  next()
}

// `code: 'signed_out'` lets the app tell "your session has ended" apart from
// other 401s (a wrong password), so it can show the signed-out screens
// instead of leaving a page that still looks signed in (src/state.jsx).
export function requireAuth(req, res, next) {
  if (!req.userId) return res.status(401).json({ error: 'Sign in to do that.', code: 'signed_out' })
  next()
}
