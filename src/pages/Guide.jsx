// "Where do I find…?" (Nuel, Dec 5: an AI user guide for people who don't
// know how to get to something). It runs entirely in the app: it matches
// what you type to a list of places and shows a button that takes you
// there, so nothing you type is sent anywhere.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components/Icons.jsx'
import { startTour } from '../components/Tour.jsx'

const TOPICS = [
  { title: 'Post something', to: '/home', how: 'On Home, tap the box that says “What’s happening…?”. Add a photo or video, then post.', words: 'post write share photo video status update upload picture' },
  { title: 'Edit a post', to: '/home', how: 'Tap the ••• on your post, then Edit post. You can change the words and photos.', words: 'edit change fix post photo caption' },
  { title: 'Delete a post or a take', to: '/home', how: 'Tap the ••• on your own post, then Delete. For a take, tap Delete under it. For a few days you can get it back in Settings → Data.', words: 'delete remove post take comment erase' },
  { title: 'Find a job or hire someone', to: '/jobs', how: 'Open Jobs to browse Quick Jobs, post one, or apply. Your own are under You → Jobs.', words: 'job work hire worker quick gig apply employ plumber cleaner' },
  { title: 'Rate someone after a job', to: '/jobs?view=mine', how: 'Open the finished job from Jobs → Mine and leave a rating there.', words: 'rate rating review stars feedback job' },
  { title: 'Message someone', to: '/chats', how: 'Open Chat, or tap ••• on a person’s profile and choose Message.', words: 'message chat dm text talk send photo voice' },
  { title: 'Follow or connect with a person', to: '/explore', how: 'Open their profile and tap Follow or Connect. Explore → People shows who’s around.', words: 'follow connect friend people profile add' },
  { title: 'Get notified when one person posts', to: '/explore', how: 'Open their profile and tap the bell next to Follow.', words: 'bell notify notification alert specific account posts' },
  { title: 'See my notifications', to: '/notifications', how: 'Tap the bell at the top of the screen, or Alerts in the You menu.', words: 'notification alert bell unread new' },
  { title: 'Join or start a community', to: '/communities', how: 'Open Communities. Tap Start a community to make one, or Join on one you like.', words: 'community group circle join start create leave' },
  { title: 'Manage or delete my community', to: '/communities?tab=mine', how: 'Open one of yours, then Manage. Owners can change rules and members there.', words: 'manage delete community owner moderator members' },
  { title: 'Find events', to: '/events', how: 'Open Events to browse, RSVP, or create your own. The map on Home shows what’s near you.', words: 'event party meetup rsvp ticket going host map' },
  { title: 'Sell or give out event tickets', to: '/events/new', how: 'When you create an event, pick Tickets and add a price, or 0 for free. Check people in from the event’s Manage page.', words: 'ticket tickets sell price vip event door check in' },
  { title: 'See my tickets', to: '/tickets', how: 'Every ticket you hold, with the code to show at the door.', words: 'ticket tickets code entry event bought' },
  { title: 'Mute or archive a chat', to: '/chats', how: 'Open the chat, tap the info button at the top, then Mute or Archive.', words: 'mute archive silence chat hide message' },
  { title: 'Advertise on VOIDAJ', to: '/adverts', how: 'Pick how long your advert runs and who sees it. Someone on the team checks it first.', words: 'advert advertise ad promote business marketing' },
  { title: 'Save a draft or schedule a post', to: '/drafts', how: 'With a paid plan, start a post and choose Save draft or Schedule. Find them again in Settings, under Drafts and scheduled posts.', words: 'draft schedule later time save post publish' },
  { title: 'Filter a search', to: '/explore', how: 'With a paid plan, tap Filters on Explore to narrow by city, category, date, price and more.', words: 'filter search advanced city date price category' },
  { title: 'Choose your notifications', to: '/notifications', how: 'With a paid plan, tap Filters on Notifications to pick which kinds you see, and from whom.', words: 'filter notification mute quiet sparks followers community' },
  { title: 'See paid plans', to: '/settings/plan', how: 'Settings → Subscription & Plans shows your plan, what you’re using, the other plans, and what you can buy without one.', words: 'plan pro business subscription pay upgrade' },
  { title: 'Find or list a business', to: '/businesses', how: 'Open Businesses to browse. Start your own from You → Businesses.', words: 'business shop store sell listing company sponsor' },
  { title: 'Offer a service', to: '/services/new', how: 'Say what you do, set a price and pick when you’re free.', words: 'service offer skill freelance price list' },
  { title: 'See what I saved', to: '/saved', how: 'Everything you stashed is in You → Stash.', words: 'stash saved bookmark collection favourite favorite' },
  { title: 'See what I’ve done on VOIDAJ', to: '/activity', how: 'You → Activity shows posts you viewed, sparked and took on.', words: 'activity history viewed recently sparked liked' },
  { title: 'Edit my profile', to: '/profile/me', how: 'Open My Profile, then Edit profile for your photo, bio, skills and city.', words: 'profile edit photo bio name username handle skills avatar' },
  { title: 'Get verified (VOIDAJ ID)', to: '/id', how: 'Open You → VOIDAJ ID and follow the steps to verify who you are.', words: 'verify verified id identity badge tick card' },
  { title: 'My badges', to: '/badges', how: 'You → Badges shows what you’ve earned and how to earn more.', words: 'badge award earn achievement' },
  { title: 'Change password, email or privacy', to: '/settings', how: 'Open Settings from the You menu. Account, privacy and notifications are all there.', words: 'settings password email privacy account security notifications dark light mode theme' },
  { title: 'Forgot my password', to: '/auth', how: 'On the sign-in page tap “Forgot password” and we’ll send a code to your email.', words: 'forgot password reset login sign in code' },
  { title: 'Block or report someone', to: '/settings', how: 'Tap ••• on their profile or post and choose Block or Report. Blocked people are under Settings.', words: 'block report abuse harass safety scam' },
  { title: 'Sign out', to: '/home', how: 'Open the You menu and tap Sign out.', words: 'sign out log out logout leave account' },
  { title: 'Delete my account', to: '/settings', how: 'Settings → Data, at the bottom. You have up to 30 days to change your mind: just sign in. To hide your account without deleting it, pause it there instead.', words: 'delete remove account close' },
  { title: 'See the map', to: '/home', how: 'Home shows a map of your city. Tap See map to open it full screen.', words: 'map near nearby location city places' },
  { title: 'Take the tour again', tour: true, how: 'Replays the quick walk-through of VOIDAJ.', words: 'tour tutorial walkthrough help learn guide start' },
]

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ')

export default function Guide() {
  const [q, setQ] = useState('')
  const results = useMemo(() => {
    const terms = norm(q).split(' ').filter((t) => t.length > 1)
    if (!terms.length) return TOPICS
    return TOPICS.map((t) => {
      const hay = norm(`${t.title} ${t.words}`)
      return { t, score: terms.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0) }
    }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score).map((r) => r.t)
  }, [q])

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
