// The panel beside the sign-up card on wide screens (David, Dec 2, after
// CapCut's sign-up): a photo for each part of VOIDAJ, a chip, a caption
// that lights up one word at a time, and tabs along the bottom whose bars
// fill as the slides move on. Tap a tab to jump; hovering pauses it.
import { useEffect, useState } from 'react'
import { Icon } from './Icons.jsx'

const SLIDES = [
  { tab: 'Connect', icon: 'users', img: '/images/city/lagos.jpg', chip: 'Lagos', tag: 'Near you',
    caption: 'See who is out in your city tonight', title: 'Meet people nearby', sub: 'Friends, neighbours and new faces on one map of your city.' },
  { tab: 'Events', icon: 'calendar', img: '/images/events/ev-pitch-night.jpg', chip: 'Tonight', tag: 'Trending',
    caption: 'Pitch Night starts at seven', title: 'Find what’s on', sub: 'Meetups, pop-ups and nights out, pinned where they happen.' },
  { tab: 'Communities', icon: 'globe', img: '/images/communities/naija-devs.jpg', chip: 'Developers', tag: 'For you',
    caption: 'Your circle is planning Saturday', title: 'Join your people', sub: 'Groups for what you love, from code to photography to business.' },
  { tab: 'Quick Jobs', icon: 'briefcase', img: '/images/jobs/plumbing.jpg', chip: 'Plumber', tag: 'Fast help',
    caption: 'I can be there in thirty minutes', title: 'Get things done', sub: 'Hire trusted hands nearby, or earn by helping others.' },
  { tab: 'Trusted', icon: 'shield', img: '/images/hero/civic-towers.jpg', chip: 'ID verified', tag: 'Safety',
    caption: 'Real people, checked by a person', title: 'Built to be trusted', sub: 'Verified IDs, blocking and reporting keep VOIDAJ real.' },
]
const SLIDE_MS = 5500

export function AuthShowcase() {
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const s = SLIDES[i]
  const words = s.caption.split(' ')
  const [word, setWord] = useState(0)

  useEffect(() => {
    if (paused) return
    const t = setTimeout(() => setI((n) => (n + 1) % SLIDES.length), SLIDE_MS)
    return () => clearTimeout(t)
  }, [i, paused])

  // Light up the caption one word at a time, like a voice reading it.
  useEffect(() => {
    setWord(0)
    const step = Math.min(520, (SLIDE_MS - 1200) / words.length)
    const t = setInterval(() => setWord((w) => (w + 1 < words.length ? w + 1 : w)), step)
    return () => clearInterval(t)
  }, [i]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <aside className={`auth-show ${paused ? 'paused' : ''}`} aria-label="What you can do on VOIDAJ"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      {SLIDES.map((x, n) => (
        <img key={x.img} src={x.img} alt="" className={`auth-show-img ${n === i ? 'on' : ''}`} loading={n ? 'lazy' : 'eager'} />
      ))}
      <div className="auth-show-shade" />

      <div className="auth-show-chip" key={`c${i}`}><Icon name={s.icon} size={15} /> {s.chip}</div>
      <p className="auth-show-caption" key={`w${i}`} aria-hidden="true">
        {words.map((w, n) => <span key={n} className={n === word ? 'on' : ''}>{w}</span>)}
      </p>

      <div className="auth-show-copy" key={`t${i}`}>
        <span className="auth-show-tag">{s.tag}</span>
        <h2>{s.title}</h2>
        <p>{s.sub}</p>
      </div>

      <div className="auth-show-tabs" role="tablist">
        {SLIDES.map((x, n) => (
          <button key={x.tab} role="tab" aria-selected={n === i} className={n === i ? 'on' : n < i ? 'done' : ''} onClick={() => setI(n)}>
            <span className="auth-show-bar"><i key={n === i ? `on${i}` : 'off'} style={{ animationDuration: `${SLIDE_MS}ms` }} /></span>
            {x.tab}
          </button>
        ))}
      </div>
    </aside>
  )
}
