// Your activity: posts you opened recently, and posts you sparked (David,
// Dec 3: "way to see most recent viewed post, and your liked post").
import { useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon, IconTile } from '../components/Icons.jsx'
import { FeedPost } from '../components/Feed.jsx'

const TABS = [
  { id: 'viewed', label: 'Recently viewed', icon: 'eye', empty: 'Posts you open show up here.' },
  { id: 'sparked', label: 'Sparked', icon: 'zap', empty: 'Posts you spark show up here.' },
]

export default function Activity() {
  const { user, loading } = useApp()
  const [params, setParams] = useSearchParams()
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'viewed'
  const [posts, setPosts] = useState(null)
  useEffect(() => {
    if (!user) return
    setPosts(null)
    api.myPosts(tab).then(setPosts).catch(() => setPosts([]))
  }, [tab, user?.id])

  if (loading) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (!user) return <Navigate to="/auth?mode=login" replace />
  const current = TABS.find((t) => t.id === tab)
  return (
    <div className="page activity-page">
      <header className="page-head">
        <h1>Your activity</h1>
        <p className="meta-dim">Posts you looked at and posts you sparked. Only you can see this.</p>
      </header>
      <div className="seg float-bar" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setParams(t.id === 'viewed' ? {} : { tab: t.id }, { replace: true })}>
            <Icon name={t.icon} size={14} /> {t.label}
          </button>
        ))}
      </div>
      {posts === null ? <p className="meta-dim">Loading…</p> : posts.length ? (
        <div className="feed-list activity-list">{posts.map((p) => <FeedPost key={p.id} post={p} />)}</div>
      ) : (
        <div className="card feed-empty">
          <IconTile name={current.icon} tone="blue" size={52} />
          <strong>Nothing here yet</strong>
          <span className="meta-dim">{current.empty}</span>
          <Link to="/home" className="btn primary small">Go to your feed</Link>
        </div>
      )}
    </div>
  )
}
