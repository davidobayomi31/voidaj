import { describe, expect, it } from 'vitest'
import { footerKind } from './Footer.jsx'

describe('which footer shows', () => {
  it('visitors get the whole one on public pages', () => {
    for (const p of ['/home', '/about', '/explore', '/events', '/event/e1', '/businesses']) expect(footerKind(p, false), p).toBe('full')
    for (const p of ['/community/c1', '/post/p1']) expect(footerKind(p, false), p).toBe('small')
  })
  it('members get a small one, and none under feeds', () => {
    for (const p of ['/settings/plan', '/events', '/communities', '/profile/me']) expect(footerKind(p, true), p).toBe('small')
    for (const p of ['/home', '/community/c1', '/post/p1', '/notifications']) expect(footerKind(p, true), p).toBe(null)
    expect(footerKind('/terms', true)).toBe('full')
  })
  it('nobody gets one under messages, the map or sign-in', () => {
    for (const p of ['/chats', '/map', '/auth', '/welcome', '/admin']) for (const who of [true, false]) expect(footerKind(p, who), p).toBe(null)
  })
})
