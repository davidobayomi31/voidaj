// VOIDAJ Journey (Nuel, Dec 27): what founders start with, and what they can
// choose from. Used by the page and the server, so they always agree.
// Everything here can be changed in Admin → Dashboard Settings → Journey.

// One ladder for the whole site. A level opens with enough counted invites,
// or with enough points from taking part, whichever comes first. The first
// five carry the older unlocks (server/unlocks.js), so they can be renamed
// but not removed.
export const FIRST_LEVELS = [
  { name: 'Explorer', at: 0, invites: 0, blurb: 'Just arrived in the city' },
  { name: 'Resident', at: 25, invites: 5, blurb: 'Settling in and taking part' },
  { name: 'Neighbour', at: 80, invites: 15, blurb: 'Known on the block' },
  { name: 'Local Voice', at: 200, invites: 30, blurb: 'People listen when you post' },
  { name: 'Connector', at: 450, invites: 50, blurb: 'Holds communities together' },
  { name: 'Pioneer', at: 900, invites: 100, blurb: 'Opens up new parts of the city' },
  { name: 'Ambassador', at: 2000, invites: 250, blurb: 'A face of VOIDAJ' },
]

// When an invited person counts.
export const INVITE_DOES = [
  ['post', 'Posted'], ['community', 'Joined a community'], ['take', 'Left a take on someone’s post'],
  ['event', 'Said they’re going to an event'], ['job', 'Asked about a job'],
]
export const FIRST_RULES = { does: ['post', 'community'], need: 1, days: 7, check: true, burst: 5 }

export const GROUPS = [
  ['start', 'Getting started'], ['community', 'Communities'], ['events', 'Events'], ['business', 'Businesses'],
  ['work', 'Jobs and services'], ['learning', 'Learning'], ['discovery', 'Discovery'], ['volunteering', 'Volunteering'], ['invites', 'Invitations'],
]

// What an achievement can count. None of them grows by doing the same small
// thing again and again: they count different people, or things others did.
export const MEASURES = [
  ['profile', 'Profile filled in (photo, bio, interests, city)', 4],
  ['parts', 'Different parts of VOIDAJ used', 6],
  ['communities', 'Communities they’ve been in for 3 days or more', 50],
  ['people', 'Different people whose posts they left a take on', 500],
  ['liked', 'Posts that 3 or more other people sparked', 500],
  ['went', 'Events they went to', 500],
  ['hosted', 'Events they hosted with 5 or more others going', 200],
  ['worked', 'Jobs they finished for different people', 500],
  ['hired', 'Jobs finished by different people they hired', 500],
  ['shop', 'Listings on their business pages', 100],
  ['praised', 'Good reviews of their businesses (4 or 5 stars)', 1000],
  ['reviewed', 'Businesses and communities they reviewed', 200],
  ['learned', 'Learning communities and events they joined', 100],
  ['helped', 'Volunteering jobs they finished', 200],
  ['invited', 'People they invited who count', 1000],
]

export const FIRST_ACHIEVEMENTS = [
  { id: 'all-set', group: 'start', name: 'All set', how: 'Add your photo, a bio, interests and your city', measure: 'profile', target: 4, points: 10, style: 'green' },
  { id: 'look-around', group: 'discovery', name: 'Look around', how: 'Try 4 different parts of VOIDAJ', measure: 'parts', target: 4, points: 15, style: 'blue' },
  { id: 'city-walker', group: 'discovery', name: 'City walker', how: 'Try all 6: posts, communities, events, jobs, businesses and connections', measure: 'parts', target: 6, points: 25, style: 'violet' },
  { id: 'belonging', group: 'community', name: 'Belonging', how: 'Stay in 3 communities for a few days', measure: 'communities', target: 3, points: 10, style: 'teal' },
  { id: 'good-company', group: 'community', name: 'Good company', how: 'Leave takes on posts by 10 different people', measure: 'people', target: 10, points: 20, style: 'orange' },
  { id: 'worth-reading', group: 'community', name: 'Worth reading', how: 'Have 5 posts that 3 or more people sparked', measure: 'liked', target: 5, points: 25, style: 'gold' },
  { id: 'out-and-about', group: 'events', name: 'Out and about', how: 'Go to 3 events', measure: 'went', target: 3, points: 20, style: 'red' },
  { id: 'great-host', group: 'events', name: 'Great host', how: 'Host 2 events with 5 or more people going', measure: 'hosted', target: 2, points: 40, style: 'gold' },
  { id: 'open-for-business', group: 'business', name: 'Open for business', how: 'Put 3 listings on your business page', measure: 'shop', target: 3, points: 20, style: 'blue' },
  { id: 'well-reviewed', group: 'business', name: 'Well reviewed', how: 'Get 5 good reviews for your business', measure: 'praised', target: 5, points: 40, style: 'gold' },
  { id: 'fair-word', group: 'business', name: 'Fair word', how: 'Review 3 businesses or communities', measure: 'reviewed', target: 3, points: 10, style: 'silver' },
  { id: 'good-work', group: 'work', name: 'Good work', how: 'Finish jobs for 3 different people', measure: 'worked', target: 3, points: 40, style: 'orange' },
  { id: 'good-boss', group: 'work', name: 'Good to work for', how: 'Hire 2 different people and see the jobs through', measure: 'hired', target: 2, points: 30, style: 'teal' },
  { id: 'always-learning', group: 'learning', name: 'Always learning', how: 'Join a learning community or event', measure: 'learned', target: 1, points: 10, style: 'green' },
  { id: 'helping-hand', group: 'volunteering', name: 'Helping hand', how: 'Finish a volunteering job', measure: 'helped', target: 1, points: 30, style: 'red' },
  { id: 'first-guest', group: 'invites', name: 'First guest', how: 'Invite someone who joins in', measure: 'invited', target: 1, points: 10, style: 'violet' },
]
export const STYLES = ['violet', 'blue', 'teal', 'gold', 'red', 'green', 'orange', 'silver']

// What a reward can be. `credit` ones are used up; the rest last for good or
// for so many days.
export const REWARD_TYPES = [
  { id: 'frame', label: 'Profile frame', about: 'A coloured ring round their photo.' },
  { id: 'tool', label: 'A Pro or Prime tool', about: 'One tool from the paid plans, without the plan.' },
  { id: 'room', label: 'Room for one more', about: 'Space for more communities, events, jobs and so on, over the usual limit.' },
  { id: 'promo', label: 'Free promoted listing', about: 'Promotes one business listing.', credit: true },
  { id: 'bump', label: 'Free bump', about: 'Moves one job or service back to the top.', credit: true },
  { id: 'keep', label: 'Keep Active', about: 'Renews one post before it leaves the feed.', credit: true },
]
export const FRAMES = [['ocean', 'Ocean'], ['violet', 'Violet'], ['sunset', 'Sunset'], ['emerald', 'Emerald'], ['aurora', 'Aurora'], ['starlight', 'Starlight']]
export const WAYS = [['level', 'Reaching a level'], ['achievement', 'Earning an achievement'], ['campaign', 'Open to everyone while it runs'], ['gift', 'Only when the team gives it']]
export const PROMO_DAYS = [3, 7, 14]

// Frames cost nothing, so they start on. Whatever would otherwise be paid for
// starts off, until founders decide it's worth giving away.
export const FIRST_REWARDS = [
  { id: 'frame-ocean', name: 'Ocean frame', type: 'frame', of: 'ocean', way: 'level', level: 1, on: true },
  { id: 'frame-violet', name: 'Violet frame', type: 'frame', of: 'violet', way: 'level', level: 2, on: true },
  { id: 'frame-sunset', name: 'Sunset frame', type: 'frame', of: 'sunset', way: 'level', level: 3, on: true },
  { id: 'frame-aurora', name: 'Aurora frame', type: 'frame', of: 'aurora', way: 'level', level: 5, on: true },
  { id: 'frame-starlight', name: 'Starlight frame', type: 'frame', of: 'starlight', way: 'level', level: 6, on: true },
  { id: 'frame-emerald', name: 'Emerald frame', type: 'frame', of: 'emerald', way: 'achievement', achievement: 'helping-hand', on: true },
  { id: 'keep-one', name: 'Keep a post up', type: 'keep', uses: 1, way: 'achievement', achievement: 'worth-reading', on: false },
  { id: 'chat-month', name: 'Chat backgrounds for a month', type: 'tool', of: 'chatStyles', days: 30, way: 'achievement', achievement: 'good-company', on: false },
  { id: 'event-room', name: 'Room for one more event', type: 'room', of: 'events', amount: 1, days: 30, way: 'achievement', achievement: 'great-host', on: false },
  { id: 'bump-one', name: 'A free bump', type: 'bump', uses: 1, days: 90, way: 'achievement', achievement: 'good-work', on: false },
  { id: 'promo-three', name: 'A free 3-day promotion', type: 'promo', uses: 1, amount: 3, days: 90, way: 'achievement', achievement: 'open-for-business', on: false },
]
