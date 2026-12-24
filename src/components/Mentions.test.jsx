// Picking a suggestion puts the caret after it at once, so the next words
// typed stay in order (Dec 23: "at the park" came out as "parkat the").
import { useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

vi.mock('../api.js', () => ({
  suggestHandles: async () => [], searchHandles: async () => [], popularTags: async () => [{ tag: 'lagos', count: 2 }],
}))
const { MentionTextarea } = await import('./Mentions.jsx')

function Box() {
  const [v, setV] = useState('')
  return <MentionTextarea value={v} onChange={(e) => setV(e.target.value)} aria-label="box" />
}

describe('picking a suggestion', () => {
  it('leaves the caret after it before anything else is typed', async () => {
    render(<Box />)
    const box = screen.getByLabelText('box')
    box.focus()
    fireEvent.change(box, { target: { value: 'In #lag today' } })
    box.setSelectionRange(7, 7)
    fireEvent.click(box)
    fireEvent.click(await screen.findByRole('option', { name: /#lagos/ }))
    expect(box.value).toBe('In #lagos today')
    expect(box.selectionStart).toBe('In #lagos'.length)
  })
})
