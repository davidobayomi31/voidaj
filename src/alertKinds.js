// What can reach a phone or computer, and when it stays quiet (Nuel, Dec
// 27). Used by the page and the server, so they always agree.
export const ALERT_KINDS = [
  ['messages', 'Messages', 'Private messages and your groups', true],
  ['jobs', 'Jobs', 'Someone wants your job or service, or makes an offer', true],
  ['posts', 'Your posts', 'Someone leaves a take on your post', true],
  ['people', 'People', 'New followers and connections', false],
  ['bells', 'Accounts with the bell on', 'A new post from someone whose bell you turned on', true],
  ['community', 'Communities you run', 'Someone asks to join', true],
  ['events', 'Events', 'Reminders and updates for events you’re going to', true],
  ['account', 'From VOIDAJ', 'Answers from the team, tickets, and your account', true],
]
export const EMAIL_CHOICES = [
  ['jobs', 'Jobs and services', 'Someone wants your job or service, or makes an offer'],
  ['posts', 'Your posts', 'A post is about to leave the feed, or a scheduled one didn’t go up'],
  ['news', 'News and offers from VOIDAJ', 'Off unless you turn it on'],
]
export const SUMMARIES = ['off', 'daily', 'weekly']
export const QUIET = { on: false, from: '22:00', to: '07:00' }
export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

// The time of day where they are. `tz` is left out on their own device.
export function clockIn(tz, at = Date.now()) {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(at)).map((x) => [x.type, x.value]))
    return { time: `${p.hour}:${p.minute}`, hour: Number(p.hour), weekday: p.weekday, date: `${p.year}-${p.month}-${p.day}` }
  } catch { return clockIn('Africa/Lagos', at) }
}
// Quiet hours can run past midnight: 22:00 to 07:00.
export function isQuiet(settings, tz, at = Date.now()) {
  if (Number(settings?.pauseUntil) > at) return true
  const { on, from, to } = settings?.quiet || {}
  if (!on || from === to) return false
  const { time } = clockIn(tz, at)
  return from < to ? time >= from && time < to : time >= from || time < to
}
