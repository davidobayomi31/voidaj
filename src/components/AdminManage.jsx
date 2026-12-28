// Admin → Communities & Events → Manage: find any community or event, open
// it, suspend it (reversible) or take it down (Nuel, Dec 27).
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { askConfirm } from './ConfirmHost.jsx'

// Asks why, and returns the reason, or null when they back out.
export function askReason(what) {
  const r = window.prompt(`Why are you ${what}? The owner may see this, and it goes in the audit log.`)
  if (r === null) return null
  if (!r.trim()) { window.alert('Write a short reason first.'); return null }
  return r.trim()
}

export async function pausePlace(kind, item) {
  if (item.suspended) {
    if (!(await askConfirm({ title: `Put “${item.name}” back?`, body: 'Everyone can see and use it again.', confirm: 'Put it back' }))) return false
    await api.adminPause(kind, item.id, false)
    return true
  }
  const reason = askReason(`suspending “${item.name}”`)
  if (!reason) return false
  await api.adminPause(kind, item.id, true, reason)
  return true
}

export async function removePlace(kind, item) {
  const reason = askReason(`${kind === 'communities' ? 'deleting' : 'taking down'} “${item.name}”`)
  if (!reason) return false
  const sure = await askConfirm(kind === 'communities'
    ? { title: `Delete ${item.name}?`, body: 'Its posts, chat, events and members are removed for everyone. This can’t be undone. To stop it for now, suspend it instead.', confirm: 'Delete community', danger: true }
    : { title: `Take down ${item.name}?`, body: 'It disappears from every list and its page closes.', confirm: 'Take it down', danger: true })
  if (!sure) return false
  if (kind === 'communities') await api.deleteCommunity(item.id, reason)
  else await api.adminRemoveEvent(item.id, reason)
  return true
}

export function AdminManage() {
  const [kind, setKind] = useState('communities')
  const [q, setQ] = useState('')
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const load = () => api.adminManage(kind, q).then((d) => { setItems(d); setError('') }).catch((e) => setError(e.message))
  useEffect(() => { setItems(null); const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t) }, [kind, q]) // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (fn, item) => { try { if (await fn(kind, item)) load() } catch (e) { window.alert(e.message) } }
  const one = kind === 'communities' ? 'community' : 'event'
  return (
    <section>
      <div className="seg" role="tablist" aria-label="What to manage">
        {[['communities', 'Communities'], ['events', 'Events']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={kind === id} className={kind === id ? 'on' : ''} onClick={() => setKind(id)}>{label}</button>
        ))}
      </div>
      <form className="search-pill" role="search" onSubmit={(e) => e.preventDefault()} style={{ marginTop: 12 }}>
        <Icon name="search" size={16} />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${kind} by name`} aria-label={`Search ${kind}`} />
      </form>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {!items && !error && <p className="meta-dim">Loading…</p>}
      {items && !items.length && <p className="meta-dim">{q ? `No ${one} matches “${q}”.` : `No ${kind} yet.`}</p>}
      <ul className="adm-manage-list">
        {(items || []).map((i) => (
          <li key={i.id}>
            <span>
              <Link to={`/${one}/${i.id}`}><b>{i.name}</b></Link>
              <em>{[i.owner && `By ${i.owner}`, i.city, i.date, `${i.people} ${kind === 'communities' ? (i.people === 1 ? 'member' : 'members') : 'going'}`].filter(Boolean).join(' · ')}{i.suspended && i.reason ? ` · ${i.reason}` : ''}</em>
            </span>
            {i.suspended && <b className="adm-paused">Suspended</b>}
            {i.removed ? <b className="adm-paused">Taken down</b> : <>
              <button type="button" className="btn ghost small" onClick={() => act(pausePlace, i)}>{i.suspended ? 'Put back' : 'Suspend'}</button>
              <button type="button" className="btn danger small" onClick={() => act(removePlace, i)}><Icon name="trash" size={14} /> {kind === 'communities' ? 'Delete' : 'Take down'}</button>
            </>}
          </li>
        ))}
      </ul>
    </section>
  )
}
