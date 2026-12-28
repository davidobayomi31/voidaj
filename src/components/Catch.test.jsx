import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Link, MemoryRouter } from 'react-router-dom'
import { Catch, CatchPage, shouldReload } from './Catch.jsx'

const gone = new TypeError('Failed to fetch dynamically imported module: /assets/Old.js')
function Broken() { throw new Error('nope') }
function Page() { return window.location && <p>Fine</p> }

describe('a part that fails', () => {
  beforeEach(() => { sessionStorage.clear(); vi.spyOn(console, 'error').mockImplementation(() => {}) })
  afterEach(() => vi.restoreAllMocks())

  it('leaves the rest of the page up', () => {
    render(<><p>Rest</p><Catch fallback={<p>Photo instead</p>}><Broken /></Catch></>)
    expect(screen.getByText('Rest')).toBeTruthy()
    expect(screen.getByText('Photo instead')).toBeTruthy()
  })
  it('says so on a page, and going elsewhere works', () => {
    let bad = true
    const Sometimes = () => (bad ? <Broken /> : <Page />)
    render(<MemoryRouter initialEntries={['/a']}><Link to="/b">Go</Link><CatchPage><Sometimes /></CatchPage></MemoryRouter>)
    expect(screen.getByRole('alert').textContent).toContain('This page didn’t load.')
    bad = false
    fireEvent.click(screen.getByText('Go'))
    expect(screen.getByText('Fine')).toBeTruthy()
  })
  it('reloads for a missing file, once a minute, never for a bug or with no signal', () => {
    expect(shouldReload(new Error('x is undefined'), 1e12)).toBe(false)
    expect(shouldReload(gone, 1e12)).toBe(true)
    expect(shouldReload(gone, 1e12 + 1000)).toBe(false)
    expect(shouldReload(gone, 1e12 + 61_000)).toBe(true)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(shouldReload(gone, 2e12)).toBe(false)
  })
})
