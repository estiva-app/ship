// @vitest-environment jsdom
/**
 * The Journal's box (Katerina, 1 December): Update | Decision at its top once it is in use, each empty line saying
 * what it is for, and Send in words. What it hands the page is the word, the first line as the title, and the rest.
 */
import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Editor } from '@tiptap/core'
import JournalBox, { type JournalBoxProps } from './JournalBox'

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
afterEach(cleanup)

const text = () => document.querySelector('.ProseMirror') as HTMLElement
const editorOf = (): Editor => (text() as unknown as { editor: Editor }).editor
const saying = () => Array.from(document.querySelectorAll('.ProseMirror > p')).map((line) => line.getAttribute('data-placeholder'))
async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
  })
}

describe('the Journal box', () => {
  it('is one line until it is used, and Send says Post update, never an arrow', async () => {
    render(<JournalBox onWrite={vi.fn()} />)
    await screen.findByRole('textbox', { name: 'Write an update' })
    expect(screen.getByText('Write an update or a decision…')).toBeTruthy()
    expect(screen.queryByRole('tab', { name: 'Decision' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Post update' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
  })

  it('in use: Update | Decision at its top, and its lines say Title and what goes under it, for each word', async () => {
    render(<JournalBox onWrite={vi.fn()} />)
    await screen.findByRole('textbox', { name: 'Write an update' })
    await act(async () => text().focus())
    await settle()
    expect(screen.getByRole('tab', { name: 'Update' })).toBeTruthy()
    expect(saying()).toEqual(['Title', 'Add details (optional)'])
    await act(async () => fireEvent.click(screen.getByRole('tab', { name: 'Decision' })))
    await settle()
    expect(saying()).toEqual(['Title', 'Add why it was decided (optional)'])
    expect(screen.getByRole('button', { name: 'Post decision' })).toBeTruthy()
  })

  it('Post decision hands over the word, the first line as the title, and the line under it as the text', async () => {
    const onWrite = vi.fn<JournalBoxProps['onWrite']>(async () => ({ ok: true }))
    render(<JournalBox onWrite={onWrite} />)
    await screen.findByRole('textbox', { name: 'Write an update' })
    await act(async () => text().focus())
    await act(async () => fireEvent.click(screen.getByRole('tab', { name: 'Decision' })))
    await settle()
    await act(async () => {
      editorOf().chain().focus('start').insertContent('Reads switch on 12 December').run()
      editorOf().chain().focus('end').insertContent('Both apps passed on the test relay.').run()
    })
    await act(async () => fireEvent.mouseDown(screen.getByRole('button', { name: 'Post decision' })))
    await settle()
    expect(onWrite).toHaveBeenCalledWith({ word: 'decision', title: 'Reads switch on 12 December', text: 'Both apps passed on the test relay.' })
  })
})
