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
  const POPUP = '.modal-backdrop, .me-sheet-backdrop, .vcam'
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
  // An open menu is a solid panel laid over the page, so it covers what's
  // under it on purpose. Things inside the same menu are still compared.
  const panel = (el) => {
    for (let p = el; p && p !== root; p = p.parentElement) {
      const cs = getComputedStyle(p)
      if (cs.position === 'absolute' && !/^(rgba\(.*, 0(\.\d+)?\)|transparent)$/.test(cs.backgroundColor) && p.querySelectorAll('button, a[href], input').length > 1) return p
    }
    return null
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
      if (box) lines.push({ el, box, text: true, panel: panel(el) })
    }
  }
  const controls = []
  for (const el of root.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea')) {
    if (!visible(el) || floats(el)) continue
    // A clear link stretched over a whole card is there on purpose.
    if (!(el.innerText || '').trim() && !el.querySelector('svg, img') && ['A', 'BUTTON'].includes(el.tagName)) continue
    if (getComputedStyle(el).display === 'inline') continue // its words are compared instead
    const box = clipped(el, el.getBoundingClientRect())
    if (box) controls.push({ el, box, panel: panel(el) })
  }
  const clash = (a, b) => {
    if (a.panel !== b.panel || a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) return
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

// Runs in the page. Anything past the screen's edges, or sticking out of the
// form, sheet or card around it.
export function overflowProblems({ words = true } = {}) {
  const vw = document.documentElement.clientWidth
  const out = []
  const name = (el) => {
    let s = el.tagName.toLowerCase()
    if (el.id) s += `#${el.id}`
    const cls = [...el.classList].slice(0, 3).join('.')
    if (cls) s += `.${cls}`
    const label = words && (el.getAttribute('aria-label') || el.getAttribute('placeholder') || (el.innerText || '').trim().slice(0, 30))
    return label ? `${s} "${label.replace(/\s+/g, ' ')}"` : s
  }
  const shown = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return false
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false
    if (el.closest('[aria-hidden="true"], .auth-trap, .sr-only, .visually-hidden')) return false
    return true
  }
  // Something between the element and the page scrolls or clips sideways.
  const clippedSideways = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ox = getComputedStyle(p).overflowX
      if (ox !== 'visible') return p
    }
    return null
  }
  const inSwipeRow = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (['auto', 'scroll'].includes(getComputedStyle(p).overflowX)) return true
    }
    return false
  }
  const all = [...document.body.querySelectorAll('*')]
  // 1. Past the screen's edges.
  if (document.documentElement.scrollWidth > vw + 1) out.push(`the page scrolls sideways (${document.documentElement.scrollWidth}px wide on a ${vw}px screen)`)
  for (const el of all) {
    if (!shown(el)) continue
    const cs = getComputedStyle(el)
    if (cs.position === 'fixed' && el.getBoundingClientRect().right > vw + 1 && cs.transform !== 'none') continue // a sheet sliding in or out
    const r = el.getBoundingClientRect()
    if (r.right <= vw + 1 && r.left >= -1) continue
    // Inside a row that swipes sideways (cards, chips, photos): fine, as
    // long as the row itself stays on the screen (it's checked on its own).
    if (inSwipeRow(el)) continue
    const clip = clippedSideways(el)
    if (clip) {
      const c = clip.getBoundingClientRect()
      // Clipped by something smaller than the screen: on purpose. A button
      // cut off by the page itself is one nobody can reach.
      const cut = c.width >= vw - 2 && el.matches('button, a[href], input, select, textarea') && !['fixed', 'absolute'].includes(cs.position)
      if (!cut && c.right <= vw + 1 && c.left >= -1) continue
    }
    out.push(`${name(el)} runs past the screen edge (${Math.round(r.left)} to ${Math.round(r.right)} on a ${vw}px screen)`)
  }
  // 2. Out of its form, sheet, dialog or card.
  const holders = 'form, [role="dialog"], [role="alertdialog"], .modal-card, .sheet, .card, .feed-composer, .event-form'
  for (const el of document.body.querySelectorAll('input, select, textarea, button, a[href], .job-form-row, .ef-field')) {
    if (!shown(el)) continue
    const holder = el.parentElement?.closest(holders)
    if (!holder || !shown(holder)) continue
    // A menu that drops out of its card is meant to; the screen's edges
    // (above) are what it has to stay inside.
    let menu = null
    for (let p = el.parentElement; p && p !== holder; p = p.parentElement) if (getComputedStyle(p).position === 'absolute') menu = p
    if (menu) continue
    // Tabs and chips that swipe sideways: the row has to fit, not each tab.
    let row = null
    for (let p = el.parentElement; p && p !== holder; p = p.parentElement) if (['auto', 'scroll'].includes(getComputedStyle(p).overflowX)) row = p
    if (row && row.getBoundingClientRect().right <= holder.getBoundingClientRect().right + 1) continue
    if (['auto', 'scroll'].includes(getComputedStyle(holder).overflowX) && holder.scrollWidth > holder.clientWidth + 1) {
      out.push(`${name(holder)} scrolls sideways because of ${name(el)}`)
      continue
    }
    const r = el.getBoundingClientRect()
    const h = holder.getBoundingClientRect()
    if (r.right > h.right + 1 || r.left < h.left - 1) {
      out.push(`${name(el)} sticks out of ${name(holder)} by ${Math.round(Math.max(r.right - h.right, h.left - r.left))}px`)
    }
  }
  return [...new Set(out)].slice(0, 15)
}

// Runs in the page. Words squeezed into a column a letter or two wide, one
// under the other (Nuel, Dec 28: a long price did it to a job's title), or
// into no width at all.
export function squeezedProblems({ words = true } = {}) {
  const out = new Set()
  const seen = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let t = seen.nextNode(); t; t = seen.nextNode()) {
    const text = t.data.trim()
    const el = t.parentElement
    if (text.length < 8 || !el || el.closest('[aria-hidden="true"], .sr-only, .visually-hidden, .auth-trap, svg, canvas, .maplibregl-map, option, select, script, style, noscript')) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.1 || cs.writingMode !== 'horizontal-tb') continue
    const range = document.createRange()
    range.selectNodeContents(t)
    const r = range.getBoundingClientRect()
    if (!r.height) continue
    const size = parseFloat(cs.fontSize) || 14
    if (r.width < size * 2.5 && r.height > size * 4) out.add(`${words ? `"${text.slice(0, 40)}"` : `text in ${el.tagName.toLowerCase()}${[...el.classList].slice(0, 3).map((c) => `.${c}`).join('')}`} is squeezed ${Math.round(r.width)}px wide and ${Math.round(r.height)}px tall`)
  }
  return [...out]
}
