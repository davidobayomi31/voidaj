// Live rooms (server/live.js) against a pretend LiveKit. The passes are made
// with the real library, so what each person may do is read from the pass.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'

const kit = vi.hoisted(() => ({ calls: [], inside: [], down: false }))
vi.mock('livekit-server-sdk', async (real) => {
  const lib = await real()
  const call = (name) => async (...a) => { if (kit.down) throw new Error('down'); kit.calls.push([name, ...a]); return name === 'listParticipants' ? kit.inside : {} }
  class RoomServiceClient { constructor() { for (const n of ['createRoom', 'deleteRoom', 'listParticipants', 'removeParticipant', 'mutePublishedTrack', 'updateParticipant']) this[n] = call(n) } }
  return { ...lib, RoomServiceClient }
})
const { TokenVerifier, TrackSource } = await import('livekit-server-sdk')
const { signUp, createCommunity, request, app } = await import('./helpers.js')
const { default: q } = await import('../server/db.js')
const { HOST_GONE_MS, MAX_ROOM_MS, endStale, endRoomsOf } = await import('../server/live.js')

const KEYS = { LIVEKIT_URL: 'wss://test.livekit.cloud', LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'a-secret-that-is-long-enough-for-tests' }
const did = (name) => kit.calls.filter((c) => c[0] === name)
const pass = async (res) => (await new TokenVerifier(KEYS.LIVEKIT_API_KEY, KEYS.LIVEKIT_API_SECRET).verify(res.body.token)).video

describe('live rooms', () => {
  let host, guest, community
  const start = (who, body = {}) => who.agent.post(`/api/communities/${community.id}/live/start`).send({ title: 'Open mic', ...body })
  const post = (who, path, body) => who.agent.post(`/api/live/${path}`).send(body)
  beforeAll(async () => { Object.assign(process.env, KEYS); [host, guest] = [await signUp('Host'), await signUp('Guest')] })
  afterAll(() => { for (const k of Object.keys(KEYS)) delete process.env[k] })
  beforeEach(async () => { Object.assign(kit, { calls: [], inside: [], down: false }); community = await createCommunity(host.agent) })

  it('is off, and says so, until the keys are set', async () => {
    delete process.env.LIVEKIT_API_SECRET
    expect((await request(app).get(`/api/communities/${community.id}/live`)).body).toEqual({ stream: null, ready: false })
    expect((await start(host)).status).toBe(503)
    process.env.LIVEKIT_API_SECRET = KEYS.LIVEKIT_API_SECRET
  })

  it('needs a member to start, one room at a time, and never shows one that didn’t open', async () => {
    expect((await start(guest)).status).toBe(403)
    kit.down = true
    expect((await start(host)).status).toBe(502)
    kit.down = false
    expect((await request(app).get(`/api/communities/${community.id}/live`)).body.stream).toBeNull()
    const { stream } = (await start(host)).body
    expect(stream).toMatchObject({ title: 'Open mic', kind: 'video', viewerCount: 0, host: { id: host.user.id } })
    expect(did('createRoom')[0][1]).toMatchObject({ name: stream.id, maxParticipants: 100 })
    await guest.agent.post(`/api/communities/${community.id}/join`)
    expect((await start(guest)).status).toBe(409)
    expect((await request(app).get('/api/live')).body.streams.map((s) => s.id)).toContain(stream.id)
  })

  it('lets the host speak and everyone else listen, until the host lets them speak', async () => {
    const { stream } = (await start(host)).body
    expect((await request(app).post(`/api/live/${stream.id}/join`)).status).toBe(401)
    expect(await pass(await post(host, `${stream.id}/join`))).toMatchObject({ room: stream.id, roomJoin: true, canPublish: true, canPublishData: false })
    expect(await pass(await post(guest, `${stream.id}/join`))).toMatchObject({ canPublish: false, canSubscribe: true, canPublishData: false })
    const act = (who, id, action) => post(who, `${stream.id}/people/${id}`, { action })
    expect((await act(host, guest.user.id, 'speak')).status).toBe(400) // never without asking
    expect((await post(guest, `${stream.id}/hand`, { up: true })).body.mine).toBe('asked')
    expect((await act(guest, guest.user.id, 'speak')).status).toBe(403)
    expect((await guest.agent.get(`/api/live/${stream.id}`)).body).toMatchObject({ canRun: false, mine: 'asked', asking: [] })
    expect((await host.agent.get(`/api/live/${stream.id}`)).body.asking.map((u) => u.id)).toEqual([guest.user.id])
    expect((await act(host, guest.user.id, 'speak')).status).toBe(200)
    expect(did('updateParticipant')[0][3].permission).toMatchObject({ canPublish: true, canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA] })
    expect((await pass(await post(guest, `${stream.id}/join`))).canPublish).toBe(true)
    expect((await act(guest, guest.user.id, 'listen')).status).toBe(200) // stepping back is their own choice
    expect((await pass(await post(guest, `${stream.id}/join`))).canPublish).toBe(false)
  })

  it('audio rooms never give out the camera', async () => {
    const { stream } = (await start(host, { kind: 'audio' })).body
    expect((await pass(await post(host, `${stream.id}/join`))).canPublishSources).toEqual(['microphone'])
  })

  it('mutes, and takes people out for good', async () => {
    const { stream } = (await start(host)).body
    kit.inside = [{ identity: host.user.id, tracks: [] }, { identity: guest.user.id, tracks: [{ sid: 'TR_1', source: TrackSource.MICROPHONE, muted: false }, { sid: 'TR_2', source: TrackSource.CAMERA, muted: false }] }]
    expect((await post(host, `${stream.id}/beat`)).body.viewerCount).toBe(1)
    await post(host, `${stream.id}/people/${guest.user.id}`, { action: 'mute' })
    expect(did('mutePublishedTrack').map((c) => c[3])).toEqual(['TR_1'])
    await post(host, `${stream.id}/people/${guest.user.id}`, { action: 'remove' })
    expect((await post(guest, `${stream.id}/join`)).status).toBe(403)
    expect((await post(guest, `${stream.id}/hand`, { up: true })).status).toBe(403)
    // Still there on an old pass: the next check-in takes them out again.
    expect((await post(host, `${stream.id}/beat`)).body.viewerCount).toBe(0)
    expect(did('removeParticipant')).toHaveLength(2)
    expect((await post(guest, `${stream.id}/beat`)).status).toBe(403)
  })

  it('keeps out people who are blocked, and non-members where members are approved', async () => {
    const { stream } = (await start(host)).body
    await q.run('UPDATE communities SET needs_approval = 1 WHERE id = ?', community.id)
    expect((await post(guest, `${stream.id}/join`)).status).toBe(403)
    expect((await guest.agent.get(`/api/live/${stream.id}`)).status).toBe(403)
    expect((await guest.agent.get(`/api/communities/${community.id}/live`)).body.stream).toBeNull()
    expect((await request(app).get('/api/live')).body.streams.map((s) => s.id)).not.toContain(stream.id)
    await q.run('UPDATE communities SET needs_approval = 0 WHERE id = ?', community.id)
    const other = await signUp('Blocked')
    await q.run('INSERT INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)', host.user.id, other.user.id)
    expect((await post(other, `${stream.id}/join`)).status).toBe(403)
    expect((await other.agent.get(`/api/communities/${community.id}/live`)).body.stream).toBeNull()
  })

  it('has a chat for the people in it, which goes when the room ends', async () => {
    const { stream } = (await start(host)).body
    const said = await post(guest, `${stream.id}/say`, { body: '  Hello   there ' })
    expect(said.status).toBe(200)
    expect(said.body.said).toMatchObject([{ body: 'Hello there', user: { id: guest.user.id } }])
    expect((await host.agent.get(`/api/live/${stream.id}`)).body.said).toHaveLength(1)
    expect((await post(guest, `${stream.id}/say`, { body: ' ' })).status).toBe(400)
    await post(guest, `${stream.id}/hand`, { up: true })
    await post(host, `${stream.id}/people/${guest.user.id}`, { action: 'remove' })
    expect((await post(guest, `${stream.id}/say`, { body: 'Again' })).status).toBe(403)
    await post(host, `${stream.id}/stop`)
    expect(await q.all('SELECT * FROM live_said WHERE stream_id = ?', stream.id)).toEqual([])
  })

  it('ends when the host or staff say so, when the host is gone, or after two hours', async () => {
    const ended = async (id) => (await q.get('SELECT ended_at FROM live_streams WHERE id = ?', id)).ended_at != null
    let { stream } = (await start(host)).body
    expect((await post(guest, `${stream.id}/stop`)).status).toBe(403)
    expect((await post(host, `${stream.id}/stop`)).status).toBe(200)
    expect((await post(guest, `${stream.id}/join`)).body.ended).toBe(true)
    stream = (await start(host)).body.stream
    await q.run('UPDATE live_streams SET host_seen_at = ? WHERE id = ?', Date.now() - HOST_GONE_MS - 1, stream.id)
    expect((await request(app).get(`/api/communities/${community.id}/live`)).body.stream).toBeNull()
    expect((await guest.agent.get(`/api/live/${stream.id}`)).status).toBe(410)
    expect(await ended(stream.id)).toBe(true)
    stream = (await start(host)).body.stream
    await q.run('UPDATE live_streams SET started_at = ? WHERE id = ?', Date.now() - MAX_ROOM_MS - 1, stream.id)
    await endStale()
    expect(await ended(stream.id)).toBe(true)
    stream = (await start(host)).body.stream
    await endRoomsOf(host.user.id)
    expect(await ended(stream.id)).toBe(true)
    // Each is closed on LiveKit too (as is the room left open by the last test).
    const mine = (await q.all('SELECT id FROM live_streams WHERE community_id = ?', community.id)).map((r) => r.id)
    expect(did('deleteRoom').map((c) => c[1]).filter((id) => mine.includes(id)).sort()).toEqual(mine.sort())
    expect(mine).toHaveLength(4)
  })
})
