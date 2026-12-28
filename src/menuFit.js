// Keeps a small menu on the screen (David, Dec 28: the QA robot found
// "Report" on a post opening half off the left side of a phone). Put the ref
// on the open menu: it slides sideways to fit, and opens the other way when
// there's no room above or below.

export function fitMenu(el) {
  if (!el || getComputedStyle(el).position !== 'absolute') return
  const W = document.documentElement.clientWidth
  const under = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0
  const r = el.getBoundingClientRect()
  if (r.top < under + 4) { el.style.bottom = 'auto'; el.style.top = 'calc(100% + 8px)' }
  const shift = r.left < 8 ? 8 - r.left : r.right > W - 8 ? W - 8 - r.right : 0
  if (shift) el.style.right = `${(parseFloat(getComputedStyle(el).right) || 0) - shift}px`
}
