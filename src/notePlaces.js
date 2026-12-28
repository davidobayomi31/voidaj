// Where a notice can go, what kinds there are, and the ones VOIDAJ starts
// with (Nuel, Dec 26). Used by the page and the server.
// `buy`: the place where something is paid for or agreed to, so a notice
// there can ask people to tick a box first.
export const NOTE_KINDS = [
  ['info', 'Information', 'info'],
  ['warning', 'Warning', 'shield'],
  ['important', 'Important', 'megaphone'],
  ['disclaimer', 'Disclaimer', 'info'],
  ['agree', 'Must agree', 'check'],
]
export const NOTE_PLACES = [
  { id: 'chat.money', label: 'Chats, when money comes up' },
  { id: 'jobs.pay', label: 'A job’s payment box' },
  { id: 'plans.buy', label: 'Buying a plan or an extra', buy: ['post /api/plans/checkout', 'post /api/slots/checkout', 'post /api/addons/checkout'] },
  { id: 'tickets.buy', label: 'Buying tickets', buy: ['post /api/events/:id/tickets/checkout'] },
  { id: 'promote.buy', label: 'Promoting a listing', buy: ['post /api/businesses/:id/promote'] },
  { id: 'ads.buy', label: 'Asking for an advert', buy: ['post /api/ads'] },
  { id: 'account.delete', label: 'Deleting an account' },
  { id: 'home', label: 'Top of Home' },
  { id: 'jobs', label: 'Top of Quick Jobs' },
  { id: 'events', label: 'Top of Events' },
  { id: 'communities', label: 'Top of Communities' },
  { id: 'businesses', label: 'Top of Businesses' },
]
export const NOTES = [
  { id: 'money-outside', place: 'chat.money', kind: 'warning', body: 'Money paid outside VOIDAJ isn’t protected, and a screenshot or SMS alert isn’t proof of payment. For a job, only trust the payment status on the job page.' },
  { id: 'job-money', place: 'jobs.pay', kind: 'warning', body: 'Only trust what this page says about payment. A screenshot or text message saying “I’ve paid” isn’t proof, and money paid outside VOIDAJ isn’t protected.' },
  { id: 'before-plan', place: 'plans.buy', kind: 'info', body: 'You pay once through Paystack, for the time you pick. Refunds aren’t automatic: if something went wrong, write to us from Help & Support.' },
  { id: 'before-ticket', place: 'tickets.buy', kind: 'info', body: 'Check the date, time and place before you pay. For a refund, message the host.' },
  { id: 'promote-result', place: 'promote.buy', kind: 'disclaimer', body: 'Promoting shows it to more people. It doesn’t guarantee sales or enquiries.' },
  { id: 'advert-result', place: 'ads.buy', kind: 'disclaimer', body: 'An advert gets you seen; it doesn’t guarantee sales.' },
  { id: 'before-delete', place: 'account.delete', kind: 'warning', body: 'Download a copy of your data first if you want to keep it. We can’t get it back for you once your account is deleted.' },
]
