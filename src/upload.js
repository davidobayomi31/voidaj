// ── Uploading photos, videos and voice notes before they're posted ─────
// A post or message carries only links to its files, never the files
// themselves (server/storage.js; this is the Dec 18 egress fix). Before
// anything with attachments is sent, each new file is uploaded:
//   - straight to Supabase Storage through a signed link, when the server
//     has a bucket set up (big videos never pass through Vercel), or
//   - to the server in pieces of at most 3 MB, kept in the database and
//     served from a link that browsers and the CDN cache for a year.
// Videos also get a small cover picture (their first frame), so the feed
// shows a picture instead of a black box and only loads the video on play.
//
// Progress is announced to anyone listening (UploadProgress in App.jsx).

const listeners = new Set()
let current = null // { label, done, total, cancel }
const emit = () => listeners.forEach((fn) => fn(current))
export const onUploadProgress = (fn) => { listeners.add(fn); fn(current); return () => listeners.delete(fn) }

const isStored = (src) => typeof src === 'string' && (src.startsWith('/api/images/') || /^https:\/\/[^/]+\/storage\/v1\/object\/public\//.test(src))

export async function toBlob(item) {
  if (item.blob) return item.blob
  const res = await fetch(item.src) // data: or blob: URL
  return res.blob()
}

async function postJson(path, body, signal) {
  let res
  try {
    res = await fetch('/api' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body), signal,
    })
  } catch (e) {
    if (signal?.aborted) throw Object.assign(new Error('Upload cancelled.'), { cancelled: true })
    throw new Error('The upload stopped. Check your connection and try again.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    // Same as src/api.js: a session the server ended shows the signed-out
    // screens instead of leaving the page looking signed in.
    if (data.code === 'signed_out' && typeof window !== 'undefined') window.dispatchEvent(new Event('voidaj:signed-out'))
    throw Object.assign(new Error(data.error || (res.status === 413 ? 'That file is too big to send.' : 'The upload didn’t go through. Try again.')), { code: data.code, status: res.status })
  }
  return data
}

const base64Of = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result).split(',')[1] || '')
  r.onerror = () => reject(new Error('Couldn’t read that file.'))
  r.readAsDataURL(blob)
})

// PUT with progress (fetch can't report upload progress).
function putWithProgress(url, blob, type, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    xhr.setRequestHeader('Content-Type', type)
    xhr.setRequestHeader('x-upsert', 'false')
    xhr.setRequestHeader('cache-control', 'max-age=31536000')
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded)
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('The upload didn’t go through. Try again.')))
    xhr.onerror = () => reject(new Error('The upload stopped. Check your connection and try again.'))
    xhr.onabort = () => reject(Object.assign(new Error('Upload cancelled.'), { cancelled: true }))
    signal?.addEventListener('abort', () => xhr.abort())
    xhr.send(blob)
  })
}

// Uploads one file and returns its link.
export async function uploadBlob(blob, type, purpose = 'post', onProgress = () => {}, signal) {
  type = String(type || blob.type || '').split(';')[0]
  const start = await postJson('/media/uploads', { type, size: blob.size, for: purpose }, signal)
  if (start.mode === 'direct') {
    await putWithProgress(start.uploadUrl, blob, start.type || type, onProgress, signal)
    return start.src
  }
  let sent = 0
  while (sent < blob.size) {
    if (signal?.aborted) throw Object.assign(new Error('Upload cancelled.'), { cancelled: true })
    const piece = blob.slice(sent, sent + start.chunkBytes)
    await postJson(`/media/uploads/${start.id}/chunk`, { data: await base64Of(piece) }, signal)
    sent += piece.size
    onProgress(sent)
  }
  return (await postJson(`/media/uploads/${start.id}/finish`, {}, signal)).src
}

// The first frame of a video as a small JPEG (or null if the browser can't).
export function videoPoster(blob) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob)
    const v = document.createElement('video')
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url
    let done = false
    const finish = (out) => { if (done) return; done = true; URL.revokeObjectURL(url); resolve(out) }
    setTimeout(() => finish(null), 8000)
    v.onloadeddata = () => { try { v.currentTime = Math.min(0.1, (v.duration || 1) / 10) } catch { finish(null) } }
    v.onseeked = () => {
      try {
        const k = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight))
        const c = document.createElement('canvas')
        c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k)
        if (!c.width) return finish(null)
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
        c.toBlob((b) => finish(b), 'image/jpeg', 0.72)
      } catch { finish(null) }
    }
    v.onerror = () => finish(null)
  })
}

// Uploads every new attachment in `list` and returns the list with links in
// place of the files. Already-stored items pass through untouched.
export async function prepareMedia(list, purpose = 'post') {
  if (!list?.length) return []
  const fresh = list.filter((m) => !isStored(m.src))
  // Only covers changed in the video editor (an already-posted video being edited).
  if (!fresh.length) {
    return Promise.all(list.map(async (m) => {
      const out = strip(m)
      if (m.kind === 'video' && isLocal(out.poster)) out.poster = await uploadCover(out.poster, purpose)
      return out
    }))
  }
  const controller = new AbortController()
  const blobs = await Promise.all(fresh.map(toBlob))
  const total = blobs.reduce((n, b) => n + b.size, 0)
  let base = 0
  const label = fresh.some((m) => m.kind === 'video') ? 'Uploading video' : fresh.some((m) => m.kind === 'audio') ? 'Sending voice note' : fresh.length > 1 ? `Uploading ${fresh.length} photos` : 'Uploading photo'
  current = { label, done: 0, total, cancel: () => controller.abort() }
  emit()
  try {
    const out = []
    for (const m of list) {
      if (isStored(m.src)) {
        const kept = strip(m)
        if (m.kind === 'video' && isLocal(kept.poster)) kept.poster = await uploadCover(kept.poster, purpose, controller.signal)
        out.push(kept); continue
      }
      const blob = blobs[fresh.indexOf(m)]
      const src = await uploadBlob(blob, m.type || blob.type, purpose, (n) => { current = { ...current, done: base + n }; emit() }, controller.signal)
      base += blob.size
      const item = { ...strip(m), src, type: String(m.type || blob.type).split(';')[0] }
      // A cover picked in the video editor is still on the phone: send it too.
      if (m.kind === 'video' && isLocal(item.poster)) item.poster = await uploadCover(item.poster, purpose, controller.signal)
      if (m.kind === 'video' && !item.poster) {
        const poster = await videoPoster(blob)
        if (poster) item.poster = await uploadBlob(poster, 'image/jpeg', purpose, () => {}, controller.signal).catch(() => undefined)
      }
      out.push(item)
    }
    return out
  } finally {
    current = null
    emit()
  }
}

// A cover picked in the video editor (Camera Studio, Dec 23) is still on the
// phone as a blob: link until the post is sent.
const isLocal = (src) => typeof src === 'string' && (src.startsWith('blob:') || src.startsWith('data:'))
async function uploadCover(src, purpose, signal) {
  const cover = await fetch(src).then((r) => r.blob()).catch(() => null)
  return cover ? uploadBlob(cover, 'image/jpeg', purpose, () => {}, signal).catch(() => undefined) : undefined
}

// Only what the server keeps.
function strip(m) {
  const out = { kind: m.kind, type: m.type, src: m.src }
  for (const k of ['width', 'height', 'duration', 'poster', 'start', 'end', 'text', 'textPos']) if (m[k]) out[k] = m[k]
  return out
}
