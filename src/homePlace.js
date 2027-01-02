// Where you were on Home, so Back from a post puts you there again. The
// browser can't do it alone: Home starts out empty, so there is nothing to
// scroll to until the posts have loaded. Kept in memory for this tab only,
// and only for going back to the same visit to Home.
const KEEP_MS = 30 * 60 * 1000
let kept = null

export const keepHome = (k) => { kept = { ...k, at: Date.now() } }
export const keptHome = (key, userId) =>
  (kept && kept.key === key && kept.userId === userId && Date.now() - kept.at < KEEP_MS ? kept : null)

// The post nearest the middle of the screen and how far down the screen it
// is. Photos and rows above can change height, so a distance from the top of
// the page would land somewhere else.
export function placeNow(list) {
  const middle = window.innerHeight / 2
  let best = null
  for (const el of list?.querySelectorAll('[data-post-id]') || []) {
    const r = el.getBoundingClientRect()
    if (r.bottom < 0 || r.top > window.innerHeight) continue
    const away = r.top <= middle && r.bottom >= middle ? 0 : Math.min(Math.abs(r.top - middle), Math.abs(r.bottom - middle))
    if (!best || away < best.away) best = { id: el.getAttribute('data-post-id'), top: r.top, away }
  }
  return { id: best?.id || null, top: best?.top || 0, y: window.scrollY }
}

// Goes back to that place, and stays on it while the page above fills in.
// Any touch, wheel, click or key hands scrolling straight back to you.
export function returnTo(list, place, ms = 2500) {
  const until = Date.now() + ms
  let frame = 0
  const go = () => {
    const el = place.id && list?.querySelector(`[data-post-id="${CSS.escape(place.id)}"]`)
    const off = el ? el.getBoundingClientRect().top - place.top : place.id ? 0 : place.y - window.scrollY
    if (Math.abs(off) > 1) window.scrollBy({ top: off, behavior: 'instant' })
  }
  const step = () => { go(); if (Date.now() < until) frame = requestAnimationFrame(step) }
  const acts = ['wheel', 'touchstart', 'pointerdown', 'keydown']
  const stop = () => { cancelAnimationFrame(frame); acts.forEach((a) => window.removeEventListener(a, stop)) }
  acts.forEach((a) => window.addEventListener(a, stop, { passive: true }))
  step()
  return stop
}

// Fresh copies of the posts already on screen, in the same order. One that's
// no longer there (deleted, or someone you've since blocked or muted) goes.
// `edge` is how far back the fresh posts reach; older ones are left alone.
export function freshen(old, fresh, edge) {
  const now = new Map(fresh.map((p) => [p.id, p]))
  const same = (a, b) => { const bare = ({ ago, views, rev, ...rest }) => JSON.stringify(rest); return bare(a) === bare(b) } // eslint-disable-line no-unused-vars
  return old.filter((p) => now.has(p.id) || Number(p.createdAt) < edge).map((p) => {
    const n = now.get(p.id)
    if (!n) return p
    // A new `rev` redraws the card, so its counts and buttons start from the
    // new numbers.
    return { ...n, rev: (p.rev || 0) + (same(p, n) ? 0 : 1) }
  })
}
