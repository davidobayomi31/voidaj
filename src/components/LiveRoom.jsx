// Inside a live room. LiveKit carries the sound and pictures; who may speak
// is decided by server/live.js, and this page follows it. Laid out like
// Nuel's mock-up (Dec 25): the host large, who else is here, one row of buttons.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Room, RoomEvent, Track, DisconnectReason } from 'livekit-client'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { Avatar } from './bits.jsx'
import { ReportButton } from './ReportButton.jsx'
import { ShareLinkButton } from './ShareLinkButton.jsx'
import { CategoryTag } from './Categories.jsx'
import { tagOf } from '../categories.js'

const ENDED = 'The room has ended.'
const REMOVED = 'You were taken out of this room.'

// One person's picture (or their photo, with the camera off).
function Tile({ user, participant, me, host, video, main = false }) {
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
    <figure className={`lr-tile ${main ? 'lr-main' : ''} ${participant?.isSpeaking ? 'talking' : ''} ${track ? '' : 'plain'}`}>
      {track ? <video ref={el} autoPlay playsInline muted className={me ? 'mirror' : ''} /> : <Avatar user={user} size={main ? 96 : 44} />}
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

// What's being typed in the room.
function RoomChat({ said, onSay }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const list = useRef(null)
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight }, [said.length])
  const send = async (e) => {
    e.preventDefault()
    if (!text.trim()) return
    setError('')
    try { await onSay(text.trim()); setText('') } catch (x) { setError(x.message) }
  }
  return (
    <div className="lr-people lr-chat">
      <h3>Chat</h3>
      <ul ref={list} aria-live="polite">{said.length === 0 && <li className="meta-dim">Say hello. The chat goes when the room ends.</li>}
        {said.map((m) => <li key={m.id}><Avatar user={m.user} size={28} /><p><b>{m.user.name}</b> {m.body}</p></li>)}</ul>
      <form onSubmit={send}><input value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="Message the room" aria-label="Message the room" /><button className="btn primary icon-only" aria-label="Send" disabled={!text.trim()}><Icon name="send" size={16} /></button></form>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </div>
  )
}

export default function LiveRoom({ stream, community, onLeave }) {
  const { user } = useApp()
  const [room] = useState(() => new Room({ adaptiveStream: true, dynacast: true }))
  const [info, setInfo] = useState({ stream, canRun: false, mine: null, speakers: [], asking: [] })
  const [status, setStatus] = useState('connecting') // 'connecting' | 'in' | 'reconnecting'
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [panel, setPanel] = useState('') // '' | 'people' | 'chat'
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
  const listening = [...room.remoteParticipants.values()].filter((p) => !onStage.some((u) => u.id === p.identity)).map((p) => ({ id: p.identity, name: p.name || 'Member' }))
  // Everyone who can speak is always shown; listeners fill the row up.
  const guests = onStage.slice(1)
  const seen = listening.slice(0, Math.max(0, 3 - guests.length))
  const rest = listening.length - seen.length
  const say = async (body) => { const said = await api.liveSay(stream.id, body); setInfo((x) => ({ ...x, said })) }
  const flip = (id) => setPanel((x) => (x === id ? '' : id))

  return (
    <section className="card live-room" aria-label={`Live room: ${stream.title}`}>
      <header className="lr-top">
        <button type="button" className="icon-btn subtle" aria-label="Back" onClick={() => leave('')}><Icon name="chevron-left" size={20} /></button>
        <span className="live-badge"><span className="live-dot" /> LIVE</span>
        <span className="lr-count"><Icon name="users" size={13} /> {status === 'connecting' ? 'Joining…' : status === 'reconnecting' ? 'Reconnecting…' : `${others} other${others === 1 ? '' : 's'} here`}</span>
      </header>

      <Tile main user={stream.host} participant={person(stream.host.id)} me={isHost} host video={video} />
      {voices.map((t) => <Voice key={t.trackSid} track={t.track} />)}

      <div className="lr-about">
        <h2>{stream.title}</h2>
        {community && <p>{community.name}</p>}
        <div className="lr-chips"><span className="cat-tag"><Icon name={video ? 'video' : 'mic'} size={11} /> {video ? 'Live video' : 'Audio only'}</span>{community && <CategoryTag id={tagOf(community)} short={false} />}</div>
      </div>

      {(guests.length > 0 || listening.length > 0) && (
        <div className="lr-row">
          {guests.map((u) => <Tile key={u.id} user={u} participant={person(u.id)} me={u.id === user.id} video={video} />)}
          {seen.map((u) => <Tile key={u.id} user={u} />)}
          {rest > 0 && <button type="button" className="lr-tile lr-rest" aria-label={`${rest} more here`} onClick={() => setPanel('people')}>+{rest}</button>}
        </div>
      )}

      {status === 'in' && !room.canPlaybackAudio && <button className="btn primary" onClick={() => room.startAudio()}><Icon name="volume" size={15} /> Turn the sound on</button>}
      {problem && <p className="auth-error" role="alert">{problem}</p>}

      <div className="lr-controls">
        {speaking && <button className={me.isMicrophoneEnabled ? '' : 'off'} aria-label={me.isMicrophoneEnabled ? 'Mute' : 'Unmute'} aria-pressed={me.isMicrophoneEnabled} disabled={status !== 'in'} onClick={() => turnOn('mic', !me.isMicrophoneEnabled)}><Icon name={me.isMicrophoneEnabled ? 'mic' : 'mic-off'} size={19} /></button>}
        {speaking && video && <button className={me.isCameraEnabled ? '' : 'off'} aria-label={me.isCameraEnabled ? 'Camera off' : 'Camera on'} aria-pressed={me.isCameraEnabled} disabled={status !== 'in'} onClick={() => turnOn('camera', !me.isCameraEnabled)}><Icon name="video" size={19} /></button>}
        {!isHost && info.mine !== 'speaker' && <button className="wide" aria-pressed={info.mine === 'asked'} disabled={busy || status !== 'in'} onClick={() => act(() => api.liveHand(stream.id, info.mine !== 'asked'))}><Icon name="mic" size={17} /> {info.mine === 'asked' ? 'Asked · take it back' : 'Ask to speak'}</button>}
        <button aria-label="People" aria-expanded={panel === 'people'} onClick={() => flip('people')}><Icon name="users" size={19} /></button>
        <button aria-label="Chat" aria-expanded={panel === 'chat'} onClick={() => flip('chat')}><Icon name="message-circle" size={19} /></button>
        {community && <ShareLinkButton path={`/community/${community.id}?tab=live`} title={stream.title} text={`${stream.host.name} is live in ${community.name} on VOIDAJ`} label="" className="" />}
        {isHost || info.canRun ? <button className="end" aria-label="End room" disabled={busy} onClick={end}>End</button> : <button className="end" onClick={() => leave('')}>Leave</button>}
      </div>
      {!isHost && info.mine === 'speaker' && <button className="link-btn" disabled={busy} onClick={() => act(() => api.livePerson(stream.id, user.id, 'listen'))}>Stop speaking</button>}
      {!isHost && info.canRun && <button className="link-btn" onClick={() => leave('')}>Leave without ending it</button>}
      {panel === 'chat' && <RoomChat said={info.said || []} onSay={say} />}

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
      {panel === 'people' && !info.canRun && (
        <div className="lr-people">
          <h3>In the room</h3>
          <ul>{[...onStage, ...listening].map((u) => <li key={u.id}><Avatar user={u} size={32} /><b>{u.id === user.id ? 'You' : u.name}</b><span className="meta-dim">{u.id === stream.host.id ? 'Host' : guests.some((g) => g.id === u.id) ? 'Speaking' : 'Listening'}</span></li>)}</ul>
        </div>
      )}
      {panel === 'people' && info.canRun && (
        <div className="lr-people">
          <h3>In the room</h3>
          {room.remoteParticipants.size === 0 && <p className="meta-dim">Nobody else yet. Share the room to bring people in.</p>}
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
