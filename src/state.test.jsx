// The app's shared state: My Stash follows the account that's signed in, and
// a community's member count moves as soon as someone joins or leaves.
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  me: vi.fn(), login: vi.fn(), logout: vi.fn(), joinCommunity: vi.fn(), leaveCommunity: vi.fn(),
  listCommunities: vi.fn(), stashPosts: vi.fn(), track: () => {},
}))
vi.mock('./api.js', () => api)
vi.mock('./push.js', () => ({ turnOff: () => Promise.resolve() }))

let app, Page
const saved = { kind: 'post', id: 'p-1', title: 'Saved words', subtitle: '', href: '/post/p-1' }
const start = async (path) => {
  const { AppProvider, useApp } = await import('./state.jsx')
  Page = (await import(path)).default
  const Grab = () => { app = useApp(); return null }
  render(<MemoryRouter><AppProvider><Grab /><Page /></AppProvider></MemoryRouter>)
}
beforeEach(() => {
  window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  api.stashPosts.mockImplementation((ids) => Promise.resolve(ids.map((id) => ({ id, title: 'Saved words' }))))
  api.logout.mockResolvedValue({})
})

describe('My Stash page', () => {
  it('shows the account’s own list, and none of it after signing out or to the next account', async () => {
    localStorage.setItem('voidaj:favorites', JSON.stringify([saved]))
    api.me.mockResolvedValue({ id: 'u-a', communities: [] })
    await start('./pages/Favorites.jsx')
    expect(await screen.findByText('Saved words')).toBeInTheDocument()
    await act(() => app.logout())
    expect(screen.queryByText('Saved words')).toBeNull()
    api.login.mockResolvedValue({ id: 'u-b', communities: [] })
    await act(() => app.login({}))
    expect(screen.queryByText('Saved words')).toBeNull()
    api.login.mockResolvedValue({ id: 'u-a', communities: [] })
    await act(() => app.login({}))
    expect(await screen.findByText('Saved words')).toBeInTheDocument()
  })
})

describe('joining a community', () => {
  it('updates the member count straight away, and again on leaving', async () => {
    const { useCommunities, findCommunity } = await import('./communities.js')
    vi.doMock('./Count.jsx', () => ({ default: () => { useCommunities(); return <p>{findCommunity('c-new')?.memberCount} here</p> } }))
    const user = { id: 'u-a', communities: [] }
    api.me.mockResolvedValue(user)
    api.listCommunities.mockResolvedValue([{ id: 'c-new', name: 'New', memberCount: 1 }])
    api.joinCommunity.mockResolvedValue({ user, community: { id: 'c-new', memberCount: 2 } })
    api.leaveCommunity.mockResolvedValue({ user, community: { id: 'c-new', memberCount: 1 } })
    await start('./Count.jsx')
    expect(await screen.findByText('1 here')).toBeInTheDocument()
    await act(() => app.joinCommunity('c-new'))
    expect(screen.getByText('2 here')).toBeInTheDocument()
    await act(() => app.leaveCommunity('c-new'))
    expect(screen.getByText('1 here')).toBeInTheDocument()
  })
})
