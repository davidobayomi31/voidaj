// ── VOIDAJ Live: audio and video rooms in communities ────────────────
// The sound and pictures go through LiveKit (livekit.io); VOIDAJ decides who
// may start a room, come in, speak and be taken out. Nothing is recorded.
// Off until LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET are set.
//
// A room is one row in live_streams. Its host's page checks in every half
// minute (host_seen_at); a room whose host has been gone three minutes is
// over, however they left, so nobody is left in a room nobody runs.
import crypto from 'crypto'
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk'
import q, { publicUser, getUserById, isStaff } from './db.js'
import { requireAuth } from './auth.js'
import { requireUnlock } from './unlocks.js'
import { textAllowed } from './content-filter.js'
import { onCron } from './payments.js'
import * as guard from './guard.js'

const now = () => Date.now()
const err = (res, code, msg, extra = {}) => res.status(code).json({ error: msg, ...extra })
const MIN = 60000
export const HOST_GONE_MS = 3 * MIN
export const MAX_ROOM_MS = 2 * 60 * MIN
export const MAX_SPEAKERS = 8 // besides the host
const env = (k) => (process.env[k] || '').trim()
const maxPeople = () => Math.min(1000, Math.max(2, Number(env('LIVE_MAX_PEOPLE')) || 100))
export const liveReady = () => !!(env('LIVEKIT_URL') && env('LIVEKIT_API_KEY') && env('LIVEKIT_API_SECRET'))
const rooms = () => new RoomServiceClient(env('LIVEKIT_URL').replace(/^ws/, 'http'), env('LIVEKIT_API_KEY'), env('LIVEKIT_API_SECRET'))
// For things that are fine to miss (the person already left, say).
const quietly = (p, what) => p.catch((e) => console.error(`[live] ${what}:`, e.message))

const OPEN = 'ended_at IS NULL AND host_seen_at > ? AND started_at > ?'
const openArgs = () => [now() - HOST_GONE_MS, now() - MAX_ROOM_MS]
const isOpen = (r) => !!r && !r.ended_at && Number(r.host_seen_at) > now() - HOST_GONE_MS && Number(r.started_at) > now() - MAX_ROOM_MS

const sourcesFor = (row) => (row.kind === 'audio' ? [TrackSource.MICROPHONE] : [TrackSource.MICROPHONE, TrackSource.CAMERA])

async function end(row) {
  const { changes } = await q.run('UPDATE live_streams SET ended_at = ? WHERE id = ? AND ended_at IS NULL', now(), row.id)
  if (changes) await q.run('DELETE FROM live_people WHERE stream_id = ?', row.id)
  if (changes) await q.run('DELETE FROM live_said WHERE stream_id = ?', row.id)
  if (changes && liveReady()) await quietly(rooms().deleteRoom(row.id), 'closing a room')
}
// Rooms whose host went away or that ran past the limit.
export async function endStale() {
  const [gone, old] = openArgs()
  for (const r of await q.all('SELECT * FROM live_streams WHERE ended_at IS NULL AND (host_seen_at <= ? OR started_at <= ?)', gone, old)) await end(r)
}
onCron(endStale)
// Someone whose account is being removed can't stay on air.
export async function endRoomsOf(userId) {
  for (const r of await q.all('SELECT * FROM live_streams WHERE host_id = ? AND ended_at IS NULL', userId)) await end(r)
}

export async function serializeLive(row) {
  const [host, community] = await Promise.all([getUserById(row.host_id), q.get('SELECT id, name, accent FROM communities WHERE id = ?', row.community_id)])
  return {
    id: row.id, title: row.title, kind: row.kind || 'video', community,
    host: publicUser(host) || { id: row.host_id, name: 'Unknown', color: '#888' },
    startedAt: Number(row.started_at), endsAt: Number(row.started_at) + MAX_ROOM_MS, viewerCount: row.viewer_count || 0,
  }
}

const roleOf = async (communityId, userId) => (userId ? (await q.get('SELECT role FROM memberships WHERE user_id = ? AND community_id = ?', userId, communityId))?.role || null : null)
// Communities that approve their members keep their rooms to them.
const closedTo = async (communityId, role) => !role && !!(await q.get('SELECT needs_approval FROM communities WHERE id = ?', communityId))?.needs_approval
const canRun = async (row, me) => row.host_id === me.id || !!me.is_admin || isStaff(await roleOf(row.community_id, me.id))
const personIn = (row, userId) => q.get('SELECT state FROM live_people WHERE stream_id = ? AND user_id = ?', row.id, userId)
const setPerson = (row, userId, state) => q.run(`INSERT INTO live_people (stream_id, user_id, state, at) VALUES (?, ?, ?, ?)
  ON CONFLICT (stream_id, user_id) DO UPDATE SET state = EXCLUDED.state, at = EXCLUDED.at`, row.id, userId, state, now())

// The room's own chat: the latest 40, without people you've blocked.
const saidIn = async (row, me) => (await q.all(`SELECT s.id AS said_id, s.body AS said_body, s.at AS said_at, u.* FROM live_said s JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL
  WHERE s.stream_id = ? AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = ? AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = ?))
  ORDER BY s.at DESC LIMIT 40`, row.id, me, me)).reverse().map((r) => ({ id: r.said_id, body: r.said_body, at: Number(r.said_at), user: publicUser(r) }))

async function openRoom(req, res) {
  const row = await q.get('SELECT * FROM live_streams WHERE id = ?', String(req.params.id).slice(0, 80))
  if (!row) { err(res, 404, 'That room wasn’t found.'); return null }
  if (!isOpen(row)) { await end(row); err(res, 410, 'This room has ended.', { ended: true }); return null }
  return row
}

export function liveRoutes(app, { uid }) {
  app.get('/api/live', async (req, res) => {
    const rows = await q.all(`SELECT s.* FROM live_streams s JOIN communities c ON c.id = s.community_id
      WHERE COALESCE(c.needs_approval, 0) = 0 AND ${OPEN} ORDER BY started_at DESC LIMIT 30`, ...openArgs())
    const shown = []
    for (const r of rows) if (!req.userId || !(await guard.eitherBlocked(req.userId, r.host_id))) shown.push(await serializeLive(r))
    res.json({ streams: shown })
  })

  app.get('/api/communities/:id/live', async (req, res) => {
    const row = await q.get(`SELECT * FROM live_streams WHERE community_id = ? AND ${OPEN} ORDER BY started_at DESC LIMIT 1`, req.params.id, ...openArgs())
    const hide = row && ((await closedTo(row.community_id, await roleOf(row.community_id, req.userId))) || (req.userId && await guard.eitherBlocked(req.userId, row.host_id)))
    res.json({ stream: row && !hide ? await serializeLive(row) : null, ready: liveReady() })
  })

  // Hosting can be a referral unlock (server/unlocks.js); coming in isn't.
  app.post('/api/communities/:id/live/start', requireAuth, requireUnlock('live-first'), async (req, res) => {
    const community = await q.get('SELECT id FROM communities WHERE id = ?', req.params.id)
    if (!community) return err(res, 404, 'Community not found.')
    if (!(await roleOf(community.id, req.userId))) return err(res, 403, 'Join the community to go live in it.')
    if (!liveReady()) return err(res, 503, 'Live rooms aren’t switched on yet.')
    const title = String(req.body?.title || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Live now'
    if (!textAllowed(res, title)) return
    await endStale()
    if (await q.get('SELECT 1 FROM live_streams WHERE community_id = ? AND ended_at IS NULL AND host_id <> ?', community.id, req.userId)) return err(res, 409, 'Someone is already live in this community. You can go live when they finish.')
    if (await guard.over(`live:${req.userId}`, { max: 10, windowMs: 3600000 })) return err(res, 429, 'You’ve started a lot of rooms. Try again in a while.')
    await guard.record(`live:${req.userId}`)
    for (const r of await q.all('SELECT * FROM live_streams WHERE host_id = ? AND ended_at IS NULL', req.userId)) await end(r)
    const id = uid('live')
    try {
      await rooms().createRoom({ name: id, emptyTimeout: 180, departureTimeout: 60, maxParticipants: maxPeople() })
    } catch (e) {
      console.error('[live] starting a room:', e.message)
      return err(res, 502, 'The live service didn’t answer. Try again in a minute.')
    }
    await q.run('INSERT INTO live_streams (id, community_id, host_id, title, kind, started_at, host_seen_at, viewer_count) VALUES (?, ?, ?, ?, ?, ?, ?, 0)',
      id, community.id, req.userId, title, req.body?.kind === 'audio' ? 'audio' : 'video', now(), now())
    res.json({ stream: await serializeLive(await q.get('SELECT * FROM live_streams WHERE id = ?', id)) })
  })

  // A pass into the room, good for five minutes (only needed to connect).
  app.post('/api/live/:id/join', requireAuth, async (req, res) => {
    const row = await openRoom(req, res)
    if (!row) return
    if (!liveReady()) return err(res, 503, 'Live rooms aren’t switched on yet.')
    const host = row.host_id === req.userId
    const person = await personIn(row, req.userId)
    if (person?.state === 'removed') return err(res, 403, 'You were taken out of this room.')
    if (!host && await guard.eitherBlocked(req.userId, row.host_id)) return err(res, 403, 'You can’t join this room.')
    if (await closedTo(row.community_id, await roleOf(row.community_id, req.userId))) return err(res, 403, 'Join the community to come in.')
    const speaks = host || person?.state === 'speaker'
    const token = new AccessToken(env('LIVEKIT_API_KEY'), env('LIVEKIT_API_SECRET'), { identity: req.userId, name: req.userRow.name, ttl: '5m' })
    token.addGrant({ roomJoin: true, room: row.id, canSubscribe: true, canPublish: speaks, canPublishData: false, ...(speaks ? { canPublishSources: sourcesFor(row) } : {}) })
    if (host) await q.run('UPDATE live_streams SET host_seen_at = ? WHERE id = ?', now(), row.id)
    res.json({ url: env('LIVEKIT_URL'), token: await token.toJwt(), role: host ? 'host' : speaks ? 'speaker' : 'listener' })
  })

  // Where the room stands, for the people in it.
  app.get('/api/live/:id', requireAuth, async (req, res) => {
    const row = await openRoom(req, res)
    if (!row) return
    if (await closedTo(row.community_id, await roleOf(row.community_id, req.userId))) return err(res, 403, 'Join the community to come in.')
    const [people, runs] = await Promise.all([
      q.all("SELECT p.state, u.* FROM live_people p JOIN users u ON u.id = p.user_id AND u.deleted_at IS NULL WHERE p.stream_id = ? AND p.state IN ('asked', 'speaker') ORDER BY p.at", row.id),
      canRun(row, req.userRow),
    ])
    const list = (s) => people.filter((p) => p.state === s).map(publicUser)
    res.json({ stream: await serializeLive(row), canRun: runs, mine: (await personIn(row, req.userId))?.state || null, speakers: list('speaker'), asking: runs ? list('asked') : [], said: await saidIn(row, req.userId) })
  })

  // The host's page says it's still there. Counts who's in, and takes out
  // anyone who was removed and found a way back.
  app.post('/api/live/:id/beat', requireAuth, async (req, res) => {
    const row = await openRoom(req, res)
    if (!row) return
    if (row.host_id !== req.userId) return err(res, 403, 'Only the host can do that.')
    let count = row.viewer_count || 0
    if (liveReady()) {
      const [inside, out] = await Promise.all([rooms().listParticipants(row.id).catch(() => null), q.all("SELECT user_id FROM live_people WHERE stream_id = ? AND state = 'removed'", row.id)])
      if (inside) {
        const banned = new Set(out.map((o) => o.user_id))
        for (const p of inside) if (banned.has(p.identity)) await quietly(rooms().removeParticipant(row.id, p.identity), 'taking someone out')
        count = inside.filter((p) => p.identity !== row.host_id && !banned.has(p.identity)).length
      }
    }
    await q.run('UPDATE live_streams SET host_seen_at = ?, viewer_count = ? WHERE id = ? AND ended_at IS NULL', now(), count, row.id)
    res.json({ viewerCount: count })
  })

  // Put your hand up to speak, or take it down.
  app.post('/api/live/:id/hand', requireAuth, async (req, res) => {
    const row = await openRoom(req, res)
    if (!row) return
    if (row.host_id === req.userId) return err(res, 400, 'You’re the host.')
    if (await closedTo(row.community_id, await roleOf(row.community_id, req.userId)) || await guard.eitherBlocked(req.userId, row.host_id)) return err(res, 403, 'You can’t do that in this room.')
    const state = (await personIn(row, req.userId))?.state
    if (state === 'removed') return err(res, 403, 'You were taken out of this room.')
    if (state === 'speaker') return err(res, 400, 'You can already speak.')
    if (req.body?.up) await setPerson(row, req.userId, 'asked')
    else await q.run('DELETE FROM live_people WHERE stream_id = ? AND user_id = ?', row.id, req.userId)
    res.json({ mine: req.body?.up ? 'asked' : null })
  })

  // Type something for the room to read.
  app.post('/api/live/:id/say', requireAuth, async (req, res) => {
    const row = await openRoom(req, res)
    if (!row) return
    if ((await personIn(row, req.userId))?.state === 'removed') return err(res, 403, 'You were taken out of this room.')
    if (await closedTo(row.community_id, await roleOf(row.community_id, req.userId)) || (row.host_id !== req.userId && await guard.eitherBlocked(req.userId, row.host_id))) return err(res, 403, 'You can’t do that in this room.')
    const body = String(req.body?.body || '').replace(/\s+/g, ' ').trim().slice(0, 300)
    if (!body) return err(res, 400, 'Write something first.')
    if (!textAllowed(res, body)) return
    if (await guard.over(`live-say:${req.userId}`, { max: 20, windowMs: MIN })) return err(res, 429, 'That’s a lot of messages. Wait a moment.')
    await guard.record(`live-say:${req.userId}`)
    await q.run('INSERT INTO live_said (id, stream_id, user_id, body, at) VALUES (?, ?, ?, ?, ?)', uid('say'), row.id, req.userId, body, now())
    res.json({ said: await saidIn(row, req.userId) })
  })

  // The host, or the community's staff: let someone speak, move them back
  // to listening, mute them, or take them out. A speaker can also step
  // back to listening by themself.
  app.post('/api/live/:id/people/:userId', requireAuth, async (req, res) => {
    const row = await openRoom(req, res)
    if (!row) return
    const who = String(req.params.userId).slice(0, 80)
    const action = req.body?.action
    if (!['speak', 'listen', 'mute', 'remove'].includes(action)) return err(res, 400, 'Unknown action.')
    if (!(await canRun(row, req.userRow)) && !(who === req.userId && action === 'listen')) return err(res, 403, 'Only the host can do that.')
    if (who === row.host_id) return err(res, 400, 'That’s the host.')
    if (!liveReady()) return err(res, 503, 'Live rooms aren’t switched on yet.')
    const state = (await personIn(row, who))?.state
    const svc = rooms()
    try {
      if (action === 'speak') {
        if (state !== 'asked') return err(res, 400, 'They haven’t asked to speak.')
        const { n } = await q.get("SELECT COUNT(*)::int AS n FROM live_people WHERE stream_id = ? AND state = 'speaker'", row.id)
        if (n >= MAX_SPEAKERS) return err(res, 400, `Up to ${MAX_SPEAKERS} people can speak besides the host. Move someone back to listening first.`)
        await svc.updateParticipant(row.id, who, { permission: { canSubscribe: true, canPublish: true, canPublishData: false, canPublishSources: sourcesFor(row) } })
        await setPerson(row, who, 'speaker')
      } else if (action === 'listen') {
        await q.run("DELETE FROM live_people WHERE stream_id = ? AND user_id = ? AND state <> 'removed'", row.id, who)
        if (state === 'speaker') await svc.updateParticipant(row.id, who, { permission: { canSubscribe: true, canPublish: false, canPublishData: false } })
      } else if (action === 'mute') {
        const p = (await svc.listParticipants(row.id)).find((x) => x.identity === who)
        for (const t of p?.tracks || []) if (t.source === TrackSource.MICROPHONE && !t.muted) await svc.mutePublishedTrack(row.id, who, t.sid, true)
      } else {
        await setPerson(row, who, 'removed')
        await quietly(svc.removeParticipant(row.id, who), 'taking someone out')
      }
    } catch (e) {
      console.error(`[live] ${action}:`, e.message)
      return err(res, 502, 'That didn’t go through. They may have left the room.')
    }
    res.json({ ok: true })
  })

  app.post('/api/live/:id/stop', requireAuth, async (req, res) => {
    const row = await q.get('SELECT * FROM live_streams WHERE id = ?', String(req.params.id).slice(0, 80))
    if (!row) return err(res, 404, 'That room wasn’t found.')
    if (!(await canRun(row, req.userRow))) return err(res, 403, 'Only the host can end this.')
    await end(row)
    res.json({ ok: true })
  })
}
