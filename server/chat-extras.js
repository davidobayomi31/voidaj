// ── Replies, reactions, editing, mute and archive (Dec 24) ───────────
// For direct messages ('dm') and group chats ('group') alike.
//   Reply: a message can point at an earlier one in the same chat. Only the
//     id is kept, so a disappearing message leaves no copy behind in a reply.
//   React: one emoji each, from a short list; the same one again removes it.
//   Edit: your own words, for 15 minutes; it then says "edited".
//   Delete: your own message for everyone (it leaves "deleted" behind), or
//     any message, or the whole chat, from your own view only.
//   Mute: no number on Chat and no pop-ups for that chat.
//   Archive: moves a chat out of the way. A new message brings it back,
//     unless it's muted too. Both are yours alone; nobody else is told.
import q, { getUserById, mediaLabel } from './db.js'
import { requireAuth } from './auth.js'
import * as guard from './guard.js'
import { textAllowed } from './content-filter.js'

const err = (res, code, msg) => res.status(code).json({ error: msg })
const now = () => Date.now()
export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏']
export const EDIT_MS = 15 * 60 * 1000

const TABLE = { dm: 'dm_messages', group: 'chat_messages' }
const senderOf = (kind, row) => (kind === 'dm' ? row.from_id : row.sender_id)
const marks = (list) => list.map(() => '?').join(',')

// Adds reactions, the quoted message and "edited" to messages already
// serialized, with two lookups for the whole page rather than two each.
export async function withExtras(kind, rows, out, viewerId) {
  if (!rows.length) return out
  const ids = rows.map((r) => r.id)
  const quotedIds = [...new Set(rows.map((r) => r.reply_to).filter(Boolean))]
  const [reacts, quoted] = await Promise.all([
    q.all(`SELECT message_id, emoji, user_id FROM message_reactions WHERE kind = ? AND message_id IN (${marks(ids)}) ORDER BY created_at`, kind, ...ids),
    quotedIds.length ? q.all(`SELECT * FROM ${TABLE[kind]} WHERE id IN (${marks(quotedIds)})`, ...quotedIds) : [],
  ])
  const byMessage = new Map()
  for (const r of reacts) {
    const list = byMessage.get(r.message_id) || byMessage.set(r.message_id, []).get(r.message_id)
    const e = list.find((x) => x.emoji === r.emoji) || list[list.push({ emoji: r.emoji, count: 0, mine: false }) - 1]
    e.count += 1
    if (r.user_id === viewerId) e.mine = true
  }
  const names = new Map()
  for (const id of new Set(quoted.map((r) => senderOf(kind, r)))) names.set(id, (await getUserById(id))?.name || 'Former member')
  const live = new Map(quoted.filter((r) => !r.deleted_at).filter((r) => !r.expires_at || Number(r.expires_at) > now()).map((r) => [r.id, r]))
  return out.map((m, i) => {
    const row = rows[i]
    const to = row.reply_to ? live.get(row.reply_to) : null
    return {
      ...m, ...(row.deleted_at ? { deleted: true, body: '', media: [], context: null } : {}), editedAt: row.edited_at ? Number(row.edited_at) : null, reactions: row.deleted_at ? [] : byMessage.get(row.id) || [],
      replyTo: !row.reply_to || row.deleted_at ? null : to
        ? { id: to.id, fromId: senderOf(kind, to), name: names.get(senderOf(kind, to)), text: (to.body || mediaLabel(to.media)).slice(0, 140) }
        : { id: row.reply_to, gone: true },
    }
  })
}

// The message being replied to, if it really is in this chat.
export async function replyTarget(kind, id, { me, other, chatId }) {
  const key = String(id || '').slice(0, 80)
  if (!key) return null
  const row = kind === 'dm'
    ? await q.get('SELECT id FROM dm_messages WHERE id = ? AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND (expires_at IS NULL OR expires_at > ?) AND deleted_at IS NULL', key, me, other, other, me, now())
    : await q.get('SELECT id FROM chat_messages WHERE id = ? AND chat_id = ? AND deleted_at IS NULL', key, chatId)
  return row?.id || null
}

export async function prefsFor(userId, kind) {
  const rows = await q.all('SELECT chat_id, muted, archived_at FROM chat_prefs WHERE user_id = ? AND kind = ?', userId, kind)
  return new Map(rows.map((r) => [r.chat_id, r]))
}
export function prefView(pref, lastAt) {
  const muted = !!pref?.muted
  const at = pref?.archived_at ? Number(pref.archived_at) : 0
  return { muted, archived: !!at && (muted || Number(lastAt || 0) <= at) }
}

// `chatFor(id, userId)` is the group check in index.js.
export function chatExtraRoutes(app, { chatFor, serializeOne }) {
  // A message this person may act on: theirs or sent to them, or in a group they're in.
  async function find(req, res, { deleting = false } = {}) {
    const kind = req.params.kind === 'group' ? 'group' : req.params.kind === 'dm' ? 'dm' : null
    const row = kind && await q.get(`SELECT * FROM ${TABLE[kind]} WHERE id = ?`, String(req.params.id).slice(0, 80))
    const mine = row && (kind === 'dm'
      ? (row.from_id === req.userId || row.to_id === req.userId) && (!row.expires_at || Number(row.expires_at) > now())
      : !!(await chatFor(row.chat_id, req.userId)))
    if (!mine || (row.deleted_at && !deleting)) { err(res, 404, 'That message isn’t here any more.'); return null }
    if (kind === 'dm' && !deleting) {
      const other = row.from_id === req.userId ? row.to_id : row.from_id
      if (await guard.eitherBlocked(req.userId, other)) { err(res, 403, 'You can’t do that in this chat.'); return null }
    }
    return { kind, row }
  }
  const reply = async (res, kind, id, viewerId) => {
    const row = await q.get(`SELECT * FROM ${TABLE[kind]} WHERE id = ?`, id)
    const [message] = await withExtras(kind, [row], [await serializeOne(kind, row)], viewerId)
    res.json({ message })
  }

  app.put('/api/chat-messages/:kind/:id/reaction', requireAuth, async (req, res) => {
    const found = await find(req, res)
    if (!found) return
    const emoji = req.body?.emoji ?? null
    if (emoji !== null && !REACTIONS.includes(emoji)) return err(res, 400, 'Pick one of the reactions shown.')
    const { kind, row } = found
    if (emoji === null) await q.run('DELETE FROM message_reactions WHERE kind = ? AND message_id = ? AND user_id = ?', kind, row.id, req.userId)
    else {
      await q.run(`INSERT INTO message_reactions (kind, message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (kind, message_id, user_id) DO UPDATE SET emoji = EXCLUDED.emoji, created_at = EXCLUDED.created_at`, kind, row.id, req.userId, emoji, now())
    }
    await reply(res, kind, row.id, req.userId)
  })

  app.patch('/api/chat-messages/:kind/:id', requireAuth, async (req, res) => {
    const found = await find(req, res)
    if (!found) return
    const { kind, row } = found
    if (senderOf(kind, row) !== req.userId) return err(res, 403, 'You can only edit your own messages.')
    if (now() - Number(row.created_at) > EDIT_MS) return err(res, 400, 'Messages can be edited for 15 minutes after they’re sent.')
    const body = String(req.body?.body || '').trim()
    if (!body && JSON.parse(row.media || '[]').length === 0) return err(res, 400, 'Write something first.')
    if (!(await guard.writeGuard(req, res))) return
    if (!textAllowed(res, body)) return
    if (body !== row.body) await q.run(`UPDATE ${TABLE[kind]} SET body = ?, edited_at = ? WHERE id = ?`, body, now(), row.id)
    await reply(res, kind, row.id, req.userId)
  })

  // ?for=everyone takes your own message back; ?for=me only hides it from you.
  app.delete('/api/chat-messages/:kind/:id', requireAuth, async (req, res) => {
    const found = await find(req, res, { deleting: true })
    if (!found) return
    const { kind, row } = found
    if (req.query.for === 'everyone') {
      if (senderOf(kind, row) !== req.userId) return err(res, 403, 'You can only delete your own messages for everyone. You can delete this one for yourself.')
      await q.run(`UPDATE ${TABLE[kind]} SET body = '', media = '[]', deleted_at = ? WHERE id = ?`, now(), row.id)
      if (kind === 'dm') await q.run("UPDATE dm_messages SET context = '', read = 1 WHERE id = ?", row.id)
      await q.run('DELETE FROM message_reactions WHERE kind = ? AND message_id = ?', kind, row.id)
      return reply(res, kind, row.id, req.userId)
    }
    await q.run('INSERT INTO message_hidden (kind, message_id, user_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', kind, row.id, req.userId)
    res.json({ message: null })
  })

  // Delete a whole chat from your own list. The other person keeps theirs,
  // and a new message starts it again from there.
  app.delete('/api/chat-prefs/:kind/:id', requireAuth, async (req, res) => {
    const kind = req.params.kind === 'group' ? 'group' : req.params.kind === 'dm' ? 'dm' : null
    const id = String(req.params.id).slice(0, 80)
    if (!kind || (kind === 'group' && !(await chatFor(id, req.userId)))) return err(res, 404, 'Chat not found.')
    await q.run(`INSERT INTO chat_prefs (user_id, kind, chat_id, cleared_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, kind, chat_id) DO UPDATE SET cleared_at = EXCLUDED.cleared_at, archived_at = NULL`, req.userId, kind, id, now())
    if (kind === 'dm') await q.run('UPDATE dm_messages SET read = 1 WHERE from_id = ? AND to_id = ?', id, req.userId)
    res.json({ ok: true })
  })

  // Mute and archive. For a direct chat the id is the other person's.
  app.put('/api/chat-prefs/:kind/:id', requireAuth, async (req, res) => {
    const kind = req.params.kind === 'group' ? 'group' : req.params.kind === 'dm' ? 'dm' : null
    const id = String(req.params.id).slice(0, 80)
    const ok = kind === 'group' ? await chatFor(id, req.userId) : kind === 'dm' && id !== req.userId && await getUserById(id)
    if (!ok) return err(res, 404, 'Chat not found.')
    const cur = await q.get('SELECT muted, archived_at FROM chat_prefs WHERE user_id = ? AND kind = ? AND chat_id = ?', req.userId, kind, id)
    const muted = typeof req.body?.muted === 'boolean' ? (req.body.muted ? 1 : 0) : cur?.muted || 0
    const archivedAt = typeof req.body?.archived === 'boolean' ? (req.body.archived ? now() : null) : cur?.archived_at ?? null
    await q.run(`INSERT INTO chat_prefs (user_id, kind, chat_id, muted, archived_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (user_id, kind, chat_id) DO UPDATE SET muted = EXCLUDED.muted, archived_at = EXCLUDED.archived_at`, req.userId, kind, id, muted, archivedAt)
    res.json({ muted: !!muted, archived: !!archivedAt })
  })
}
