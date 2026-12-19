// Which feed posts you've already seen (David, Dec 3: "in feed differentiate
// from what u viewed and what's new, kinda like Instagram"). A post counts as
// seen once most of it has been on screen for a second. Kept on this device,
// newest 3000, for 30 days.
const KEY = 'voidaj_seen_posts'
const KEEP_MS = 30 * 24 * 3600 * 1000

function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}')
    return raw && typeof raw === 'object' ? raw : {}
  } catch { return {} }
}

// The seen list as it was when the page opened, so posts don't jump between
// "new" and "seen" while you scroll.
export function seenSnapshot() {
  const now = Date.now()
  return new Set(Object.entries(read()).filter(([, t]) => now - t < KEEP_MS).map(([id]) => id))
}

let pending = {}
let timer = null
export function markSeen(id) {
  pending[id] = Date.now()
  clearTimeout(timer)
  timer = setTimeout(() => {
    try {
      const all = { ...read(), ...pending }
      pending = {}
      const kept = Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, 3000)
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)))
    } catch { /* private mode: nothing is remembered */ }
  }, 500)
}

// Watches feed posts and marks each one seen after a second mostly on screen.
export function watchSeen(root) {
  if (!root || typeof IntersectionObserver === 'undefined') return () => {}
  const timers = new Map()
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const id = e.target.getAttribute('data-post-id')
      if (!id) continue
      if (e.isIntersecting && e.intersectionRatio >= 0.6) {
        if (!timers.has(id)) timers.set(id, setTimeout(() => { markSeen(id); io.unobserve(e.target) }, 1000))
      } else if (timers.has(id)) { clearTimeout(timers.get(id)); timers.delete(id) }
    }
  }, { threshold: [0, 0.6, 1] })
  const scan = () => root.querySelectorAll('[data-post-id]').forEach((el) => io.observe(el))
  scan()
  const mo = new MutationObserver(scan)
  mo.observe(root, { childList: true, subtree: true })
  return () => { io.disconnect(); mo.disconnect(); timers.forEach(clearTimeout) }
}
