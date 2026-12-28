// ── Suspend, ban and take down (Nuel, Dec 3) ─────────────────────────
// "Suspending accounts ... Or if I want to take down something ... if I tap
// delete ... the email or username should be blacklisted."
//
// - Suspend: reversible. The person can't sign in (their open sessions end),
//   and their profile, posts, takes and open jobs are hidden from everyone.
//   Unsuspending puts back exactly what suspending hid.
// - Ban: removes the account (as Remove does) and blocks its email and
//   username from being used again. A ban can be lifted from the Bans list.
// - Take down: an admin hides one post, or takes one event off the lists.
// Admins can't be suspended or banned (take their admin role away first),
// and every action goes in the audit log.

// Hidden by a suspension, so lifting it only brings back what it hid
// (posts and takes a moderator removed stay removed).
export const HIDDEN_BY_SUSPENSION = 2
// 3 is archived (dec18.js); 4 is hidden because its community is suspended.
export const HIDDEN_WITH_COMMUNITY = 4

export async function isBannedEmail(q, email) {
  if (!email) return false
  return !!(await q.get('SELECT 1 FROM banned_emails WHERE email = ?', String(email).trim().toLowerCase()).catch(() => null))
}

export function adminSafetyRoutes(app, { q, requireAuth, requireAdmin, err, audit, eraseAccount, removeOwnedContent, publicUser, getUserById }) {
  const now = () => Date.now()
  const why = (req) => { const r = String(req.body?.reason || '').trim().slice(0, 200); return r ? `: ${r}` : '' }
  const target = async (req, res) => {
    const row = await getUserById(req.params.id)
    if (!row || row.deleted_at) { err(res, 404, 'Account not found.'); return null }
    if (row.is_admin) { err(res, 400, 'Take away their admin role first.'); return null }
    if (row.id === req.userId) { err(res, 400, 'You can’t do that to your own account.'); return null }
    return row
  }

  app.post('/api/admin/users/:id/suspend', requireAuth, requireAdmin, async (req, res) => {
    const row = await target(req, res); if (!row) return
    if (row.suspended_at) return res.json({ ok: true, suspended: true })
    const reason = String(req.body?.reason || '').trim().slice(0, 200)
    // Raising token_version ends every session they have open.
    await q.run('UPDATE users SET suspended_at = ?, suspended_reason = ?, suspended_by = ?, token_version = COALESCE(token_version, 0) + 1 WHERE id = ?', now(), reason, req.userId, row.id)
    await q.run('UPDATE posts SET hidden = ? WHERE author_id = ? AND COALESCE(hidden, 0) = 0', HIDDEN_BY_SUSPENSION, row.id)
    await q.run('UPDATE comments SET hidden = ? WHERE author_id = ? AND COALESCE(hidden, 0) = 0', HIDDEN_BY_SUSPENSION, row.id)
    await q.run("UPDATE jobs SET status = 'suspended' WHERE poster_id = ? AND status = 'open'", row.id)
    await audit(q, req, 'member.suspended', `${row.name} (${row.id})${reason ? `: ${reason}` : ''}`)
    res.json({ ok: true, suspended: true })
  })

  app.post('/api/admin/users/:id/unsuspend', requireAuth, requireAdmin, async (req, res) => {
    const row = await getUserById(req.params.id)
    if (!row || row.deleted_at) return err(res, 404, 'Account not found.')
    await q.run('UPDATE users SET suspended_at = NULL, suspended_reason = NULL, suspended_by = NULL WHERE id = ?', row.id)
    await q.run('UPDATE posts SET hidden = 0 WHERE author_id = ? AND hidden = ?', row.id, HIDDEN_BY_SUSPENSION)
    await q.run('UPDATE comments SET hidden = 0 WHERE author_id = ? AND hidden = ?', row.id, HIDDEN_BY_SUSPENSION)
    await q.run("UPDATE jobs SET status = 'open' WHERE poster_id = ? AND status = 'suspended'", row.id)
    await audit(q, req, 'member.unsuspended', `${row.name} (${row.id})`)
    res.json({ ok: true, suspended: false })
  })

  app.post('/api/admin/users/:id/ban', requireAuth, requireAdmin, async (req, res) => {
    const row = await target(req, res); if (!row) return
    const reason = String(req.body?.reason || '').trim().slice(0, 200)
    const email = String(row.email || '').trim().toLowerCase()
    const handle = String(row.handle || '').toLowerCase().replace(/^@/, '')
    const done = await eraseAccount(row.id)
    if (done.tickets) return err(res, 400, 'People have paid for tickets to an event this account is hosting. Settle those first.')
    if (done.owes) return err(res, 400, 'This account has a paid job that isn’t finished. Settle it under Disputes first.')
    await removeOwnedContent(row.id)
    if (email) await q.run('INSERT INTO banned_emails (email, user_name, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING', email, row.name, reason, req.userId, now())
    if (handle) await q.run(`INSERT INTO reserved_handles (handle, category, note, created_by, created_at) VALUES (?, 'banned', ?, ?, ?)
      ON CONFLICT (handle) DO UPDATE SET category = 'banned', note = EXCLUDED.note`, handle, reason || `Banned: ${row.name}`, req.userId, now())
    await audit(q, req, 'member.banned', `${row.name} (${row.id}) ${email} @${handle}${reason ? `: ${reason}` : ''}`)
    res.json({ ok: true })
  })

  // Who is banned, and lifting a ban (frees the email and the username).
  app.get('/api/admin/bans', requireAuth, requireAdmin, async (_req, res) => {
    const emails = await q.all('SELECT * FROM banned_emails ORDER BY created_at DESC LIMIT 300')
    const handles = await q.all("SELECT * FROM reserved_handles WHERE category = 'banned' ORDER BY created_at DESC LIMIT 300")
    const suspended = await q.all('SELECT * FROM users WHERE suspended_at IS NOT NULL AND deleted_at IS NULL ORDER BY suspended_at DESC')
    res.json({
      emails: emails.map((b) => ({ email: b.email, name: b.user_name, reason: b.reason, at: Number(b.created_at) })),
      handles: handles.map((h) => ({ handle: h.handle, note: h.note, at: Number(h.created_at) })),
      suspended: suspended.map((u) => ({ ...publicUser(u), email: u.email || '', reason: u.suspended_reason || '', at: Number(u.suspended_at) })),
    })
  })
  app.delete('/api/admin/bans/email/:email', requireAuth, requireAdmin, async (req, res) => {
    const email = String(req.params.email).toLowerCase()
    await q.run('DELETE FROM banned_emails WHERE email = ?', email)
    await audit(q, req, 'ban.lifted', email)
    res.json({ ok: true })
  })
  app.delete('/api/admin/bans/handle/:handle', requireAuth, requireAdmin, async (req, res) => {
    const h = String(req.params.handle).toLowerCase().replace(/^@/, '')
    await q.run("DELETE FROM reserved_handles WHERE handle = ? AND category = 'banned'", h)
    await audit(q, req, 'ban.lifted', `@${h}`)
    res.json({ ok: true })
  })

  // Take down one post, or one event, from anywhere.
  app.post('/api/admin/posts/:id/remove', requireAuth, requireAdmin, async (req, res) => {
    const p = await q.get('SELECT id, title, body FROM posts WHERE id = ?', req.params.id)
    if (!p) return err(res, 404, 'Post not found.')
    await q.run('UPDATE posts SET hidden = 1 WHERE id = ?', p.id)
    await audit(q, req, 'post.removed', `${p.id}: ${String(p.title || p.body || '').slice(0, 80)}`)
    res.json({ ok: true })
  })
  app.post('/api/admin/events/:id/remove', requireAuth, requireAdmin, async (req, res) => {
    const e = await q.get('SELECT id, title FROM events WHERE id = ?', req.params.id)
    if (!e) return err(res, 404, 'Event not found.')
    // Lists only show events that haven't passed their "keep up" time.
    await q.run('UPDATE events SET expires_at = ?, removed_at = ? WHERE id = ?', now() - 1, now(), e.id)
    await audit(q, req, 'event.removed', `${e.id}: ${e.title}${why(req)}`)
    res.json({ ok: true })
  })

  // Every community and event, for Admin → Communities & Events → Manage
  // (Nuel, Dec 27: couldn't delete a community that wasn't theirs).
  app.get('/api/admin/manage/:kind', requireAuth, requireAdmin, async (req, res) => {
    const like = `%${String(req.query.q || '').trim().toLowerCase().slice(0, 60).replace(/[%_\\]/g, '\\$&')}%`
    if (req.params.kind === 'communities') {
      const rows = await q.all(`SELECT c.id, c.name, c.city, c.created_at, c.suspended_at, c.suspended_reason, u.name AS owner, u.id AS owner_id,
        (SELECT COUNT(*)::int FROM memberships m WHERE m.community_id = c.id) AS people
        FROM communities c LEFT JOIN users u ON u.id = c.created_by WHERE c.created_by IS NOT NULL AND LOWER(c.name) LIKE ? ORDER BY c.created_at DESC LIMIT 200`, like)
      return res.json({ items: rows.map((r) => ({ id: r.id, name: r.name, city: r.city || '', owner: r.owner || '', ownerId: r.owner_id, people: r.people, at: Number(r.created_at) || null, suspended: !!r.suspended_at, reason: r.suspended_reason || '' })) })
    }
    if (req.params.kind === 'events') {
      const rows = await q.all(`SELECT e.id, e.title, e.city, e.date, e.created_at, e.suspended_at, e.suspended_reason, e.removed_at, u.name AS owner, u.id AS owner_id,
        (SELECT COUNT(*)::int FROM event_rsvps r WHERE r.event_id = e.id AND r.status = 'going') AS people
        FROM events e LEFT JOIN users u ON u.id = e.creator_id WHERE LOWER(e.title) LIKE ? ORDER BY e.created_at DESC LIMIT 200`, like)
      return res.json({ items: rows.map((r) => ({ id: r.id, name: r.title, city: r.city || '', date: r.date, owner: r.owner || '', ownerId: r.owner_id, people: r.people, at: Number(r.created_at) || null, suspended: !!r.suspended_at, reason: r.suspended_reason || '', removed: !!r.removed_at })) })
    }
    err(res, 404, 'Unknown list.')
  })

  // Suspend (reversible) or put back a community or an event. A community's
  // posts are hidden with it, and only those come back.
  for (const [kind, table, label] of [['communities', 'communities', 'name'], ['events', 'events', 'title']]) {
    app.post(`/api/admin/${kind}/:id/suspend`, requireAuth, requireAdmin, async (req, res) => {
      const row = await q.get(`SELECT id, ${label} AS label FROM ${table} WHERE id = ?`, req.params.id)
      if (!row) return err(res, 404, 'It isn’t there any more.')
      const on = req.body?.on !== false
      const reason = String(req.body?.reason || '').trim().slice(0, 200)
      if (on && !reason) return err(res, 400, 'Say why, so the owner and the audit log have a reason.')
      await q.run(`UPDATE ${table} SET suspended_at = ?, suspended_reason = ? WHERE id = ?`, on ? now() : null, on ? reason : null, row.id)
      if (kind === 'communities') {
        if (on) await q.run('UPDATE posts SET hidden = ? WHERE community_id = ? AND COALESCE(hidden, 0) = 0', HIDDEN_WITH_COMMUNITY, row.id)
        else await q.run('UPDATE posts SET hidden = 0 WHERE community_id = ? AND hidden = ?', row.id, HIDDEN_WITH_COMMUNITY)
      }
      await audit(q, req, `${kind === 'events' ? 'event' : 'community'}.${on ? 'suspended' : 'unsuspended'}`, `${row.label} (${row.id})${on ? why(req) : ''}`)
      res.json({ ok: true, suspended: on })
    })
  }
}
