// Finds things drawn on top of each other. Runs inside the page, so it is
// one self-contained function: page.evaluate(overlapProblems, options).
// Used by e2e/layout.spec.js (every pull request) and scripts/smoke-pages.mjs
// (every deploy, and every 6 hours on voidaj.com).
//
// Until Dec 24 the checks only looked for things running past the screen's
// edge, so the feed's tabs drawn over "Edit post" and "See map" sitting on
// the greeting passed every release (Nuel sent both).
//
//   1. Pop-ups: with a pop-up open, nothing from the page behind may show
//      above it. Asked of the browser itself, point by point.
//   2. Buttons, links, boxes and words may not sit on top of other words.
//
// `words: false` leaves page text out of the report (public logs).
export function overlapProblems({ words = true } = {}) {
  const out = new Set()
  const W = document.documentElement.clientWidth
  const H = window.innerHeight
  const name = (el) => {
    const cls = [...(el.classList || [])].slice(0, 3).join('.')
    const label = words ? (el.getAttribute?.('aria-label') || (el.innerText || el.textContent || '').trim()).slice(0, 30).replace(/\s+/g, ' ') : ''
    return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${label ? ` "${label}"` : ''}`
  }
  const POPUP = '.modal-backdrop, .me-sheet-backdrop'
  const popups = [...document.querySelectorAll(POPUP)].filter((el) => el.getBoundingClientRect().width > 0)
  // The one in front: whichever the browser draws in the middle of the screen.
  const centre = document.elementFromPoint(W / 2, H / 2)?.closest(POPUP)
  const top = centre || popups[popups.length - 1]
  if (top) {
    const r = top.getBoundingClientRect()
    for (let i = 0; i <= 8; i++) {
      for (let j = 0; j <= 16; j++) {
        const x = Math.min(W - 2, Math.max(1, r.left + (r.width * i) / 8))
        const y = Math.min(H - 2, Math.max(1, r.top + (r.height * j) / 16))
        const hit = document.elementFromPoint(x, y)
        // Short messages ("Saved") are meant to be above everything.
        if (!hit || top.contains(hit) || hit.closest('[role="status"], [role="alert"], .toast, .toast-host')) continue
        let el = hit
        while (el.parentElement && !el.parentElement.contains(top) && el.parentElement !== document.body) el = el.parentElement
        out.add(`${name(el)} is drawn over the open pop-up`)
      }
    }
  }

  const root = top || document.body
  // Faded out, hidden, or for screen readers only. Place names on the map and
  // the turning globe (.yr-pins) cross each other as they move.
  const visible = (el) => {
    // Inside a closed <details>: it has a place on the page but isn't drawn.
    if (el.closest?.('details:not([open])') && !el.closest('summary')) return false
    for (let p = el; p && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p)
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.1) return false
    }
    return !el.closest('[aria-hidden="true"], .sr-only, .visually-hidden, .auth-trap, svg, canvas, .maplibregl-map, .yr-pins, option, select')
  }
  // Bars that float over the page as it scrolls are meant to cover it.
  const floats = (el) => {
    for (let p = el; p && p !== root; p = p.parentElement) {
      const cs = getComputedStyle(p)
      if (cs.position === 'fixed' || (cs.position === 'sticky' && window.scrollY > 0)) return true
      // A bar held at the bottom floats before any scrolling too, for as long
      // as its own place in the page is further down ("Create Business").
      if (cs.position === 'sticky' && cs.bottom !== 'auto' && p.parentElement
        && p.parentElement.getBoundingClientRect().bottom - p.getBoundingClientRect().bottom > 4) return true
    }
    return false
  }
  // The part of a box left after everything that clips it.
  const clipped = (el, r) => {
    let b = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p)
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
      const c = p.getBoundingClientRect()
      b = { left: Math.max(b.left, c.left), top: Math.max(b.top, c.top), right: Math.min(b.right, c.right), bottom: Math.min(b.bottom, c.bottom) }
    }
    return b.right - b.left > 3 && b.bottom - b.top > 3 ? b : null
  }
  const lines = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode() && lines.length < 1500) {
    const node = walker.currentNode
    if (!node.nodeValue.trim()) continue
    const el = node.parentElement
    if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA'].includes(el.tagName) || !visible(el) || floats(el)) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const r of range.getClientRects()) {
      const box = clipped(el, r)
      if (box) lines.push({ el, box, text: true })
    }
  }
  const controls = []
  for (const el of root.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea')) {
    if (!visible(el) || floats(el)) continue
    // A clear link stretched over a whole card is there on purpose.
    if (!(el.innerText || '').trim() && !el.querySelector('svg, img') && ['A', 'BUTTON'].includes(el.tagName)) continue
    if (getComputedStyle(el).display === 'inline') continue // its words are compared instead
    const box = clipped(el, el.getBoundingClientRect())
    if (box) controls.push({ el, box })
  }
  const clash = (a, b) => {
    if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) return
    const w = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left)
    const h = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top)
    if (w < 4 || h < 4) return
    // Lines of text have empty space above and below the letters.
    const shorter = Math.min(a.box.bottom - a.box.top, b.box.bottom - b.box.top)
    if (h < shorter * 0.4) return
    out.add(`${name(a.el)} sits on top of ${name(b.el)}`)
  }
  for (const c of controls) for (const l of lines) clash(c, l)
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) clash(lines[i], lines[j])
  return [...out].slice(0, 15)
}
