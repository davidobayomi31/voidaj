// Nuel, Dec 4: "Can someone edit a post?" The author can change the words
// and photos; nobody else can; the post then says it was edited.
import { describe, expect, it } from 'vitest'
import { signUp } from './helpers.js'

describe('edit a post', () => {
  it('lets the author edit and marks it edited', async () => {
    const me = await signUp('Editor')
    const post = (await me.agent.post('/api/posts').send({ audience: 'public', body: 'First draft' })).body.post
    expect(post.editedAt).toBeNull()
    const r = await me.agent.patch(`/api/posts/${post.id}`).send({ body: 'Final words' })
    expect(r.status).toBe(200)
    expect(r.body.post.body).toBe('Final words')
    expect(typeof r.body.post.editedAt).toBe('number')
  })

  it('keeps someone else out, and refuses an empty post', async () => {
    const me = await signUp('Editor2')
    const other = await signUp('Other2')
    const post = (await me.agent.post('/api/posts').send({ audience: 'public', body: 'Mine' })).body.post
    expect((await other.agent.patch(`/api/posts/${post.id}`).send({ body: 'Hacked' })).status).toBe(403)
    expect((await me.agent.patch(`/api/posts/${post.id}`).send({ body: '', title: '' })).status).toBe(400)
  })
})
