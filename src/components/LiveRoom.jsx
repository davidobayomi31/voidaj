// Inside a live room. LiveKit carries the sound and pictures; who may speak
// is decided by server/live.js, and this page follows it.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Room, RoomEvent, Track, DisconnectReason } from 'livekit-client'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { Avatar } from './bits.jsx'
import { ReportButton } from './ReportButton.jsx'

const ENDED = 'The room has ended.'
const REMOVED = 'You were taken out of this room.'

// One person's picture (or their photo, with the camera off).
function Tile({ user, participant, me, host, video }) {
  const el = useRef(null)
  const camera = participant?.getTrackPublication(Track.Source.Camera)
  const track = video && camera && !camera.isMuted ? camera.track : null
  useEffect(() => {
    const node = el.current
    if (!track || !node) return undefined
    track.attach(node)
    return () => { track.detach(node) }
  }, [track])
  return (
    <figure className={`lr-tile ${participant?.isSpeaking ? 'talking' : ''} ${track ? '' : 'plain'}`}>
      {track ? <video ref={el} autoPlay playsInline muted className={me ? 'mirror' : ''} /> : <Avatar user={user} size={72} />}
      <figcaption><span>{me ? 'You' : user.name}{host ? ' · Host' : ''}</span>{participant && !participant.isMicrophoneEnabled && <Icon name="mic-off" size={13} />}</figcaption>
    </figure>
  )
}
// Someone's voice. Kept apart from the pictures so it plays either way.
function Voice({ track }) {
  const el = useRef(null)
  useEffect(() => { const node = el.current; track.attach(node); return () => { track.detach(node) } }, [track])
  return <audio ref={el} autoPlay />
}

export default function LiveRoom({ stream, onLeave }) {
  const { user } = useApp()
  const [room] = useState(() => new Room({ adaptiveStream: true, dynacast: true }))
  const [info, setInfo] = useState({ stream, canRun: false, mine: null, speakers: [], asking: [] })
  const [status, setStatus] = useState('connecting') // 'connecting' | 'in' | 'reconnecting'
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [, redraw] = useState(0)
  const leaving = useRef(false)
  const isHost = stream.host.id === user.id
  const video = stream.kind !== 'audio'

  const leave = useCallback((why) => {
    if (leaving.current) return
    leaving.current = true
    room.disconnect()
    onLeave(why)
  }, [room]) // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(() => api.liveRoom(stream.id).then(setInfo).catch((e) => {
    if ([401, 403, 404, 410].includes(e.status)) leave(e.status === 403 ? e.message : ENDED)
  }), [stream.id, leave])

  const turnOn = useCallback(async (what, on) => {
    setProblem('')
    try { await (what === 'mic' ? room.localParticipant.setMicrophoneEnabled(on) : room.localParticipant.setCameraEnabled(on)) } catch (e) {
      const name = what === 'mic' ? 'microphone' : 'camera'
      setProblem(e?.name === 'NotAllowedError' ? `Your browser is blocking the ${name}. Allow it for this site, then try again.`
        : e?.name === 'NotFoundError' ? `No ${name} was found on this device.` : `The ${name} wouldn’t start. Close other apps using it and try again.`)
    }
    redraw((n) => n + 1)
  }, [room])

  useEffect(() => {
    let gone = false
    const draw = () => redraw((n) => n + 1)
    for (const e of [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ActiveSpeakersChanged, RoomEvent.AudioPlaybackStatusChanged]) room.on(e, draw)
    room.on(RoomEvent.ParticipantPermissionsChanged, () => { draw(); refresh() })
    room.on(RoomEvent.Reconnecting, () => setStatus('reconnecting'))
    room.on(RoomEvent.Reconnected, () => setStatus('in'))
    room.on(RoomEvent.Disconnected, (reason) => {
      if (gone) return
      leave(reason === DisconnectReason.PARTICIPANT_REMOVED ? REMOVED : reason === DisconnectReason.ROOM_DELETED ? ENDED
        : reason === DisconnectReason.DUPLICATE_IDENTITY ? 'You opened this room somewhere else.' : 'You lost the connection to the room.')
    })
    ;(async () => {
      try {
        let pass
        try { pass = await api.joinLive(stream.id) } catch (e) { if (!gone) leave(e.message); return }
        if (gone) return
        await room.connect(pass.url, pass.token)
        if (gone) return
        setStatus('in')
        if (pass.role === 'host') { await turnOn('mic', true); if (video && !gone) await turnOn('camera', true) }
      } catch {
        if (!gone) leave('The room wouldn’t open. Check your connection and try again.')
      }
    })()
    refresh()
    const poll = setInterval(refresh, 6000)
    const beat = isHost ? setInterval(() => api.liveBeat(stream.id).catch((e) => { if ([401, 404, 410].includes(e.status)) leave(ENDED) }), 30000) : null
    return () => { gone = true; clearInterval(poll); clearInterval(beat); room.removeAllListeners(); room.disconnect() }
  }, [room, stream.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn) => {
    setBusy(true); setProblem('')
    try { await fn(); await refresh() } catch (e) { setProblem(e.message) }
    setBusy(false)
  }
  const end = () => { if (window.confirm('End the room for everyone?')) act(async () => { await api.stopLive(stream.id); leave(ENDED) }) }

  const me = room.localParticipant
  const person = (id) => (id === user.id ? me : room.remoteParticipants.get(id))
  const speaking = isHost || (info.mine === 'speaker' && me.permissions?.canPublish !== false)
  const voices = [...room.remoteParticipants.values()].flatMap((p) => [...p.audioTrackPublications.values()]).filter((t) => t.track)
  const onStage = [stream.host, ...info.speakers.filter((s) => s.id !== stream.host.id)]
  const others = Math.max(0, room.numParticipants - 1)

  return (
    <section className="card live-room" aria-label={`Live room: ${stream.title}`}>
      <header className="lr-head">
        <span className="live-badge"><span className="live-dot" /> LIVE</span>
        <h2>{stream.title}</h2>
        <span className="meta-dim"><Icon name="users" size={13} /> {status === 'connecting' ? 'Joining…' : status === 'reconnecting' ? 'Reconnecting…' : `${others} other${others === 1 ? '' : 's'} here`}</span>
      </header>

      <div className={`lr-stage n${Math.min(onStage.length, 4)}`}>
        {onStage.map((u) => <Tile key={u.id} user={u} participant={person(u.id)} me={u.id === user.id} host={u.id === stream.host.id} video={video} />)}
      </div>
      {voices.map((t) => <Voice key={t.trackSid} track={t.track} />)}

      {status === 'in' && !room.canPlaybackAudio && <button className="btn primary" onClick={() => room.startAudio()}><Icon name="volume" size={15} /> Turn the sound on</button>}
      {problem && <p className="auth-error" role="alert">{problem}</p>}

      <div className="lr-controls">
        {speaking && <button className="btn ghost" aria-pressed={me.isMicrophoneEnabled} disabled={status !== 'in'} onClick={() => turnOn('mic', !me.isMicrophoneEnabled)}><Icon name={me.isMicrophoneEnabled ? 'mic' : 'mic-off'} size={16} /> {me.isMicrophoneEnabled ? 'Mute' : 'Unmute'}</button>}
        {speaking && video && <button className="btn ghost" aria-pressed={me.isCameraEnabled} disabled={status !== 'in'} onClick={() => turnOn('camera', !me.isCameraEnabled)}><Icon name="video" size={16} /> {me.isCameraEnabled ? 'Camera off' : 'Camera on'}</button>}
        {!isHost && info.mine === 'speaker' && <button className="btn ghost" disabled={busy} onClick={() => act(() => api.livePerson(stream.id, user.id, 'listen'))}>Stop speaking</button>}
        {!isHost && info.mine !== 'speaker' && <button className="btn ghost" aria-pressed={info.mine === 'asked'} disabled={busy || status !== 'in'} onClick={() => act(() => api.liveHand(stream.id, info.mine !== 'asked'))}><Icon name="mic" size={16} /> {info.mine === 'asked' ? 'Asked · take it back' : 'Ask to speak'}</button>}
        {!isHost && <button className="btn ghost" onClick={() => leave('')}><Icon name="log-out" size={16} /> Leave</button>}
        {(isHost || info.canRun) && <button className="btn danger" disabled={busy} onClick={end}>End room</button>}
      </div>

      {info.asking.length > 0 && (
        <div className="lr-people">
          <h3>Asking to speak</h3>
          <ul>{info.asking.map((u) => (
            <li key={u.id}><Avatar user={u} size={32} /><b>{u.name}</b>
              <button className="btn primary small" disabled={busy} onClick={() => act(() => api.livePerson(stream.id, u.id, 'speak'))}>Let in</button>
              <button className="btn ghost small" disabled={busy} onClick={() => act(() => api.livePerson(stream.id, u.id, 'listen'))}>Not now</button></li>
          ))}</ul>
        </div>
      )}
      {info.canRun && room.remoteParticipants.size > 0 && (
        <div className="lr-people">
          <h3>In the room</h3>
          <ul>{[...room.remoteParticipants.values()].filter((p) => p.identity !== stream.host.id).map((p) => {
            const speaker = info.speakers.some((s) => s.id === p.identity)
            return (
              <li key={p.identity}><b>{p.name || 'Member'}</b>
                {speaker && p.isMicrophoneEnabled && <button className="btn ghost small" disabled={busy} onClick={() => act(() => api.livePerson(stream.id, p.identity, 'mute'))}>Mute</button>}
                {speaker && <button className="btn ghost small" disabled={busy} onClick={() => act(() => api.livePerson(stream.id, p.identity, 'listen'))}>Move to listening</button>}
                <button className="btn ghost small" disabled={busy} onClick={() => { if (window.confirm(`Take ${p.name || 'this person'} out of the room? They can’t come back in.`)) act(() => api.livePerson(stream.id, p.identity, 'remove')) }}>Take out</button></li>
            )
          })}</ul>
        </div>
      )}
      {!isHost && <div className="lr-report"><ReportButton targetType="user" targetId={stream.host.id} label="Report the host" /></div>}
    </section>
  )
}
