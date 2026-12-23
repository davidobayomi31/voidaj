import { describe, it, expect } from 'vitest'
import { signUp } from './helpers.js'

// Camera Studio, first version (Dec 23, Nuel: "whatever is easy that we can
// start with"). A video keeps its file; the post says which part plays
// (start/end), which picture is its cover, and one line of text over it.
const MP4_HEAD = Buffer.from([0, 0, 0, 0x18, ...Buffer.from('ftypisom')])
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 200 }, (_, i) => i % 256)])

async function upload(agent, bytes, type) {
  const start = await agent.post('/api/media/uploads').send({ type, size: bytes.length, for: 'post' })
  expect(start.status).toBe(200)
  const r = await agent.post(`/api/media/uploads/${start.body.id}/chunk`).send({ data: bytes.toString('base64') })
  expect(r.status).toBe(200)
  const done = await agent.post(`/api/media/uploads/${start.body.id}/finish`).send({})
  expect(done.status).toBe(200)
  return done.body.src
}

const video = () => Buffer.concat([MP4_HEAD, Buffer.from(Array.from({ length: 3000 }, (_, i) => i % 256))])

describe('Camera Studio: trimmed videos with a cover and text', () => {
  it('keeps the trim, the picked cover and the text on a post', async () => {
    const { agent } = await signUp('Studio Poster')
    const src = await upload(agent, video(), 'video/mp4')
    const poster = await upload(agent, JPEG, 'image/jpeg')
    const r = await agent.post('/api/posts').send({ body: 'Trimmed clip', audience: 'public',
      media: [{ kind: 'video', type: 'video/mp4', src, poster, duration: 20, start: 2.34, end: 9.96, text: '  Grand   opening   Saturday ', textPos: 'top' }] })
    expect(r.status).toBe(200)
    const [m] = r.body.post.media
    expect(m).toMatchObject({ kind: 'video', src, poster, duration: 20, start: 2.3, end: 10, text: 'Grand opening Saturday', textPos: 'top' })
  })

  it('drops a trim that makes no sense and keeps text to one short line', async () => {
    const { agent } = await signUp('Studio Junk')
    const src = await upload(agent, video(), 'video/mp4')
    const r = await agent.post('/api/posts').send({ body: 'Bad trim', audience: 'public',
      media: [{ kind: 'video', type: 'video/mp4', src, start: 8, end: 3, text: 'a'.repeat(200), textPos: 'sideways' }] })
    expect(r.status).toBe(200)
    const [m] = r.body.post.media
    expect(m.start).toBeUndefined()
    expect(m.end).toBeUndefined()
    expect(m.text).toHaveLength(80)
    expect(m.textPos).toBe('bottom')

    const r2 = await agent.post('/api/posts').send({ body: 'Negative', audience: 'public',
      media: [{ kind: 'video', type: 'video/mp4', src, start: -4, end: 'soon' }] })
    expect(r2.status).toBe(200)
    expect(r2.body.post.media[0].start).toBeUndefined()
    expect(r2.body.post.media[0].end).toBeUndefined()
    expect(r2.body.post.media[0].text).toBeUndefined()
  })

  it('only videos carry a trim or text', async () => {
    const { agent } = await signUp('Studio Photo')
    const src = await upload(agent, JPEG, 'image/jpeg')
    const r = await agent.post('/api/posts').send({ body: 'Photo', audience: 'public',
      media: [{ kind: 'image', type: 'image/jpeg', src, start: 1, end: 4, text: 'Hello' }] })
    expect(r.status).toBe(200)
    const [m] = r.body.post.media
    expect(m.start).toBeUndefined()
    expect(m.text).toBeUndefined()
  })

  it('turns away text on a video that the word filter blocks', async () => {
    const { agent } = await signUp('Studio Filter')
    const src = await upload(agent, video(), 'video/mp4')
    const r = await agent.post('/api/posts').send({ body: 'Clean body', audience: 'public',
      media: [{ kind: 'video', type: 'video/mp4', src, text: 'what the fuck' }] })
    expect(r.status).toBe(400)
    expect(r.body.error).toMatch(/text on that video/)
  })
})
