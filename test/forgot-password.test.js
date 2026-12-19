// Forgot password (Nuel, Dec 3: "If someone forgot password?").
import { describe, expect, it } from 'vitest'
import { app, request, signUp } from './helpers.js'

describe('forgot password', () => {
  it('emails a code, sets a new password with it, and signs out old sessions', async () => {
    const p = await signUp('Forgetful')
    const r = await request(app).post('/api/auth/forgot').send({ email: p.email })
    expect(r.status).toBe(200)
    expect(r.body.devCode).toMatch(/^\d{6}$/)

    // A wrong code doesn't work; the right one does, and signs you in.
    const wrong = await request(app).post('/api/auth/reset').send({ email: p.email, code: '000000', password: 'brand-new-pass' })
    expect(wrong.status).toBe(400)
    const agent = request.agent(app)
    const ok = await agent.post('/api/auth/reset').send({ email: p.email, code: r.body.devCode, password: 'brand-new-pass' })
    expect(ok.status).toBe(200)
    expect(ok.body.user.id).toBe(p.user.id)
    expect((await agent.get('/api/auth/me')).body.user.id).toBe(p.user.id)

    // The old session is over, the old password no longer works, the new one does.
    expect((await p.agent.get('/api/auth/me')).body.user).toBeNull()
    expect((await request(app).post('/api/auth/login').send({ email: p.email, password: p.password })).status).toBe(401)
    expect((await request(app).post('/api/auth/login').send({ email: p.email, password: 'brand-new-pass' })).status).toBe(200)
    // The code can't be used twice.
    expect((await request(app).post('/api/auth/reset').send({ email: p.email, code: r.body.devCode, password: 'third-pass-123' })).status).toBe(400)
  })

  it('answers the same whether or not the email has an account', async () => {
    const r = await request(app).post('/api/auth/forgot').send({ email: 'nobody-here@example.com' })
    expect(r.status).toBe(200)
    expect(r.body.ok).toBe(true)
    expect(r.body.devCode).toBeUndefined()
  })
})
