// Usernames are unique (server/handles.js).
import { describe, expect, it } from 'vitest'
import { app, request, signUp } from './helpers.js'
import { uniqueHandle } from '../server/handles.js'
import { usernameBlocked } from '../server/content-filter.js'
import q from '../server/db.js'

const tag = () => Math.random().toString(36).slice(2, 8).replace(/[^a-z]/g, 'x')

describe('usernames', () => {
  it('gives people with the same name different usernames', async () => {
    const first = `Grace${tag()}`
    const a = await signUp(`${first} Ojion`)
    const b = await signUp(`${first} Ojion`)
    const c = await signUp(`${first} Ojion`)
    const handles = [a, b, c].map((x) => x.user.handle)
    expect(new Set(handles.map((h) => h.toLowerCase())).size).toBe(3)
    expect(handles[0]).toBe(`@${first.toLowerCase().slice(0, 20)}`)
    expect(handles[1]).toMatch(/_ojion$/)
    expect(handles[2]).toMatch(/_ojion2$/)
  })

  it('keeps them inside 3 to 20 letters, numbers and underscores', async () => {
    expect(await uniqueHandle('Zoë Ñandú-Mbeki')).toMatch(/^@[a-z0-9_]{3,20}$/)
    expect(await uniqueHandle('X')).toMatch(/^@[a-z0-9_]{3,20}$/)
    expect(await uniqueHandle('   ')).toMatch(/^@[a-z0-9_]{3,20}$/)
    expect(await uniqueHandle('Aleksandrovich-Wolfeschlegelstein Jr')).toMatch(/^@[a-z0-9_]{3,20}$/)
  })

  it('checks whether a username is free, in any capitals', async () => {
    const me = await signUp(`Check${tag()} Person`)
    const h = me.user.handle.slice(1)
    expect((await request(app).get(`/api/handle-check?h=${h.toUpperCase()}`)).body.available).toBe(false)
    expect((await me.agent.get(`/api/handle-check?h=${h}`)).body.available).toBe(true) // yours
    expect((await request(app).get(`/api/handle-check?h=free_${tag()}_name`)).body.available).toBe(true)
    expect((await request(app).get('/api/handle-check?h=no')).body).toMatchObject({ available: false })
    expect((await request(app).get('/api/handle-check?h=has space')).body.available).toBe(false)
  })

  it('refuses a taken username when changing it, whatever the capitals', async () => {
    const a = await signUp(`Taken${tag()} One`)
    const b = await signUp(`Taken${tag()} Two`)
    const res = await b.agent.patch('/api/auth/me').send({ handle: a.user.handle.toUpperCase() })
    expect(res.status).toBe(409)
    expect((await b.agent.patch('/api/auth/me').send({ handle: `fresh_${tag()}` })).status).toBe(200)
  })

  it('is enforced by the database too', async () => {
    const a = await signUp(`Db${tag()} Check`)
    const b = await signUp(`Db${tag()} Other`)
    await expect(q.run('UPDATE users SET handle = ? WHERE id = ?', a.user.handle.toUpperCase(), b.user.id)).rejects.toMatchObject({ code: '23505' })
  })
})

describe('@ suggestions', () => {
  const ask = async (who, q) => (await who.agent.get(`/api/handles?q=${encodeURIComponent(q)}`)).body.users.map((u) => u.id)

  it('finds people by first name, surname or username, never yourself', async () => {
    const t = tag()
    const me = await signUp(`Me${t} Self`)
    const femi = await signUp(`Femi${t} Zed${t}`)
    expect(await ask(me, `femi${t}`.toUpperCase())).toEqual([femi.user.id])
    expect(await ask(me, `zed${t}`)).toEqual([femi.user.id])
    expect(await ask(me, femi.user.handle)).toEqual([femi.user.id])
    expect(await ask(me, `me${t}`)).toEqual([])
    // Works signed out too.
    expect((await request(app).get(`/api/handles?q=femi${t}`)).body.users).toHaveLength(1)
  })

  it('puts people you follow first, and leaves out blocked and suspended people', async () => {
    const t = tag()
    const me = await signUp('Asker Person')
    const a = await signUp(`Same${t} Aaa`)
    const b = await signUp(`Same${t} Bbb`)
    const c = await signUp(`Same${t} Ccc`)
    const d = await signUp(`Same${t} Ddd`)
    expect((await me.agent.post(`/api/users/${d.user.id}/follow`).send({})).status).toBe(200)
    expect(await ask(me, `same${t}`)).toEqual([d, a, b, c].map((x) => x.user.id))
    expect((await b.agent.post(`/api/users/${me.user.id}/block`).send({})).status).toBe(200)
    await q.run('UPDATE users SET suspended_at = ? WHERE id = ?', Date.now(), c.user.id)
    expect(await ask(me, `same${t}`)).toEqual([d.user.id, a.user.id])
  })
})

describe('# suggestions', () => {
  it('lists the most used first, and never plain numbers', async () => {
    const t = tag()
    const me = await signUp('Tagger Person')
    for (const body of [`One #${t}food`, `Two #${t}food`, `Three #${t}ball`, 'Page #31']) {
      expect((await me.agent.post('/api/posts').send({ audience: 'public', body })).status).toBe(200)
    }
    expect((await me.agent.get(`/api/hashtags?q=${t}`)).body.tags).toEqual([{ tag: `${t}food`, count: 2 }, { tag: `${t}ball`, count: 1 }])
    expect((await me.agent.get('/api/hashtags?q=31')).body.tags).toEqual([])
  })
})

describe('city names', () => {
  it('tidies the capitals a member types', async () => {
    const me = await signUp(`City${tag()} Person`)
    const set = async (city) => (await me.agent.patch('/api/auth/me').send({ city })).body.user.city
    expect(await set('toronto')).toBe('Toronto')
    expect(await set('NEW YORK')).toBe('New York')
    expect(await set('  port   harcourt ')).toBe('Port Harcourt')
    expect(await set('São Paulo')).toBe('São Paulo')
    expect(await set("O'Fallon")).toBe("O'Fallon")
  })

  // Nuel's username rules, Dec 4.
  it('allows full stops inside a username, but not first, last or doubled', async () => {
    const a = await signUp(`Dot${tag()} Person`)
    const h = `ada.${tag()}`
    expect((await a.agent.patch('/api/auth/me').send({ handle: h })).status).toBe(200)
    expect((await request(app).get(`/api/handles/${h}`)).body.user.handle).toBe(`@${h}`)
    for (const bad of ['.ada', 'ada.', 'a..da', '...']) {
      expect((await a.agent.patch('/api/auth/me').send({ handle: bad })).status).toBe(400)
    }
    expect((await request(app).get('/api/handle-check').query({ h: 'v.o.i.d.a.j' })).body.available).toBe(false)
  })

  it('refuses offensive usernames, but not real names that look a little like them', async () => {
    const a = await signUp(`Clean${tag()} Person`)
    for (const bad of ['fuck_you', 'f.u.c.k', 'big_b1tch', 'send_nudes', 'x_slut_x']) {
      expect((await a.agent.patch('/api/auth/me').send({ handle: bad })).status, bad).toBe(409)
    }
    for (const ok of ['shittu', 'spicer', 'adefagbola', 'scunthorpe', 'nwachinku']) expect(usernameBlocked(ok), ok).toBe(false)
  })

  it('lets a member change it 3 times in 30 days, and still save everything else', async () => {
    const a = await signUp(`Change${tag()} Person`)
    let last
    for (let i = 0; i < 3; i++) { last = `chg${i}_${tag()}`; expect((await a.agent.patch('/api/auth/me').send({ handle: last })).status).toBe(200) }
    const no = await a.agent.patch('/api/auth/me').send({ handle: `chg4_${tag()}` })
    expect(no.status).toBe(429)
    expect(no.body.error).toMatch(/3 times in 30 days.*again on \d+ \w+ \d{4}/)
    // The same username with other details is not a change.
    expect((await a.agent.patch('/api/auth/me').send({ handle: last, bio: 'Hello' })).status).toBe(200)
    await q.run('UPDATE handle_history SET created_at = created_at - ? WHERE user_id = ?', 31 * 86400000, a.user.id)
    expect((await a.agent.patch('/api/auth/me').send({ handle: `chg5_${tag()}` })).status).toBe(200)
  })
})
