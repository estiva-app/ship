/**
 * A Journal read as the relay answers it, and the first look it writes (THE-28): an entry is the one the change names,
 * signer and all, and a first look is kept at the moment it happened.
 */
import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { filesOf } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'

const queryAll = vi.fn()
const listFiles = vi.fn()
const markRead = vi.fn()
vi.mock('./store', () => ({ relay: { queryAll: (...args: unknown[]) => queryAll(...args) } }))
vi.mock('./foreign', () => ({ loadQuery: () => () => Promise.resolve([]) }))
vi.mock('./readStateSync', () => ({ markRead: (...args: unknown[]) => markRead(...args), useLandedReadState: () => ({}) }))
vi.mock('@estiva-app/interop', async (original) => ({ ...(await original<object>()), listFiles: (...args: unknown[]) => listFiles(...args) }))

const { readJournal, useJournalNew } = await import('./useJournal')

const CLAUDE = 'b38fd2687b17bbde2e8079577cba601936acfe1b731d2d2ba7cdef29a063db46'
const OTHER = 'c'.repeat(64)
const TEAM = 'a78e60b1-a41f-48c9-bcb0-6ceacdee8c69'
const PROJECT = '636ba7cd-9100-42cd-94c6-793eda3eb2fc'
const D = 'f34cf3d3-64ea-4e97-ab1b-256f5cdedada'
let n = 0
const id = () => (++n).toString(16).padStart(64, '0')

function highlight(pubkey: string, title: string): SignedEvent[] {
  const address = `30852:${pubkey}:${D}`
  const root = { id: id(), sig: '0'.repeat(128), pubkey, kind: 30852, created_at: 1_795_970_000, content: '', tags: [['d', D], ['k', 'osnova.highlight'], ['h', TEAM], ['set', 'title', title], ['set', 'word', 'decision']] }
  const change = { id: id(), sig: '0'.repeat(128), pubkey, kind: 1851, created_at: 1_795_970_001, content: 'why', tags: [['a', address], ['O', D], ['K', 'osnova.highlight'], ['h', TEAM], ['set', 'about', PROJECT], ['o', PROJECT]] }
  return [root, change] as SignedEvent[]
}

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('readJournal', () => {
  it('shows the entry the change names, not another signer’s highlight with the same id', async () => {
    const real = highlight(CLAUDE, 'The real one')
    const copy = highlight(OTHER, 'A copy by someone else')
    queryAll.mockResolvedValue([real[1]])
    listFiles.mockResolvedValue(filesOf([...real, ...copy]))
    const { entries } = await readJournal([PROJECT])
    expect(entries.map((e) => [e.author, e.title])).toEqual([[CLAUDE, 'The real one']])
  })
})

describe('useJournalNew', () => {
  it('keeps a first look at the moment it happened, for Decisions and for Updates', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-29T20:00:00Z'))
    renderHook(() => useJournalNew(PROJECT, true))
    expect(markRead.mock.calls).toEqual([
      [[`highlights:decision:file:${PROJECT}`], Date.parse('2026-11-29T20:00:00Z')],
      [[`highlights:update:file:${PROJECT}`], Date.parse('2026-11-29T20:00:00Z')],
    ])
  })
})
