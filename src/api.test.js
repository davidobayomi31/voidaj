// The API client every page goes through: how it sends requests and how it
// turns a server error into a message the page can show.
import { describe, expect, it, vi } from 'vitest'
import * as api from './api.js'

const reply = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: () => (body === undefined ? Promise.reject(new Error('no body')) : Promise.resolve(body)),
})

describe('api client', () => {
  it('sends JSON to /api with the session cookie and returns the user', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(200, { user: { id: 'u-1', name: 'Ada' } }))
    const user = await api.login({ email: 'ada@example.com', password: 'pw' })
    expect(user).toEqual({ id: 'u-1', name: 'Ada' })
    const [url, opts] = fetch.mock.calls[0]
    expect(url).toBe('/api/auth/login')
    expect(opts).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } })
    expect(JSON.parse(opts.body)).toEqual({ email: 'ada@example.com', password: 'pw' })
  })

  it('uses GET with no body by default', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(200, { user: null }))
    await api.me()
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'GET', body: undefined })
  })

  it('says an answer that was cut off half way failed, rather than calling it empty', async () => {
    const json = { get: () => 'application/json' }
    for (const e of [new TypeError('Load failed'), new SyntaxError('Unexpected end')]) {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, status: 200, headers: json, json: () => Promise.reject(e) })
      await expect(api.footer()).rejects.toMatchObject({ code: 'offline' })
    }
  })

  it('throws the server’s own error message', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(401, { error: 'Wrong email or password.' }))
    await expect(api.login({ email: 'x', password: 'y' })).rejects.toThrow('Wrong email or password.')
  })

  it('announces when the server says the session has ended', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(401, { error: 'Sign in to do that.', code: 'signed_out' }))
    const heard = vi.fn()
    window.addEventListener('voidaj:signed-out', heard)
    await expect(api.me()).rejects.toThrow('Sign in to do that.')
    window.removeEventListener('voidaj:signed-out', heard)
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('does not announce a sign-out for a wrong password', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(401, { error: 'Wrong email or password.' }))
    const heard = vi.fn()
    window.addEventListener('voidaj:signed-out', heard)
    await expect(api.login({ email: 'x', password: 'y' })).rejects.toThrow('Wrong email or password.')
    window.removeEventListener('voidaj:signed-out', heard)
    expect(heard).not.toHaveBeenCalled()
  })

  it('falls back to a plain message when the error has no body (a Vercel error page)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(502))
    await expect(api.me()).rejects.toThrow('VOIDAJ is having trouble right now.')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(413))
    await expect(api.me()).rejects.toThrow('too big to send')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(504))
    await expect(api.me()).rejects.toThrow('took too long')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(418))
    await expect(api.me()).rejects.toThrow('Something went wrong.')
  })

  it('says "offline" in plain words instead of the browser\'s "Failed to fetch"', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(api.me()).rejects.toMatchObject({ message: expect.stringMatching(/offline/), code: 'offline', status: 0 })
  })
})
