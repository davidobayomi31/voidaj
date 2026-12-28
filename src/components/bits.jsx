import { NameBadges } from './Badges.jsx'
// Small shared building blocks: avatars, trace chips, tag pills, cards.
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from './Icons.jsx'
import { findCommunity } from '../communities.js'
import { tagLabel } from '../ai.js'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { ReportButton } from './ReportButton.jsx'
import { RatingSummary } from './Rating.jsx'
import { MediaView } from './Media.jsx'
import { useFavorites, isFavorite, toggleFavorite } from '../favorites.js'
import { BadgeArt } from '../pages/Badges.jsx'

// Local, dependency-free copy of the live badge markup — Live.jsx imports
// Avatar from this file, so importing LiveBadge back from Live.jsx here
// would create a circular module dependency.
const LiveBadge = () => <span className="live-badge"><span className="live-dot" /> LIVE</span>

// A member who's been around in the last few minutes gets a blinking green
// dot on their avatar. `active` comes from the API (see publicUser).
// `ring: 'gold'` (a Connector referral unlock) adds a gold ring.
// `level` adds the citizen-level badge in the corner. Levels are 0-based on
// the server (Explorer is 0), so it shows one higher to read as "Lv 1".
export function Avatar({ user, size = 40, level = false }) {
  const color = user.color || '#888'
  const initials = user.name.split(' ').map((w) => w[0]).slice(0, 2).join('')
  const lv = Number.isFinite(user.citizenLevel) ? user.citizenLevel + 1 : null
  // What they chose to show on their photo (Badges → On your photo). Too
  // small to read on tiny photos, so it starts at 34px.
  const chosen = user.photoBadge?.kind
  const badge = chosen === 'badge' && size >= 34 ? user.photoBadge : null
  const showLevel = lv && (chosen === 'level' ? size >= 34 : level && !chosen)
  return (
    <div
      className={`avatar ${user.ring ? `ring-${user.ring}` : ''}`}
      style={{
        width: size, height: size, fontSize: size * 0.38,
        background: `linear-gradient(135deg, ${color}33, ${color}18)`,
        color, borderColor: `${color}55`,
      }}
      aria-label={user.active ? `${user.name}, active now` : user.name}
    >
      {user.photo ? <img className="avatar-photo" src={user.photo} alt="" loading="lazy" /> : initials}
      {user.active && <span className="active-dot" style={{ '--dot': `${Math.max(8, Math.round(size * 0.24))}px` }} aria-hidden="true" />}
      {badge && (
        <span className="avatar-badge" title={badge.name}><BadgeArt badge={badge} size={Math.max(18, Math.round(size * 0.38))} /></span>
      )}
      {showLevel && (
        <span className="avatar-level" style={{ '--lv': `${Math.max(18, Math.round(size * 0.3))}px` }} title={`Level ${lv}`}>
          <b>{lv}</b>
        </span>
      )}
    </div>
  )
}

// Bookmark that saves anything to Saved (the heart now means Like). `item` is { kind, id, title,
// subtitle, href }. `label` shows the word beside the heart.
export function FavoriteButton({ item, label = false, className = '' }) {
  const on = isFavorite(useFavorites(), item.kind, item.id)
  const text = on ? 'Remove from saved' : 'Save'
  return (
    <button
      type="button"
      className={`fav-btn ${label ? 'btn ghost small' : 'icon-btn'} ${on ? 'on' : ''} ${className}`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleFavorite(item) }}
      aria-pressed={on} aria-label={text} title={text}
    >
      <Icon name="bookmark" size={label ? 14 : 16} />
      {label && <span>{on ? 'Saved' : 'Save'}</span>}
    </button>
  )
}

// "Why you're seeing this" — the traceability chip on every recommendation.
// Prefers the companion's natural-language reason; falls back to shared tags.
export function Trace({ shared = [], source, because }) {
  const text = because
    || (shared.length ? `${source === 'said' ? 'Because you said' : 'Matches your profile'}: ${shared.map(tagLabel).join(', ')}` : '')
  if (!text) return null
  return (
    <div className="trace">
      <Icon name="zap" size={12} />
      <span>{text}</span>
    </div>
  )
}

export function TagPills({ tags, max = 4 }) {
  return (
    <div className="pills">
      {tags.slice(0, max).map((t) => <span key={t} className="pill">{tagLabel(t)}</span>)}
    </div>
  )
}

export function CommunityCard({ community, shared = [], source, because, compact = false }) {
  const { user, profile, joinCommunity } = useApp()
  const navigate = useNavigate()
  const joined = profile.communities.includes(community.id)
  const onJoin = () => (user ? joinCommunity(community.id) : navigate('/auth'))
  const [meta, setMeta] = useState(null)
  useEffect(() => { api.getCommunity(community.id).then(setMeta).catch(() => {}) }, [community.id])
  return (
    <div className={`card community-card card-link ${compact ? 'compact' : ''}`} style={{ '--accent': community.accent }}>
      <div className="community-card-head">
        <div className="community-glyph" style={{ color: community.accent }}>
          {community.cover
            ? <img className="community-glyph-photo" src={community.cover} alt="" loading="lazy" />
            : <Icon name={community.icon} size={compact ? 18 : 22} />}
        </div>
        <div className="community-card-title">
          <Link to={`/community/${community.id}`} className="card-title stretched">{community.name}</Link>
          <div className="meta-row">
            <span className={`scope-badge ${community.scope}`}>
              <Icon name={community.scope === 'global' ? 'globe' : 'map-pin'} size={11} />
              {community.scope === 'global' ? 'Global' : community.city}
            </span>
            <span className="meta-dim">{community.memberCount.toLocaleString()} {community.memberCount === 1 ? 'member' : 'members'}</span>
            {meta && <RatingSummary rating={meta.rating} />}
            {meta?.live && <LiveBadge />}
          </div>
        </div>
      </div>
      {!compact && <p className="card-desc">{community.tagline}</p>}
      {!compact && <TagPills tags={community.tags} />}
      <Trace shared={shared} source={source} because={because} />
      <div className="card-actions">
        <button className={joined ? 'btn ghost small' : 'btn primary small'} onClick={onJoin} disabled={joined}>
          {joined ? <><Icon name="check" size={14} /> Joined</> : 'Join'}
        </button>
        <Link to={`/community/${community.id}`} className="btn ghost small">Visit</Link>
        <FavoriteButton item={{ kind: 'community', id: community.id, title: community.name, subtitle: community.tagline, href: `/community/${community.id}` }} />
      </div>
    </div>
  )
}

// A person's earned badges on their card (Nuel, Nov 28: "if the person had
// badges it will show there"). Each person is fetched once per visit.
// Cards that appear together ask in one request (Dec 3: 40 cards asking one
// by one used up the database's connections and made profiles fail).
const badgeCache = new Map()
let badgeQueue = null
function loadBadges(id) {
  if (!badgeQueue) {
    const batch = { ids: new Set(), waiting: [] }
    badgeQueue = batch
    setTimeout(() => {
      badgeQueue = null
      const ids = [...batch.ids]
      const chunks = []
      for (let i = 0; i < ids.length; i += 60) chunks.push(ids.slice(i, i + 60))
      Promise.all(chunks.map((c) => api.badgesFor(c).catch(() => ({}))))
        .then((parts) => Object.assign({}, ...parts))
        .then((all) => { for (const w of batch.waiting) w(all) })
    }, 40)
  }
  badgeQueue.ids.add(id)
  return new Promise((resolve) => badgeQueue.waiting.push((all) => resolve(all[id] || [])))
}
function PersonBadges({ id }) {
  const [list, setList] = useState(() => badgeCache.get(id) ?? null)
  useEffect(() => {
    if (badgeCache.has(id)) return
    let live = true
    loadBadges(id).then((all) => {
      badgeCache.set(id, all)
      if (live) setList(all)
    })
    return () => { live = false }
  }, [id])
  if (!list?.length) return null
  const shown = list.slice(0, 4)
  return (
    <Link to={`/profile/${id}?tab=badges`} className="pc-badges" aria-label={`${list.length} badge${list.length === 1 ? '' : 's'}: ${list.map((b) => b.name).join(', ')}`}>
      {shown.map((b) => <span key={b.id} title={b.name}><BadgeArt badge={b} size={26} /></span>)}
      {list.length > shown.length && <em>+{list.length - shown.length}</em>}
    </Link>
  )
}

export function PersonCard({ user: person, shared = [], source, because }) {
  return (
    <div className="card person-card card-link">
      <div className="person-head">
        <Avatar user={person} size={44} />
        <div>
          <Link to={`/profile/${person.id}`} className="card-title stretched">{person.name}</Link>
          {/* Nuel, Dec 20: a verified member's check wasn't showing here. */}
          <NameBadges user={person} />
          <div className="meta-dim">{[person.title, person.area ?? person.city].filter(Boolean).join(' · ')}</div>
        </div>
      </div>
      <TagPills tags={person.interests} max={3} />
      <Trace shared={shared} source={source} because={because} />
      {/* Profile, and their badges if they have any (Nuel, Nov 28). */}
      <div className="card-actions">
        <Link to={`/profile/${person.id}`} className="btn primary small">Profile</Link>
        <PersonBadges id={person.id} />
      </div>
    </div>
  )
}

// An event's picture. "Show it all" keeps a poster whole, over a blurred copy
// of itself, instead of cutting its edges off (Nuel, Dec 25).
export function EventPhoto({ src, fit, lazy }) {
  if (fit !== 'contain') return <img src={src} alt="" loading={lazy ? 'lazy' : undefined} />
  return <><img className="ev-fit-back" src={src} alt="" aria-hidden="true" loading={lazy ? 'lazy' : undefined} /><img className="ev-fit-all" src={src} alt="" loading={lazy ? 'lazy' : undefined} /></>
}

export function EventCard({ event, shared = [], source, because }) {
  const community = findCommunity(event.communityId)
  const d = new Date(event.date + 'T00:00:00')
  const day = d.toLocaleDateString('en-GB', { day: 'numeric' })
  const month = d.toLocaleDateString('en-GB', { month: 'short' })
  return (
    <div className="card event-card card-link">
      {(event.cover ?? community?.cover) && <img className="event-card-photo" src={event.cover ?? community.cover} alt="" loading="lazy" style={event.cover && event.coverFit === 'contain' ? { objectFit: 'contain' } : undefined} />}
      <div className="event-head">
        <div className="date-block" style={{ '--accent': community?.accent ?? 'var(--gold)' }}>
          <span className="date-day">{day}</span>
          <span className="date-month">{month}</span>
        </div>
        <div>
          <Link to={`/event/${event.id}`} className="card-title stretched">{event.title}</Link>
          <div className="meta-dim">
            <Icon name="clock" size={12} /> {event.time}{event.venue && <> · <Icon name="map-pin" size={12} /> {event.venue}</>}
          </div>
          {community && (
            <Link to={`/community/${community.id}`} className="event-community" style={{ color: community.accent }}>
              {community.name}
            </Link>
          )}
        </div>
      </div>
      <Trace shared={shared} source={source} because={because} />
      <div className="card-actions">
        <span className="meta-dim"><Icon name="users" size={13} /> {event.attending} attending</span>
        <span className="card-actions-end">
          <FavoriteButton item={{ kind: 'event', id: event.id, title: event.title, subtitle: `${event.date} · ${event.time}${community ? ` · ${community.name}` : ''}`, href: community ? `/community/${community.id}?tab=events` : '/home' }} />
          <Link to={`/event/${event.id}`} className="btn primary small">{event.paid ? 'Tickets' : 'View'}</Link>
        </span>
      </div>
    </div>
  )
}

// Post preview card — with voting, comment count, report, and a link to the
// full thread. Resolves its community from the catalog when not given one.
export function PostCard({ post, community, because }) {
  const comm = community || findCommunity(post.communityId)
  return (
    <div className="card post-card card-link">
      <div className="post-card-row">
        <div className="post-card-body">
          {post.pinned && <span className="pin-badge">Pinned</span>}
          <div className="post-head">
            {post.author && <Avatar user={post.author} size={28} />}
            <div className="meta-dim">
              <strong className="post-author">{post.author?.name}</strong> · {post.ago} ago
              {comm && <> · in <Link to={`/community/${comm.id}`} style={{ color: comm.accent }}>{comm.name}</Link></>}
            </div>
          </div>
          <Link to={`/post/${post.id}`} className="post-title stretched">{post.title || post.body?.slice(0, 90) || 'Photo'}</Link>
          {post.title && post.body && <p className="card-desc">{post.body}</p>}
          <MediaView media={post.media} compact />
          <Trace because={because} />
          <div className="post-stats">
            <Link to={`/post/${post.id}`} className="post-stat">
              <Icon name="chat" size={14} /> {post.commentCount} {post.commentCount === 1 ? 'comment' : 'comments'}
            </Link>
            <ReportButton targetType="post" targetId={post.id} />
            <FavoriteButton item={{ kind: 'post', id: post.id, title: post.title, subtitle: comm ? `in ${comm.name}` : '', href: `/post/${post.id}` }} />
          </div>
        </div>
      </div>
    </div>
  )
}

export function OpportunityCard({ opp, shared = [], source, because }) {
  const community = findCommunity(opp.via)
  return (
    <div className="card opp-card">
      <div className="opp-type">{opp.type}</div>
      <div className="card-title">{opp.title}</div>
      <div className="meta-dim">{opp.org}</div>
      <p className="card-desc">{opp.detail}</p>
      <Trace shared={shared} source={source} because={because} />
      <div className="card-actions">
        {community && (
          <Link to={`/community/${community.id}`} className="meta-dim">
            via <span style={{ color: community.accent }}>{community.name}</span>
          </Link>
        )}
        <button className="btn primary small">I’m interested</button>
      </div>
    </div>
  )
}

export function SectionHead({ icon, title, sub, action }) {
  return (
    <div className="section-head">
      <div>
        <h2 className="section-title"><Icon name={icon} size={18} /> {title}</h2>
        {sub && <p className="section-sub">{sub}</p>}
      </div>
      {action}
    </div>
  )
}

// A one-line statement of what the city stands for (see CITY_LINES).
export function CityLine({ line, sub, icon = 'globe', className = '' }) {
  return (
    <div className={`city-line ${className}`}>
      <span className="city-line-mark"><Icon name={icon} size={20} /></span>
      <p><strong>{line}</strong>{sub && <span> {sub}</span>}</p>
    </div>
  )
}
