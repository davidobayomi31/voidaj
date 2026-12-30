// Camera Studio, first version (Dec 23, Nuel: "whatever is easy that we can
// start with"). Small helpers shared by the video editor, the feed player
// and the photo editor's text tool. No new service and no re-encoding:
//   - Trim: the video keeps its file, and a start and end (seconds) say
//     which part plays. The player starts at `start` and stops at `end`.
//   - Cover: a frame picked from the video, saved as the poster picture.
//   - Text: one short line shown over a video, or drawn into a photo.

export const TRIM_MIN_S = 1 // the shortest clip a trim can leave
export const TEXT_MAX = 80
export const TEXT_POSITIONS = ['top', 'middle', 'bottom']

const round1 = (n) => Math.round(n * 10) / 10

// Keeps a trim inside the video and at least TRIM_MIN_S long. Returns
// { start, end } in seconds, rounded to tenths.
export function clampTrim(start, end, duration, maxLength = Infinity) {
  const d = Number(duration) > 0 ? Number(duration) : 0
  if (!d) return { start: 0, end: 0 }
  let s = Math.max(0, Math.min(Number(start) || 0, d))
  let e = Number.isFinite(Number(end)) && Number(end) > 0 ? Math.min(Number(end), d) : d
  if (e - s > maxLength) e = s + maxLength
  const min = Math.min(TRIM_MIN_S, d)
  if (e - s < min) {
    if (s + min <= d) e = s + min
    else { e = d; s = d - min }
  }
  return { start: round1(s), end: round1(e) }
}

// True when a trim actually cuts something off.
export const isTrimmed = (m) => !!m && ((Number(m.start) || 0) > 0.05 || (Number(m.end) > 0 && Number(m.duration) > 0 && Number(m.end) < Number(m.duration) - 0.05))

// How long the clip plays for once trimmed.
export function clipLength(m) {
  if (!m) return 0
  const s = Number(m.start) || 0
  const e = Number(m.end) > s ? Number(m.end) : Number(m.duration) || 0
  return Math.max(0, e - s)
}

// The address the player loads: a media fragment, so the browser starts at
// the trim (and older posts keep showing their first frame, #t=0.1).
export function clipSrc(m) {
  const s = Number(m?.start) || 0
  const e = Number(m?.end) || 0
  if (s > 0 || e > 0) return `${m.src}#t=${round1(s)}${e > s ? `,${round1(e)}` : ''}`
  return m?.poster ? m.src : `${m?.src}#t=0.1`
}

// One line, no extra spaces, at most TEXT_MAX characters.
export function cleanText(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX)
}

export const cleanPosition = (p) => (TEXT_POSITIONS.includes(p) ? p : 'bottom')

// Where a line of text sits on a picture of height h (its middle, in px).
export function textY(position, h, fontSize) {
  const pad = fontSize * 1.1
  if (position === 'top') return pad
  if (position === 'middle') return h / 2
  return h - pad
}

// Splits text into lines that fit `maxWidth`, using `measure(text) -> px`.
export function wrapText(text, maxWidth, measure) {
  const words = cleanText(text).split(' ').filter(Boolean)
  const lines = []
  let line = ''
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (line && measure(next) > maxWidth) { lines.push(line); line = w } else line = next
  }
  if (line) lines.push(line)
  return lines
}

// Draws text onto a canvas: white letters with a dark outline, so it reads
// on light and dark photos alike.
export function drawText(ctx, text, position, w, h) {
  const t = cleanText(text)
  if (!t) return
  const size = Math.max(16, Math.round(Math.min(w, h) * 0.065))
  ctx.save()
  ctx.font = `700 ${size}px system-ui, -apple-system, 'Segoe UI', sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.lineWidth = Math.max(3, size / 6)
  ctx.strokeStyle = 'rgba(0,0,0,0.75)'
  ctx.fillStyle = '#fff'
  const lines = wrapText(t, w * 0.88, (s) => ctx.measureText(s).width)
  const lh = size * 1.2
  const mid = textY(position, h, size)
  const first = position === 'top' ? mid : position === 'bottom' ? mid - (lines.length - 1) * lh : mid - ((lines.length - 1) * lh) / 2
  lines.forEach((line, i) => {
    ctx.strokeText(line, w / 2, first + i * lh)
    ctx.fillText(line, w / 2, first + i * lh)
  })
  ctx.restore()
}

// A still from a video at `time` seconds, as a JPEG Blob (or null if the
// browser can't). Used for the cover picture.
export function frameAt(src, time) {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = src
    let done = false
    const finish = (out) => { if (done) return; done = true; v.removeAttribute('src'); resolve(out) }
    setTimeout(() => finish(null), 8000)
    v.onloadeddata = () => { try { v.currentTime = Math.max(0.05, Math.min(Number(time) || 0, (v.duration || 1) - 0.05)) } catch { finish(null) } }
    v.onseeked = () => {
      try {
        const k = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight))
        const c = document.createElement('canvas')
        c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k)
        if (!c.width) return finish(null)
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
        c.toBlob((b) => finish(b), 'image/jpeg', 0.75)
      } catch { finish(null) }
    }
    v.onerror = () => finish(null)
  })
}
