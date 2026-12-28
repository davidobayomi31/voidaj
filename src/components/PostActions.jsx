// Post actions (Nuel, Nov 22: "she don't have post actions like delete or
// hide"). A ⋯ menu on a post: the author can delete it; everyone else can
// hide it from their own view. Hiding can be undone straight away.
import { useState } from 'react'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { ReportButton } from './ReportButton.jsx'
import { fitMenu } from '../menuFit.js'
import { Icon } from './Icons.jsx'
import { MediaButtons, MediaTray } from './Media.jsx'
import { MentionTextarea } from './Mentions.jsx'
import { PostOptions, photosFor } from './PostOptions.jsx'
import { Overlay } from './Overlay.jsx'

// Edit your own post: words and photos (Nuel, Dec 4). Where it was posted stays.
function EditPostDialog({ post, onClose, onSaved }) {
  const { user } = useApp()
  const most = Math.max(photosFor(user), post.media?.length || 0)
  const [title, setTitle] = useState(post.title || '')
  const [body, setBody] = useState(post.body || '')
  const [media, setMedia] = useState(post.media || [])
  const [opts, setOpts] = useState({ location: post.location || '', category: post.category || '', takesOff: !!post.takesOff })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const community = !!post.community
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setError('')
    try { onSaved(await api.editPost(post.id, { title, body, media: media === post.media ? undefined : media, ...opts })) } catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <Overlay role="dialog" aria-label="Edit post" onClick={onClose}>
      <form className="card modal-card edit-post" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h3>Edit post</h3>
        {(community || post.title) && <input className="fc-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" maxLength={140} />}
        <MentionTextarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} autoFocus aria-label="Post text" />
        <MediaTray media={media} setMedia={setMedia} large max={most} />
        <PostOptions value={opts} onChange={setOpts} />
        {error && <p className="auth-error">{error}</p>}
        <div className="composer-foot">
          <MediaButtons media={media} setMedia={setMedia} max={most} />
          <span className="fc-spacer" />
          <button type="button" className="btn ghost small" onClick={onClose}>Cancel</button>
          <button className="btn primary small" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Overlay>
  )
}

const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
export function PostActions({ post, onDeleted, onHidden, onEdited, size = 15 }) {
  const { user } = useApp()
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  // Above the early return: hooks must run on every render, signed in or not.
  const [renewed, setRenewed] = useState(null)
  if (!user) return null
  const mine = post.author?.id === user.id

  const renew = async () => {
    setBusy(true); setError('')
    try { setRenewed((await api.renewPost(post.id)).activeUntil) } catch (e) { setError(e.message) }
    setBusy(false)
  }
  const close = () => { setOpen(false); setConfirm(false); setError('') }
  const del = async () => {
    setBusy(true); setError('')
    try { await api.deletePost(post.id); close(); onDeleted?.(post) } catch (e) { setError(e.message) }
    setBusy(false)
  }
  const hide = async () => {
    setBusy(true); setError('')
    try { await api.hidePost(post.id); close(); onHidden?.(post) } catch (e) { setError(e.message) }
    setBusy(false)
  }

  return (
    <span className="report-wrap post-actions">
      <button type="button" className="report-btn post-actions-btn" onClick={() => (open ? close() : setOpen(true))}
        aria-label="Post actions" aria-expanded={open}><Icon name="more" size={size} /></button>
      {open && (
        <div className="report-menu post-actions-menu" role="menu" ref={fitMenu}>
          {mine && !post.loomOf && !confirm && (
            <button type="button" className="report-reason" onClick={() => { setOpen(false); setEditing(true) }}><Icon name="edit" size={14} /> Edit post</button>
          )}
          {/* Keep Active: a public post leaves the feed after a while. */}
          {mine && !confirm && post.activeUntil && !post.archived && (renewed
            ? <div className="report-menu-head" role="status">Stays up until {day(renewed)}.</div>
            : (user.planGives?.renewPosts || user.credits?.keep > 0) && <button type="button" className="report-reason" disabled={busy} onClick={renew}><Icon name="clock" size={14} /> {busy ? 'Renewing…' : user.planGives?.renewPosts ? 'Keep it up longer' : 'Keep it up longer, with your reward'}</button>)}
          {mine ? (confirm ? (
            <>
              <div className="report-menu-head">Delete this post? You can get it back for a few days in Settings → Data.</div>
              <button type="button" className="report-reason danger" onClick={del} disabled={busy}>{busy ? 'Deleting…' : 'Yes, delete it'}</button>
              <button type="button" className="report-reason" onClick={() => setConfirm(false)}>Keep it</button>
            </>
          ) : (
            <button type="button" className="report-reason danger" onClick={() => setConfirm(true)}><Icon name="trash" size={14} /> Delete post</button>
          )) : (
            <button type="button" className="report-reason" onClick={hide} disabled={busy}><Icon name="eye" size={14} /> {busy ? 'Hiding…' : 'Hide this post'}</button>
          )}
          {/* On phones, Report lives here instead of beside the name (Dec 3: less on each post). */}
          {!mine && <div className="post-actions-report"><ReportButton targetType="post" targetId={post.id} size={14} /></div>}
          {/* Admins can take down anyone's post (Nuel, Dec 3). */}
          {!mine && user.isAdmin && (
            <button type="button" className="report-reason danger" disabled={busy} onClick={async () => {
              if (!window.confirm('Take this post down for everyone? It goes in the audit log.')) return
              setBusy(true); setError('')
              try { await api.adminRemovePost(post.id); close(); onDeleted?.(post) } catch (e) { setError(e.message) }
              setBusy(false)
            }}><Icon name="shield" size={14} /> Take down (admin)</button>
          )}
          {error && <div className="report-menu-head" role="alert">{error}</div>}
        </div>
      )}
      {editing && <EditPostDialog post={post} onClose={() => setEditing(false)} onSaved={(p) => { setEditing(false); onEdited?.(p) }} />}
    </span>
  )
}
