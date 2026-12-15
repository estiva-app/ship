import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignedEvent } from '@estiva-app/protocol'
import type { FileFields } from '@estiva-app/interop'
import { signalHits, type SignalHit } from '@/api/signalSearch'
import { AddSignal, SEARCH_PAUSE_MS } from './AddSignal'

const ME = 'a'.repeat(64)
const signal = (d: string, word: string, title: string, extra: Partial<Record<string, string>> = {}): FileFields =>
  ({
    address: `30852:${ME}:${d}`,
    root: { id: d.padEnd(64, '0'), kind: 30852, pubkey: ME, created_at: 1_800_000_000, content: '', sig: '', tags: [['d', d], ['set', 'word', word], ['set', 'title', title]] } as SignedEvent,
    fields: Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, { value: v }])),
  }) as unknown as FileFields

describe('signalHits: what a project tab’s search offers', () => {
  const found = [signal('i1', 'insight', 'Pricing is per seat'), signal('d1', 'decision', 'Pricing is per seat'), signal('i2', 'insight', 'Pricing gone', { deleted: 'true' })]
  const order = found.map((f) => f.address)

  it('keeps only the tab’s words: the Insights tab finds the Insight, never the Decision with the same words', () => {
    expect(signalHits(found, order, ['insight']).map((h) => h.d)).toEqual(['i1'])
  })
  it('finds a Decision on the Journal tab', () => {
    expect(signalHits(found, order, ['decision', 'update']).map((h) => h.d)).toEqual(['d1'])
  })
  it('leaves a deleted signal out', () => {
    expect(signalHits(found, order, ['insight']).some((h) => h.d === 'i2')).toBe(false)
  })
  it('keeps the relay’s best match first', () => {
    const two = [signal('i1', 'insight', 'A'), signal('i3', 'insight', 'B')]
    expect(signalHits(two, [two[1]!.address, two[0]!.address], ['insight']).map((h) => h.d)).toEqual(['i3', 'i1'])
  })
})

const hit = (d: string, title: string): SignalHit => ({ d, address: `30852:${ME}:${d}`, word: 'insight', title, markedBy: ME, at: 1 })

describe('AddSignal, the window a project tab finds a signal in', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const type = async (text: string) => {
    fireEvent.change(screen.getByRole('combobox'), { target: { value: text } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEARCH_PAUSE_MS)
    })
  }

  it('adds a found signal and closes once it is written', async () => {
    const onAdd = vi.fn(async () => true)
    const onClose = vi.fn()
    render(<AddSignal tab="insights" here={new Set()} search={async () => ({ hits: [hit('i1', 'Pricing is per seat')], full: false })} onAdd={onAdd} onOpenHere={vi.fn()} onClose={onClose} />)
    await type('Pric')
    fireEvent.click(screen.getByText('Pricing is per seat'))
    await act(async () => {})
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ d: 'i1' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('shows one already on the project as Added and opens it instead of adding it again', async () => {
    const onAdd = vi.fn(async () => true)
    const onOpenHere = vi.fn()
    render(<AddSignal tab="insights" here={new Set(['i1'])} search={async () => ({ hits: [hit('i1', 'Pricing is per seat')], full: false })} onAdd={onAdd} onOpenHere={onOpenHere} onClose={vi.fn()} />)
    await type('Pric')
    expect(screen.getByText('Added')).toBeTruthy()
    fireEvent.click(screen.getByText('Pricing is per seat'))
    expect(onAdd).not.toHaveBeenCalled()
    expect(onOpenHere).toHaveBeenCalledWith(expect.objectContaining({ d: 'i1' }))
  })

  it('says Nothing found when the search finds nothing', async () => {
    render(<AddSignal tab="risks" here={new Set()} search={async () => ({ hits: [], full: false })} onAdd={vi.fn()} onOpenHere={vi.fn()} onClose={vi.fn()} />)
    await type('zzz')
    expect(screen.getByText('Nothing found')).toBeTruthy()
  })

  it('asks for more of the title, never Nothing found, when the relay’s page was full of other words', async () => {
    render(<AddSignal tab="insights" here={new Set()} search={async () => ({ hits: [], full: true })} onAdd={vi.fn()} onOpenHere={vi.fn()} onClose={vi.fn()} />)
    await type('pricing')
    expect(screen.getByText('None found yet. Type more of its title.')).toBeTruthy()
    expect(screen.queryByText('Nothing found')).toBeNull()
  })

  it('stays open when the add is refused', async () => {
    const onClose = vi.fn()
    render(<AddSignal tab="insights" here={new Set()} search={async () => ({ hits: [hit('i1', 'Pricing')], full: false })} onAdd={async () => false} onOpenHere={vi.fn()} onClose={onClose} />)
    await type('Pric')
    fireEvent.click(screen.getByText('Pricing'))
    await act(async () => {})
    expect(onClose).not.toHaveBeenCalled()
  })
})
