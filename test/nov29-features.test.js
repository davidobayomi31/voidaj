import { describe, it, expect } from 'vitest'
import { signUp } from './helpers.js'
import { cleanCategory } from '../server/categories.js'
import { canonicalFor } from '../src/seo.js'

describe('typing your own category (Nov 29)', () => {
  it('keeps a typed category, tidied, and files an empty one under Other', () => {
    expect(cleanCategory('music')).toBe('music')
    expect(cleanCategory('custom:  Photography   walks ')).toBe('custom:Photography walks')
    expect(cleanCategory('custom:<b>x</b>yz')).toBe('custom:bx/byz')
    expect(cleanCategory('custom: ')).toBe('other')
    expect(cleanCategory('nonsense')).toBe(null)
    expect(cleanCategory('custom:' + 'a'.repeat(80))).toHaveLength('custom:'.length + 40)
  })
  it('saves a typed category on a new community', async () => {
    const { agent } = await signUp('Category Typer')
    const res = await agent.post('/api/communities').send({ name: `Kite Fliers ${Date.now()}`, tags: ['kites'], category: 'custom:Kite flying' })
    expect(res.status).toBe(200)
    expect(res.body.community.category).toBe('custom:Kite flying')
  })
})

describe('friends active now (Nov 29)', () => {
  it('lists people you follow who are online, not strangers, not across a block', async () => {
    const me = await signUp('Active Watcher')
    const friend = await signUp('Active Friend')
    const stranger = await signUp('Active Stranger')
    await me.agent.post(`/api/users/${friend.user.id}/follow`)
    // Being signed in and making a request marks them as seen.
    await friend.agent.get('/api/auth/me')
    await stranger.agent.get('/api/auth/me')
    let ids = (await me.agent.get('/api/friends/active')).body.people.map((p) => p.id)
    expect(ids).toContain(friend.user.id)
    expect(ids).not.toContain(stranger.user.id)
    expect(ids).not.toContain(me.user.id)
    await friend.agent.post(`/api/users/${me.user.id}/block`)
    ids = (await me.agent.get('/api/friends/active')).body.people.map((p) => p.id)
    expect(ids).not.toContain(friend.user.id)
  })
})

describe('one address per page for Google (Nov 29)', () => {
  it('drops trailing slashes and always uses voidaj.com', () => {
    expect(canonicalFor('/')).toBe('https://voidaj.com/')
    expect(canonicalFor('/explore/')).toBe('https://voidaj.com/explore')
    expect(canonicalFor('/post/abc')).toBe('https://voidaj.com/post/abc')
  })
})
