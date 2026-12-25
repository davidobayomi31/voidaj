// Falling snow behind every page, in season (src/snow.js). One canvas under
// the page that can't be tapped. It draws about 30 times a second, rests
// while the tab is hidden, and stands still for people who turned motion off.
import { useEffect, useRef, useState } from 'react'
import { isSnowSeason } from '../snow.js'

const stillPlease = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('pref-reduce-motion')

// Set before the first paint, so the shapes don't flash up first.
if (typeof document !== 'undefined') document.documentElement.classList.toggle('snow-season', isSnowSeason())

export function Snow() {
  const [on, setOn] = useState(isSnowSeason)
  // A tab left open past 21 January changes back too.
  useEffect(() => { const t = setInterval(() => setOn(isSnowSeason()), 10 * 60 * 1000); return () => clearInterval(t) }, [])
  useEffect(() => { document.documentElement.classList.toggle('snow-season', on) }, [on])
  return on ? <SnowCanvas /> : null
}

function SnowCanvas() {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas.getContext?.('2d')
    if (!ctx) return
    let flakes = [], w = 0, h = 0, frame = 0, last = 0, stopped = false
    const flake = (y) => {
      const near = Math.random() // far ones are small, slow and faint
      return { x: Math.random() * w, y, r: 0.9 + near * 2.3, v: 14 + near * 30, a: 0.35 + near * 0.55, sway: Math.random() * 6.3, swing: 6 + near * 12 }
    }
    const draw = () => {
      ctx.clearRect(0, 0, w, h)
      // White on dark; on the light page a cool blue, or it couldn't be seen.
      ctx.fillStyle = document.documentElement.dataset.mode === 'dark' ? '#FFFFFF' : '#9DB2D6'
      for (const f of flakes) {
        ctx.globalAlpha = f.a
        ctx.beginPath()
        ctx.arc(f.x + Math.sin(f.sway) * f.swing, f.y, f.r, 0, 6.3)
        ctx.fill()
      }
    }
    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const nw = window.innerWidth, nh = window.innerHeight
      // Phones resize a little each time the address bar hides: keep the snow.
      const keep = nw === w && Math.abs(nh - h) < 160
      w = nw; h = nh
      canvas.width = w * dpr; canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (!keep) flakes = Array.from({ length: Math.min(130, Math.round((w * h) / 9000)) }, () => flake(Math.random() * h))
      draw()
    }
    const tick = (t) => {
      if (stopped) return
      frame = requestAnimationFrame(tick)
      if (t - last < 32) return
      const s = Math.min(0.1, (t - last) / 1000)
      last = t
      if (stillPlease()) return
      flakes = flakes.map((f) => { f.y += f.v * s; f.sway += s * 0.7; return f.y > h + 6 ? flake(-6) : f })
      draw()
    }
    const wake = () => { cancelAnimationFrame(frame); if (!document.hidden) frame = requestAnimationFrame(tick) }
    size(); wake()
    window.addEventListener('resize', size)
    document.addEventListener('visibilitychange', wake)
    const mode = new MutationObserver(draw)
    mode.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] })
    return () => { stopped = true; cancelAnimationFrame(frame); window.removeEventListener('resize', size); document.removeEventListener('visibilitychange', wake); mode.disconnect() }
  }, [])
  return <canvas ref={ref} className="snow" aria-hidden="true" />
}
