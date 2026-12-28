// ── ID verification, checked by a person ─────────────────────────────
// A member sends a short face video (Dec 20; before that, a photo of an
// official ID and a selfie holding it). Someone on the VOIDAJ team looks at it on the Admin page and approves or
// rejects. Approving is the only thing that sets users.id_verified.
//
// The photos are kept only while the check is waiting. The moment it is
// decided, both are wiped from the database and only the outcome stays
// (who, when, which kind of document, approved or not, and why not). We
// don't keep copies of people's IDs.
//
// Photos live in Postgres (not the public covers bucket): they are small
// JPEGs the browser has already shrunk, there is at most one waiting check
// per person, and they are deleted on review.
import crypto from 'crypto'
import q, { publicUser, getUserById, transaction } from './db.js'
import { requireAuth } from './auth.js'
import { onCron } from './payments.js'
import * as guard from './guard.js'
import { twoStepPassed } from './dec18.js'

const now = () => Date.now()

// Nuel, Dec 5: ID photos shouldn't sit in the database as plain images.
// While a check waits, both photos are stored encrypted (AES-256-GCM) with
// ID_PHOTO_KEY (set it on Vercel; falls back to a key derived from
// JWT_SECRET). Reading the database alone shows only scrambled text.
const KEY = crypto.createHash('sha256').update(String(process.env.ID_PHOTO_KEY || `id-photos:${process.env.JWT_SECRET || 'voidaj-dev-secret-change-me'}`)).digest()
export function seal(text) {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv)
  const data = Buffer.concat([c.update(String(text), 'utf8'), c.final()])
  return `enc:v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${data.toString('base64')}`
}
export function unseal(stored) {
  if (!stored || !String(stored).startsWith('enc:v1:')) return stored || null // older, unencrypted rows
  try {
    const [, , iv, tag, data] = String(stored).split(':')
    const d = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(iv, 'base64'))
    d.setAuthTag(Buffer.from(tag, 'base64'))
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8')
  } catch { return null }
}

// A check waits until someone reviews it, however long that takes (David,
// Dec 27; it used to be deleted after 14 days). So nobody is left hanging,
// the team is emailed once a day while anything has waited over a day.
const REMIND_AFTER = 24 * 3600 * 1000
export async function remindAboutChecks() {
  const w = await q.get(`SELECT COUNT(*)::int AS n, MIN(created_at) AS oldest, MAX(COALESCE(reminded_at, 0)) AS told FROM id_checks WHERE status = 'pending'`)
  if (!w.n || Number(w.oldest) > now() - REMIND_AFTER || Number(w.told) > now() - REMIND_AFTER) return 0
  await q.run("UPDATE id_checks SET reminded_at = ? WHERE status = 'pending'", now())
  const days = Math.floor((now() - Number(w.oldest)) / (24 * 3600 * 1000))
  await guard.sendMail(teamEmail(), `${w.n} ID ${w.n === 1 ? 'check is' : 'checks are'} waiting on VOIDAJ`,
    `${w.n} ${w.n === 1 ? 'person is' : 'people are'} waiting for their ID check. The oldest was sent ${days} ${days === 1 ? 'day' : 'days'} ago.\n\nReview them in Admin → Safety → ID checks.`).catch(() => {})
  return w.n
}
onCron(remindAboutChecks)
const teamEmail = () => (process.env.TEAM_NOTIFY_EMAIL || process.env.ADS_NOTIFY_EMAIL || '').trim() || 'hello@voidaj.com'
const err = (res, code, msg) => res.status(code).json({ error: msg })

export const DOC_TYPES = {
  // Nuel, Dec 20: ID documents are paused. A short face video turning
  // up, down, left and right is checked by a person instead.
  liveness: 'Liveness check',
  nin: 'NIN slip or card',
  passport: 'International passport',
  drivers: 'Driver’s licence',
  voters: 'Voter’s card',
}
// The liveness video: webm or mp4, a few seconds long.
const MAX_VIDEO = 8 * 1024 * 1024
function livenessVideo(dataUrl) {
  const m = /^data:(video\/(?:webm|mp4|quicktime))(?:;[^,]*?)?;base64,([A-Za-z0-9+/=]+)$/i.exec(String(dataUrl || ''))
  if (!m) throw new Error('Record the short video first.')
  const n = Math.floor(m[2].length * 3 / 4)
  if (n > MAX_VIDEO) throw new Error('That video is too long. Keep it to about 8 seconds.')
  if (n < 20 * 1024) throw new Error('That video is too short. Try again.')
  return dataUrl
}

// What the member sees about their own check.
const mine = (c) => c && ({
  id: c.id, reference: String(c.id).replace(/^idc-/, 'VJ-').toUpperCase(), status: c.status, docType: c.doc_type, docLabel: DOC_TYPES[c.doc_type] || c.doc_type,
  reason: c.reason || '', submittedAt: c.created_at, reviewedAt: c.reviewed_at,
})

export const latestCheck = (userId) =>
  q.get('SELECT * FROM id_checks WHERE user_id = ? ORDER BY created_at DESC LIMIT 1', userId)

// Admins only, and only after the emailed code, like the rest of the
// dashboard (David, Dec 23: face videos could be watched without it).
const requireAdmin = (req, res) => {
  if (!req.userRow?.is_admin) { err(res, 403, 'Admins only.'); return false }
  if (!twoStepPassed(req)) { res.status(403).json({ error: 'Confirm the code we emailed you first.', code: 'two_step' }); return false }
  return true
}

export function idCheckRoutes(app) {
  app.get('/api/verification', requireAuth, async (req, res) => {
    res.json({ check: mine(await latestCheck(req.userId)), verified: !!req.userRow.id_verified, docTypes: DOC_TYPES })
  })

  app.post('/api/verification', requireAuth, guard.requireConfirmed, async (req, res) => {
    const u = req.userRow
    if (u.id_verified) return err(res, 400, 'You’re already verified.')
    if (!(await guard.writeGuard(req, res))) return
    const last = await latestCheck(u.id)
    if (last?.status === 'pending') return err(res, 400, 'Your check is already waiting to be reviewed.')
    // Three tries a day is plenty for someone retaking a blurry photo.
    const recent = await q.get('SELECT COUNT(*)::int AS n FROM id_checks WHERE user_id = ? AND created_at > ?', u.id, now() - 24 * 3600 * 1000)
    if ((recent?.n || 0) >= 3) return err(res, 429, 'You’ve sent your ID three times today. Try again tomorrow.')

    const b = req.body || {}
    const docType = String(b.docType || '')
    if (docType !== 'liveness') return err(res, 400, 'ID photos are paused. Use the liveness check instead.')
    const legalName = String(b.legalName || '').trim().replace(/\s+/g, ' ').slice(0, 100)
    if (legalName.length < 3) return err(res, 400, 'Type your full name.')
    if (!b.consent) return err(res, 400, 'Tick the box to agree to the check.')
    let document = null, selfie
    try { selfie = livenessVideo(b.video) } catch (e) { return err(res, 400, e.message) }

    const id = `idc-${crypto.randomUUID().slice(0, 12)}`
    await q.run(`INSERT INTO id_checks (id, user_id, doc_type, legal_name, document, selfie, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`, id, u.id, docType, seal(legalName), document, seal(selfie), now())
    res.json({ check: mine(await latestCheck(u.id)) })
  })

  // Waiting checks first, photos included only for waiting ones.
  app.get('/api/admin/verifications', requireAuth, async (req, res) => {
    if (!requireAdmin(req, res)) return
    const rows = await q.all(`SELECT * FROM id_checks ORDER BY (status = 'pending') DESC,
      CASE WHEN status = 'pending' THEN created_at END ASC, created_at DESC LIMIT 100`)
    res.json({
      checks: await Promise.all(rows.map(async (c) => {
        const who = await getUserById(c.user_id)
        return {
          ...mine(c), legalName: c.status === 'pending' ? unseal(c.legal_name) || '' : '',
          document: c.status === 'pending' ? unseal(c.document) : null,
          selfie: c.status === 'pending' ? unseal(c.selfie) : null,
          user: who ? { ...publicUser(who), email: who.email || '', birthDate: who.birth_date || '' } : null,
          reviewer: c.reviewer_id ? publicUser(await getUserById(c.reviewer_id)) : null,
        }
      })),
    })
  })

  app.post('/api/admin/verifications/:id', requireAuth, async (req, res) => {
    if (!requireAdmin(req, res)) return
    const c = await q.get('SELECT * FROM id_checks WHERE id = ?', String(req.params.id).slice(0, 40))
    if (!c) return err(res, 404, 'Check not found.')
    if (c.status !== 'pending') return err(res, 400, 'This check has already been decided.')
    const approve = req.body?.decision === 'approve'
    const reason = String(req.body?.reason || '').trim().slice(0, 300)
    if (!approve && reason.length < 3) return err(res, 400, 'Say why, so they know what to fix.')
    await transaction(async (t) => {
      // The photos and the typed name go as soon as it's decided.
      await t.run(`UPDATE id_checks SET status = ?, reason = ?, reviewer_id = ?, reviewed_at = ?,
        document = NULL, selfie = NULL, legal_name = NULL WHERE id = ?`,
        approve ? 'approved' : 'rejected', approve ? '' : reason, req.userId, now(), c.id)
      if (approve) await t.run('UPDATE users SET id_verified = 1, verified_at = ? WHERE id = ?', now(), c.user_id)
    })
    const who = await getUserById(c.user_id)
    res.json({ ok: true, user: who ? publicUser(who) : null })
  })

  // Take a badge away (a fake that slipped through, or on request).
  app.post('/api/admin/verifications/revoke/:userId', requireAuth, async (req, res) => {
    if (!requireAdmin(req, res)) return
    await q.run('UPDATE users SET id_verified = 0, verified_at = NULL WHERE id = ?', String(req.params.userId).slice(0, 80))
    res.json({ ok: true })
  })
}

// Used when an account is deleted.
export const deleteChecksFor = (t, userId) => t.run('DELETE FROM id_checks WHERE user_id = ?', userId)

