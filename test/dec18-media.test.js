import { describe, it, expect } from 'vitest'
import { app, request, signUp } from './helpers.js'
import { q } from '../server/db.js'

// Dec 18 egress fix: posts and messages carry links to their files, never
// the files themselves, and the files are served once and cached.
// The first bytes of an MP4 file (uploads are checked by their first bytes).
const MP4_HEAD = Buffer.from([0, 0, 0, 0x18, ...Buffer.from('ftypisom')])
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

async function uploadInPieces(agent, bytes, type, purpose = 'post') {
  const start = await agent.post('/api/media/uploads').send({ type, size: bytes.length, for: purpose })
  expect(start.status).toBe(200)
  expect(start.body.mode).toBe('chunks')
  const half = Math.ceil(bytes.length / 2)
  for (const part of [bytes.subarray(0, half), bytes.subarray(half)]) {
    const r = await agent.post(`/api/media/uploads/${start.body.id}/chunk`).send({ data: part.toString('base64') })
    expect(r.status).toBe(200)
  }
  const done = await agent.post(`/api/media/uploads/${start.body.id}/finish`).send({})
  expect(done.status).toBe(200)
  return done.body.src
}

describe('media uploads (Dec 18)', () => {
  it('uploads a video in pieces, serves it with a year of caching and in ranges', async () => {
    const { agent } = await signUp('Video Uploader')
    const bytes = Buffer.concat([MP4_HEAD, Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 256))])
    const src = await uploadInPieces(agent, bytes, 'video/mp4')
    expect(src).toMatch(/^\/api\/images\/[0-9a-f-]{36}\.mp4$/)

    const whole = await request(app).get(src).buffer(true).parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))) })
    expect(whole.status).toBe(200)
    expect(whole.headers['content-type']).toBe('video/mp4')
    expect(whole.headers['cache-control']).toContain('s-maxage=31536000')
    expect(Buffer.compare(whole.body, bytes)).toBe(0)

    const part = await request(app).get(src).set('Range', 'bytes=100-199')
    expect(part.status).toBe(206)
    expect(part.headers['content-range']).toBe('bytes 100-199/5012')
    expect(Number(part.headers['content-length'])).toBe(100)
    expect((await request(app).get(src).set('Range', 'bytes=9000-')).status).toBe(416)
    // Served files are never sniffed into something else or run as a page.
    expect(whole.headers['x-content-type-options']).toBe('nosniff')
    expect(whole.headers['content-security-policy']).toContain('sandbox')
  })

  it('turns away a file that isn’t what it says it is (Nuel, Dec 18 upload reel)', async () => {
    const { agent } = await signUp('Sneaky Uploader')
    const page = Buffer.from('<html><script>alert(1)</script></html>')
    const start = await agent.post('/api/media/uploads').send({ type: 'image/jpeg', size: page.length, for: 'post' })
    expect(start.status).toBe(200)
    const r = await agent.post(`/api/media/uploads/${start.body.id}/chunk`).send({ data: page.toString('base64') })
    expect(r.status).toBe(400)
    expect(r.body.error).toMatch(/isn’t what it says/)
    // An inline "photo" that is really a web page is refused too.
    const post = await agent.post('/api/posts').send({ title: 'x', body: 'x', audience: 'public',
      media: [{ kind: 'image', type: 'image/png', src: `data:image/png;base64,${page.toString('base64')}` }] })
    expect(post.status).toBe(400)
    // SVG and HTML can't even start.
    expect((await agent.post('/api/media/uploads').send({ type: 'image/svg+xml', size: 10 })).status).toBe(400)
    expect((await agent.post('/api/media/uploads').send({ type: 'text/html', size: 10 })).status).toBe(400)
  })

  it('won’t serve an unfinished upload, or let someone else add to it', async () => {
    const a = await signUp('Unfinished Owner')
    const b = await signUp('Upload Meddler')
    const start = await a.agent.post('/api/media/uploads').send({ type: 'image/jpeg', size: 10, for: 'post' })
    expect((await request(app).get(start.body.src)).status).toBe(404)
    expect((await b.agent.post(`/api/media/uploads/${start.body.id}/chunk`).send({ data: Buffer.alloc(5).toString('base64') })).status).toBe(400)
    expect((await a.agent.post(`/api/media/uploads/${start.body.id}/chunk`).send({ data: Buffer.alloc(20).toString('base64') })).status).toBe(400) // bigger than it said
    expect((await a.agent.post(`/api/media/uploads/${start.body.id}/finish`).send({})).status).toBe(400) // nothing sent yet
  })

  it('refuses unsupported types, empty files and oversized ones', async () => {
    const { agent } = await signUp('Upload Limits')
    expect((await agent.post('/api/media/uploads').send({ type: 'application/pdf', size: 10 })).status).toBe(400)
    expect((await agent.post('/api/media/uploads').send({ type: 'image/png', size: 0 })).status).toBe(400)
    expect((await agent.post('/api/media/uploads').send({ type: 'video/mp4', size: 200 * 1024 * 1024 })).status).toBe(400)
    expect((await request(app).post('/api/media/uploads').send({ type: 'image/png', size: 10 })).status).toBe(401)
  })

  it('a post keeps a link to its photo, not the photo (an old-style photo is stored on the way in)', async () => {
    const { agent } = await signUp('Link Poster')
    const res = await agent.post('/api/posts').send({ title: 'Look', body: 'A photo', audience: 'public', media: [{ kind: 'image', type: 'image/png', src: PNG, width: 1, height: 1 }] })
    expect(res.status).toBe(200)
    const src = res.body.post.media[0].src
    expect(src).toMatch(/^\/api\/images\/[0-9a-f-]{36}\.png$/)
    const row = await q.get('SELECT media FROM posts WHERE id = ?', res.body.post.id)
    expect(String(row.media)).not.toContain('base64')
    expect((await request(app).get(src)).status).toBe(200)
  })

  it('a post refuses a link it didn’t store', async () => {
    const { agent } = await signUp('Bad Link Poster')
    const res = await agent.post('/api/posts').send({ title: 'Look', body: 'x', audience: 'public', media: [{ kind: 'image', type: 'image/png', src: 'https://example.com/a.png' }] })
    expect(res.status).toBe(400)
  })

  it('a video keeps its cover picture link', async () => {
    const { agent } = await signUp('Video Poster')
    const video = await uploadInPieces(agent, Buffer.concat([MP4_HEAD, Buffer.alloc(300, 7)]), 'video/mp4')
    const poster = await uploadInPieces(agent, Buffer.from(PNG.split(',')[1], 'base64'), 'image/png')
    const res = await agent.post('/api/posts').send({ title: 'Clip', body: 'x', audience: 'public', media: [{ kind: 'video', type: 'video/mp4', src: video, poster, duration: 3.2 }] })
    expect(res.status).toBe(200)
    expect(res.body.post.media[0]).toMatchObject({ kind: 'video', src: video, poster })
  })
})

describe('our schedulers aren’t treated as scrapers (Dec 18)', () => {
  it('lets curl reach the cron and health routes, but not the rest', async () => {
    const was = process.env.RATE_LIMITS
    process.env.RATE_LIMITS = 'on'
    try {
    const cron = await request(app).get('/api/cron/payments').set('User-Agent', 'curl/8.5.0')
    expect(cron.status).toBe(401) // reaches the route, which checks its secret
    expect((await request(app).get('/api/posts').set('User-Agent', 'curl/8.5.0')).status).toBe(403)
    } finally { process.env.RATE_LIMITS = was }
  })
})

describe('moving old inline photos out of rows (Dec 18)', () => {
  it('replaces a post’s inline photo with a link the server serves', async () => {
    const { moveInlineMedia } = await import('../server/storage.js')
    const { agent } = await signUp('Old Style Poster')
    const res = await agent.post('/api/posts').send({ title: 'Old', body: 'x', audience: 'public' })
    await q.run('UPDATE posts SET media = ? WHERE id = ?', JSON.stringify([{ kind: 'image', type: 'image/png', src: PNG }]), res.body.post.id)
    expect(await moveInlineMedia()).toBeGreaterThanOrEqual(1)
    const media = JSON.parse((await q.get('SELECT media FROM posts WHERE id = ?', res.body.post.id)).media)
    expect(media[0].src).toMatch(/^\/api\/images\/[0-9a-f-]{36}\.png$/)
    expect((await request(app).get(media[0].src)).status).toBe(200)
    expect(await moveInlineMedia()).toBe(0) // nothing left: safe to run again
  })
})

describe('link previews (Dec 17–18)', () => {
  it('gives a card for a community, and Open Graph tags to WhatsApp', async () => {
    const { agent } = await signUp('Preview Maker')
    const c = await agent.post('/api/communities').send({ name: 'Yaba Runners', tagline: 'Saturday runs', description: 'We run', scope: 'local', city: 'Lagos' })
    const id = c.body.community?.id
    expect(id).toBeTruthy()
    const card = await request(app).get(`/api/link-preview?path=/community/${id}`)
    expect(card.body.preview).toMatchObject({ kind: 'community', title: 'Yaba Runners', path: `/community/${id}` })
    const og = await request(app).get(`/community/${id}`).set('User-Agent', 'WhatsApp/2.23.20.0')
    expect(og.status).toBe(200)
    expect(og.text).toContain('<meta property="og:title" content="Yaba Runners · VOIDAJ">')
    expect((await request(app).get('/api/link-preview?path=/community/nope')).body.preview).toBeNull()
  })
})
