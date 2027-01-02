// Thread — a full post with vote-ranked, threaded comments. The Reddit
// structure the CEO wants to keep: communities + comment threads + voting.
import { useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams, Link, useNavigate } from 'react-router-dom'
import { findCommunity } from '../communities.js'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { useSeo, isSampleId } from '../seo.js'
import { askConfirm } from '../components/ConfirmHost.jsx'
import { Icon } from '../components/Icons.jsx'
import { Avatar } from '../components/bits.jsx'
import { EngageBar, RichText } from '../components/Engage.jsx'
import { LinkCard } from '../components/LinkCard.jsx'
import { ReportButton } from '../components/ReportButton.jsx'
import { PostActions } from '../components/PostActions.jsx'
import { MediaView } from '../components/Media.jsx'
import { MentionTextarea } from '../components/Mentions.jsx'
import { Audience } from '../components/Feed.jsx'
import { Poll } from '../components/Poll.jsx'
import { PostDetails } from '../components/PostOptions.jsx'

// Like and dislike on a take (Nuel, Nov 27: "People should be able to like
// comment also"; Dec 3: "Include dislike in the replies"). A like is an
// upvote and a dislike a downvote on the comment, so the takes people like
// still rise to the top. Tapping the same one again takes it back.
function LikeTake({ comment }) {
  const { user } = useApp()
  const navigate = useNavigate()
  const [vote, setVote] = useState(comment.myVote || 0)
  const [score, setScore] = useState(comment.score || 0)
  const [busy, setBusy] = useState(false)
  const cast = async (value) => {
    if (!user) return navigate('/auth')
    if (busy) return
    setBusy(true)
    const before = { vote, score }
    const next = vote === value ? 0 : value
    setVote(next); setScore((n) => n - vote + next)
    try {
      const res = await api.vote('comment', comment.id, next)
      setVote(res.myVote || 0); setScore(res.score)
    } catch { setVote(before.vote); setScore(before.score) }
    setBusy(false)
  }
  return (
    <>
      <button className={`link-btn take-like${vote === 1 ? ' on' : ''}`} onClick={() => cast(1)} aria-pressed={vote === 1} aria-label={vote === 1 ? 'Unlike this take' : 'Like this take'}>
        <Icon name="heart" size={13} /> {score > 0 ? score : 'Like'}
      </button>
      <button className={`link-btn take-dislike${vote === -1 ? ' on' : ''}`} onClick={() => cast(-1)} aria-pressed={vote === -1} aria-label={vote === -1 ? 'Take back your dislike' : 'Dislike this take'}>
        <Icon name="thumbs-down" size={13} />
      </button>
    </>
  )
}

function CommentNode({ comment, depth, closed, onReplied, onRefresh }) {
  const { user } = useApp()
  const navigate = useNavigate()
  const [replying, setReplying] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  // Errors here (posting too fast, a blocked word, "You just said that",
  // the post was deleted, no connection) used to be swallowed: the button
  // came back on and nothing said why the reply didn't appear.
  const [sendError, setSendError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true); setSendError('')
    try {
      const res = await api.addComment(comment.postId, { body: text, parentId: comment.id })
      setText(''); setReplying(false); onReplied(res)
    } catch (err) { setSendError(err.message || 'Your reply didn’t go through. Try again.') }
    setBusy(false)
  }

  return (
    <div id={`take-${comment.id}`} className={`comment ${depth > 0 ? 'nested' : ''}`}>
      <div className="comment-row">
        <div className="comment-body">
          {comment.hidden ? (
            <p className="comment-removed"><Icon name="shield" size={13} /> This take was removed</p>
          ) : comment.blocked ? (
            <p className="comment-removed"><Icon name="shield" size={13} /> Hidden: one of you blocked the other</p>
          ) : (
            <>
              <div className="comment-head">
                {/* Any name opens that person's profile (Nuel, Nov 28). */}
                <Link to={`/profile/${comment.author.id}`} className="name-link"><Avatar user={comment.author} size={24} /></Link>
                <Link to={`/profile/${comment.author.id}`} className="name-link"><strong>{comment.author.name}</strong></Link>
                <span className="meta-dim">· {comment.ago} ago</span>
              </div>
              <p className="comment-text"><RichText text={comment.body} /></p>
              <div className="comment-actions">
                <LikeTake comment={comment} />
                {!closed && (
                  <button className="link-btn" onClick={() => (user ? setReplying((r) => !r) : navigate('/auth'))}>
                    <Icon name="reply" size={13} /> Reply
                  </button>
                )}
                <ReportButton targetType="comment" targetId={comment.id} />
                {user && comment.author?.id === user.id && (
                  <button className="link-btn" onClick={() => { if (window.confirm('Delete this take? You can get it back for a few days in Settings → Data.')) api.deleteComment(comment.id).then(() => onRefresh?.()).catch((err) => setSendError(err.message || 'Couldn’t delete that. Try again.')) }}>
                    <Icon name="trash" size={13} /> Delete
                  </button>
                )}
              </div>
              {replying && (
                <form className="reply-box" onSubmit={submit}>
                  <TakeBox value={text} onChange={(e) => setText(e.target.value)} placeholder={`Reply to ${comment.author.name.split(' ')[0]}…`} aria-label="Your reply" autoFocus />
                  <button className="btn primary small" disabled={!text.trim() || busy}>Reply</button>
                </form>
              )}
              {sendError && <p className="auth-error" role="alert">{sendError}</p>}
            </>
          )}
          {comment.replies?.length > 0 && (
            <div className="comment-children">
              {comment.replies.map((c) => <CommentNode key={c.id} comment={c} depth={depth + 1} closed={closed} onReplied={onReplied} onRefresh={onRefresh} />)}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// A one-line box for takes and replies. A lone <input> in a form looks like a
// login form to iOS, which then offers the saved VOIDAJ password over the
// keyboard (Nuel, Nov 27); a textarea with autocomplete off never gets that.
// Enter posts, Shift+Enter starts a new line, and it grows as you type.
function TakeBox({ value, onChange, ...rest }) {
  const ref = useRef(null)
  useEffect(() => { const el = ref.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px` } }, [value])
  return (
    <MentionTextarea ref={ref} rows={1} value={value} onChange={onChange} autoComplete="off" autoCorrect="on" spellCheck enterKeyHint="send"
      data-1p-ignore data-lpignore="true" className="take-box"
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }}
      {...rest} />
  )
}

export default function Thread() {
  const { id } = useParams()
  const { user, follow } = useApp()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [sendError, setSendError] = useState('')

  useEffect(() => {
    setData(null); setError(null)
    api.getPost(id).then(setData).catch((e) => setError(e.message))
  }, [id])
  // From a notification: straight to the take it's about.
  const [params] = useSearchParams()
  const take = params.get('take')
  const ready = !!data
  useEffect(() => {
    if (!ready || !take) return
    const el = document.getElementById(`take-${take}`)
    el?.scrollIntoView({ block: 'center' }); el?.classList.add('found')
    const t = setTimeout(() => el?.classList.remove('found'), 4000)
    return () => clearTimeout(t)
  }, [ready, take])
  const seoPost = data?.post
  useSeo(seoPost ? { title: seoPost.title || String(seoPost.body || '').slice(0, 60), description: seoPost.body, noindex: isSampleId(seoPost.id) || !!seoPost.author?.sample || !!error } : {})

  if (error) return <div className="page thread-page"><p className="meta-dim">{error}</p><Link to="/" className="btn ghost small">Back to the city</Link></div>
  if (!data) return <div className="page thread-page"><p className="meta-dim">Loading…</p></div>

  const { post, comments } = data
  const community = findCommunity(post.communityId)

  const addTopComment = async (e) => {
    e.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true); setSendError('')
    try { const res = await api.addComment(post.id, { body: text }); setText(''); setData(res) }
    catch (err) { setSendError(err.message || 'Your take didn’t go through. Try again.') }
    setBusy(false)
  }

  return (
    <div className="page thread-page" style={{ '--accent': community?.accent ?? 'var(--gold)' }}>
      {/* Posts outside a community have no ThreadSide, so the grid drops to a
          single centred column instead of reserving an empty 320px rail. */}
      <div className={`space-grid thread-grid${community ? '' : ' thread-grid-solo'}`}>
      <div className="thread-main">
      <article className="card thread-post">
        <div className="post-card-row">
          <div className="post-card-body">
            {post.pinned && <span className="pin-badge">Pinned</span>}
            <div className="post-head">
              <Link to={`/profile/${post.author.id}`} className="name-link"><Avatar user={post.author} size={30} /></Link>
              <div className="meta-dim">
                <Link to={`/profile/${post.author.id}`} className="name-link"><strong className="post-author">{post.author.name}</strong></Link> · {post.ago} ago{post.editedAt ? ' · edited' : ''}
                {community && <> · in <Link to={`/community/${community.id}`} style={{ color: community.accent }}>{community.name}</Link></>}
                {!community && <> · <Audience post={post} /></>}
                {user && post.author.id !== user.id && <> · <button type="button" className="link-btn thread-follow" onClick={async () => { if (user.following?.includes(post.author.id)) { if (!(await askConfirm({ title: `Unfollow ${post.author.name}?`, body: 'Their posts will stop showing in your Following tab.', confirm: 'Unfollow', danger: true }))) return } follow(post.author.id, post.author.name) }}><Icon name={user.following?.includes(post.author.id) ? 'check' : 'user-plus'} size={12} /> {user.following?.includes(post.author.id) ? 'Following' : 'Follow'}</button></>}
              </div>
            </div>
            {post.title && <h1 className="thread-title">{post.title}</h1>}
            {post.body && <p className="thread-body"><RichText text={post.body} /></p>}
            {post.body && <LinkCard text={post.body} />}
            {post.poll && <Poll key={post.id} postId={post.id} poll={post.poll} />}
            <PostDetails post={post} />
            <MediaView media={post.media} />
            {post.loomOf && !post.loomOf.missing && (
              <Link to={`/post/${post.loomOf.id}`} className="fp-loomed">
                <span className="fp-loomed-who"><Avatar user={post.loomOf.author} size={22} /> <b>{post.loomOf.author.name}</b> <em>· {post.loomOf.ago} ago</em></span>
                {post.loomOf.title && <strong>{post.loomOf.title}</strong>}
                {post.loomOf.body && <p><RichText text={post.loomOf.body} /></p>}
                <MediaView media={post.loomOf.media} />
              </Link>
            )}
            <EngageBar post={post} stashItem={{ kind: 'post', id: post.id, title: post.title || post.body?.slice(0, 60) || 'Post', subtitle: community ? `in ${community.name}` : '', href: `/post/${post.id}` }} />
            <div className="post-stats">
              {post.author.id !== user?.id && <ReportButton targetType="post" targetId={post.id} />}
              <PostActions post={post} onEdited={(p) => setData((d) => ({ ...d, post: p }))} onDeleted={() => navigate('/home')} onHidden={() => navigate('/home')} />
            </div>
          </div>
        </div>
      </article>

      <section className="thread-comments">
        <div className="comments-head">
          <Icon name="chat" size={16} /> Takes ({post.commentCount})
          <span className="meta-dim comments-sort">· most helpful first</span>
        </div>

        {post.takesOff ? <p className="meta-dim takes-off"><Icon name="lock" size={13} /> {post.author.id === user?.id ? 'You’ve switched takes off for this post. Switch them on from Edit post.' : 'Takes are off for this post.'}</p> : user ? (
          <form className="card composer thread-composer" onSubmit={addTopComment}>
            <TakeBox value={text} onChange={(e) => setText(e.target.value)} placeholder="Share your take…" aria-label="Share your take" />
            <button className="btn primary small" disabled={!text.trim() || busy}>Post take</button>
            {sendError && <p className="auth-error" role="alert">{sendError}</p>}
          </form>
        ) : (
          <div className="card sign-in-nudge">
            <span className="meta-dim">Sign in to join the discussion.</span>
            <button className="btn primary small" onClick={() => navigate('/auth')}>Sign in</button>
          </div>
        )}

        {comments.length === 0 && !post.takesOff && <p className="meta-dim empty-note">No takes yet — be the first to share yours.</p>}
        {comments.map((c) => <CommentNode key={c.id} comment={c} depth={0} closed={post.takesOff} onReplied={setData} onRefresh={() => api.getPost(id).then(setData).catch(() => {})} />)}
      </section>
      </div>

      {community && <ThreadSide community={community} postId={post.id} />}
      </div>
    </div>
  )
}

// Beside the thread: the community it belongs to, and what else is being
// discussed there, so the reader has somewhere to go next.
function ThreadSide({ community, postId }) {
  const { user, profile, joinCommunity } = useApp()
  const navigate = useNavigate()
  const [more, setMore] = useState([])
  useEffect(() => {
    api.listPosts({ community: community.id })
      .then((all) => setMore(all.filter((p) => p.id !== postId).slice(0, 4)))
      .catch(() => setMore([]))
  }, [community.id, postId])
  const joined = profile.communities.includes(community.id)

  return (
    <aside className="space-side thread-side">
      <div className="card side-card thread-community" style={{ '--accent': community.accent }}>
        <div className="person-head">
          <span className="community-glyph" style={{ color: community.accent }}><Icon name={community.icon} size={20} /></span>
          <div>
            <Link to={`/community/${community.id}`} className="card-title">{community.name}</Link>
            <div className="meta-dim"><Icon name="users" size={12} /> {community.memberCount.toLocaleString()} {community.memberCount === 1 ? 'member' : 'members'}</div>
          </div>
        </div>
        {community.tagline && <p className="card-desc">{community.tagline}</p>}
        <div className="card-actions">
          {joined
            ? <span className="joined-note"><Icon name="check" size={14} /> Joined</span>
            : <button className="btn primary small" onClick={() => (user ? joinCommunity(community.id) : navigate('/auth'))}>Join</button>}
          <Link to={`/community/${community.id}`} className="btn ghost small">Visit</Link>
        </div>
      </div>

      {more.length > 0 && (
        <div className="card side-card">
          <div className="side-card-head"><Icon name="chat" size={15} /> More in {community.name}</div>
          <div className="thread-more">
            {more.map((p) => (
              <Link key={p.id} to={`/post/${p.id}`} className="thread-more-item">
                <strong>{p.title}</strong>
                <span className="meta-dim">{p.commentCount} {p.commentCount === 1 ? 'comment' : 'comments'}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </aside>
  )
}
