/**
 * An opened Journal entry's byline as a person reads it: whoever wrote it, and who decided where that is someone else,
 * each named once, and when.
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { JournalEntry } from '@/api/useJournal'
import { JournalEntryPanel } from './JournalEntryColumn'

const ANA = 'a'.repeat(64)
const RAVI = 'b'.repeat(64)
const nameOf = (key: string) => (key === ANA ? 'Ana Duarte' : 'Ravi Mehta')
const decision = (decider: string): JournalEntry => ({
  address: `30852:${ANA}:x`,
  d: 'x',
  author: ANA,
  team: 'product',
  word: 'decision',
  title: 'One type, its word a field',
  status: 'accepted',
  decider,
  about: 'project',
  why: '',
  createdAt: Math.floor(Date.now() / 1000) - 30,
})
const draw = (entry: JournalEntry) =>
  render(
    <JournalEntryPanel
      entry={entry}
      nameOf={nameOf}
      text={null}
      history={{ open: false, onOpenChange: () => undefined, pending: false, entries: [] }}
      commentCount={0}
      conversation={({ lead }) => <div>{lead}</div>}
      onClose={() => undefined}
    />,
  )

afterEach(cleanup)

describe('an opened entry’s byline', () => {
  it('names its writer once when they decided it too', () => {
    draw(decision(ANA))
    expect(screen.getByText(/^Written by Ana Duarte,/)).toBeTruthy()
    expect(screen.queryByText(/Decided by/)).toBeNull()
  })

  it('names who decided and who wrote it when they differ', () => {
    draw(decision(RAVI))
    expect(screen.getByText(/^Decided by Ravi Mehta · written by Ana Duarte,/)).toBeTruthy()
  })
})
