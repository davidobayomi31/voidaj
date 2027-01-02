// ── The Home feed ────────────────────────────────────────────────────
// Posts look like the mockup: face, name, when and who it's for, the
// words (with #tags and @mentions as links), the photos, then the
// engagement bar: Spark · Take · Loom · Stash (see Engage.jsx). The composer
// at the top posts to Public (everyone), City (people in your city) or
// one of your communities — Nuel: "what if I just wanted to make a
// public post", "people can either post public or post city".
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Poll } from './Poll.jsx'
import { Icon } from './Icons.jsx'
import { Avatar } from './bits.jsx'
import { EngageBar, RichText } from './Engage.jsx'
import { LinkCard } from './LinkCard.jsx'
import { MediaButtons, MediaTray, MediaView } from './Media.jsx'
import { ReportButton } from './ReportButton.jsx'
import { PostActions } from './PostActions.jsx'
import { findCommunity } from '../communities.js'
import { showVerifiedTick } from '../verification.js'
import { NameBadges } from './Badges.jsx'
import { SaveForLater, sendPost, useDraft } from './Drafts.jsx'
import { MentionTextarea } from './Mentions.jsx'
import { PostOptions, PostDetails, noOptions, photosFor, lifespanFor } from './PostOptions.jsx'

export const AUDIENCES = [
  { id: 'public', icon: 'globe', label: 'Public', sub: 'Anyone on VOIDAJ' },
  { id: 'city', icon: 'map-pin', label: 'City', sub: 'People in your city' },
  { id: 'community', icon: 'community', label: 'Community', sub: 'Members of one community' },
]

// Posts can also be for the people who follow you (Dec 24); events can't.
export const POST_AUDIENCES = [...AUDIENCES.slice(0, 2), { id: 'followers', icon: 'user-check', label: 'Followers', sub: 'Only people who follow you' }, AUDIENCES[2]]

export function Audience({ post }) {
  if (post.community) return <Link to={`/community/${post.community.id}`} className="fp-aud" style={{ color: post.community.accent }}><Icon name="community" size={12} /> {post.community.name}</Link>
  if (post.audience === 'city') return <span className="fp-aud"><Icon name="map-pin" size={12} /> {post.city || 'City'}</span>
  if (post.audience === 'followers') return <span className="fp-aud"><Icon name="user-check" size={12} /> Followers</span>
  return <span className="fp-aud"><Icon name="globe" size={12} /> Public</span>
}

// A Loom shows the post it spreads in a smaller card inside it.
function LoomedPost({ post }) {
  if (post.missing) return <div className="fp-loomed missing">The original post is no longer available.</div>
  return (
    <Link to={`/post/${post.id}`} className="fp-loomed">
      <span className="fp-loomed-who"><Avatar user={post.author} size={22} /> <b>{post.author.name}</b> <em>· {post.ago} ago</em></span>
      {post.title && <strong>{post.title}</strong>}
      {post.body && <p><RichText text={post.body} /></p>}
      {post.body && <LinkCard text={post.body} />}
      <MediaView media={post.media} />
    </Link>
  )
}

export function FeedPost({ post: first, onLoomed, onDeleted, role }) {
  const navigate = useNavigate()
  const { user: me } = useApp()
  // After an edit the card shows the saved version straight away.
  const [edited, setEdited] = useState(null)
  const post = edited || first
  // 'hidden' is the member's own hide (with Undo); 'deleted' is the author's delete.
  const [gone, setGone] = useState('')
  const c = post.community ?? findCommunity(post.communityId)
  const loomed = !!post.loomOf
  const stashItem = { kind: 'post', id: post.id, title: post.title || post.body?.slice(0, 60) || post.loomOf?.title || post.loomOf?.body?.slice(0, 60) || 'Post', subtitle: c ? `in ${c.name}` : post.audience === 'city' ? post.city : 'Public', href: `/post/${post.id}` }
  if (gone === 'deleted') return null
  if (gone === 'hidden') {
    return (
      <article className="card feed-post post-hidden-note">
        <span>Post hidden. You won’t see it again.</span>
        <button type="button" className="link-btn" onClick={() => api.unhidePost(post.id).then(() => setGone('')).catch(() => {})}>Undo</button>
      </article>
    )
  }
  // Tapping anywhere on a post that isn't a button, link or photo opens it
  // (Nuel, Dec 3: "If you tap on a post it doesn't open to see more").
  const open = (e) => {
    if (e.target.closest('a, button, input, textarea, select, label, video, img, .media-view, [role="menu"], [role="dialog"]')) return
    if (window.getSelection?.()?.toString()) return
    navigate(`/post/${post.id}`)
  }
  return (
    <article className="card feed-post tappable" onClick={open} data-post-id={post.id}>
      {loomed && <div className="fp-loom-tag"><Icon name="shuffle" size={13} /> {post.author.name.split(' ')[0]} loomed this</div>}
      <header className="fp-head">
        {/* The community name has its own link, so the whole row can't be one. */}
        <div className="fp-who">
          <Link to={`/profile/${post.author.id}`} aria-hidden="true" tabIndex={-1}><Avatar user={post.author} size={42} /></Link>
          <span>
            <Link to={`/profile/${post.author.id}`}><b>{post.author.name}<NameBadges user={post.author} /></b></Link>
            <em>{role && <><span className="cm-role">{role}</span> · </>}{post.ago} ago{post.editedAt ? ' · edited' : ''} · <Audience post={{ ...post, community: c }} />{post.activeUntil && post.author.id === me?.id ? <> · <span title="Public posts stay up for 90 days, then move to your archive (Settings → Data)">{Math.max(0, Math.ceil((post.activeUntil - Date.now()) / 86400000))} days left</span></> : null}</em>
          </span>
        </div>
        {post.author.id !== me?.id && <ReportButton targetType="post" targetId={post.id} />}
        <PostActions post={post} onEdited={setEdited} onDeleted={() => { setGone('deleted'); onDeleted?.() }} onHidden={() => setGone('hidden')} />
      </header>
      {(post.body || (post.title && !loomed)) && (
        <div className="fp-text">
          {post.title && !loomed && <Link to={`/post/${post.id}`}><strong>{post.title}</strong></Link>}
          {post.body && <p><RichText text={post.body} /></p>}
          {post.body && <LinkCard text={post.body} />}
        </div>
      )}
      {post.poll && <Poll key={post.id} postId={post.id} poll={post.poll} />}
      <PostDetails post={post} />
      <MediaView media={post.media} />
      {loomed && <LoomedPost post={post.loomOf} />}
      <EngageBar post={post} stashItem={stashItem} onLoomed={onLoomed} />
    </article>
  )
}

// `start` opens the composer already expanded (Add Hub → Post).
export function FeedComposer({ onPosted, onCancel, start = false, defaultAudience = 'public' }) {
  const { user, profile } = useApp()
  const navigate = useNavigate()
  const [open, setOpen] = useState(start)
  const [audience, setAudience] = useState(defaultAudience)
  const [communityId, setCommunityId] = useState(profile.communities[0] ?? '')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [media, setMedia] = useState([])
  const [opts, setOpts] = useState(noOptions)
  const [busy, setBusy] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [error, setError] = useState('')
  const clear = () => { setOpts(noOptions); setTitle(''); setBody(''); setMedia([]) }
  const [timing, setTiming] = useState(false)
  const { draft, problem, done } = useDraft((d) => {
    setOpen(true); setAudience(d.audience); if (d.communityId) setCommunityId(d.communityId)
    setTitle(d.title); setBody(d.body); setMedia(d.media); setOpts({ location: d.location, category: d.category || '', takesOff: d.takesOff })
  })
  const payload = () => ({ audience, communityId: audience === 'community' ? communityId : undefined, title, body, media, ...opts })
  const city = profile.city || 'your city'
  const mine = profile.communities.map(findCommunity).filter(Boolean)

  const canPost = audience === 'community' ? title.trim() && communityId : (body.trim() || title.trim() || media.length)
  const submit = async (e) => {
    e.preventDefault()
    if (!canPost || busy || preparing || timing) return
    setBusy(true); setError('')
    try {
      const post = await sendPost(payload(), draft)
      clear(); done(); setOpen(false)
      onPosted?.(post)
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  if (!user) {
    return (
      <button className="card composer-teaser" onClick={() => navigate('/auth')}>
        <span className="composer-teaser-face"><Icon name="user" size={18} /></span>
        <span>Step into VOIDAJ to post</span>
        <Icon name="image" size={18} />
      </button>
    )
  }
  if (!open && !problem) {
    // The desktop concepts put Photo · Video · Event · Opportunity under
    // "What's on your mind?"; a tap goes straight to the right place.
    return (
      <div className="card composer-teaser-wrap">
        <button className="composer-teaser" onClick={() => setOpen(true)}>
          <Avatar user={user} size={36} />
          <span>What’s happening in {city}?</span>
        </button>
        <div className="composer-quick">
          <button type="button" onClick={() => setOpen(true)}><Icon name="image" size={15} className="q-photo" /> Photo</button>
          <button type="button" onClick={() => setOpen(true)}><Icon name="video" size={15} className="q-video" /> Video</button>
          <Link to="/events/new"><Icon name="calendar" size={15} className="q-event" /> Event</Link>
          <Link to="/jobs/new"><Icon name="briefcase" size={15} className="q-job" /> Opportunity</Link>
        </div>
      </div>
    )
  }

  return (
    <form className="card feed-composer" onSubmit={submit}>
      <div className="fc-audience" role="radiogroup" aria-label="Who is this for?">
        {POST_AUDIENCES.map((a) => (
          <button key={a.id} type="button" role="radio" aria-checked={audience === a.id} className={audience === a.id ? 'on' : ''} onClick={() => setAudience(a.id)}>
            <Icon name={a.icon} size={14} /> {a.id === 'city' ? city : a.label}
          </button>
        ))}
      </div>
      {audience === 'community' && (
        mine.length ? (
          <select className="job-select" value={communityId} onChange={(e) => setCommunityId(e.target.value)} aria-label="Community">
            {mine.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        ) : <p className="meta-dim">Join a community first to post in it. <Link to="/communities">Find one</Link></p>
      )}
      <div className="fc-row">
        <Avatar user={user} size={36} />
        <div className="fc-fields">
          {audience === 'community' && <input className="fc-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" maxLength={140} />}
          <MentionTextarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} autoFocus aria-label="What’s happening"
            placeholder={audience === 'city' ? `Tell ${city} what’s happening… use #tags and @names` : audience === 'community' ? 'Start the discussion…' : audience === 'followers' ? 'Share with the people who follow you…' : 'Share with everyone… use #tags and @names'} />
        </div>
      </div>
      <MediaTray media={media} setMedia={setMedia} large max={photosFor(user)} />
      <PostOptions value={opts} onChange={setOpts} />
      {audience === 'followers' && <p className="meta-dim fc-lifespan"><Icon name="lock" size={12} /> Only people who follow you can see this. It can’t be loomed.</p>}
      {['public', 'city'].includes(audience) && <p className="meta-dim fc-lifespan"><Icon name="clock" size={12} /> Active for {lifespanFor(user)}, then it moves to your archive, where you can bring it back.</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      <SaveForLater payload={payload} ready={!!(body.trim() || title.trim() || media.length) && !preparing} draft={draft} busy={busy} problem={problem} onPicking={setTiming} onSaved={() => { clear(); done() }} />
      <div className="composer-foot">
        <MediaButtons media={media} setMedia={setMedia} onBusy={setPreparing} max={photosFor(user)} />
        <span className="fc-spacer" />
        <button type="button" className="btn ghost small" onClick={() => { if (draft || problem) { clear(); done() } if (onCancel) onCancel(); else setOpen(false) }}>Cancel</button>
        <button className="btn primary small" disabled={!canPost || busy || preparing || timing}>{busy ? 'Posting…' : 'Post'}</button>
      </div>
    </form>
  )
}
