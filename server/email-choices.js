// ── Which emails someone wants (Nuel, Dec 27: notification preferences) ──
// Three kinds can be switched off, in Settings → Notifications or from the
// link at the bottom of the email. News is off until someone turns it on.
// Everything else VOIDAJ sends is something an account can't do without
// (codes, receipts, refunds, warnings, a job you're part of) and has no switch.
import crypto from 'crypto'
import express from 'express'
import q, { getUserById, readSettings } from './db.js'
import { emailKindOn } from './alerts.js'

export const EMAIL_KINDS = { jobs: 'interest in your jobs and services', posts: 'your posts and schedule', news: 'news and offers', summary: 'what you missed' }
const sign = (userId, kind) => crypto.createHmac('sha256', process.env.JWT_SECRET || 'voidaj-dev-secret-change-me').update(`email-off:${userId}:${kind}`).digest('hex').slice(0, 32)

export const offLink = (userId, kind) => `https://voidaj.com/api/email/off?u=${encodeURIComponent(userId)}&k=${kind}&t=${sign(userId, kind)}`
// Paused accounts only get what they can't do without.
export const wantsEmail = (user, kind) => !!user?.email && !user.deleted_at && !user.suspended_at && (!kind || (emailKindOn(kind) && readSettings(user).email[kind] === true))
// Lets a mail app show its own "Unsubscribe" button.
export const offHeaders = (userId, kind) => ({ 'List-Unsubscribe': `<${offLink(userId, kind)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' })

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{margin:0;background:#f4f4f6;color:#111114;font:16px/1.5 -apple-system,'Segoe UI',Roboto,Arial,sans-serif}main{max-width:420px;margin:12vh auto;background:#fff;border:1px solid #e6e6ea;border-radius:14px;padding:32px 28px}h1{font-size:22px;margin:0 0 12px}button{background:#111114;color:#fff;border:0;border-radius:999px;padding:12px 24px;font:inherit;font-weight:700;cursor:pointer}a{color:inherit}</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`

export function emailChoiceRoutes(app) {
  const who = async (req) => {
    const u = String(req.query.u || '').slice(0, 60)
    const k = String(req.query.k || '')
    const t = Buffer.from(String(req.query.t || ''))
    const good = Buffer.from(sign(u, k))
    if (!(k in EMAIL_KINDS) || t.length !== good.length || !crypto.timingSafeEqual(t, good)) return null
    const row = await getUserById(u)
    return row && !row.deleted_at ? { row, k } : null
  }
  const old = (res) => res.status(400).send(page('This link doesn’t work', '<p>Sign in and open <a href="/settings/notifications">Settings → Notifications</a> to choose your emails.</p>'))
  // Opening the link only asks: mail apps open links by themselves to check them.
  app.get('/api/email/off', async (req, res) => {
    const x = await who(req)
    if (!x) return old(res)
    res.send(page('Stop these emails?', `<p>You won’t get emails about ${EMAIL_KINDS[x.k]} any more. Receipts, codes and messages about your account still come.</p><form method="post"><button>Stop these emails</button></form>`))
  })
  app.post('/api/email/off', express.urlencoded({ extended: false }), async (req, res) => {
    const x = await who(req)
    if (!x) return old(res)
    let saved = {}
    try { saved = JSON.parse(x.row.settings || '{}') } catch { /* start again */ }
    if (x.k === 'summary') await q.run("UPDATE users SET settings = ?, summary_every = '' WHERE id = ?", JSON.stringify({ ...saved, summary: 'off' }), x.row.id)
    else await q.run('UPDATE users SET settings = ? WHERE id = ?', JSON.stringify({ ...saved, email: { ...(saved.email || {}), [x.k]: false } }), x.row.id)
    res.send(page('Done', `<p>We won’t email you about ${EMAIL_KINDS[x.k]}. You can change this in <a href="/settings/notifications">Settings → Notifications</a>.</p>`))
  })
}
