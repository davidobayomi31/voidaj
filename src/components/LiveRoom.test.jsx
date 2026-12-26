// What the host and a listener see and can do in a live room, with a
// pretend LiveKit connection.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const h = vi.hoisted(() => ({ me: { id: 'u-host', name: 'Ada' }, info: {}, rooms: [], api: {} }))
vi.mock('livekit-client', () => {
  class Room {
    constructor() {
      this.on_ = {}; this.remoteParticipants = new Map(); this.numParticipants = 3; this.canPlaybackAudio = true; this.connected = false
      const me = { isMicrophoneEnabled: false, isCameraEnabled: false, permissions: {}, getTrackPublication: () => null }
      me.setMicrophoneEnabled = async (v) => { if (this.deny) throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); me.isMicrophoneEnabled = v }
      me.setCameraEnabled = async (v) => { me.isCameraEnabled = v }
      this.localParticipant = me; h.rooms.push(this)
    }
    on(e, fn) { this.on_[e] = fn }
    removeAllListeners() { this.on_ = {} }
    async connect() { this.connected = true }
    disconnect() { this.connected = false }
  }
  return { Room, RoomEvent: new Proxy({}, { get: (_, k) => k }), Track: { Source: { Camera: 'camera' } }, DisconnectReason: { DUPLICATE_IDENTITY: 2, PARTICIPANT_REMOVED: 4, ROOM_DELETED: 5 } }
})
vi.mock('../state.jsx', () => ({ useApp: () => ({ user: h.me }) }))
vi.mock('../api.js', () => h.api)
Object.assign(h.api, {
  joinLive: async () => ({ url: 'wss://x', token: 't', role: h.me.id === 'u-host' ? 'host' : 'listener' }),
  liveRoom: async () => h.info, liveBeat: async () => ({}), stopLive: vi.fn(async () => ({})), livePerson: vi.fn(async () => ({})), liveHand: vi.fn(async () => ({})),
})
const { default: LiveRoom } = await import('./LiveRoom.jsx')

const stream = { id: 'live-1', title: 'Open mic', kind: 'video', host: { id: 'u-host', name: 'Ada' } }
const show = () => { const onLeave = vi.fn(); const r = render(<MemoryRouter><LiveRoom stream={stream} onLeave={onLeave} /></MemoryRouter>); return { onLeave, room: h.rooms.at(-1), ...r } }

describe('LiveRoom', () => {
  beforeEach(() => { h.info = { stream, canRun: false, mine: null, speakers: [], asking: [] }; h.me = { id: 'u-host', name: 'Ada' } })

  it('turns the host’s camera and microphone on, and lets them let someone speak', async () => {
    h.info = { ...h.info, canRun: true, asking: [{ id: 'u-b', name: 'Bola' }] }
    const { room } = show()
    expect(await screen.findByRole('button', { name: 'Mute' })).toBeTruthy()
    await waitFor(() => expect(room.localParticipant.isCameraEnabled).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Let in' }))
    await waitFor(() => expect(h.api.livePerson).toHaveBeenCalledWith('live-1', 'u-b', 'speak'))
  })

  it('a listener comes in with nothing switched on, and can ask to speak or leave', async () => {
    h.me = { id: 'u-b', name: 'Bola' }
    const { room, onLeave, unmount } = show()
    fireEvent.click(await waitFor(() => { const b = screen.getByRole('button', { name: 'Ask to speak' }); if (b.disabled) throw new Error('not yet'); return b }))
    await waitFor(() => expect(h.api.liveHand).toHaveBeenCalledWith('live-1', true))
    expect([room.localParticipant.isMicrophoneEnabled, room.localParticipant.isCameraEnabled]).toEqual([false, false])
    expect(screen.queryByRole('button', { name: 'Mute' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'End room' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    expect(onLeave).toHaveBeenCalledWith('')
    expect(room.connected).toBe(false)
    unmount()
  })

  it('says why, when someone is taken out or the room ends', async () => {
    for (const [reason, words] of [[4, 'You were taken out of this room.'], [5, 'The room has ended.']]) {
      const { room, onLeave, unmount } = show()
      await screen.findByRole('button', { name: 'Mute' })
      room.on_.Disconnected(reason)
      expect(onLeave).toHaveBeenCalledWith(words)
      unmount()
    }
  })
})
