// "Where do I find…?" (Nuel, Dec 5: an AI user guide for people who don't
// know how to get to something). It runs entirely in the app: it matches
// what you type to a list of places and shows a button that takes you
// there, so nothing you type is sent anywhere.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components/Icons.jsx'
import { startTour } from '../components/Tour.jsx'
import { TOPICS, matchTopics } from '../guide-topics.js'

export default function Guide() {
  const [q, setQ] = useState('')
  // Everything until something worth matching is typed.
  const results = useMemo(() => { const found = matchTopics(q); return found.length || /[a-z0-9]{3}/i.test(q) ? found : TOPICS }, [q])

  return (
    <div className="page guide-page">
      <header className="page-head">
        <h1>Where do I find…?</h1>
        <p className="meta-dim">Type what you want to do and we’ll point you to it. This stays on your device.</p>
      </header>
      <label className="search-pill page-search">
        <Icon name="search" size={17} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. post a job, change my photo, delete a post" aria-label="What are you looking for?" autoFocus />
      </label>
      <div className="guide-list">
        {results.map((t) => (
          <div key={t.title} className="card guide-item">
            <div>
              <strong>{t.title}</strong>
              <p className="muted">{t.how}</p>
            </div>
            {t.tour
              ? <button type="button" className="btn primary small" onClick={startTour}>Start</button>
              : <Link to={t.to} className="btn primary small">Take me there</Link>}
          </div>
        ))}
        {!results.length && <div className="card feed-empty"><strong>Nothing matches that yet</strong><span className="muted">Try a simpler word, like “post”, “job” or “profile”. Or message the VOIDAJ team from Settings.</span></div>}
      </div>
    </div>
  )
}
