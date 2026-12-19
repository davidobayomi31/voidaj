// A first-time tour of the navigation (Nuel, Nov 29: "Can we also introduce
// first time navigation tutorial"). Shown once on Home after someone
// finishes setting up, pointing at each part of the nav in turn. Skip or
// finish and it doesn't come back on this device; "Take the tour" in the
// profile menu replays it.
import { useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import { Icon } from './Icons.jsx'

const DONE_KEY = 'voidaj_tour_done'
export const startTour = () => window.dispatchEvent(new CustomEvent('voidaj:tour'))

// Each step points at the first of its targets that's on screen (the
// bottom bar on phones, the side bar on larger screens).
const STEPS = [
  { title: 'Welcome to VOIDAJ', text: 'A quick look at how to get around. It takes 20 seconds.', icon: 'sparkle' },
  { at: ['.mobile-nav a[href="/home"]', '.sidenav a[href="/home"]'], title: 'Home', text: 'Your city: the map, events near you, statuses, friends who are online and your feed.', icon: 'home' },
  { at: ['.mobile-nav a[href="/explore"]', '.sidenav a[href="/explore"]'], title: 'Explore', text: 'Search everything: people, places, events, jobs. See what’s hot this week and the news in your city.', icon: 'compass' },
  { at: ['.mobile-nav .mobile-nav-add', '.sidenav .sidenav-add'], title: 'Add Hub', text: 'Post something, start an event or a community, offer a job, or list your business.', icon: 'plus' },
  { at: ['.mobile-nav a[href="/chats"]', '.sidenav a[href="/chats"]'], title: 'Chat', text: 'Your messages and everyone’s statuses.', icon: 'message-circle' },
  { at: ['.mobile-nav .profile-menu .me-chip', '.sidenav .profile-menu .me-chip'], title: 'You', text: 'Your profile, badges, settings and notifications.', icon: 'user' },
  // Profiles (Nuel, Dec 5: "give a tour around profiles").
  { title: 'Your profile', text: 'Your photo, cover and bio are what people see first. Your posts, badges, communities and jobs done are all on it, and people can follow you, connect, or message you from there.', icon: 'user' },
  { at: ['.topbar a[href="/notifications"]', '.topbar-search'], title: 'Search and notifications', text: 'Search and your notifications are always up here at the top.', icon: 'bell' },
  // Ends with a choice (Nuel, Dec 5: "Would you like to go to your profile or explore").
  { title: 'Where to first?', text: 'Set up your profile so people know who you are, or have a look around.', icon: 'compass', choice: true },
]

const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight }
const findTarget = (sels = []) => sels.map((s) => document.querySelector(s)).find(visible) || null
const seen = () => { try { return localStorage.getItem(DONE_KEY) === '1' } catch { return true } }
const markSeen = () => { try { localStorage.setItem(DONE_KEY, '1') } catch { /* private mode */ } }

export function Tour() {
  const { user, profile, loading } = useApp()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [step, setStep] = useState(-1)
  const [box, setBox] = useState(null)

  // First visit to Home after setting up.
  useEffect(() => {
    if (loading || !user || !profile.onboarded || pathname !== '/home' || seen()) return
    const t = setTimeout(() => setStep(0), 900)
    return () => clearTimeout(t)
  }, [loading, user, profile.onboarded, pathname])
  useEffect(() => {
    const replay = () => setStep(0)
    window.addEventListener('voidaj:tour', replay)
    return () => window.removeEventListener('voidaj:tour', replay)
  }, [])

  const s = STEPS[step]
  useLayoutEffect(() => {
    if (!s) return
    const place = () => { const el = findTarget(s.at); setBox(el ? el.getBoundingClientRect() : null) }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [s])
  useEffect(() => {
    if (!s) return
    const key = (e) => { if (e.key === 'Escape') finish(); if (e.key === 'ArrowRight') next() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  if (!s) return null
  const finish = () => { markSeen(); setStep(-1) }
  const next = () => (step + 1 < STEPS.length ? setStep(step + 1) : finish())
  const last = step === STEPS.length - 1

  // The card sits above the target when it's low on the screen (the bottom
  // bar), below it otherwise, and centred when there's nothing to point at.
  const pad = 6
  const below = box && box.top < window.innerHeight / 2
  const cardStyle = box
    ? { left: Math.min(Math.max(12, box.left + box.width / 2 - 160), window.innerWidth - 332),
        ...(below ? { top: box.bottom + 16 } : { bottom: window.innerHeight - box.top + 16 }) }
    : undefined

  // Straight onto <body>, so the page's own fade and layers can't dim it.
  return createPortal(
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {box
        ? <div className="tour-spot" style={{ left: box.left - pad, top: box.top - pad, width: box.width + pad * 2, height: box.height + pad * 2 }} />
        : <div className="tour-dim" />}
      <div className={`tour-card${box ? '' : ' centred'}`} style={cardStyle}>
        <div className="tour-head">
          <span className="tour-icon"><Icon name={s.icon} size={18} /></span>
          <h2 id="tour-title">{s.title}</h2>
          <span className="tour-count">{step + 1}/{STEPS.length}</span>
        </div>
        <p>{s.text}</p>
        {s.choice ? (
          <div className="tour-actions tour-choice">
            <button type="button" className="btn ghost small" onClick={() => setStep(step - 1)}>Back</button>
            <button type="button" className="btn ghost small" onClick={() => { finish(); navigate('/explore') }}>Explore</button>
            <button type="button" className="btn primary small" autoFocus onClick={() => { finish(); navigate(profile?.handle ? `/u/${profile.handle}` : `/profile/${user?.id}`) }}>My profile</button>
          </div>
        ) : (
        <div className="tour-actions">
          {!last && <button type="button" className="link-btn" onClick={finish}>Skip</button>}
          {step > 0 && <button type="button" className="btn ghost small" onClick={() => setStep(step - 1)}>Back</button>}
          <button type="button" className="btn primary small" onClick={next} autoFocus>{last ? 'Done' : step === 0 ? 'Show me' : 'Next'}</button>
        </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
