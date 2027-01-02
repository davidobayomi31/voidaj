// Sample (demo) content: the persona accounts, their posts, jobs, events,
// statuses and businesses, and the built-in communities with made-up member
// counts. It stays in the database but is NOT shown (David, Dec 19: "stop
// showing demo data instead of delete"; Nuel asked when the sample accounts
// and jobs would go).
//
// SHOW_SAMPLES=on brings it all back (the test suite uses this, since many
// tests are written against the sample people and communities). Read on
// every call, so a test can switch it.
//
// Sample accounts are users with is_seed = 1. Built-in communities are the
// ones nobody created (created_by IS NULL).
// Only for tests: never on the hosted site, even if the setting is turned on
// there (David, Jan 2).
export const samplesShown = () => process.env.SHOW_SAMPLES === 'on' && !process.env.VERCEL

// A SQL condition: "this user is not a sample account". `alias` is the users
// table's alias in the query. Used for lists and counts of people, so anyone
// suspended or away (server/account-care.js) is left out of those too.
export const realUser = (alias = 'u') => `(${alias}.suspended_at IS NULL${samplesShown() ? '' : ` AND COALESCE(${alias}.is_seed, 0) = 0`})`

// The same for a row whose author/owner column points at users: "not made by
// a sample account".
export const notBySample = (col) => (samplesShown() ? 'TRUE' : `${col} NOT IN (SELECT id FROM users WHERE COALESCE(is_seed, 0) = 1)`)

// Built-in communities are sample content too.
export const realCommunity = (alias = 'c') => (samplesShown() ? 'TRUE' : `${alias}.created_by IS NOT NULL`)
