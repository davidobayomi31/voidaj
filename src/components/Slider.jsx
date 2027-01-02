// A row of cards you swipe sideways, with dots underneath showing where you
// are (Nuel, Dec 23, on Explore's people groups: "Let this be a slide
// instead"). The dots are buttons, so it works with a mouse and a keyboard.
import { useEffect, useRef, useState } from 'react'

const MOST_DOTS = 8

export function Slider({ label, children, className = '' }) {
  const ref = useRef(null)
  const [pages, setPages] = useState(1)
  const [at, setAt] = useState(0)
  const count = Array.isArray(children) ? children.length : 1
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const n = el.scrollWidth - el.clientWidth < 8 ? 1 : Math.ceil((el.scrollWidth - 8) / el.clientWidth)
      setPages(n)
      const far = el.scrollWidth - el.clientWidth
      setAt(far > 0 ? Math.round((el.scrollLeft / far) * (n - 1)) : 0)
    }
    measure()
    const sized = new ResizeObserver(measure)
    sized.observe(el)
    el.addEventListener('scroll', measure, { passive: true })
    return () => { sized.disconnect(); el.removeEventListener('scroll', measure) }
  }, [count])
  const go = (i) => {
    const el = ref.current
    el.scrollTo({ left: ((el.scrollWidth - el.clientWidth) * i) / (pages - 1), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  return (
    <div className="slider">
      <div className={`slider-row ${className}`} ref={ref} role="group" aria-label={label} tabIndex={pages > 1 ? 0 : undefined}>{children}</div>
      {pages > 1 && (pages <= MOST_DOTS
        ? <div className="slider-dots">{Array.from({ length: pages }, (_, i) => <button key={i} type="button" className={i === at ? 'on' : ''} aria-label={`${label}, part ${i + 1} of ${pages}`} aria-current={i === at || undefined} onClick={() => go(i)} />)}</div>
        : <p className="slider-count">{at + 1} of {pages}</p>)}
    </div>
  )
}
