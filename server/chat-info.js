// ── What's been shared in a chat (Nuel, Dec 23: "Chat info. The place
// that shows things like save media and things like that") ────────────
// The photos, videos, voice notes and links from one conversation, newest
// first, for the info page behind the ⓘ button. Whoever calls this has
// already checked that the person asking may read the chat.
import q, { SEEN_DM, SEEN_GROUP } from './db.js'

const LOOK = 1000 // the newest messages with something in them
const LINK = /https?:\/\/[^\s<>"']+/gi
const parse = (s) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }

export function collectShared(rows) {
  const out = { media: [], voice: [], links: [] }
  const seen = new Set()
  for (const r of rows) {
    const at = Number(r.created_at)
    parse(r.media).forEach((m, i) => {
      const item = { id: `${r.id}-${i}`, kind: m.kind, src: m.src, poster: m.poster || '', fromId: r.from_id, at }
      if (m.kind === 'image' || m.kind === 'video') out.media.push(item)
      else if (m.src) out.voice.push(item)
    })
    for (const raw of String(r.body || '').match(LINK) || []) {
      const url = raw.replace(/[.,!?;:)\]]+$/, '')
      if (seen.has(url)) continue
      seen.add(url)
      out.links.push({ id: `${r.id}-${out.links.length}`, url, fromId: r.from_id, at })
    }
  }
  return out
}

export const sharedInDm = async (me, other, t) => collectShared(await q.all(`SELECT id, from_id, body, media, created_at FROM dm_messages
  WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND (expires_at IS NULL OR expires_at > ?) AND ${SEEN_DM}
    AND (media LIKE '%"src"%' OR body ILIKE '%http%') ORDER BY created_at DESC LIMIT ${LOOK}`, me, other, other, me, t, me, me, me))

export const sharedInGroup = async (chatId, me) => collectShared(await q.all(`SELECT id, sender_id AS from_id, body, media, created_at FROM chat_messages
  WHERE chat_id = ? AND ${SEEN_GROUP} AND (media LIKE '%"src"%' OR body ILIKE '%http%') ORDER BY created_at DESC LIMIT ${LOOK}`, chatId, me, me))
