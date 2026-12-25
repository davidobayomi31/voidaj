// Who's in a group chat: see everyone, add people to a private group, take
// someone out (its owner), or leave. Private groups are invite-only, so
// this is the only way in. The server decides who can do what
// (server/index.js, "Group chats").
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { Avatar } from './bits.jsx'
import { askConfirm } from './ConfirmHost.jsx'
import { Overlay } from './Overlay.jsx'

export function GroupPeople({ group, meId, onChange, onLeft, onClose }) {
  const [data, setData] = useState(null)
  const [q, setQ] = useState('')
  const [found, setFound] = useState([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const load = () => api.chatMembers(group.id).then(setData).catch((e) => setError(e.message))
  useEffect(() => { load() }, [group.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!q.trim()) { setFound([]); return }
    let live = true
    const t = setTimeout(() => api.searchPeople(q.trim()).then((p) => { if (live) setFound(p) }).catch(() => { if (live) setFound([]) }), 250)
    return () => { live = false; clearTimeout(t) }
  }, [q])
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  const act = async (id, fn) => {
    if (busy) return
    setBusy(id); setError('')
    try { await fn() } catch (e) { setError(e.message) }
    setBusy('')
  }
  const add = (u) => act(u.id, async () => { await api.addToChat(group.id, u.id); await load(); onChange?.() })
  const remove = (u) => window.confirm(`Remove ${u.name} from ${group.name}?`)
    && act(u.id, async () => { await api.removeFromChat(group.id, u.id); await load(); onChange?.() })
  const leave = () => window.confirm(group.communityId ? `Leave ${group.name}?` : `Leave ${group.name}? Someone in it has to add you to get back in.`)
    && act('leave', async () => { await api.removeFromChat(group.id, meId); onLeft?.() })

  const removeGroup = async () => {
    if (!(await askConfirm({ title: `Delete ${group.name}?`, body: 'The group and every message in it are deleted for everyone. This can’t be undone.', confirm: 'Delete group', danger: true }))) return
    act('delete', async () => { await api.deleteChat(group.id); onLeft?.() })
  }

  const members = data?.members ?? []
  const inIt = new Set(members.map((m) => m.id))
  const searching = !!(data?.canAdd && q.trim())
  const hits = found.filter((u) => u.id !== meId)
  const rows = searching ? hits : members
  return (
    <Overlay onClick={onClose}>
      <div className="dm-modal gp-modal" role="dialog" aria-modal="true" aria-label={`People in ${group.name}`} onClick={(e) => e.stopPropagation()}>
        <div className="dm-modal-head">
          <span />
          <strong>People in this group</strong>
          <button type="button" className="dm-icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" size={20} /></button>
        </div>
        {data?.canAdd && (
          <label className="dm-modal-search">
            <span>Add:</span>
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or @username" aria-label="Find someone to add" />
          </label>
        )}
        {data && (
          <p className="dm-muted gp-note">
            {data.canAdd ? 'Invite-only: only people here can find or read this group. Anyone you add can also read earlier messages.'
              : group.communityId ? 'For members of the community. They can join from its Chat tab.' : 'For people going to the event.'}
          </p>
        )}
        {error && <p className="auth-error gp-note" role="alert">{error}</p>}
        <div className="dm-modal-list">
          {!data && !error && <p className="dm-muted gp-note">Loading…</p>}
          {searching && hits.length === 0 && <p className="dm-muted gp-note">No one found.</p>}
          {rows.map((u) => (
            <div key={u.id} className="gp-row">
              <Avatar user={u} size={44} />
              <Link to={`/profile/${u.id}`} className="dm-person-text">
                <strong>{u.name}{u.id === meId ? ' (you)' : ''}</strong>
                <span className="dm-muted">{u.id === data.ownerId ? 'Group owner' : u.handle}</span>
              </Link>
              {searching
                ? (inIt.has(u.id)
                  ? <span className="dm-muted gp-in"><Icon name="check" size={14} /> In the group</span>
                  : <button type="button" className="btn primary small" disabled={!!busy} onClick={() => add(u)}>{busy === u.id ? 'Adding…' : 'Add'}</button>)
                : data.canRemove && u.id !== meId
                  && <button type="button" className="btn ghost small" disabled={!!busy} onClick={() => remove(u)} aria-label={`Remove ${u.name}`}>Remove</button>}
            </div>
          ))}
        </div>
        {data?.canLeave && <button type="button" className="gp-leave" disabled={!!busy} onClick={leave}>Leave group</button>}
        {data?.canDelete && <button type="button" className="gp-leave" disabled={!!busy} onClick={removeGroup}>{busy === 'delete' ? 'Deleting…' : 'Delete group for everyone'}</button>}
      </div>
    </Overlay>
  )
}
