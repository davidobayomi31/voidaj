// My Stash: things a member saves, kept in this browser's localStorage, one
// list per account. The module caches what it read, so each test loads a
// fresh copy.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { stashPosts, stashItems } = vi.hoisted(() => ({ stashPosts: vi.fn(), stashItems: vi.fn() }))
vi.mock('./api.js', () => ({ stashPosts, stashItems, track: () => {} }))

const OLD = 'voidaj:favorites'
let fav
const fresh = async (who) => {
  vi.resetModules()
  fav = await import('./favorites.js')
  if (who !== undefined) fav.setStashOwner(who)
}
beforeEach(async () => { stashPosts.mockReset(); stashItems.mockReset(); await fresh('u-1') })
const stored = (who = 'u-1') => JSON.parse(localStorage.getItem(`${OLD}:${who}`) || '[]')
const item = { kind: 'community', id: 'c-1', title: 'Lagos Devs', subtitle: 'Tech', href: '/community/c-1' }
const post = { kind: 'post', id: 'p-1', title: 'My words', subtitle: 'Public', href: '/post/p-1' }

describe('favorites', () => {
  it('saves an item with when it was saved, newest first', () => {
    fav.toggleFavorite(item)
    fav.toggleFavorite({ ...item, id: 'c-2', title: 'Second' })
    const list = stored()
    expect(list.map((f) => f.id)).toEqual(['c-2', 'c-1'])
    expect(typeof list[0].savedAt).toBe('number')
  })

  it('toggling the same item again removes it', () => {
    fav.toggleFavorite(item)
    fav.toggleFavorite(item)
    expect(stored()).toEqual([])
  })

  it('tells apart the same id in different kinds', () => {
    fav.toggleFavorite(item)
    fav.toggleFavorite({ ...item, kind: 'post' })
    expect(stored()).toHaveLength(2)
    expect(fav.isFavorite(stored(), 'post', 'c-1')).toBe(true)
    expect(fav.isFavorite(stored(), 'job', 'c-1')).toBe(false)
  })

  it('removes by kind and id', () => {
    fav.toggleFavorite(item)
    fav.removeFavorite('community', 'c-1')
    expect(stored()).toEqual([])
  })

  it('starts empty instead of crashing when storage holds garbage', async () => {
    localStorage.setItem(`${OLD}:u-1`, '{not json')
    await fresh('u-1')
    fav.toggleFavorite(item)
    expect(stored().map((f) => f.id)).toEqual(['c-1'])
  })

  it('treats a stored non-array as empty', async () => {
    localStorage.setItem(`${OLD}:u-1`, '{"a":1}')
    await fresh('u-1')
    fav.toggleFavorite(item)
    expect(stored()).toHaveLength(1)
  })
})

describe('one Stash per account', () => {
  it('keeps each account’s list, and the signed-out one, apart', () => {
    fav.toggleFavorite(item)
    fav.setStashOwner(null)
    expect(stored('guest')).toEqual([])
    fav.toggleFavorite({ ...item, id: 'c-guest' })
    fav.setStashOwner('u-2')
    fav.toggleFavorite({ ...item, id: 'c-two' })
    expect([stored(), stored('guest'), stored('u-2')].map((l) => l.map((f) => f.id))).toEqual([['c-1'], ['c-guest'], ['c-two']])
  })

  it('gives the old shared list to the first account that signs in, and not to visitors', async () => {
    localStorage.setItem(OLD, JSON.stringify([item]))
    await fresh(null)
    fav.toggleFavorite({ ...item, id: 'c-guest' })
    expect(stored('guest').map((f) => f.id)).toEqual(['c-guest'])
    expect(JSON.parse(localStorage.getItem(OLD))).toHaveLength(1)
    fav.setStashOwner('u-1')
    expect(stored().map((f) => f.id)).toEqual(['c-1'])
    expect(localStorage.getItem(OLD)).toBeNull()
    fav.setStashOwner('u-2')
    expect(stored('u-2')).toEqual([])
  })

  it('keeps something saved before the page knew who was here', async () => {
    localStorage.setItem(`${OLD}:u-1`, JSON.stringify([item]))
    await fresh()
    fav.toggleFavorite(post)
    fav.setStashOwner('u-1')
    expect(stored().map((f) => f.id)).toEqual(['p-1', 'c-1'])
  })
})

describe('posts that can’t be opened any more', () => {
  it('lose their words but keep their place, and get them back if the post returns', async () => {
    fav.toggleFavorite(item)
    fav.toggleFavorite(post)
    stashPosts.mockResolvedValue([])
    await fav.checkStash()
    expect(localStorage.getItem(`${OLD}:u-1`)).not.toContain('My words')
    expect(stored().map((f) => [f.id, !!f.gone])).toEqual([['p-1', true], ['c-1', false]])
    stashPosts.mockResolvedValue([{ id: 'p-1', title: 'My words' }])
    await fav.checkStash()
    expect(stored()[0]).toMatchObject({ id: 'p-1', title: 'My words' })
    expect(stored()[0].gone).toBeUndefined()
  })

  it('goes for jobs, people and the rest too', async () => {
    fav.toggleFavorite({ kind: 'job', id: 'j-1', title: 'Paint my gate', subtitle: 'Yaba', href: '/jobs?job=j-1' })
    fav.toggleFavorite(item)
    stashItems.mockResolvedValue([{ kind: 'community', id: 'c-1', title: 'Lagos Developers' }])
    await fav.checkStash()
    expect(localStorage.getItem(`${OLD}:u-1`)).not.toContain('Paint my gate')
    expect(stored().map((f) => [f.id, !!f.gone, f.title])).toEqual([['c-1', false, 'Lagos Developers'], ['j-1', true, 'This listing isn’t available right now']])
    expect(stashPosts).not.toHaveBeenCalled()
  })

  it('changes nothing when the server can’t be asked', async () => {
    fav.toggleFavorite(post)
    const before = stored()
    stashPosts.mockRejectedValue(new Error('offline'))
    await fav.checkStash()
    stashPosts.mockResolvedValue(undefined)
    await fav.checkStash()
    expect(stored()).toEqual(before)
  })
})
