// ── Where things are on VOIDAJ ──
// One list for the “Where do I find…?” page and for the Companion, so the two
// never disagree. Add a line here when a new part of the site opens. The
// Companion's server side reads it too, so this file imports nothing.
export const TOPICS = [
  { title: 'Post something', to: '/home', how: 'On Home, tap the box that says “What’s happening…?”. Add a photo or video, then post.', words: 'post write share photo video status update upload picture' },
  { title: 'Edit a post', to: '/home', how: 'Tap the ••• on your post, then Edit post. You can change the words and photos.', words: 'edit change fix post photo caption' },
  { title: 'Delete a post or a take', to: '/home', how: 'Tap the ••• on your own post, then Delete. For a take, tap Delete under it. For a few days you can get it back in Settings → Data.', words: 'delete remove post take comment erase' },
  { title: 'Find a job or hire someone', to: '/jobs', how: 'Open Jobs to browse Quick Jobs, post one, or apply. Your own are under You → Jobs.', words: 'job work hire worker quick gig apply employ plumber cleaner post' },
  { title: 'Rate someone after a job', to: '/jobs?view=mine', how: 'Open the finished job from Jobs → Mine and leave a rating there.', words: 'rate rating review stars feedback job' },
  { title: 'Message someone', to: '/chats', how: 'Open Chat, or tap ••• on a person’s profile and choose Message.', words: 'message chat dm text talk send photo voice' },
  { title: 'Follow or connect with a person', to: '/explore', how: 'Open their profile and tap Follow or Connect. Explore → People shows who’s around.', words: 'follow connect friend people profile add' },
  { title: 'Get notified when one person posts', to: '/explore', how: 'Open their profile and tap the bell next to Follow.', words: 'bell notify notification alert specific account posts' },
  { title: 'See my notifications', to: '/notifications', how: 'Tap the bell at the top of the screen, or Alerts in the You menu.', words: 'notification alert bell unread new' },
  { title: 'Join or start a community', to: '/communities', how: 'Open Communities. Tap Start a community to make one, or Join on one you like.', words: 'community group circle join start create leave' },
  { title: 'Manage or delete my community', to: '/communities?tab=mine', how: 'Open one of yours, then Manage. Owners can change rules and members there.', words: 'manage delete community owner moderator members' },
  { title: 'Find events', to: '/events', how: 'Open Events to browse, RSVP, or create your own. The map on Home shows what’s near you.', words: 'event party meetup rsvp ticket going host map' },
  { title: 'See my tickets', to: '/tickets', how: 'Every ticket you hold, with the code to show at the door.', words: 'ticket tickets code entry event bought' },
  { title: 'Sell or give out event tickets', to: '/events/new', how: 'When you create an event, pick Tickets and add a price, or 0 for free. Check people in from the event’s Manage page.', words: 'ticket tickets sell price vip event door check in' },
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
  { title: 'Change my password or email', to: '/settings/account', how: 'Open the You menu, then Settings → Account.', words: 'change password email username phone account settings' },
  { title: 'Choose who can see and message me', to: '/settings/privacy', how: 'Settings → Privacy: who sees your location and profile, and who can message, tag or invite you.', words: 'privacy private hide location who see message tag invite settings mute restrict' },
  { title: 'Dark mode', to: '/settings/appearance', how: 'Settings → Appearance switches between light and dark.', words: 'dark light mode theme appearance night colour color' },
  { title: 'Get paid, or add a card or bank', to: '/settings/payments', how: 'Settings → Payments: where you set up getting paid for jobs, and your card for hiring.', words: 'bank card payment payments paid payout money stripe wallet earn' },
  { title: 'Download my data or get back something deleted', to: '/settings/data', how: 'Settings → Data.', words: 'download data export copy restore recover deleted back' },
  { title: 'Report a problem with the site', to: '/report', how: 'Tap Report a problem at the top of Home, or in the You menu. It goes straight to the team.', words: 'report problem bug broken not working error help support contact feedback issue' },
  { title: 'Forgot my password', to: '/auth', how: 'On the sign-in page tap “Forgot password” and we’ll send a code to your email.', words: 'forgot password reset login sign in code' },
  { title: 'Block or report someone', to: '/settings', how: 'Tap ••• on their profile or post and choose Block or Report. Blocked people are under Settings.', words: 'block report abuse harass safety scam' },
  { title: 'Sign out', to: '/home', how: 'Open the You menu and tap Sign out.', words: 'sign out log out logout leave account' },
  { title: 'Delete my account', to: '/settings/data', how: 'Settings → Data, at the bottom. You have up to 30 days to change your mind: just sign in. To hide your account without deleting it, pause it there instead.', words: 'delete remove account close' },
  { title: 'See the map', to: '/home', how: 'Home shows a map of your city. Tap See map to open it full screen.', words: 'map near nearby location city places' },
  { title: 'Take the tour again', tour: true, how: 'Replays the quick walk-through of VOIDAJ.', words: 'tour tutorial walkthrough help learn guide start' },
]

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ')
// Words in nearly every question, which say nothing about what's wanted.
const FILLER = new Set('where how do does can could the my me on to is it in of an and or for what you your please find see get go want need with this that something someone not isn are am be was will have has if'.split(' '))

// The places that fit what was typed, best first. Nothing typed, or only
// filler words, gives none. closeOnly leaves out the ones that fit less than
// half as well as the best.
export function matchTopics(text, { closeOnly = false } = {}) {
  const terms = norm(text).split(' ').filter((t) => t.length > 1 && !FILLER.has(t))
  const found = TOPICS.map((t) => {
    const title = norm(t.title)
    const words = norm(t.words)
    return { t, score: terms.reduce((n, w) => n + (title.includes(w) ? 2 : words.includes(w) ? 1 : 0), 0) }
  }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score)
  return found.filter((r) => !closeOnly || r.score * 2 >= found[0].score).map((r) => r.t)
}
