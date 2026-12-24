// ── Photo, video and voice storage ───────────────────────────────────
// Every photo, video and voice note is stored once and referred to by a
// link. Rows (posts, messages, adverts…) keep only that link, never the
// file itself.
//
// Why (Dec 11–12): posts used to carry their photos and videos inline as
// base64 inside the database row, so every feed load pulled megabytes out
// of Postgres and pushed them through Vercel. That used up Supabase's egress
// quota and got the Vercel project paused. Now:
//
//   - With SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set, files go to the
//     public "media" bucket in Supabase Storage. Large files go straight
//     from the browser to Supabase through a signed upload link, so they
//     never pass through Vercel (which caps request bodies at 4.5 MB).
//     Supabase's CDN serves them with a one-year cache.
//   - Without those keys, files go into the `images` table in pieces of at
//     most 3 MB and are served by GET /api/images/:file with a one-year
//     cache for browsers and Vercel's CDN, so each file leaves the database
//     about once rather than on every page view.
//
//   - With the R2_* settings (Cloudflare R2), files go there instead, and
//     Supabase keeps only the database. This is "the merge" from the reel
//     Nuel sent on Dec 18 (Supabase + Cloudflare): R2 charges nothing for
//     downloads, so busy feeds can't run up a bandwidth bill, and its own
//     domain (e.g. media.voidaj.com) is cached by Cloudflare's CDN. The
//     browser uploads straight to R2 with a 10-minute pre-signed link.
//     Links already saved in Supabase Storage or the database keep working.
//
// The service key stays on the server; it never reaches the browser.
import crypto from 'crypto'
import { q } from './db.js'

const SUPABASE_URL = () => (process.env.SUPABASE_URL || '').replace(/\/+$/, '')
const SERVICE_KEY = () => process.env.SUPABASE_SERVICE_ROLE_KEY || ''
const BUCKET = () => process.env.SUPABASE_BUCKET || 'media'
const MAX_BYTES = 5 * 1024 * 1024 // covers, avatars, badges, statuses
export const CHUNK_BYTES = 3 * 1024 * 1024 // per request when the database holds the file

// What can be stored, and the file ending its link gets.
export const MEDIA_EXT = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'audio/webm': 'weba', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3',
}
const EXT_TYPE = Object.fromEntries(Object.entries(MEDIA_EXT).map(([t, e]) => [e, t]))
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
// What the first bytes of a file say it is, so a file can't claim to be a
// photo while being a web page or a script (Nuel's Dec 18 upload reel).
// Returns a family: 'jpeg', 'png', 'webp', 'gif', 'mp4' (also .mov and
// .m4a), 'webm', 'ogg', 'mp3', or null.
export function sniff(bytes) {
  const b = Buffer.from(bytes || [])
  const at = (i, str) => b.length >= i + str.length && b.toString('latin1', i, i + str.length) === str
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (at(0, '\x89PNG\r\n\x1a\n')) return 'png'
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'webp'
  if (at(0, 'GIF87a') || at(0, 'GIF89a')) return 'gif'
  if (at(4, 'ftyp') || at(4, 'moov') || at(4, 'mdat') || at(4, 'wide') || at(4, 'free')) return 'mp4'
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm'
  if (at(0, 'OggS')) return 'ogg'
  if (at(0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3'
  return null
}
const FAMILY = {
  'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/quicktime': 'mp4', 'audio/mp4': 'mp4',
  'video/webm': 'webm', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3',
}
export const bytesMatch = (bytes, type) => !!FAMILY[type] && sniff(bytes) === FAMILY[type]
const checkBytes = (bytes, type) => {
  if (!bytesMatch(bytes, type)) throw new Error('That file isn’t what it says it is. Try another one.')
}

export const kindOf = (type) => (/^image\//.test(type) ? 'image' : /^video\//.test(type) ? 'video' : /^audio\//.test(type) ? 'audio' : null)

// Largest file per kind. Videos can be bigger when they go straight to
// Supabase; through the database they are capped lower.
export function maxBytes(kind, type = '') {
  if (kind === 'image') return type === 'image/gif' ? 8 * 1024 * 1024 : 5 * 1024 * 1024
  if (kind === 'audio') return 5 * 1024 * 1024
  if (kind === 'video') return storageReady() ? 50 * 1024 * 1024 : 25 * 1024 * 1024
  return 0
}

// Cloudflare R2 (S3-compatible). R2_PUBLIC_URL is the bucket's public
// address: a custom domain like https://media.voidaj.com, or its r2.dev link.
const R2 = () => ({
  account: process.env.R2_ACCOUNT_ID || '', key: process.env.R2_ACCESS_KEY_ID || '', secret: process.env.R2_SECRET_ACCESS_KEY || '',
  bucket: process.env.R2_BUCKET || 'media', publicUrl: (process.env.R2_PUBLIC_URL || '').replace(/\/+$/, ''),
})
export const r2Ready = () => { const r = R2(); return !!(r.account && r.key && r.secret && r.publicUrl) }
const r2Prefix = () => `${R2().publicUrl}/`

// AWS Signature V4, query-string form: a link anyone holding it can use for
// `expires` seconds to PUT or GET one object. Exported for the test against
// AWS's published example.
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
const hmac = (k, v) => crypto.createHmac('sha256', k).update(v).digest()
export function presignS3({ method, host, path, region, accessKey, secret, expires = 600, now = new Date(), headers = {} }) {
  // Extra headers are signed too (the uploader must send them exactly):
  // R2 then can't be handed a file under a different Content-Type.
  const signed = { host, ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])) }
  const names = Object.keys(signed).sort()
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const day = amzDate.slice(0, 8)
  const scope = `${day}/${region}/s3/aws4_request`
  const query = Object.entries({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${accessKey}/${scope}`, 'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires), 'X-Amz-SignedHeaders': names.join(';'),
  }).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${enc(k)}=${enc(v)}`).join('&')
  const uri = path.split('/').map(enc).join('/')
  const canonical = [method, uri, query, ...names.map((n) => `${n}:${signed[n]}`), '', names.join(';'), 'UNSIGNED-PAYLOAD'].join('\n')
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, crypto.createHash('sha256').update(canonical).digest('hex')].join('\n')
  const kSign = hmac(hmac(hmac(hmac(`AWS4${secret}`, day), region), 's3'), 'aws4_request')
  const signature = crypto.createHmac('sha256', kSign).update(toSign).digest('hex')
  return `https://${host}${uri}?${query}&X-Amz-Signature=${signature}`
}
const r2Link = (method, key, expires = 600, headers = {}) => {
  const r = R2()
  return presignS3({ method, host: `${r.account}.r2.cloudflarestorage.com`, path: `/${r.bucket}/${key}`, region: 'auto', accessKey: r.key, secret: r.secret, expires, headers })
}

export const storageReady = () => !!(SUPABASE_URL() && SERVICE_KEY())
export const publicPrefix = () => `${SUPABASE_URL()}/storage/v1/object/public/${BUCKET()}/`

// /api/images/<uuid>.<ext>, for files kept in the database.
const EXTS = Object.values(MEDIA_EXT).join('|')
export const IMAGE_PATH = new RegExp(`^/api/images/([0-9a-f-]{36})\\.(${EXTS})$`)

// A link we stored ourselves (bucket or database), safe to keep in a row.
export function isStoredLink(src) {
  const s = String(src || '')
  if (s.length > 500) return false
  if (IMAGE_PATH.test(s)) return true
  if (r2Ready() && s.startsWith(r2Prefix())) return true
  return !!SUPABASE_URL() && s.startsWith(publicPrefix())
}

// Parses and checks a photo data URL (JPG, PNG or WebP, under 5 MB).
// Returns { type, bytes } or throws with a message for the member.
export function readImage(dataUrl) {
  const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''))
  if (!m || !IMAGE_TYPES[m[1]]) throw new Error('Photos must be JPG, PNG or WebP.')
  const bytes = Buffer.from(m[2], 'base64')
  if (bytes.length > MAX_BYTES) throw new Error('That photo is too large (5MB max).')
  checkBytes(bytes, m[1])
  return { type: m[1], bytes }
}

// Any media data URL: { type, kind, bytes }.
export function readDataUrl(dataUrl) {
  const m = /^data:([a-z]+\/[a-z0-9.+-]+)(?:;[^,]*?)?;base64,([A-Za-z0-9+/=]+)$/i.exec(String(dataUrl || ''))
  const type = m?.[1]?.toLowerCase()
  if (!type || !MEDIA_EXT[type]) throw new Error('That file type isn’t supported.')
  const bytes = Buffer.from(m[2], 'base64')
  const kind = kindOf(type)
  if (bytes.length > maxBytes(kind, type)) throw new Error('That file is too large.')
  checkBytes(bytes, type)
  return { type, kind, bytes }
}

const supa = (path, init = {}) => fetch(`${SUPABASE_URL()}/storage/v1${path}`, {
  ...init,
  headers: { Authorization: `Bearer ${SERVICE_KEY()}`, apikey: SERVICE_KEY(), ...(init.headers || {}) },
})

const newKey = (folder, type) => `${String(folder || 'misc').replace(/[^\w-]/g, '')}/${crypto.randomUUID()}.${MEDIA_EXT[type]}`

// Stores bytes and returns the link to keep.
export async function storeBytes(bytes, type, folder, ownerId = null) {
  if (!MEDIA_EXT[type]) throw new Error('That file type isn’t supported.')
  checkBytes(bytes, type)
  if (r2Ready()) {
    const key = newKey(folder, type)
    const res = await fetch(r2Link('PUT', key), { method: 'PUT', headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable' }, body: bytes })
    if (!res.ok) {
      // Nuel, Dec 20: ad and profile photos failed with "Couldn't save that
      // file". A bucket hiccup no longer fails the upload: fall through to
      // the next place that can hold it.
      console.error('R2 upload failed, falling back:', res.status, (await res.text().catch(() => '')).slice(0, 200))
    } else return r2Prefix() + key
  }
  if (storageReady()) {
    const key = newKey(folder, type)
    const res = await supa(`/object/${BUCKET()}/${key}`, {
      method: 'POST',
      headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable', 'x-upsert': 'false' },
      body: bytes,
    })
    if (!res.ok) {
      console.error('Supabase Storage upload failed, falling back to the database:', res.status, await res.text().catch(() => ''))
    } else return publicPrefix() + key
  }
  const id = crypto.randomUUID()
  await q.run('INSERT INTO images (id, type, data, folder, owner_id, size, complete, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
    id, type, bytes, folder, ownerId, bytes.length, Date.now())
  return `/api/images/${id}.${MEDIA_EXT[type]}`
}

// Covers, avatars, badges: a photo data URL in, a link out.
export async function storeImage(dataUrl, folder, ownerId = null) {
  const { type, bytes } = readImage(dataUrl)
  return storeBytes(bytes, type, folder, ownerId)
}
// Kept for older callers.
export const uploadImage = (dataUrl, folder) => storeImage(dataUrl, folder)

// Any media data URL in, a link out (posts and messages from older pages).
export async function storeDataUrl(dataUrl, folder, ownerId = null) {
  const { type, bytes } = readDataUrl(dataUrl)
  return storeBytes(bytes, type, folder, ownerId)
}

// ── Uploads the browser sends itself ──
// start → (signed upload to Supabase) or (chunks to the database) → finish.
export async function startUpload({ type, size, folder, ownerId, fallback = false }) {
  type = String(type || '').split(';')[0].toLowerCase()
  const kind = kindOf(type)
  if (!MEDIA_EXT[type] || !kind) throw new Error('That file type isn’t supported.')
  size = Math.floor(Number(size))
  if (!(size > 0)) throw new Error('That file is empty.')
  if (size > maxBytes(kind, type)) {
    throw new Error(`That ${kind === 'video' ? 'video' : 'file'} is too large (${Math.round(maxBytes(kind, type) / 1024 / 1024)}MB max).`)
  }
  // fallback: the browser's direct upload failed, so take it in pieces here
  // (Nuel, Dec 20: "Couldn't save that file" on ads and profile photos).
  if (r2Ready() && !fallback) {
    const key = newKey(folder, type)
    return { mode: 'direct', uploadUrl: r2Link('PUT', key, 600, { 'content-type': type }), src: r2Prefix() + key, type }
  }
  if (storageReady() && !fallback) {
    const key = newKey(folder, type)
    const res = await supa(`/object/upload/sign/${BUCKET()}/${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.url) {
      console.error('Supabase signed upload failed:', res.status, JSON.stringify(data).slice(0, 200))
      return startUpload({ type, size, folder, ownerId, fallback: true })
    }
    return { mode: 'direct', uploadUrl: `${SUPABASE_URL()}/storage/v1${data.url}`, src: publicPrefix() + key, type }
  }
  const id = crypto.randomUUID()
  await q.run('INSERT INTO images (id, type, data, folder, owner_id, size, complete, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    id, type, Buffer.alloc(0), folder, ownerId, size, Date.now())
  return { mode: 'chunks', id, chunkBytes: CHUNK_BYTES, src: `/api/images/${id}.${MEDIA_EXT[type]}`, type }
}

export async function appendChunk(id, ownerId, base64) {
  const row = await q.get('SELECT owner_id, size, complete, length(data) AS have FROM images WHERE id = ?', String(id))
  if (!row || row.owner_id !== ownerId || Number(row.complete)) throw new Error('Upload not found.')
  const bytes = Buffer.from(String(base64 || ''), 'base64')
  if (!bytes.length || bytes.length > CHUNK_BYTES) throw new Error('That piece of the upload is the wrong size.')
  if (Number(row.have) + bytes.length > Number(row.size)) throw new Error('The upload is bigger than it said.')
  if (Number(row.have) === 0) {
    const t = (await q.get('SELECT type FROM images WHERE id = ?', String(id)))?.type
    if (!bytesMatch(bytes, t)) { await q.run('DELETE FROM images WHERE id = ?', String(id)); throw new Error('That file isn’t what it says it is. Try another one.') }
  }
  await q.run('UPDATE images SET data = data || ? WHERE id = ?', bytes, String(id))
  return { have: Number(row.have) + bytes.length }
}

export async function finishUpload(id, ownerId) {
  const row = await q.get('SELECT owner_id, size, type, length(data) AS have FROM images WHERE id = ?', String(id))
  if (!row || row.owner_id !== ownerId) throw new Error('Upload not found.')
  if (Number(row.have) !== Number(row.size)) throw new Error('Part of the upload is missing. Try again.')
  await q.run('UPDATE images SET complete = 1 WHERE id = ?', String(id))
  return { src: `/api/images/${id}.${MEDIA_EXT[row.type]}` }
}

// Unfinished uploads older than a day are removed (from the daily cron).
export const sweepUploads = () => q.run('DELETE FROM images WHERE complete = 0 AND created_at < ?', Date.now() - 24 * 3600 * 1000).catch(() => {})

// Reads a stored file back: { type, size } (and data, unless only a range
// is wanted: then use loadRange).
export const loadImage = (id) => q.get('SELECT type, data FROM images WHERE id = ? AND COALESCE(complete, 1) = 1', id)
export const imageInfo = (id) => q.get('SELECT type, length(data) AS size FROM images WHERE id = ? AND COALESCE(complete, 1) = 1', id)
export async function loadRange(id, start, length) {
  const row = await q.get('SELECT substring(data FROM ? FOR ?) AS part FROM images WHERE id = ?', start + 1, length, id)
  return row?.part ? Buffer.from(row.part) : Buffer.alloc(0)
}
export const typeForExt = (ext) => EXT_TYPE[ext]

// What a community, event, profile or business may store as a picture: a
// link we stored, or a bundled /images/ path. Locally, with no host, an
// inline data URL is accepted too so the feature can be tried without keys.
export function cleanCover(v) {
  const s = String(v || '').trim()
  if (!s) return ''
  if (isStoredLink(s)) return s
  if (/^\/images\/[\w/-]+\.(jpg|jpeg|png|webp)$/.test(s)) return s
  if (!storageReady() && !process.env.VERCEL && s.startsWith('data:image/')) { readImage(s); return s }
  return null
}

// ── Moving old inline files out of rows (Dec 18) ──
// Before this fix, photos and videos were kept inside the posts, messages,
// ads and service photos themselves, so every feed load pulled megabytes
// out of Postgres. This moves a few rows at a time into stored files and
// leaves links behind. The hourly cron calls it until nothing is left; it
// is safe to run again and again.
const DATA_URL = /^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i
async function linkFor(v, folder) {
  return typeof v === 'string' && DATA_URL.test(v) ? storeDataUrl(v, folder).catch(() => v) : v
}
export async function moveInlineMedia(limit = 20) {
  let moved = 0
  for (const [table, folder] of [['posts', 'posts'], ['dm_messages', 'messages'], ['chat_messages', 'chats']]) {
    const rows = await q.all(`SELECT id, media FROM ${table} WHERE media LIKE '%;base64,%' LIMIT ?`, limit).catch(() => [])
    for (const row of rows) {
      let list
      try { list = JSON.parse(row.media) } catch { continue }
      if (!Array.isArray(list)) continue
      for (const m of list) {
        if (!m || typeof m !== 'object') continue
        m.src = await linkFor(m.src, folder)
        if (m.poster) m.poster = await linkFor(m.poster, folder)
      }
      await q.run(`UPDATE ${table} SET media = ? WHERE id = ?`, JSON.stringify(list), row.id)
      moved++
    }
  }
  const ads = await q.all("SELECT id, cover, logo FROM ads WHERE cover LIKE 'data:%' OR logo LIKE 'data:%' LIMIT ?", limit).catch(() => [])
  for (const a of ads) {
    await q.run('UPDATE ads SET cover = ?, logo = ? WHERE id = ?', await linkFor(a.cover, 'ads'), await linkFor(a.logo, 'ads'), a.id)
    moved++
  }
  const photos = await q.all("SELECT id, src FROM service_photos WHERE src LIKE 'data:%' LIMIT ?", limit).catch(() => [])
  for (const p of photos) {
    await q.run('UPDATE service_photos SET src = ? WHERE id = ?', await linkFor(p.src, 'services'), p.id)
    moved++
  }
  return moved
}
