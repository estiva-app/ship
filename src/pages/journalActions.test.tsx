/**
 * An answer written outside the Journal's own actions (Accept and Accept all, SCO-8) holds that To-do's buttons until
 * the Journal's next read lands, as one written through them does, so a second click never signs a second answer.
 */
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { JournalRead } from '@/api/useJournal'
import { useJournalActions } from './journalActions'

const TODO = `30852:${'c'.repeat(64)}:todo-1`
const read = (n: number) => ({ state: 'ready', entries: Array.from({ length: n }, () => ({})) }) as unknown as JournalRead

describe('an answer Accept wrote', () => {
  it('holds its To-do until the Journal’s next read lands, then frees it', () => {
    const first = read(1)
    const { result, rerender } = renderHook(({ journal }) => useJournalActions(vi.fn(), vi.fn(), journal), { initialProps: { journal: first } })
    expect(result.current.answering.has(TODO)).toBe(false)
    act(() => result.current.wrote(TODO))
    expect(result.current.answering.has(TODO)).toBe(true)
    // A render with the same read keeps holding it; the read that answers after the write frees it.
    rerender({ journal: first })
    expect(result.current.answering.has(TODO)).toBe(true)
    rerender({ journal: read(2) })
    expect(result.current.answering.has(TODO)).toBe(false)
  })
})
