// Community page — independent identity (accent color, glyph, rules) over
// a shared layout, from Nuel's mock-up (Dec 25): cover and square badge, what
// it is, Joined / Invite / Share / •••, then Feed, Chat, Live, Events, Media
// and About.
import { pausePlace, removePlace } from '../components/AdminManage.jsx'
import { useParams, Link, useSearchParams, useNavigate } from 'react-router-dom'
import { askConfirm } from '../components/ConfirmHost.jsx'
import { ModerationPanel } from './Moderation.jsx'
import { useEffect, useRef, useState } from 'react'
import { EVENTS, CHARTER } from '../data/seed.js'
import { useSeo, isSampleId } from '../seo.js'
import { useCommunities, findCommunity, setCommunityCover, refreshCommunities } from '../communities.js'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { MuteToggle } from '../components/Alerts.jsx'
import { HandOver } from '../components/HandOver.jsx'
import { Icon } from '../components/Icons.jsx'
import { Avatar, EventCard, FavoriteButton } from '../components/bits.jsx'
import { LiveTab, LiveBadge } from '../components/Live.jsx'
import { CommunityChat } from '../components/CommunityChat.jsx'
import { RatingWidget, RatingSummary } from '../components/Rating.jsx'
import { MediaButtons, MediaTray, MediaView, compressPhoto } from '../components/Media.jsx'
import { EventForm } from '../components/EventForm.jsx'
import { tagOf } from '../categories.js'
import { CategoryTag } from '../components/Categories.jsx'
import { ForwardButton } from '../components/ForwardButton.jsx'
import { ShareLinkButton } from '../components/ShareLinkButton.jsx'
import { FeedPost } from '../components/Feed.jsx'
import { SaveForLater, sendPost, useDraft } from '../components/Drafts.jsx'
import { PollEditor } from '../components/Poll.jsx'
import { PostOptions, noOptions, photosFor } from '../components/PostOptions.jsx'
import { MentionTextarea } from '../components/Mentions.jsx'

export default function Community() {
  const { id } = useParams()
  const { user, profile, joinCommunity, leaveCommunity, saveProfile } = useApp()
  const [params, setParams] = useSearchParams()
  const tabFromUrl = () => (['chat', 'live', 'events', 'media', 'about', 'members', 'manage'].includes(params.get('tab')) ? params.get('tab') : 'feed')
  const [tab, setTabState] = useState(tabFromUrl)
  useEffect(() => setTabState(tabFromUrl()), [params]) // eslint-disable-line
  // Keep the open tab in the URL so Manage (and the rest) can be linked to.
  const setTab = (t) => setParams(t === 'feed' ? {} : { tab: t }, { replace: true })
  // The open tab slides into view in the sideways tab row, so it is never
  // cut off at the edge (Nuel's video, Dec 19). Sideways only: scrolling
  // the row up or down is what made the tabs vanish.
  const tabsRef = useRef(null)
  useEffect(() => {
    const row = tabsRef.current
    const on = row?.querySelector('[aria-selected="true"]')
    if (!row || !on) return
    const left = row.scrollLeft + on.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - on.offsetWidth) / 2
    row.scrollTo({ left: Math.max(0, left), behavior: 'smooth' })
  }, [tab])
  const [posts, setPosts] = useState([])
  const [body, setBody] = useState('')
  const [poll, setPoll] = useState(null) // the choices, while writing one
  const [show, setShow] = useState('all')
  const [order, setOrder] = useState('latest')
  const [people, setPeople] = useState({ members: [], limited: false })
  const [more, setMore] = useState(false)
  const [writing, setWriting] = useState(false)
  const [extra, setExtra] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [media, setMedia] = useState([])
  const [opts, setOpts] = useState(noOptions)
  const [posting, setPosting] = useState(false)
  const [live, setLive] = useState(null)
  const [meta, setMeta] = useState(null)
  const [madeEvents, setMadeEvents] = useState([])
  const [creator, setCreator] = useState(null)
  const [paused, setPaused] = useState('')
  const [timing, setTiming] = useState(false)
  const { draft, problem: draftProblem, done } = useDraft((d) => {
    setBody(d.body); setMedia(d.media); setPoll(d.poll.length ? [...d.poll, '', ''].slice(0, Math.max(2, d.poll.length)) : null)
    setOpts({ location: d.location, category: d.category || '', takesOff: d.takesOff }); setExtra(!!(d.location || d.category || d.takesOff)); setWriting(true)
  })

  const { loaded } = useCommunities()
  const community = findCommunity(id)
  const known = !!community
  // Not in the list: suspended by the team, or just an old link.
  useEffect(() => { setPaused(''); if (loaded && !known) api.getCommunity(id).catch((e) => { if (e.status === 403) setPaused(e.message) }) }, [id, known, loaded])
  useSeo(community ? { title: community.name, description: community.tagline || community.description, noindex: isSampleId(community.id) || !!creator?.sample } : {})

  useEffect(() => { if (known) api.listPosts({ community: id }).then(setPosts).catch(() => setPosts([])) }, [id, known, profile.communities.length])
  useEffect(() => { if (known) api.communityMembers(id).then(setPeople).catch(() => setPeople({ members: [], limited: false })) }, [id, known, profile.communities.length])
  useEffect(() => { if (known) api.getCommunityLive(id).then((d) => setLive(d.stream)).catch(() => {}) }, [id, known])
  useEffect(() => { if (known) api.getCommunity(id).then(setMeta).catch(() => {}) }, [id, known])
  useEffect(() => { api.listEvents({ community: id }).then(setMadeEvents).catch(() => setMadeEvents([])) }, [id, profile.communities.length])
  useEffect(() => {
    if (meta?.createdBy) api.getUser(meta.createdBy).then(setCreator).catch(() => {})
  }, [meta?.createdBy])

  if (!community) {
    if (loaded && paused) return <div className="page"><div className="card ghost-card left" style={{ marginTop: 40 }}><Icon name="clock" size={22} /><p><strong>This community isn’t open right now.</strong><br />{paused} <Link to="/communities?tab=discover">Find communities</Link>.</p></div></div>
    if (!loaded) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
    // An old link used to drop people on Home with no word why.
    return (
      <div className="page">
        <div className="card ghost-card left" style={{ marginTop: 40 }}>
          <Icon name="community" size={22} />
          <p><strong>We couldn’t find that community.</strong><br />The link may be old, or it may have closed. <Link to="/communities?tab=discover">Find communities</Link>.</p>
        </div>
      </div>
    )
  }

  const joined = profile.communities.includes(community.id)
  const isMod = user?.moderatorOf?.includes(community.id)
  const myRole = user?.roles?.[community.id]
  const events = [...EVENTS.filter((e) => e.communityId === community.id), ...madeEvents]
    .sort((a, b) => a.date.localeCompare(b.date))
  const members = people.members
  const roles = { owner: 'Owner', admin: 'Admin', moderator: 'Moderator' }
  const roleFor = (uid) => roles[members.find((u) => u.id === uid)?.role]
  const moderators = members.filter((u) => roles[u.role])
  if (creator && !moderators.some((u) => u.id === creator.id)) moderators.unshift(creator)
  const tabs = [['feed', 'Feed'], ['chat', 'Chat'], ['live', 'Live'], ['events', 'Events'], ['media', 'Media'], ['about', 'About'], ...(tab === 'members' ? [['members', 'Members']] : []), ...(isMod ? [['manage', 'Manage']] : [])]

  const canPost = joined && (!meta?.staffPosts || isMod)
  // A private community's posts are for its members (server/post-access.js).
  const locked = !!meta?.needsApproval && !joined && !user?.isAdmin
  // On a phone this is the About tab; on a computer it sits beside the posts.
  const about = (
    <div className="cm-about-cards">
      {meta && <RatingWidget community={meta} onRated={setMeta} />}

      {community.description && <div className="card side-card">
        <div className="side-card-head"><Icon name="book" size={15} /> About</div>
        <p className="card-desc">{community.description}</p>
      </div>}

      <div className="card side-card">
        <div className="side-card-head"><Icon name="shield" size={15} /> Community rules</div>
        <ol className="rule-list">
          {community.rules.map((r) => <li key={r}>{r}</li>)}
        </ol>
        <ModRules community={meta} isMod={isMod} onSaved={setMeta} />
        <div className="charter-note">
          <Icon name="shield" size={13} />
          <span>Independent culture, shared Charter: {CHARTER[0].toLowerCase()}</span>
        </div>
      </div>

      <div className="card side-card">
        <div className="side-card-head"><Icon name="sparkle" size={15} /> Moderators</div>
        <div className="connection-list">
          {moderators.map((u) => (
            <Link key={u.id} to={`/profile/${u.id}`} className="connection-row">
              <Avatar user={u} size={30} />
              <div>
                <div className="connection-name">{u.name}</div>
                <div className="meta-dim">{u.title}</div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  )

  const choices = (poll || []).map((x) => x.trim()).filter(Boolean)
  const ready = poll ? body.trim() && choices.length > 1 : body.trim() || media.length
  const hasPicture = (p) => p.media?.some((m) => m.kind === 'image' || m.kind === 'video')
  const heat = (p) => (p.sparks?.total || 0) + p.commentCount * 2 + (p.loomCount || 0) * 3
  const FILTERS = { all: () => true, media: hasPicture, polls: (p) => !!p.poll, team: (p) => !!roleFor(p.author.id) }
  const feed = posts.filter(FILTERS[show]).sort((a, b) => Number(b.pinned) - Number(a.pinned) || (order === 'top' ? heat(b) - heat(a) : 0) || b.createdAt - a.createdAt)
  const pictures = posts.flatMap((p) => (p.media || []).filter((m) => m.kind === 'image' || m.kind === 'video').map((m, i) => ({ ...m, key: `${p.id}-${i}`, post: p.id })))
  const payload = () => ({ communityId: community.id, title: '', body, media, ...(poll ? { poll: choices } : {}), ...opts })
  const clearBox = () => { setBody(''); setMedia([]); setPoll(null); setOpts(noOptions); setWriting(false); setExtra(false); done() }
  const submitPost = async (e) => {
    e.preventDefault()
    if (!ready || posting || timing) return
    setPosting(true)
    try {
      const post = await sendPost(payload(), draft)
      setPosts((p) => [post, ...p]); clearBox()
    } catch (err) { alert(err.message) }
    setPosting(false)
  }

  return (
    <div className="page community-page" style={{ '--accent': community.accent }}>
      {/* Admins can act on any community, not only their own (Nuel, Dec 27). */}
      {user?.isAdmin && community.userMade !== false && myRole !== 'owner' && <AdminBar community={community} />}
      <section className={`card cm-top ${community.cover ? 'has-cover' : ''}`}>
        <div className="cm-cover">
          {community.cover ? <img src={community.cover} alt="" /> : <span aria-hidden="true" />}
          {isMod && <CoverEdit community={community} />}
        </div>
        <div className="cm-id">
          <CommunityBadge community={community} meta={meta} setMeta={setMeta} canEdit={isMod} />
          <div>
            <h1>{community.name}</h1>
            <p className="cm-kind">
              <Icon name={community.scope === 'global' ? 'globe' : 'map-pin'} size={13} /> {meta?.needsApproval ? 'Private' : 'Public'} community{community.scope === 'global' ? '' : ` in ${community.city}`} · <button type="button" onClick={() => setTab('members')}>{community.memberCount.toLocaleString()} {community.memberCount === 1 ? 'member' : 'members'}</button>
            </p>
          </div>
        </div>
        {community.suspended && <p className="ended-note"><Icon name="shield" size={13} /> Suspended. Only admins can see it. {community.suspendedReason}</p>}
        {community.ended && <p className="ended-note"><Icon name="clock" size={13} /> This community has ended. It no longer shows in lists.</p>}
        <p className="cm-about">{community.tagline || community.description}</p>
        <div className="cm-tags">
          <CategoryTag id={tagOf(meta?.category ? meta : community)} short={false} />
          {meta && <RatingSummary rating={meta.rating} />}
          {live && <button type="button" className="cm-live-link" onClick={() => setTab('live')}><LiveBadge /></button>}
          {isMod && <button className="mod-badge-link" onClick={() => setTab('manage')}><Icon name="shield" size={12} /> {myRole === 'owner' ? 'You own this' : myRole === 'admin' ? 'You’re an admin here' : 'You moderate this'}</button>}
        </div>
        <div className="cm-actions">
          {joined ? <button type="button" className="btn ghost" title={myRole === 'owner' ? 'You own this community' : 'You’re a member'} aria-haspopup="menu" onClick={() => setMore((x) => !x)}><Icon name="check" size={15} /> Joined</button>
            : meta?.requested ? (
              <button className="btn ghost" title="Tap to cancel your request" onClick={async () => { if (await askConfirm({ title: 'Cancel your request?', body: `You can ask to join ${community.name} again later.`, confirm: 'Cancel request', cancel: 'Keep it' })) { await leaveCommunity(community.id).catch(() => {}); api.getCommunity(id).then(setMeta).catch(() => {}) } }}>
                <Icon name="clock" size={14} /> Requested
              </button>
            ) : (
              <button className="btn primary" onClick={async () => {
                if (!user) { window.location.href = '/auth'; return }
                if (meta?.needsApproval) { const r = await api.joinCommunity(community.id).catch((e) => { alert(e.message); return null }); if (r?.community) setMeta(r.community); return }
                joinCommunity(community.id)
              }}>{meta?.needsApproval ? 'Ask to join' : 'Join community'}</button>
            )}
          <ForwardButton path={`/community/${community.id}`} title={community.name} className="btn ghost" label="Invite" />
          <ShareLinkButton path={`/community/${community.id}`} title={community.name} text={`Join ${community.name} on VOIDAJ`} className="btn ghost" />
          <span className="more-wrap cm-more">
            <button type="button" className="btn ghost icon-only" aria-label="More" aria-haspopup="menu" aria-expanded={more} onClick={() => setMore((x) => !x)}><Icon name="more" size={16} /></button>
            {more && (
              <>
                <span className="cm-more-away" onClick={() => setMore(false)} aria-hidden="true" />
                <span className="more-menu card" role="menu" onKeyDown={(e) => { if (e.key === 'Escape') setMore(false) }}>
                  <FavoriteButton label item={{ kind: 'community', id: community.id, title: community.name, subtitle: community.tagline, href: `/community/${community.id}` }} />
                  <button type="button" role="menuitem" onClick={() => { setMore(false); setTab('members') }}><Icon name="users" size={14} /> Members</button>
                  {joined && <MuteToggle what="communities" id={community.id} user={user} saveProfile={saveProfile} className="" />}
                  {joined && myRole !== 'owner' && <button type="button" role="menuitem" className="danger" onClick={async () => { setMore(false); if (await askConfirm({ title: `Leave ${community.name}?`, body: meta?.needsApproval ? 'New members need approval here, so you’d have to ask again to rejoin.' : 'You can rejoin any time.', confirm: 'Leave', danger: true })) leaveCommunity(community.id) }}><Icon name="log-out" size={14} /> Leave</button>}
                </span>
              </>
            )}
          </span>
        </div>
      </section>

      <div className={`community-body ${['manage', 'about'].includes(tab) ? 'managing' : ''}`}>
        <div className="community-main">
          <div className="tabs" role="tablist" ref={tabsRef}>
            {tabs.map(([t, label]) => (
              <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
                {label}{t === 'live' && live && <span className="live-dot" />}
              </button>
            ))}
          </div>

          {tab === 'feed' && (
            <div className="stack">
              {canPost ? (
                <form className={`card cm-composer ${writing || body || media.length || poll ? 'open' : ''}`} onSubmit={submitPost}>
                  <div className="cm-composer-top">
                    <Avatar user={user} size={38} />
                    <MentionTextarea className="composer-body" value={body} onFocus={() => setWriting(true)} onChange={(e) => setBody(e.target.value)} placeholder={poll ? 'Ask your question…' : 'Share with the community…'} aria-label={poll ? 'Your question' : 'Share something with the community'} rows={writing || body ? 3 : 1} maxLength={4000} />
                  </div>
                  {poll && <PollEditor value={poll} onChange={setPoll} />}
                  <MediaTray media={media} setMedia={setMedia} large max={photosFor(user)} />
                  {extra && <PostOptions value={opts} onChange={setOpts} start />}
                  <div className="cm-composer-row">
                    <MediaButtons labelled more={extra} media={media} setMedia={setMedia} max={photosFor(user)} onBusy={setPreparing}>
                      <button type="button" aria-pressed={!!poll} onClick={() => { setPoll((p) => (p ? null : ['', ''])); setWriting(true) }}><Icon name="chart" size={17} /> Poll</button>
                      <button type="button" aria-expanded={extra} onClick={() => setExtra((x) => !x)}><Icon name="more" size={17} /> More</button>
                    </MediaButtons>
                  </div>
                  <SaveForLater show={!!(writing || body || media.length || poll)} payload={payload} ready={!!(body.trim() || media.length || choices.length) && !preparing} draft={draft} busy={posting} problem={draftProblem} onPicking={setTiming} onSaved={clearBox} />
                  {(writing || body || media.length > 0 || poll) && (
                    <div className="composer-foot">
                      <span className="meta-dim">Posting as {user.name}</span>
                      <button className="btn primary small" disabled={!ready || posting || preparing || timing}>{posting ? 'Posting…' : preparing ? 'Preparing…' : 'Post'}</button>
                    </div>
                  )}
                </form>
              ) : (
                <div className="card sign-in-nudge">
                  <span className="meta-dim">{joined ? 'Only the people who run this community post here. You can share your take on any post.' : user ? 'Join this community to post in it.' : 'Sign in and join to post here.'}</span>
                  {!user && <Link to="/auth" className="btn primary small">Sign in</Link>}
                </div>
              )}
              {posts.length > 0 && (
                <div className="cm-sort">
                  <select value={show} onChange={(e) => setShow(e.target.value)} aria-label="Which posts">
                    <option value="all">All posts</option><option value="media">Photos and videos</option><option value="polls">Polls</option><option value="team">From the team</option>
                  </select>
                  <select value={order} onChange={(e) => setOrder(e.target.value)} aria-label="Order"><option value="latest">Latest</option><option value="top">Most popular</option></select>
                </div>
              )}
              {posts.length === 0 ? <p className="meta-dim empty-note">{locked ? 'Only members can see the posts here.' : 'No posts yet. Start the first one.'}</p> : feed.length === 0 && <p className="meta-dim empty-note">Nothing like that here yet.</p>}
              {feed.map((p) => <FeedPost key={p.id} post={p} role={roleFor(p.author.id)} />)}
            </div>
          )}

          {tab === 'media' && (pictures.length ? (
            <div className="cm-media">
              {pictures.map((m) => (
                <Link key={m.key} to={`/post/${m.post}`} aria-label={m.kind === 'video' ? 'Open the post with this video' : 'Open the post with this photo'}>
                  {m.kind === 'video' ? <>{m.poster ? <img src={m.poster} alt="" loading="lazy" /> : <video src={`${m.src}#t=0.1`} preload="metadata" muted playsInline />}<Icon name="video" size={15} /></> : <img src={m.src} alt="" loading="lazy" />}
                </Link>
              ))}
            </div>
          ) : <p className="meta-dim empty-note">{locked ? 'Only members can see the photos and videos here.' : 'Photos and videos from posts show up here.'}</p>)}

          {tab === 'about' && about}

          {tab === 'events' && (
            <div className="stack">
              {joined ? (
                <NewEvent community={community} onCreated={(ev) => setMadeEvents((list) => [...list, ev])} />
              ) : (
                <div className="card sign-in-nudge">
                  <span className="meta-dim">{user ? 'Join this community to create an event.' : 'Sign in and join to create an event here.'}</span>
                  {!user && <Link to="/auth" className="btn primary small">Sign in</Link>}
                </div>
              )}
              <div className="card-grid two">
                {events.length ? events.map((e) => <EventCard key={e.id} event={e} />)
                  : <p className="meta-dim">{locked ? 'Only members can see the events here.' : 'No upcoming events yet — be the first to plan one.'}</p>}
              </div>
            </div>
          )}

          {tab === 'chat' && <CommunityChat community={{ ...community, ...(meta || {}) }} isMember={joined} />}

          {tab === 'live' && <LiveTab community={{ ...community, category: meta?.category }} isMember={joined} />}

          {tab === 'manage' && (isMod
            ? <><OwnerTools community={community} role={myRole} meta={meta} setMeta={setMeta} /><ModerationPanel communityId={community.id} /></>
            : <p className="meta-dim empty-note">Only this community’s owner, admins and moderators can manage it.</p>)}

          {tab === 'members' && (
            <div className="member-grid">
              {members.map((u) => (
                <Link key={u.id} to={`/profile/${u.id}`} className="card member-tile">
                  <Avatar user={u} size={44} />
                  <div>
                    <div className="connection-name">{u.name} {roles[u.role] && <span className="cm-role">{roles[u.role]}</span>}</div>
                    <div className="meta-dim">{u.title}</div>
                  </div>
                </Link>
              ))}
              {people.limited ? <p className="meta-dim empty-note">Only members can see everyone who’s here.</p>
                : community.memberCount > members.length && <p className="meta-dim empty-note">And {(community.memberCount - members.length).toLocaleString()} more.</p>}
            </div>
          )}
        </div>

        {!['about', 'manage'].includes(tab) && <aside className="community-side">{about}</aside>}
      </div>
    </div>
  )
}

// The square picture over the cover: their own, or the community's symbol.
function CommunityBadge({ community, meta, setMeta, canEdit }) {
  const [busy, setBusy] = useState(false)
  const pick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try { setMeta(await api.setCommunityPhoto(community.id, await api.uploadImage((await compressPhoto(file)).src, 'community'))) } catch (err) { alert(err.message) }
    setBusy(false)
  }
  const face = meta?.photo ? <img src={meta.photo} alt="" /> : <Icon name={community.icon} size={34} />
  if (!canEdit) return <span className="cm-badge" aria-hidden="true">{face}</span>
  return (
    <label className="cm-badge can-edit" title="Change the community picture">
      {face}<span><Icon name={busy ? 'clock' : 'camera'} size={13} /></span>
      <input type="file" aria-label="Change the community picture" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" className="sr-only" onChange={pick} disabled={busy} />
    </label>
  )
}

// Staff can change the cover photo from the banner itself.
function CoverEdit({ community }) {
  const [busy, setBusy] = useState(false)
  const pick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      const photo = await compressPhoto(file)
      const url = await api.uploadImage(photo.src, 'community')
      const saved = await api.setCommunityCover(community.id, url)
      setCommunityCover(community.id, saved.cover)
    } catch (err) { alert(err.message) }
    setBusy(false)
  }
  return (
    <label className={`cover-edit ${community.cover ? '' : 'no-cover'}`}>
      <Icon name={busy ? 'clock' : 'image'} size={14} /> {busy ? 'Uploading…' : community.cover ? 'Change cover' : 'Add cover photo'}
      <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" hidden onChange={pick} disabled={busy} />
    </label>
  )
}

// Any member can put an event on the community's calendar.
function NewEvent({ community, onCreated }) {
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <button className="card create-row" onClick={() => setOpen(true)}>
        <Icon name="plus-circle" size={18} />
        <span><strong>Create an event</strong><br /><span className="meta-dim">Meetups, workshops, walks — bring {community.name} together in person.</span></span>
      </button>
    )
  }
  return <EventForm community={community} heading={`New event in ${community.name}`} onCancel={() => setOpen(false)} onCreated={(ev) => { onCreated(ev); setOpen(false) }} />
}

// The community's standing rules stay put; moderators add their own
// beneath them, marked as coming from the moderators.
function ModRules({ community, isMod, onSaved }) {
  const rules = community?.modRules ?? []
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState([])
  const [busy, setBusy] = useState(false)
  if (!community || (!rules.length && !isMod)) return null

  const start = () => { setDraft(rules.length ? rules : ['']); setEditing(true) }
  const save = async () => {
    setBusy(true)
    try { onSaved(await api.setModRules(community.id, draft.map((r) => r.trim()).filter(Boolean))); setEditing(false) }
    catch (err) { alert(err.message) }
    setBusy(false)
  }

  return (
    <div className="mod-rules">
      <div className="mod-rules-head">
        <span><Icon name="sparkle" size={12} /> Added by moderators</span>
        {isMod && !editing && <button className="link-btn" onClick={start}><Icon name="edit" size={12} /> {rules.length ? 'Edit' : 'Add a rule'}</button>}
      </div>
      {editing ? (
        <div className="mod-rules-edit">
          {draft.map((r, i) => (
            <div key={i} className="mod-rule-row">
              <input className="job-input" value={r} maxLength={160} placeholder="A rule for this community"
                onChange={(e) => setDraft((d) => d.map((x, n) => (n === i ? e.target.value : x)))} aria-label={`Rule ${i + 1}`} />
              <button type="button" className="icon-btn subtle" onClick={() => setDraft((d) => d.filter((_, n) => n !== i))} aria-label="Remove rule"><Icon name="x" size={14} /></button>
            </div>
          ))}
          {draft.length < 10 && <button type="button" className="link-btn" onClick={() => setDraft((d) => [...d, ''])}><Icon name="plus" size={12} /> Another rule</button>}
          <div className="composer-foot">
            <button type="button" className="btn ghost small" onClick={() => setEditing(false)}>Cancel</button>
            <button type="button" className="btn primary small" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save rules'}</button>
          </div>
        </div>
      ) : rules.length ? (
        <ul className="mod-rule-list">{rules.map((r) => <li key={r}>{r}</li>)}</ul>
      ) : (
        <p className="meta-dim">You moderate this community — add rules of your own here.</p>
      )}
    </div>
  )
}

// Join requests, the "approve new members" switch and Delete community
// (Nuel, Dec 5). Any staff member answers requests; the switch is for the
// owner and admins; only the owner can delete.
function AdminBar({ community }) {
  const navigate = useNavigate()
  const { refreshMe } = useApp()
  const run = async (fn, after) => { try { if (await fn('communities', community)) await after() } catch (e) { alert(e.message) } }
  return (
    <div className="card cm-admin-bar" role="group" aria-label="VOIDAJ team tools">
      <span className="meta-dim"><Icon name="shield" size={14} /> VOIDAJ team</span>
      <button type="button" className="btn ghost small" onClick={() => run(pausePlace, refreshCommunities)}>{community.suspended ? 'Put back' : 'Suspend'}</button>
      <button type="button" className="btn danger small" onClick={() => run(removePlace, async () => { await refreshCommunities(); await refreshMe(); navigate('/communities', { replace: true }) })}><Icon name="trash" size={14} /> Delete community</button>
    </div>
  )
}

function OwnerTools({ community, role, meta, setMeta }) {
  const { refreshMe } = useApp()
  const navigate = useNavigate()
  const [requests, setRequests] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = () => api.joinRequests(community.id).then(setRequests).catch(() => setRequests([]))
  useEffect(() => { load() }, [community.id]) // eslint-disable-line
  const canSwitch = role === 'owner' || role === 'admin'

  const answer = async (u, accept) => {
    if (!accept && !(await askConfirm({ title: `Decline ${u.name}?`, body: 'They won’t be told why, and can ask again later.', confirm: 'Decline', danger: true }))) return
    await api.answerJoinRequest(community.id, u.id, accept).catch(() => {})
    load()
  }
  const toggle = async () => {
    const next = !meta?.needsApproval
    if (!next && requests?.length && !(await askConfirm({ title: 'Let everyone join?', body: `The ${requests.length} ${requests.length === 1 ? 'person' : 'people'} waiting will be let in now.`, confirm: 'Let them in' }))) return
    setBusy(true)
    try { setMeta(await api.communitySettings(community.id, { needsApproval: next })); load() } catch (e) { alert(e.message) } finally { setBusy(false) }
  }
  const flip = async (key, value) => {
    setBusy(true)
    try { setMeta(await api.communitySettings(community.id, { [key]: value })) } catch (e) { alert(e.message) } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!(await askConfirm({ title: `Delete ${community.name}?`, body: 'Its posts, chat, events and members are removed for everyone. You can get it all back for a while in Settings → Data.', confirm: 'Delete community', danger: true }))) return
    try { await api.deleteCommunity(community.id); await refreshCommunities(); await refreshMe(); navigate('/communities?tab=mine', { replace: true }) } catch (e) { alert(e.message) }
  }

  return (
    <section className="card owner-tools">
      <div className="owner-tools-head">
        <h3><Icon name="users" size={16} /> Join requests{requests?.length ? ` · ${requests.length}` : ''}</h3>
        {canSwitch && (
          <label className="check-row">
            <input type="checkbox" checked={!!meta?.needsApproval} disabled={busy || !meta} onChange={toggle} />
            <span>Approve new members</span>
          </label>
        )}
      </div>
      {!meta?.needsApproval && !requests?.length
        ? <p className="meta-dim">Anyone can join right now.{canSwitch ? ' Tick “Approve new members” to check people first and show posts to members only.' : ''}</p>
        : requests === null ? <p className="meta-dim">Loading…</p>
        : requests.length === 0 ? <p className="meta-dim">No one is waiting.</p>
        : (
          <ul className="request-list">
            {requests.map(({ user: u }) => (
              <li key={u.id}>
                <Link to={`/profile/${u.id}`} className="people-row"><Avatar user={u} size={36} /><span><b>{u.name}</b><em>{u.handle || u.title}</em></span></Link>
                <span className="request-actions">
                  <button type="button" className="btn ghost small" onClick={() => answer(u, false)}>Decline</button>
                  <button type="button" className="btn primary small" onClick={() => answer(u, true)}>Accept</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      {canSwitch && meta && (
        <div className="owner-switches">
          <h3><Icon name="settings" size={16} /> Posting and chat</h3>
          <label className="check-row"><input type="checkbox" checked={!meta.staffPosts} disabled={busy} onChange={(e) => flip('staffPosts', !e.target.checked)} /><span><b>Every member can post</b> · off means only the owner, admins and moderators</span></label>
          <label className="check-row"><input type="checkbox" checked={!meta.chatOff} disabled={busy} onChange={(e) => flip('chatOff', !e.target.checked)} /><span><b>Group chat</b> · off keeps old messages readable, with no new ones</span></label>
          {!meta.needsApproval && !meta.chatOff && (
            <label className="check-row"><input type="checkbox" checked={!!meta.chatPreview} disabled={busy} onChange={(e) => flip('previewOff', !e.target.checked)} /><span><b>Show recent chat to visitors</b> · people who haven’t joined see the last few messages. Your members are told.</span></label>
          )}
        </div>
      )}
      {role === 'owner' && (
        <>
        <div className="owner-danger">
          <span><b>Hand over community</b><em>Give it to someone else. They have to say yes.</em></span>
          <HandOver kind="community" id={community.id} name={community.name} />
        </div>
        <div className="owner-danger">
          <span><b>Delete community</b><em>Removes it for everyone. You can get it back for a while in Settings → Data.</em></span>
          <button type="button" className="btn danger small" onClick={remove}><Icon name="trash" size={14} /> Delete</button>
        </div>
        </>
      )}
    </section>
  )
}
