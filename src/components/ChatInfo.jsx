// Chat info: what's been shared in a conversation (Nuel, Dec 23: "the
// place that shows things like save media and things like that"). Opens from
// the ⓘ button: photos and videos in a grid, links, and voice notes, plus
// the person's profile (or the group's people) and, for one-to-one chats,
// Block and Report.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { Avatar } from './bits.jsx'
import { MediaView } from './Media.jsx'
import { ReportButton } from './ReportButton.jsx'
import { askConfirm } from './ConfirmHost.jsx'
import { clipSrc } from '../videoStudio.js'
import { Overlay } from './Overlay.jsx'

const TABS = [
  { id: 'media', label: 'Media', icon: 'image', none: 'No photos or videos yet', hint: 'Photos and videos sent in this chat show up here.' },
  { id: 'links', label: 'Links', icon: 'link', none: 'No links yet', hint: 'Links sent in this chat show up here.' },
  { id: 'voice', label: 'Voice notes', icon: 'mic', none: 'No voice notes yet', hint: 'Voice notes sent in this chat show up here.' },
]
const day = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }

export function ChatInfo({ other, group, meId, vanishLabel, blocked, onBlock, onPeople, onClose, prefs, onPrefs, onDelete }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('media')
  const [zoom, setZoom] = useState(null)
  const id = group ? group.id : other.id
  useEffect(() => {
    let live = true
    const get = group ? api.sharedInChat(id) : api.sharedInThread(id)
    get.then((d) => { if (live) setData(d) }).catch((e) => { if (live) setError(e.message) })
    return () => { live = false }
  }, [id, !!group]) // eslint-disable-line react-hooks/exhaustive-deps
  // Escape closes the open photo first, then the page.
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') { if (zoom) setZoom(null); else onClose() } }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [zoom, onClose])

  const who = (x) => (x.fromId === meId ? 'You' : group ? '' : other.name.split(' ')[0])
  const when = (x) => [who(x), day(x.at)].filter(Boolean).join(' · ')
  const now = TABS.find((t) => t.id === tab)
  const items = data?.[tab] ?? []
  const block = async () => {
    const first = other.name.split(' ')[0]
    if (!blocked && !(await askConfirm({ title: `Block ${other.name}?`, body: `${first} won’t be able to message you, and you won’t see their posts. You can unblock them any time.`, confirm: 'Block', danger: true }))) return
    try { await onBlock() } catch (e) { setError(e.message) }
  }

  return (
    <Overlay onClick={onClose}>
      <div className="dm-modal ci" role="dialog" aria-modal="true" aria-label="Chat info" onClick={(e) => e.stopPropagation()}>
        <div className="dm-modal-head">
          <span />
          <strong>Chat info</strong>
          <button type="button" className="dm-icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" size={20} /></button>
        </div>
        <div className="ci-body">
          <div className="ci-who">
            {group ? <span className="ci-group"><Icon name="users" size={26} /></span> : <Avatar user={other} size={64} />}
            <span>
              <strong>{group ? group.name : other.name}</strong>
              <span className="dm-muted">{group ? `${group.memberCount} member${group.memberCount === 1 ? '' : 's'}` : other.handle}</span>
            </span>
            {group
              ? <button type="button" className="btn ghost small" onClick={onPeople}>People</button>
              : <Link to={`/profile/${other.id}`} className="btn ghost small">Profile</Link>}
          </div>
          {vanishLabel && <p className="ci-vanish"><Icon name="clock" size={15} /> <span>Disappearing messages: <b>{vanishLabel}</b></span></p>}

          {prefs && (
            <div className="ci-prefs">
              <button type="button" className="btn ghost small" aria-pressed={!!prefs.muted} onClick={() => onPrefs({ muted: !prefs.muted }).catch((e) => setError(e.message))}><Icon name="bell" size={14} /> {prefs.muted ? 'Unmute' : 'Mute'}</button>
              <button type="button" className="btn ghost small" aria-pressed={!!prefs.archived} onClick={() => onPrefs({ archived: !prefs.archived }).catch((e) => setError(e.message))}><Icon name="inbox" size={14} /> {prefs.archived ? 'Move to chats' : 'Archive'}</button>
              <span className="dm-muted">{prefs.muted ? 'No alerts from this chat. Only you know it’s muted.' : prefs.archived ? 'Tidied away. It comes back when there’s a new message.' : ''}</span>
            </div>
          )}

          <div className="ci-tabs" role="tablist" aria-label="Shared in this chat">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
                {t.label}{data?.[t.id]?.length ? <em>{data[t.id].length}</em> : null}
              </button>
            ))}
          </div>

          {error && <p className="auth-error ci-pad" role="alert">{error}</p>}
          {!data && !error && <p className="dm-muted ci-pad">Loading…</p>}
          {data && items.length === 0 && (
            <div className="ci-empty"><Icon name={now.icon} size={28} /><strong>{now.none}</strong><span className="dm-muted">{now.hint}</span></div>
          )}
          {tab === 'media' && items.length > 0 && (
            <div className="ci-grid">
              {items.map((m) => (
                <button key={m.id} type="button" onClick={() => setZoom(m)} aria-label={`Open ${m.kind === 'video' ? 'video' : 'photo'}, ${when(m)}`}>
                  {m.kind === 'video' && !m.poster ? <video src={`${m.src}#t=0.1`} preload="metadata" muted playsInline /> : <img src={m.poster || m.src} alt="" loading="lazy" decoding="async" />}
                  {m.kind === 'video' && <span className="ci-play"><Icon name="play" size={16} /></span>}
                </button>
              ))}
            </div>
          )}
          {tab === 'links' && items.map((l) => (
            <a key={l.id} className="ci-row" href={l.url} target="_blank" rel="noopener noreferrer nofollow">
              <span className="ci-row-icon"><Icon name="link" size={18} /></span>
              <span><strong>{host(l.url)}</strong><span className="ci-url">{l.url}</span><span className="dm-muted">{when(l)}</span></span>
            </a>
          ))}
          {tab === 'voice' && items.map((v) => (
            <div key={v.id} className="ci-voice"><MediaView media={[v]} /><span className="dm-muted">{when(v)}</span></div>
          ))}

          {onDelete && <div className="ci-safety"><button type="button" className="btn ghost small ci-delete" onClick={() => onDelete().catch((e) => setError(e.message))}><Icon name="trash" size={14} /> Delete chat</button></div>}
          {!group && (
            <div className="ci-safety">
              <button type="button" className="btn ghost small" onClick={block}>{blocked ? 'Unblock' : 'Block'}</button>
              <ReportButton targetType="user" targetId={other.id} />
            </div>
          )}
        </div>
      </div>
      {zoom && (
        <Overlay className="media-zoom ci-zoom" role="dialog" aria-label={zoom.kind === 'video' ? 'Video' : 'Photo'} onClick={(e) => { e.stopPropagation(); setZoom(null) }}>
          {zoom.kind === 'video'
            ? <video src={clipSrc(zoom)} poster={zoom.poster || undefined} controls autoPlay playsInline onClick={(e) => e.stopPropagation()} />
            : <img src={zoom.src} alt="" />}
        </Overlay>
      )}
    </Overlay>
  )
}
