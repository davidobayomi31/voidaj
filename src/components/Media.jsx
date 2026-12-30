// Photos, GIFs, videos, the camera and voice messages: for posts, DMs and
// group chats. Rules (Nuel, Dec 7, "initial upload functionality"):
//   - up to 5 photos per post (JPG, PNG, WebP, HEIC), shrunk in the browser;
//     previewed, reordered, cropped or removed before posting;
//   - one video per post, up to 60 seconds (camera or gallery);
//   - GIFs in posts and messages (not profile or cover pictures);
//   - voice notes up to 3 minutes.
// Files are uploaded when the post is sent (src/upload.js); the post keeps
// only links, never the files (the Dec 18 egress fix).
//
// The camera (David, Dec 18): full screen like the phone's own camera, a big
// shutter, Photo / Video switch, flip, flash where the phone allows, pinch to
// zoom, and tap to focus: tapping a spot focuses and sets the brightness for
// that spot. Phones whose browser exposes focus and exposure controls
// (Chrome on Android) do it in the camera itself; elsewhere (iPhone Safari
// keeps those to itself) the photo's brightness is set from the tapped spot.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icons.jsx'
import '../camera.css'
import { PHOTO_FILTERS, filterById, cssFilter, applyFilter } from '../photoFilters.js'
import { useUnlocks, LockedNoteFor } from '../unlocks.jsx'
import { clampTrim, clipLength, clipSrc, cleanText, cleanPosition, drawText, frameAt, TEXT_MAX, TEXT_POSITIONS } from '../videoStudio.js'
import { Overlay } from './Overlay.jsx'
import { videoPoster } from '../upload.js'

export const MEDIA_MAX = 5
const PHOTO_MAX_MB = 10
const GIF_MAX_MB = 8
const VIDEO_MAX_MB = 50
const PHOTO_EDGE = 1600 // longest side after compression, in px
export const VIDEO_MAX_S = 60
const VOICE_MAX_S = 180
const PHOTO_TYPES = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif'
const PHOTO_OK = /^image\/(jpeg|png|webp|heic|heif)$/
const VIDEO_OK = /^video\/(mp4|quicktime|webm)$/
// Some phones and Windows leave a video's type empty, or call an MP4 by
// another name, and it was turned away as "not a photo" (Nuel, Dec 25).
const VIDEO_BY_NAME = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', qt: 'video/quicktime', webm: 'video/webm' }
export function videoTypeOf(f) {
  const t = String(f.type || '').split(';')[0].toLowerCase()
  if (VIDEO_OK.test(t)) return t
  if (t === 'video/x-m4v') return 'video/mp4'
  if (!t || t === 'application/octet-stream') return VIDEO_BY_NAME[/\.([a-z0-9]+)$/i.exec(f.name || '')?.[1]?.toLowerCase()] || ''
  return ''
}
const isHeic = (f) => /heic|heif/i.test(f.type) || /\.hei[cf]$/i.test(f.name)

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
// The first recording format this browser can produce.
const pickType = (list) => list.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || ''
const blobItem = (kind, blob, extra = {}) => ({ kind, type: blob.type.split(';')[0], blob, src: URL.createObjectURL(blob), ...extra })

async function decode(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { /* fall through */ }
  }
  const url = URL.createObjectURL(file)
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = reject
      img.src = url
    })
  } finally { setTimeout(() => URL.revokeObjectURL(url), 0) }
}

// Draw onto a canvas no larger than PHOTO_EDGE and save as JPEG, the way
// Instagram re-encodes uploads, so a 10MB phone photo lands at a few
// hundred KB. `opts.brightness` applies the tap-to-expose setting and
// `opts.mirror` keeps a selfie the way it looked on screen.
function toJpeg(source, w, h, opts = {}) {
  const k = Math.min(1, PHOTO_EDGE / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff' // transparent PNGs get a white background, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  if (opts.brightness && Math.abs(opts.brightness - 1) > 0.02) ctx.filter = `brightness(${opts.brightness.toFixed(2)})`
  if (opts.mirror) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1) }
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  for (const quality of [0.82, 0.68, 0.55]) {
    const src = canvas.toDataURL('image/jpeg', quality)
    if (src.length * 0.75 < 2.5 * 1024 * 1024 || quality === 0.55) {
      return { kind: 'image', type: 'image/jpeg', src, width: canvas.width, height: canvas.height }
    }
  }
}

export async function compressPhoto(file) {
  if (!PHOTO_OK.test(file.type) && !isHeic(file)) throw new Error('Photos must be JPG, PNG, WebP or HEIC.')
  if (file.size > PHOTO_MAX_MB * 1024 * 1024) throw new Error(`“${file.name}” is over ${PHOTO_MAX_MB}MB.`)
  let img
  try { img = await decode(file) } catch {
    throw new Error(isHeic(file)
      ? 'This browser can’t open HEIC photos. Try Safari, or save the photo as JPG first.'
      : `Couldn’t open “${file.name}”.`)
  }
  return toJpeg(img, img.width || img.naturalWidth, img.height || img.naturalHeight)
}

// A GIF keeps its animation: it isn't re-encoded, only size-checked.
async function prepareGif(file) {
  if (file.size > GIF_MAX_MB * 1024 * 1024) throw new Error(`GIFs can be up to ${GIF_MAX_MB}MB.`)
  const img = await decode(file).catch(() => null)
  return blobItem('image', file, { width: img?.width || undefined, height: img?.height || undefined })
}

// What the server takes: 50MB with cloud storage, 25MB without. The picker
// used to allow 50MB everywhere, so a 30MB video failed only at Post.
let serverVideoMax = null
const videoMaxBytes = () => serverVideoMax || (serverVideoMax = fetch('/api/media/limits', { credentials: 'same-origin' })
  .then((r) => (r.ok ? r.json() : {})).then((d) => d.videoMaxBytes || VIDEO_MAX_MB * 1024 * 1024)
  .catch(() => { serverVideoMax = null; return VIDEO_MAX_MB * 1024 * 1024 }))

// A video from the gallery: up to 60 seconds and 50MB (25MB without cloud storage).
async function prepareVideo(file, type = file.type) {
  const max = await videoMaxBytes()
  if (file.size > max) throw new Error(`Videos can be up to ${Math.round(max / 1024 / 1024)}MB. Trim it or pick a shorter one.`)
  const item = { ...blobItem('video', file), type }
  const meta = await new Promise((resolve) => {
    const v = document.createElement('video')
    v.preload = 'metadata'; v.muted = true; v.src = item.src
    v.onloadedmetadata = () => resolve({ duration: v.duration, width: v.videoWidth, height: v.videoHeight })
    v.onerror = () => resolve({})
    setTimeout(() => resolve({}), 6000)
  })
  if (meta.duration && meta.duration > VIDEO_MAX_S + 0.5) {
    URL.revokeObjectURL(item.src)
    throw new Error(`Videos can be up to ${VIDEO_MAX_S} seconds. Trim it first, or record one here.`)
  }
  // Its first frame, so the preview is a picture, not a black box, on phones.
  const poster = await videoPoster(file).catch(() => null)
  return { ...item, ...(poster && { preview: URL.createObjectURL(poster) }), width: meta.width || undefined, height: meta.height || undefined, duration: meta.duration ? Math.round(meta.duration) : undefined }
}

// Average brightness (0–255) of a small square of the camera picture.
function spotBrightness(video, nx, ny) {
  try {
    const size = 48
    const c = document.createElement('canvas')
    c.width = size; c.height = size
    const sx = Math.max(0, nx * video.videoWidth - size * 2)
    const sy = Math.max(0, ny * video.videoHeight - size * 2)
    c.getContext('2d').drawImage(video, sx, sy, size * 4, size * 4, 0, 0, size, size)
    const d = c.getContext('2d').getImageData(0, 0, size, size).data
    let sum = 0
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
    return sum / (d.length / 4)
  } catch { return null }
}

// ── Camera ─────────────────────────────────────────────────────────────
function CameraCapture({ onAdd, onClose, onPick, allowVideo = true }) {
  const videoRef = useRef(null)
  const stageRef = useRef(null)
  const streamRef = useRef(null)
  const recRef = useRef(null)
  const pinchRef = useRef(null)
  const [facing, setFacing] = useState('environment')
  const [mode, setMode] = useState('photo')
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [shot, setShot] = useState(null)
  const [error, setError] = useState('')
  const [caps, setCaps] = useState({})
  const [focus, setFocus] = useState(null) // { x, y, key } in stage px, for the ring
  const [exposure, setExposure] = useState(1) // software brightness, photos only
  const [torch, setTorch] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [flash, setFlash] = useState(false)
  const track = () => streamRef.current?.getVideoTracks?.()[0]

  // Start (or restart) the camera.
  useEffect(() => {
    if (shot) return undefined
    if (!navigator.mediaDevices?.getUserMedia) { setError('This browser can’t use the camera. Use the gallery button instead.'); return undefined }
    let cancelled = false
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: mode === 'video',
    }).then((stream) => {
      if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
      streamRef.current = stream
      if (videoRef.current) videoRef.current.srcObject = stream
      const c = stream.getVideoTracks()[0]?.getCapabilities?.() || {}
      setCaps(c)
      setTorch(false); setExposure(1)
      setZoom(c.zoom ? Math.max(c.zoom.min || 1, 1) : 1)
      // Keep focusing on its own until someone taps.
      if (c.focusMode?.includes('continuous')) stream.getVideoTracks()[0].applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {})
    }).catch(() => setError('Camera access was blocked. Allow it in your browser settings, or use the gallery button.'))
    return () => { cancelled = true; streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null }
  }, [facing, mode, shot])

  useEffect(() => {
    if (!recording) return undefined
    const started = Date.now()
    const t = setInterval(() => {
      const s = (Date.now() - started) / 1000
      setSeconds(s)
      if (s >= VIDEO_MAX_S) recRef.current?.stop()
    }, 200)
    return () => clearInterval(t)
  }, [recording])

  // Escape closes (on computers).
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !recording) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [recording, onClose])

  // Tap to focus: where the picture is shown with object-fit: cover, work
  // out which point of the camera frame was tapped.
  const tapToFocus = (e) => {
    const v = videoRef.current
    const stage = stageRef.current
    if (!v?.videoWidth || !stage || pinchRef.current?.moved) return
    const r = stage.getBoundingClientRect()
    const px = e.clientX - r.left
    const py = e.clientY - r.top
    const k = Math.max(r.width / v.videoWidth, r.height / v.videoHeight)
    const dw = v.videoWidth * k
    const dh = v.videoHeight * k
    let nx = (px + (dw - r.width) / 2) / dw
    const ny = (py + (dh - r.height) / 2) / dh
    if (facing === 'user') nx = 1 - nx // the preview is mirrored
    setFocus({ x: px, y: py, key: Date.now() })
    const t = track()
    const advanced = {}
    if (caps.focusMode?.includes('single-shot') || caps.focusMode?.includes('manual')) {
      advanced.pointsOfInterest = [{ x: nx, y: ny }]
      advanced.focusMode = caps.focusMode.includes('single-shot') ? 'single-shot' : 'manual'
    } else if (caps.focusMode) advanced.pointsOfInterest = [{ x: nx, y: ny }]
    if (caps.exposureMode?.includes('continuous')) { advanced.pointsOfInterest = [{ x: nx, y: ny }]; advanced.exposureMode = 'continuous' }
    if (t && Object.keys(advanced).length) {
      t.applyConstraints({ advanced: [advanced] }).catch(() => {})
      // Back to following the scene after a few seconds, like the phone camera.
      if (advanced.focusMode && caps.focusMode?.includes('continuous')) {
        setTimeout(() => track()?.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}), 4000)
      }
    }
    // Brightness for the tapped spot. With hardware exposure control the
    // camera does it; otherwise photos get it set in the picture.
    if (!caps.exposureMode && !caps.exposureCompensation && mode === 'photo') {
      const lum = spotBrightness(v, nx, ny)
      if (lum) setExposure(Math.min(1.8, Math.max(0.6, 120 / Math.max(lum, 8))))
    }
  }

  // Slide on the sun next to the focus ring to make it brighter or darker.
  const onExposureSlide = (value) => {
    if (caps.exposureCompensation) {
      track()?.applyConstraints({ advanced: [{ exposureCompensation: Number(value) }] }).catch(() => {})
      setExposure(Number(value))
    } else setExposure(Number(value))
  }

  const setHardwareZoom = (z) => {
    if (!caps.zoom) return
    const v = Math.min(caps.zoom.max, Math.max(caps.zoom.min, z))
    setZoom(v)
    track()?.applyConstraints({ advanced: [{ zoom: v }] }).catch(() => {})
  }
  const onTouchStart = (e) => {
    if (e.touches.length === 2) {
      const [a, b] = e.touches
      pinchRef.current = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: zoom, moved: false }
    }
  }
  const onTouchMove = (e) => {
    if (e.touches.length !== 2 || !pinchRef.current || !caps.zoom) return
    const [a, b] = e.touches
    const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
    pinchRef.current.moved = true
    setHardwareZoom(pinchRef.current.z * (d / pinchRef.current.d))
  }
  const onTouchEnd = () => { setTimeout(() => { pinchRef.current = null }, 50) }

  const toggleTorch = () => {
    const next = !torch
    track()?.applyConstraints({ advanced: [{ torch: next }] }).then(() => setTorch(next)).catch(() => {})
  }

  const takePhoto = () => {
    const v = videoRef.current
    if (!v?.videoWidth) return
    setFlash(true); setTimeout(() => setFlash(false), 180)
    const software = !caps.exposureCompensation ? exposure : 1
    setShot(toJpeg(v, v.videoWidth, v.videoHeight, { brightness: software, mirror: facing === 'user' }))
  }

  const startVideo = () => {
    const stream = streamRef.current
    if (!stream || !window.MediaRecorder) { setError('This browser can’t record video. Use the gallery button instead.'); return }
    const type = pickType(['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'])
    const rec = new MediaRecorder(stream, { ...(type && { mimeType: type }), videoBitsPerSecond: 2_500_000 })
    const chunks = []
    const started = Date.now()
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    rec.onstop = () => {
      setRecording(false)
      const blob = new Blob(chunks, { type: (rec.mimeType || type || 'video/webm').split(';')[0] })
      const v = videoRef.current
      setShot(blobItem('video', blob, { width: v?.videoWidth, height: v?.videoHeight, duration: Math.round(Math.min(VIDEO_MAX_S, (Date.now() - started) / 1000)) }))
    }
    recRef.current = rec
    rec.start(1000)
    setSeconds(0); setRecording(true)
  }

  const useShot = () => { onAdd(shot); onClose() }
  const softBrightness = mode === 'photo' && !caps.exposureCompensation && Math.abs(exposure - 1) > 0.02 ? `brightness(${exposure.toFixed(2)})` : undefined
  const expRange = caps.exposureCompensation
    ? { min: caps.exposureCompensation.min, max: caps.exposureCompensation.max, step: caps.exposureCompensation.step || 0.1 }
    : { min: 0.6, max: 1.8, step: 0.02 }

  return (
    <div className="vcam" role="dialog" aria-label="Camera">
      <div className="vcam-top">
        <button type="button" className="vcam-round" onClick={onClose} disabled={recording} aria-label="Close camera"><Icon name="x" size={20} /></button>
        {recording
          ? <span className="vcam-timer"><span className="rec-dot" /> {clock(seconds)} / {clock(VIDEO_MAX_S)}</span>
          : <span className="vcam-title">{shot ? 'Preview' : mode === 'photo' ? 'Photo' : `Video · up to ${VIDEO_MAX_S}s`}</span>}
        {caps.torch && !shot
          ? <button type="button" className={`vcam-round ${torch ? 'on' : ''}`} onClick={toggleTorch} aria-pressed={torch} aria-label={torch ? 'Turn the light off' : 'Turn the light on'}><Icon name="zap" size={18} /></button>
          : <span className="vcam-round ghost" aria-hidden="true" />}
      </div>

      <div className="vcam-stage" ref={stageRef}>
        {error ? (
          <div className="vcam-error"><Icon name="camera" size={28} /><p>{error}</p>
            {onPick && <button type="button" className="vcam-pill" onClick={() => { onPick(); onClose() }}><Icon name="image" size={16} /> Choose from gallery</button>}
          </div>
        ) : shot ? (
          shot.kind === 'image'
            ? <img className="vcam-view contain" src={shot.src} alt="Your photo" />
            : <video className="vcam-view contain" src={shot.src} controls playsInline autoPlay loop />
        ) : (
          <div className="vcam-live" onClick={tapToFocus} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
            <video ref={videoRef} className={`vcam-view ${facing === 'user' ? 'mirror' : ''}`} autoPlay playsInline muted style={{ filter: softBrightness }} />
            {focus && (
              <span key={focus.key} className="vcam-focus" style={{ left: focus.x, top: focus.y }} onClick={(e) => e.stopPropagation()}>
                <span className="vcam-focus-ring" />
                {mode === 'photo' && (
                  <label className="vcam-exposure" aria-label="Brightness">
                    <Icon name="sun" size={14} />
                    <input type="range" min={expRange.min} max={expRange.max} step={expRange.step} value={exposure}
                      onChange={(e) => onExposureSlide(e.target.value)} onClick={(e) => e.stopPropagation()} />
                  </label>
                )}
              </span>
            )}
            {caps.zoom && caps.zoom.max > 1 && (
              <div className="vcam-zooms" onClick={(e) => e.stopPropagation()}>
                {[1, 2, Math.min(5, caps.zoom.max)].filter((z, i, a) => z <= caps.zoom.max && a.indexOf(z) === i).map((z) => (
                  <button key={z} type="button" className={Math.abs(zoom - z) < 0.15 ? 'on' : ''} onClick={() => setHardwareZoom(z)}>{z}×</button>
                ))}
              </div>
            )}
            {!focus && <span className="vcam-hint">Tap to focus</span>}
            {flash && <span className="vcam-flash" />}
          </div>
        )}
      </div>

      {!error && !shot && (
        <div className="vcam-bottom">
          {allowVideo && (
            <div className="vcam-modes" role="tablist" aria-label="Camera mode">
              {['photo', 'video'].map((m) => (
                <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''}
                  disabled={recording} onClick={() => { setMode(m); setFocus(null) }}>{m === 'photo' ? 'PHOTO' : 'VIDEO'}</button>
              ))}
            </div>
          )}
          <div className="vcam-row">
            {onPick
              ? <button type="button" className="vcam-round big" disabled={recording} onClick={() => { onPick(); onClose() }} aria-label="Choose from gallery"><Icon name="image" size={20} /></button>
              : <span className="vcam-round big ghost" aria-hidden="true" />}
            <button type="button" className={`vcam-shutter ${mode} ${recording ? 'recording' : ''}`}
              aria-label={mode === 'photo' ? 'Take photo' : recording ? 'Stop recording' : 'Start recording'}
              onClick={mode === 'photo' ? takePhoto : recording ? () => recRef.current?.stop() : startVideo}><span /></button>
            <button type="button" className="vcam-round big" disabled={recording} aria-label="Switch camera"
              onClick={() => { setFocus(null); setFacing((f) => (f === 'user' ? 'environment' : 'user')) }}><Icon name="refresh" size={20} /></button>
          </div>
        </div>
      )}
      {shot && (
        <div className="vcam-bottom">
          <div className="vcam-row spread">
            <button type="button" className="vcam-pill" onClick={() => setShot(null)}><Icon name="refresh" size={16} /> Retake</button>
            <button type="button" className="vcam-pill primary" onClick={useShot}>Use {shot.kind === 'image' ? 'photo' : 'video'} <Icon name="check" size={16} /></button>
          </div>
        </div>
      )}
    </div>
  )
}

const POSITION_LABEL = { top: 'Top', middle: 'Middle', bottom: 'Bottom' }

// ── Simple photo editor: crop to a shape, move, zoom, rotate ───────────
const ASPECTS = [{ id: 'orig', label: 'Original' }, { id: '1', label: 'Square', v: 1 }, { id: '45', label: '4:5', v: 4 / 5 }, { id: '169', label: '16:9', v: 16 / 9 }]
// Light, contrast and colour sliders (Nuel's Camera & Media Studio ideas,
// Dec 21). They're filter steps like the ones in photoFilters.js, applied
// after the chosen filter, so the preview and the saved photo match.
const ADJUST = [
  { id: 'brightness', label: 'Light' },
  { id: 'contrast', label: 'Contrast' },
  { id: 'saturate', label: 'Colour' },
]

export function PhotoEditor({ item, onDone, onClose, aspect: fixedAspect = null }) {
  const [adj, setAdj] = useState({ brightness: 1, contrast: 1, saturate: 1 })
  const [panel, setPanel] = useState('crop') // crop | filters | adjust | text
  const frameRef = useRef(null)
  const dragRef = useRef(null)
  const [img, setImg] = useState(null)
  const [rot, setRot] = useState(0)
  const [aspectId, setAspectId] = useState(fixedAspect ? 'fixed' : 'orig')
  const [z, setZ] = useState(1)
  const [off, setOff] = useState({ x: 0, y: 0 })
  const [frame, setFrame] = useState({ w: 0, h: 0 })
  // Filters: four for everyone, four more with Resident (a referral unlock).
  const [filterId, setFilterId] = useState('none')
  const [showLock, setShowLock] = useState(false)
  const unlocks = useUnlocks()
  const steps = [...filterById(filterId).steps, ...ADJUST.filter((a) => Math.abs(adj[a.id] - 1) > 0.01).map((a) => [a.id, adj[a.id]])]
  // Text on the photo (Camera Studio, Dec 23): one line, drawn into the
  // picture when it's saved.
  const [text, setText] = useState('')
  const [textPos, setTextPos] = useState('bottom')

  useEffect(() => {
    const im = new Image()
    im.onload = () => setImg(im)
    im.src = item.src
  }, [item.src])

  const iw = img?.naturalWidth || 1
  const ih = img?.naturalHeight || 1
  const W = rot % 180 ? ih : iw
  const H = rot % 180 ? iw : ih
  const A = fixedAspect || ASPECTS.find((a) => a.id === aspectId)?.v || W / H

  // Fit the frame to the space available.
  useEffect(() => {
    const el = frameRef.current?.parentElement
    if (!el) return undefined
    const fit = () => {
      const maxW = el.clientWidth - 24
      const maxH = el.clientHeight - 24
      const w = Math.min(maxW, maxH * A)
      setFrame({ w, h: w / A })
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [A, img])

  const s = frame.w ? Math.max(frame.w / W, frame.h / H) * z : 0
  const clamp = (o) => ({
    x: Math.max(-(W * s - frame.w) / 2, Math.min((W * s - frame.w) / 2, o.x)),
    y: Math.max(-(H * s - frame.h) / 2, Math.min((H * s - frame.h) / 2, o.y)),
  })
  useEffect(() => { setOff((o) => clamp(o)) }, [s, frame.w, frame.h]) // eslint-disable-line react-hooks/exhaustive-deps

  const down = (e) => { dragRef.current = { x: e.clientX, y: e.clientY, o: off }; e.currentTarget.setPointerCapture?.(e.pointerId) }
  const move = (e) => { const d = dragRef.current; if (d) setOff(clamp({ x: d.o.x + e.clientX - d.x, y: d.o.y + e.clientY - d.y })) }
  const up = () => { dragRef.current = null }

  const save = () => {
    if (!img || !frame.w) return
    const long = Math.min(PHOTO_EDGE, Math.max(W, H) / z)
    const outW = Math.round(A >= 1 ? long : long * A)
    const outH = Math.round(A >= 1 ? long / A : long)
    const r = outW / frame.w
    const c = document.createElement('canvas')
    c.width = outW; c.height = outH
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, outW, outH)
    ctx.translate(outW / 2 + off.x * r, outH / 2 + off.y * r)
    ctx.rotate((rot * Math.PI) / 180)
    ctx.scale(s * r, s * r)
    ctx.drawImage(img, -iw / 2, -ih / 2)
    if (steps.length) {
      const px = ctx.getImageData(0, 0, outW, outH)
      applyFilter(px.data, steps)
      ctx.putImageData(px, 0, 0)
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    drawText(ctx, text, textPos, outW, outH)
    onDone({ kind: 'image', type: 'image/jpeg', src: c.toDataURL('image/jpeg', 0.85), width: outW, height: outH })
  }

  return createPortal(
    <div className="vcam editor" role="dialog" aria-label="Edit photo">
      <div className="vcam-top">
        <button type="button" className="vcam-round" onClick={onClose} aria-label="Cancel"><Icon name="x" size={20} /></button>
        <span className="vcam-title">Edit photo</span>
        <button type="button" className="vcam-round" onClick={() => { setRot((r) => (r + 90) % 360); setOff({ x: 0, y: 0 }) }} aria-label="Rotate"><Icon name="refresh" size={18} /></button>
      </div>
      <div className="vcam-stage">
        <div className="vedit-area">
          <div ref={frameRef} className="vedit-frame" style={{ width: frame.w, height: frame.h }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            {img && (
              <img src={item.src} alt="" draggable={false} style={{
                width: iw, height: ih,
                transform: `translate(-50%, -50%) translate(${off.x}px, ${off.y}px) rotate(${rot}deg) scale(${s})`,
                filter: cssFilter(steps),
              }} />
            )}
            <span className="vedit-grid" aria-hidden="true" />
            {cleanText(text) && <span className={`vstudio-text at-${textPos}`}>{cleanText(text)}</span>}
          </div>
        </div>
      </div>
      <div className="vcam-bottom">
        <div className="vcam-modes vedit-tabs" role="tablist">
          {[['crop', 'Crop'], ['filters', 'Filters'], ['adjust', 'Adjust'], ['text', 'Text']].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={panel === id} className={panel === id ? 'on' : ''} onClick={() => setPanel(id)}>{label}</button>
          ))}
        </div>
        {panel === 'crop' && (
          <>
            {!fixedAspect && (
              <div className="vcam-modes">
                {ASPECTS.map((a) => <button key={a.id} type="button" className={aspectId === a.id ? 'on' : ''} onClick={() => { setAspectId(a.id); setOff({ x: 0, y: 0 }) }}>{a.label}</button>)}
              </div>
            )}
            <label className="vedit-zoom"><Icon name="search" size={14} /><input type="range" min="1" max="3" step="0.01" value={z} onChange={(e) => setZ(Number(e.target.value))} aria-label="Zoom" /></label>
          </>
        )}
        {panel === 'filters' && (
          <>
            <div className="vedit-filters" role="radiogroup" aria-label="Filter">
              {PHOTO_FILTERS.map((f) => {
                const locked = f.unlock && !unlocks.has(f.unlock)
                return (
                  <button key={f.id} type="button" role="radio" aria-checked={filterId === f.id}
                    className={`vedit-filter ${filterId === f.id ? 'on' : ''} ${locked ? 'locked' : ''}`}
                    aria-label={locked ? `${f.name}, locked` : f.name}
                    onClick={() => (locked ? setShowLock(true) : (setFilterId(f.id), setShowLock(false)))}>
                    <span className="thumb"><img src={item.src} alt="" draggable={false} style={{ filter: cssFilter(f.steps) }} />{locked && <Icon name="lock" size={16} />}</span>
                    {f.name}
                  </button>
                )
              })}
            </div>
            {showLock && <LockedNoteFor data={unlocks.data} id="photo-filters" compact />}
          </>
        )}
        {panel === 'adjust' && (
          <div className="vedit-adjust">
            {ADJUST.map((a) => (
              <label key={a.id} className="vedit-zoom">
                <span className="vedit-adj-label">{a.label}</span>
                <input type="range" min="0.5" max="1.5" step="0.01" value={adj[a.id]} onChange={(e) => setAdj((v) => ({ ...v, [a.id]: Number(e.target.value) }))} aria-label={a.label} />
              </label>
            ))}
            <button type="button" className="vcam-pill" onClick={() => setAdj({ brightness: 1, contrast: 1, saturate: 1 })}>Reset</button>
          </div>
        )}
        {panel === 'text' && (
          <div className="vstudio-textrow">
            <input className="vstudio-input" value={text} maxLength={TEXT_MAX} placeholder="Add text"
              onChange={(e) => setText(e.target.value)} aria-label="Text on photo" />
            {cleanText(text) && (
              <select value={textPos} onChange={(e) => setTextPos(e.target.value)} aria-label="Text position">
                {TEXT_POSITIONS.map((p) => <option key={p} value={p}>{POSITION_LABEL[p]}</option>)}
              </select>
            )}
          </div>
        )}
        <div className="vcam-row spread">
          <button type="button" className="vcam-pill" onClick={onClose}>Cancel</button>
          <button type="button" className="vcam-pill primary" onClick={save}>Done <Icon name="check" size={16} /></button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ── Video editor (Camera Studio, first version, Dec 23) ───────────────
// Trim, pick a cover and add a line of text. Nothing is re-encoded: the
// video keeps its file, and the post says which part plays (start/end),
// which frame is the cover (a small JPEG) and what text shows over it.
export function VideoEditor({ item, onDone, onClose }) {
  const videoRef = useRef(null)
  const [tab, setTab] = useState('trim') // trim | cover | text
  const [dur, setDur] = useState(Number(item.duration) || 0)
  const [start, setStart] = useState(Number(item.start) || 0)
  const [end, setEnd] = useState(Number(item.end) || 0)
  const [coverAt, setCoverAt] = useState(item.coverAt ?? null)
  const [text, setText] = useState(item.text || '')
  const [pos, setPos] = useState(cleanPosition(item.textPos))
  const [saving, setSaving] = useState(false)
  const trim = clampTrim(start, end || dur, dur, VIDEO_MAX_S)

  const onMeta = (e) => {
    const d = e.currentTarget.duration
    if (Number.isFinite(d) && d > 0) { setDur(d); if (!end) setEnd(d) } else if (!end && dur) setEnd(dur)
  }
  // While trimming, the preview plays only the kept part, round and round.
  const onTime = (e) => {
    if (tab === 'cover') return
    const v = e.currentTarget
    if (trim.end && v.currentTime >= trim.end - 0.05) v.currentTime = trim.start
    else if (v.currentTime < trim.start - 0.2) v.currentTime = trim.start
  }
  const seek = (t) => { const v = videoRef.current; if (v && Number.isFinite(t)) { v.pause(); try { v.currentTime = t } catch { /* not ready yet */ } } }
  const setFrom = (t) => { const next = clampTrim(t, Math.max(trim.end, t + 1), dur, VIDEO_MAX_S); setStart(next.start); setEnd(next.end); seek(next.start) }
  const setTo = (t) => { const next = clampTrim(Math.min(trim.start, t - 1), t, dur, VIDEO_MAX_S); setStart(next.start); setEnd(next.end); seek(Math.max(next.start, next.end - 1)) }

  const save = async () => {
    setSaving(true)
    const out = { ...item, text: cleanText(text) || undefined, textPos: cleanText(text) ? pos : undefined }
    // Only keep a trim that cuts something off.
    if (dur && (trim.start > 0.05 || trim.end < dur - 0.05)) { out.start = trim.start; out.end = trim.end }
    else { delete out.start; delete out.end }
    const at = coverAt ?? (out.start ? out.start + 0.1 : null)
    if (at != null) {
      const blob = await frameAt(item.src, at)
      if (blob) { out.poster = URL.createObjectURL(blob); out.coverAt = at }
    }
    setSaving(false)
    onDone(out)
  }

  return createPortal(
    <div className="vcam editor vstudio" role="dialog" aria-label="Edit video">
      <div className="vcam-top">
        <button type="button" className="vcam-round" onClick={onClose} aria-label="Cancel"><Icon name="x" size={20} /></button>
        <span className="vcam-title">Edit video</span>
        <span />
      </div>
      <div className="vcam-stage">
        <div className="vstudio-preview">
          <video ref={videoRef} src={item.src} playsInline muted={tab !== 'trim'} controls={tab === 'trim'} loop={false}
            onLoadedMetadata={onMeta} onTimeUpdate={onTime} />
          {cleanText(text) && <span className={`vstudio-text at-${pos}`}>{cleanText(text)}</span>}
        </div>
      </div>
      <div className="vcam-bottom">
        <div className="vcam-modes" role="tablist" aria-label="Video tools">
          {[['trim', 'Trim'], ['cover', 'Cover'], ['text', 'Text']].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''}
              onClick={() => { setTab(id); if (id === 'cover') seek(coverAt ?? trim.start) }}>{label}</button>
          ))}
        </div>
        {tab === 'trim' && (
          <div className="vstudio-panel">
            <label>Start <strong>{clock(trim.start)}</strong>
              <input type="range" min="0" max={dur || 0} step="0.1" value={trim.start} onChange={(e) => setFrom(Number(e.target.value))} aria-label="Start of clip" disabled={!dur} />
            </label>
            <label>End <strong>{clock(trim.end)}</strong>
              <input type="range" min="0" max={dur || 0} step="0.1" value={trim.end} onChange={(e) => setTo(Number(e.target.value))} aria-label="End of clip" disabled={!dur} />
            </label>
            <p className="vstudio-note">Plays for {clock(trim.end - trim.start)}{dur ? ` of ${clock(dur)}` : ''}.</p>
          </div>
        )}
        {tab === 'cover' && (
          <div className="vstudio-panel">
            <label>Cover frame <strong>{clock(coverAt ?? trim.start)}</strong>
              <input type="range" min="0" max={dur || 0} step="0.1" value={coverAt ?? trim.start}
                onChange={(e) => { const t = Number(e.target.value); setCoverAt(t); seek(t) }} aria-label="Cover frame" disabled={!dur} />
            </label>
            <p className="vstudio-note">This picture shows on the post until someone presses play.</p>
          </div>
        )}
        {tab === 'text' && (
          <div className="vstudio-panel">
            <input className="vstudio-input" value={text} maxLength={TEXT_MAX} placeholder="Add text over the video"
              onChange={(e) => setText(e.target.value)} aria-label="Text on video" />
            <div className="vcam-modes" role="radiogroup" aria-label="Text position">
              {TEXT_POSITIONS.map((p) => <button key={p} type="button" role="radio" aria-checked={pos === p} className={pos === p ? 'on' : ''} onClick={() => setPos(p)}>{POSITION_LABEL[p]}</button>)}
            </div>
          </div>
        )}
        <div className="vcam-row spread">
          <button type="button" className="vcam-pill" onClick={onClose}>Cancel</button>
          <button type="button" className="vcam-pill primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Done'} <Icon name="check" size={16} /></button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ── Voice message: record, listen back, then add or discard ────────────
function VoiceRecorder({ onAdd, onClose }) {
  const recRef = useRef(null)
  const streamRef = useRef(null)
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [clip, setClip] = useState(null)
  const [error, setError] = useState('')

  const stopStream = () => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null }
  useEffect(() => () => { recRef.current?.state === 'recording' && recRef.current.stop(); stopStream() }, [])

  useEffect(() => {
    if (!recording) return undefined
    const started = Date.now()
    const t = setInterval(() => {
      const s = (Date.now() - started) / 1000
      setSeconds(s)
      if (s >= VOICE_MAX_S) recRef.current?.stop()
    }, 200)
    return () => clearInterval(t)
  }, [recording])

  const start = async () => {
    setError('')
    if (!navigator.mediaDevices || !window.MediaRecorder) { setError('This browser can’t record audio.'); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const type = pickType(['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'])
      const rec = new MediaRecorder(stream, { ...(type && { mimeType: type }), audioBitsPerSecond: 48_000 })
      const chunks = []
      const started = Date.now()
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      rec.onstop = () => {
        setRecording(false); stopStream()
        const blob = new Blob(chunks, { type: (rec.mimeType || type || 'audio/webm').split(';')[0] })
        setClip(blobItem('audio', blob, { duration: Math.round(Math.min(VOICE_MAX_S, (Date.now() - started) / 1000)) }))
      }
      recRef.current = rec
      rec.start()
      setSeconds(0); setRecording(true)
    } catch { setError('Microphone access was blocked. Allow it in your browser settings to send voice messages.') }
  }

  return (
    <Overlay onClick={onClose}>
      <div className="card modal-card voice-card" role="dialog" aria-label="Voice message" onClick={(e) => e.stopPropagation()}>
        <div className="side-card-head"><Icon name="mic" size={16} /> Voice message</div>
        {error && <p className="meta-dim">{error}</p>}
        {clip ? (
          <audio className="voice-preview" src={clip.src} controls />
        ) : (
          <div className="voice-stage">
            <button type="button" className={`voice-btn ${recording ? 'recording' : ''}`} onClick={recording ? () => recRef.current?.stop() : start}
              aria-label={recording ? 'Stop recording' : 'Start recording'}>
              <Icon name={recording ? 'stop' : 'mic'} size={26} />
            </button>
            <span className="meta-dim">
              {recording ? <><span className="rec-dot" /> {clock(seconds)} / {clock(VOICE_MAX_S)}</> : `Tap to record, up to ${VOICE_MAX_S / 60} minutes`}
            </span>
          </div>
        )}
        <div className="composer-foot">
          {clip ? (
            <>
              <button type="button" className="btn ghost small" onClick={() => setClip(null)}>Discard</button>
              <button type="button" className="btn primary small" onClick={() => { onAdd(clip); onClose() }}>Add voice message</button>
            </>
          ) : <button type="button" className="btn ghost small" onClick={onClose}>Cancel</button>}
        </div>
      </div>
    </Overlay>
  )
}

// The buttons a composer gets: photos/videos from the gallery, camera, voice.
export function MediaButtons({ media, setMedia, className = '', max = MEDIA_MAX, allowVideo = true, allowVoice = true, onBusy, labelled = false, more = true, children }) {
  const fileRef = useRef(null)
  const videoRef = useRef(null)
  const [open, setOpen] = useState(null) // camera | voice
  const [busy, setBusyState] = useState(false)
  // The composer hears about it too, so Post waits until photos are ready
  // (pressing it while "Preparing…" posted without them).
  const setBusy = (b) => { setBusyState(b); onBusy?.(b) }
  const [error, setError] = useState('')
  const room = max - media.length
  const hasVideo = media.some((m) => m.kind === 'video')
  const add = (item) => {
    setError('')
    setMedia((m) => {
      if (m.length >= max) return m
      if (item.kind === 'video' && m.some((x) => x.kind === 'video')) { setError('One video per post.'); return m }
      return [...m, item]
    })
  }
  const accept = `${PHOTO_TYPES},image/gif${allowVideo ? ',video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.m4v,.webm' : ''}`

  const onFiles = async (e) => {
    const files = [...e.target.files]
    e.target.value = ''
    if (!files.length) return
    setError(''); setBusy(true)
    if (files.length > room) setError(`Up to ${max} at a time: only the first ${room} were added.`)
    let videoTaken = hasVideo
    for (const f of files.slice(0, room)) {
      try {
        const videoType = videoTypeOf(f)
        if (videoType) {
          if (!allowVideo) throw new Error('Videos can’t be added here.')
          if (videoTaken) throw new Error('One video per post.')
          add(await prepareVideo(f, videoType)); videoTaken = true
        } else if (/^video\//.test(f.type)) throw new Error('Videos must be MP4, MOV or WebM. This one is a different kind, so save it as MP4 first.')
        else if (f.type === 'image/gif') add(await prepareGif(f))
        else add(await compressPhoto(f))
      } catch (err) { setError(err.message) }
    }
    setBusy(false)
  }

  return (
    <span className={`media-buttons ${className}`}>
      <input ref={fileRef} type="file" accept={labelled ? `${PHOTO_TYPES},image/gif` : accept} multiple hidden onChange={onFiles} />
      {/* A community's composer spells them out: Photo, Video, then Poll and More. */}
      {labelled && (
        <>
          <input ref={videoRef} type="file" accept="video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.m4v,.webm" hidden onChange={onFiles} />
          <button type="button" onClick={() => fileRef.current?.click()} disabled={busy || room <= 0}><Icon name="image" size={17} /> Photo</button>
          <button type="button" onClick={() => videoRef.current?.click()} disabled={busy || room <= 0 || hasVideo}><Icon name="video" size={17} /> Video</button>
          {children}
        </>
      )}
      {!labelled && <button type="button" className="icon-btn subtle" onClick={() => fileRef.current?.click()} disabled={busy || room <= 0}
        aria-label={allowVideo ? 'Add photos or a video' : 'Add photos'} title={`Add photos${allowVideo ? ' or a video' : ''} (up to ${max})`}><Icon name="image" size={18} /></button>}
      {more && <button type="button" className="icon-btn subtle" onClick={() => setOpen('camera')} disabled={room <= 0}
        aria-label="Take a photo or video" title="Camera"><Icon name="camera" size={18} /></button>}
      {allowVoice && more && (
        <button type="button" className="icon-btn subtle" onClick={() => setOpen('voice')} disabled={room <= 0}
          aria-label="Record a voice message" title="Voice message"><Icon name="mic" size={18} /></button>
      )}
      {busy && <span className="media-note">Preparing…</span>}
      {error && <span className="media-note error" role="alert">{error}</span>}
      {/* On the page itself, not inside the composer: a sheet that slides in
          (a CSS transform) would otherwise shrink these to its own size. */}
      {open === 'camera' && createPortal(<CameraCapture onAdd={add} onClose={() => setOpen(null)} onPick={() => fileRef.current?.click()} allowVideo={allowVideo && !hasVideo} />, document.body)}
      {open === 'voice' && createPortal(<VoiceRecorder onAdd={add} onClose={() => setOpen(null)} />, document.body)}
    </span>
  )
}

// What's attached so far: reorder, crop, or remove each one before posting.
export function MediaTray({ media, setMedia, large = false, max = MEDIA_MAX }) {
  const [editing, setEditing] = useState(null)
  if (!media.length) return null
  const move = (i, d) => setMedia((list) => {
    const j = i + d
    if (j < 0 || j >= list.length) return list
    const next = [...list]
    ;[next[i], next[j]] = [next[j], next[i]]
    return next
  })
  // Bigger previews in post boxes (Nuel, Dec 4: "Photo preview and edit"); one photo shows nearly full size.
  return (
    <div className={`media-tray ${large ? 'large' : ''} ${media.length === 1 ? 'one' : ''}`}>
      {media.map((m, i) => (
        <div key={m.src.slice(-40) + i} className={`media-chip ${m.kind}`}>
          {m.kind === 'image' && <img src={m.src} alt={`Attachment ${i + 1}`} />}
          {m.kind === 'video' && <video src={m.start || m.end ? clipSrc(m) : m.poster || m.preview ? m.src : `${m.src}#t=0.1`} poster={m.poster || m.preview} controls={large} muted={!large} playsInline preload="metadata" aria-label="Your video" />}
          {m.kind === 'video' && (m.duration || m.end) ? <span className="media-chip-time">{clock(clipLength(m))}</span> : null}
          {m.kind === 'audio' && <span className="media-chip-audio"><Icon name="mic" size={16} /> {clock(m.duration || 0)}</span>}
          {large && media.length > 1 && (
            <span className="media-chip-order">
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move earlier"><Icon name="chevron-left" size={14} /></button>
              <button type="button" disabled={i === media.length - 1} onClick={() => move(i, 1)} aria-label="Move later"><Icon name="chevron-right" size={14} /></button>
            </span>
          )}
          {m.kind === 'image' && m.type !== 'image/gif' && (
            <button type="button" className="media-chip-edit" onClick={() => setEditing(i)} aria-label="Crop, rotate or add text"><Icon name="edit" size={12} /> {large ? 'Edit' : ''}</button>
          )}
          {m.kind === 'video' && (
            <button type="button" className="media-chip-edit" onClick={() => setEditing(i)} aria-label="Trim, pick a cover or add text"><Icon name="edit" size={12} /> {large ? 'Edit' : ''}</button>
          )}
          <button type="button" className="media-chip-x" onClick={() => setMedia((list) => list.filter((_, n) => n !== i))} aria-label="Remove attachment">
            <Icon name="x" size={12} />
          </button>
        </div>
      ))}
      <span className="media-note">{media.length}/{max}</span>
      {editing != null && media[editing]?.kind === 'video' && (
        <VideoEditor item={media[editing]} onClose={() => setEditing(null)}
          onDone={(out) => { setMedia((list) => list.map((x, n) => (n === editing ? out : x))); setEditing(null) }} />
      )}
      {editing != null && media[editing]?.kind === 'image' && (
        <PhotoEditor item={media[editing]} onClose={() => setEditing(null)}
          onDone={(out) => { setMedia((list) => list.map((x, n) => (n === editing ? out : x))); setEditing(null) }} />
      )}
    </div>
  )
}

// Showing attachments on a post or in a message. Several photos scroll
// sideways one at a time, like an Instagram carousel, with arrows on
// computers (Nuel, Dec 10: "There is no slide for computers").
export function MediaView({ media, compact = false }) {
  const stripRef = useRef(null)
  const [zoom, setZoom] = useState(null)
  const [at, setAt] = useState(0)
  if (!media?.length) return null
  const images = media.filter((m) => m.kind === 'image')
  const others = media.filter((m) => m.kind !== 'image')
  const go = (d) => {
    const el = stripRef.current
    if (!el) return
    const next = Math.max(0, Math.min(images.length - 1, at + d))
    el.scrollTo({ left: el.children[next]?.offsetLeft - el.offsetLeft || 0, behavior: 'smooth' })
  }
  const onScroll = () => {
    const el = stripRef.current
    if (!el) return
    const w = el.children[0]?.offsetWidth || el.clientWidth
    setAt(Math.round(el.scrollLeft / (w + 8)))
  }
  return (
    <div className={`media-view ${compact ? 'compact' : ''}`}>
      {images.length > 0 && (
        <div className="media-carousel">
          <div ref={stripRef} className={`media-strip ${images.length > 1 ? 'many' : ''}`} onScroll={images.length > 1 ? onScroll : undefined}>
            {images.map((m, i) => (
              <button key={i} type="button" className="media-photo" onClick={() => setZoom(i)} aria-label={`Open photo ${i + 1} of ${images.length}`}
                style={m.width && m.height && images.length === 1 ? { aspectRatio: `${m.width} / ${m.height}` } : undefined}>
                <img src={m.src} alt="" loading="lazy" decoding="async" width={m.width || undefined} height={m.height || undefined}
                  data-tall={(m.height && m.width ? m.height / m.width > 1.3 : undefined) || undefined}
                  onLoad={(e) => { const im = e.currentTarget; if (im.naturalHeight / im.naturalWidth > 1.3) im.dataset.tall = 'true' }} />
                {images.length > 1 && <span className="media-count">{i + 1}/{images.length}</span>}
              </button>
            ))}
          </div>
          {images.length > 1 && (
            <>
              <button type="button" className="media-arrow prev" onClick={() => go(-1)} disabled={at === 0} aria-label="Previous photo"><Icon name="chevron-left" size={18} /></button>
              <button type="button" className="media-arrow next" onClick={() => go(1)} disabled={at >= images.length - 1} aria-label="Next photo"><Icon name="chevron-right" size={18} /></button>
              <span className="media-dots" aria-hidden="true">{images.map((_, i) => <i key={i} className={i === at ? 'on' : ''} />)}</span>
            </>
          )}
        </div>
      )}
      {zoom != null && images[zoom] && (
        <Overlay className="media-zoom" onClick={() => setZoom(null)} role="dialog" aria-label="Photo">
          <img src={images[zoom].src} alt="" />
          {images.length > 1 && (
            <>
              <button type="button" className="media-arrow prev" disabled={zoom === 0} onClick={(e) => { e.stopPropagation(); setZoom(zoom - 1) }} aria-label="Previous photo"><Icon name="chevron-left" size={20} /></button>
              <button type="button" className="media-arrow next" disabled={zoom >= images.length - 1} onClick={(e) => { e.stopPropagation(); setZoom(zoom + 1) }} aria-label="Next photo"><Icon name="chevron-right" size={20} /></button>
            </>
          )}
        </Overlay>
      )}
      {others.map((m, i) => (m.kind === 'video'
        ? <ClipPlayer key={i} m={m} />
        : <audio key={i} className="media-audio" src={m.src} controls preload="none" />))}
    </div>
  )
}

// A video on a post. A cover picture shows until play, and nothing
// downloads before that (Nuel, Dec 7: videos showed as a black box). Older
// videos with no cover show their first frame (#t=0.1). A trimmed video
// (Camera Studio, Dec 23) plays from its start to its end, and any text
// added in the editor sits over it.
export function ClipPlayer({ m }) {
  const start = Number(m.start) || 0
  const end = Number(m.end) > start ? Number(m.end) : 0
  const onTime = (e) => {
    const v = e.currentTarget
    if (end && v.currentTime >= end) { v.pause(); v.currentTime = start }
  }
  const onPlay = (e) => {
    const v = e.currentTarget
    if ((start || end) && (v.currentTime < start - 0.2 || (end && v.currentTime >= end - 0.05))) v.currentTime = start
  }
  const text = cleanText(m.text)
  const video = (
    <video className="media-video" src={clipSrc(m)} poster={m.poster} controls playsInline
      preload={m.poster ? 'none' : 'metadata'} width={m.width || undefined} height={m.height || undefined}
      onTimeUpdate={end ? onTime : undefined} onPlay={start || end ? onPlay : undefined} />
  )
  if (!text) return video
  return (
    <div className="clip-wrap">
      {video}
      <span className={`clip-text at-${cleanPosition(m.textPos)}`}>{text}</span>
    </div>
  )
}
