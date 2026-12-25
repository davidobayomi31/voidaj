import fs from 'fs'
import path from 'path'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Overlay } from './Overlay.jsx'

const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(dir, f.name)) : [path.join(dir, f.name)]))

describe('pop-ups sit above the whole page', () => {
  it('Overlay leaves the card that opened it', () => {
    const { container } = render(<article><Overlay className="x">Hi</Overlay></article>)
    expect(container.querySelector('.modal-backdrop')).toBeNull()
    expect(document.body.lastElementChild.className).toBe('modal-backdrop x')
  })
  it('every pop-up uses Overlay', () => {
    const own = files('src').filter((f) => f.endsWith('.jsx') && !/Overlay(\.test)?\.jsx$/.test(f) && /<div[^>]*className=["'{`]+modal-backdrop/.test(fs.readFileSync(f, 'utf8')))
    expect(own, 'use <Overlay> from components/Overlay.jsx instead of <div className="modal-backdrop">').toEqual([])
  })
})
