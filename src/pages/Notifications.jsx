// Notifications — one inbox for what needs the member's attention, in
// sections, with every item saying where it came from (Nuel, Oct 25:
// "you can either suggest where the notification is from or create
// notification sections" — this does both). Gathered from the systems
// that already track each thing (messages live in Chat, not here), jobs
// that match what you do and offers on yours, new followers, replies to
// your posts, events you're going to, and reports in communities you run.
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { EVENTS } from '../data/seed.js'
import { Icon, IconTile } from '../components/Icons.jsx'
import { Avatar } from '../components/bits.jsx'
import { NoticeFilters } from '../components/NoticeFilters.jsx'
import { NoticesList } from '../components/Dec18.jsx'

const SECTIONS = [
  { id: 'all', label: 'All' },
  { id: 'jobs', label: 'Jobs', icon: 'wrench', tone: 'orange', from: 'Quick Jobs' },
  { id: 'social', label: 'People', icon: 'users', tone: 'violet', from: 'Followers' },
  { id: 'posts', label: 'Posts', icon: 'edit', tone: 'blue', from: 'Your posts' },
  { id: 'connections', label: 'Connections', icon: 'user-plus', tone: 'green', from: 'Connections' },
  { id: 'events', label: 'Events', icon: 'calendar', tone: 'pink', from: 'Events' },
  { id: 'community', label: 'Communities', icon: 'community', tone: 'teal', from: 'Communities' },
]
// Accent per source, for the coloured edge on each card.
const EDGE = { orange: '#F97316', violet: '#8B5CF6', blue: '#3878F6', green: '#22C55E', pink: '#EC4899', teal: '#14B8A6' }
// Today / This week / Earlier, so the list reads in clear blocks (Nuel,
// Nov 29: "Can I get a more defined design").
const bucketOf = (t) => {
  const start = new Date(); start.setHours(0, 0, 0, 0)
  if ((t || 0) >= start.getTime()) return 'Today'
  if ((t || 0) >= start.getTime() - 6 * 86400000) return 'This week'
  return 'Earlier'
}
const BUCKETS = ['Today', 'This week', 'Earlier']

const SPARK_WORD = { spark: 'sparked', insight: 'found insight in', support: 'supported', fire: 'put fire on', relate: 'related to' }
const ago = (t) => {
  const m = Math.floor((Date.now() - t) / 60000)
  if (m < 60) return `${Math.max(1, m)}m`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`
}

// The words of a notification, for finding one.
const wordsOf = (x) => (x == null || typeof x === 'boolean' ? '' : Array.isArray(x) ? x.map(wordsOf).join('') : typeof x === 'object' ? wordsOf(x.props?.children) : String(x))

export default function Notifications() {
  const { user, profile, loading } = useApp()
  const [items, setItems] = useState(null)
  const [params, setParams] = useSearchParams()
  const section = SECTIONS.some((s) => s.id === params.get('s')) ? params.get('s') : 'all'

  const [view, setView] = useState({ words: '', fresh: false })
  // When they last looked, from the first answer: opening the page moves it.
  const seenAt = useRef(null)

  useEffect(() => {
    if (!user) return
    let on = true
    const mod = user.moderatorOf?.length > 0
    // Settings → Notifications decides which of these sources count.
    const notify = user.settings?.notify ?? {}
    const want = (k) => notify[k] !== false
    Promise.all([
      want('jobs') && profile.jobSkills?.length ? api.listJobs({ matchMine: 1 }).catch(() => []) : [],
      mod && want('community') ? api.modReports().then((d) => d.reports).catch(() => []) : [],
      api.socialNotifications().catch(() => ({})),
      want('events') ? api.listRsvps().catch(() => ({ mine: [] })) : { mine: [] },
    ]).then(([matched, reports, social, rsvps]) => {
      if (!on) return
      seenAt.current ??= social.seenAt ?? 0
      // Opened: the bell's "new" number starts again from here.
      api.notificationsSeen().then(() => window.dispatchEvent(new Event('voidaj:notifs-seen'))).catch(() => {})
      const list = []
      for (const n of social.jobInterest ?? []) {
        list.push({
          key: `ji-${n.jobId}-${n.user.id}`, section: 'jobs', at: n.at, person: n.user,
          text: <><strong>{n.user.name}</strong> {n.offer ? <>offered <strong>{n.offer}</strong> on</> : n.service ? 'is interested in' : 'wants to do'} your {n.service ? 'service' : 'job'} “{n.jobTitle}”</>,
          to: `/jobs?job=${n.jobId}`,
        })
      }
      for (const j of matched.filter((x) => (x.createdAt || 0) > (social.clearedAt || 0)).slice(0, 5)) {
        list.push({
          key: `job-${j.id}`, section: 'jobs', at: j.createdAt,
          text: <>New job that matches what you do: <strong>{j.title}</strong>{j.area ? ` in ${j.area}` : ''}{j.budget ? ` · ${j.budget}` : ''}</>,
          to: `/jobs?job=${j.id}`,
        })
      }
      for (const f of social.connections ?? []) {
        list.push({ key: `cn-${f.user.id}`, section: 'connections', at: f.at, person: f.user, text: <><strong>{f.user.name}</strong> added you as a connection</>, to: `/profile/${f.user.id}` })
      }
      for (const sp of social.sparks ?? []) {
        list.push({ key: `sp-${sp.postId}-${sp.user.id}`, section: 'posts', at: sp.at, person: sp.user, text: <><strong>{sp.user.name}</strong> {SPARK_WORD[sp.kind] || 'sparked'} your post “{sp.postTitle}”</>, to: `/post/${sp.postId}` })
      }
      for (const l of social.looms ?? []) {
        list.push({ key: `lm-${l.postId}-${l.user.id}-${l.at}`, section: 'posts', at: l.at, person: l.user, text: <><strong>{l.user.name}</strong> loomed your post “{l.postTitle}”</>, to: `/post/${l.postId}` })
      }
      for (const f of social.followers ?? []) {
        list.push({ key: `f-${f.user.id}`, section: 'social', at: f.at, person: f.user, text: <><strong>{f.user.name}</strong> started following you</>, to: `/profile/${f.user.id}` })
      }
      for (const c of social.comments ?? []) {
        list.push({ key: `c-${c.postId}-${c.at}`, section: 'posts', at: c.at, person: c.user, text: <><strong>{c.user.name}</strong> left a take on “{c.postTitle}”: {c.text}</>, to: `/post/${c.postId}?take=${c.commentId}` })
      }
      // Takes on posts you took on, and new posts in your communities (Dec 3).
      for (const c of social.threads ?? []) {
        list.push({ key: `th-${c.postId}-${c.at}`, section: 'posts', at: c.at, person: c.user, text: <><strong>{c.user.name}</strong> also took on “{c.postTitle}”: {c.text}</>, to: `/post/${c.postId}?take=${c.commentId}` })
      }
      for (const r of social.joinRequests ?? []) {
        list.push({ key: `jr-${r.communityId}-${r.user.id}`, section: 'community', at: r.at, person: r.user, text: <><strong>{r.user.name}</strong> asked to join <strong>{r.communityName}</strong></>, to: `/community/${r.communityId}?tab=manage` })
      }
      for (const g of social.groupAdds ?? []) {
        list.push({ key: `ga-${g.chatId}`, section: 'social', at: g.at, person: g.user, text: <><strong>{g.user.name}</strong> added you to the group <strong>{g.chatName}</strong></>, to: `/chats?tab=groups&chat=${g.chatId}` })
      }
      for (const b of social.bellPosts ?? []) {
        list.push({ key: `bell-${b.postId}`, section: 'social', at: b.at, person: b.user, text: <><strong>{b.user.name}</strong> posted: “{b.postTitle}”</>, to: `/post/${b.postId}` })
      }
      for (const c of (want('community') ? social.communityPosts : null) ?? []) {
        list.push({ key: `cp-${c.postId}`, section: 'community', at: c.at, person: c.user, text: <><strong>{c.user.name}</strong> posted in <strong>{c.communityName}</strong>: “{c.postTitle}”</>, to: `/post/${c.postId}` })
      }
      const today = new Date().toISOString().slice(0, 10)
      for (const id of rsvps.mine) {
        const e = EVENTS.find((x) => x.id === id)
        if (e && e.date >= today) list.push({ key: `ev-${id}`, section: 'events', at: Date.now() - 1, text: <>You’re going to <strong>{e.title}</strong> — {e.date} · {e.time}</>, to: `/event/${e.id}` })
      }
      for (const r of reports.filter((r) => r.status === 'open')) {
        list.push({
          key: `rep-${r.id}`, section: 'community', at: r.createdAt,
          text: <>A {r.targetType} was reported in <strong>{r.community?.name ?? 'your community'}</strong>{r.reason ? `: “${r.reason}”` : ''}</>,
          to: `/community/${r.community?.id}?tab=manage`,
        })
      }
      list.sort((a, b) => (b.at || 0) - (a.at || 0))
      setItems(list.map((n) => ({ ...n, fresh: n.section !== 'events' && Number(n.at) > seenAt.current })))
    })
    return () => { on = false }
  }, [user]) // eslint-disable-line

  if (loading) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (!user) return <Navigate to="/auth" replace />

  const words = view.words.trim().toLowerCase()
  const listed = (items || []).filter((n) => (!view.fresh || n.fresh) && (!words || wordsOf(n.text).toLowerCase().includes(words)))
  const narrowed = !!words || view.fresh
  const count = (id) => listed.filter((n) => id === 'all' || n.section === id).length
  const shown = listed.filter((n) => section === 'all' || n.section === section)
  
  return (
    <div className="page notif-page notif2">
      <header className="page-head">
        <h1>Notifications</h1>
        <p className="meta-dim">Sparks, looms and takes, replies on posts you took on, new posts in your communities, follows, connections and jobs. Messages are in Chat.</p>
      </header>

      <NoticesList />
      <NoticeFilters view={view} setView={setView} />
      {/* Every section in one row you can swipe, with how many are in each. */}
      <div className="chip-row notif3-tabs" role="tablist" aria-label="Sections">
        {SECTIONS.filter((s) => s.id === 'all' || !items || count(s.id) > 0 || s.id === section).map((s) => (
          <button key={s.id} role="tab" aria-selected={s.id === section} className={s.id === section ? 'on' : ''}
            onClick={() => setParams(s.id === 'all' ? {} : { s: s.id }, { replace: true })}>
            {s.icon && <Icon name={s.icon} size={13} />} {s.label}{items && count(s.id) > 0 && <span className="filter-count">{count(s.id)}</span>}
          </button>
        ))}
      </div>

      {items === null ? (
        <div className="notif-list">{[0, 1, 2].map((n) => <div key={n} className="card notif-skel" />)}</div>
      ) : shown.length === 0 && narrowed && items.length ? (
        <p className="meta-dim empty-note">Nothing in your list matches that.</p>
      ) : shown.length === 0 ? (
        <div className="card feed-empty">
          <IconTile name="check" tone="grad" size={52} />
          <strong>You’re all caught up</strong>
          <span className="meta-dim">
            Sparks, looms and takes on your posts, new followers and connections, and jobs that match your skills will show up here.
            {!profile.jobSkills?.length && <> <Link to="/jobs">Tell Quick Jobs what you can do</Link> to get matched work.</>}
            {' '}<Link to="/settings/notifications">Choose what you’re notified about</Link>.
          </span>
        </div>
      ) : (
        <div className="notif3">
          {BUCKETS.map((b) => {
            const group = shown.filter((n) => bucketOf(n.at) === b)
            if (!group.length) return null
            return (
              <section key={b} className="notif3-group">
                <h2 className="notif3-when">{b}<span>{group.length}</span></h2>
                <div className="notif3-list">
                  {group.map((n) => {
                    const src = SECTIONS.find((s) => s.id === n.section)
                    return (
                      <div key={n.key} className="notif3-item" style={{ '--edge': EDGE[src.tone] }}>
                        {/* Their face opens their profile, the words open what it's about
                            (Nuel, Dec 24: "I tapped on him could not go to profile"). */}
                        {n.person ? (
                          <Link to={`/profile/${n.person.id}`} className="notif2-face" aria-label={`${n.person.name}’s profile`}>
                            <Avatar user={n.person} size={46} />
                            <IconTile name={src.icon} tone={src.tone} size={20} iconSize={11} className="notif2-badge" />
                          </Link>
                        ) : <span className="notif2-face"><IconTile name={src.icon} tone={src.tone} size={46} /></span>}
                        <Link to={n.to} className="notif3-text">
                          <span className="notif3-meta"><span className={`notif2-from itone-${src.tone}`}>{src.from}</span><span className="notif3-time">{ago(n.at)}</span></span>
                          <span className="notif3-body">{n.text}</span>
                        </Link>
                        <Icon name="chevron-right" size={16} className="notif3-go" />
                      </div>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
