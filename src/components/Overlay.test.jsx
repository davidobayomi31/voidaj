import fs from 'fs'
import path from 'path'
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Overlay } from './Overlay.jsx'

const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(dir, f.name)) : [path.join(dir, f.name)]))

describe('pop-ups sit above the whole page', () => {
  it('Overlay leaves the card that opened it', () => {
    const { container } = render(<article><Overlay className="x">Hi</Overlay></article>)
    expect(container.querySelector('.modal-backdrop')).toBeNull()
    expect(document.body.lastElementChild.className).toBe('modal-backdrop x')
  })
  it('Escape closes the one on top, like clicking outside', () => {
    const [under, top] = [vi.fn(), vi.fn()]
    render(<><Overlay onClick={under}>One</Overlay><Overlay onClick={top}>Two</Overlay></>)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect([under.mock.calls.length, top.mock.calls.length]).toEqual([0, 1])
  })
  it('every pop-up uses Overlay', () => {
    const own = files('src').filter((f) => f.endsWith('.jsx') && !/Overlay(\.test)?\.jsx$/.test(f) && /<div[^>]*className=["'{`]+modal-backdrop/.test(fs.readFileSync(f, 'utf8')))
    expect(own, 'use <Overlay> from components/Overlay.jsx instead of <div className="modal-backdrop">').toEqual([])
  })
})
