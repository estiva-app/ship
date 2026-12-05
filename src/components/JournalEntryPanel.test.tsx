/**
 * An opened Journal entry's byline as a person reads it: whoever wrote it, and who decided where that is someone else,
 * each named once, and when.
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JournalEntry } from '@/api/useJournal'
import { ThreadListView } from '@/components/conversations/ThreadList'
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
const draw = (entry: JournalEntry, text: string | null = null) =>
  render(
    <JournalEntryPanel
      entry={entry}
      nameOf={nameOf}
      text={text === null ? null : { value: text, format: 'marker' }}
      actions={{ setStatus: () => undefined, setDecider: () => undefined }}
      people={[{ value: RAVI, name: 'Ravi Mehta' }]}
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

  it('reads its text before where it stands: the text, then the status to change', () => {
    draw(decision(RAVI), 'The type names the word; the word is a field.')
    const words = screen.getByText('The type names the word; the word is a field.')
    const status = screen.getByRole('combobox', { name: /status/i })
    expect(words.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('puts what waits on you under its pickers: who decided, then Accept', () => {
    draw({ ...decision(RAVI), status: 'proposed' }, 'Words.')
    const decider = screen.getByRole('combobox', { name: /decided/i })
    const accept = screen.getByRole('button', { name: 'Accept' })
    expect(decider.compareDocumentPosition(accept) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('an opened To-do’s Details (SCO-6)', () => {
  it('names who kept it for Later in its notice only, never again under Details as a bare status word', () => {
    const kept: JournalEntry = { ...decision(ANA), word: 'todo', status: 'open', statusBy: RAVI, statusAt: Math.floor(Date.now() / 1000) - 60 }
    render(
      <JournalEntryPanel
        entry={kept}
        nameOf={nameOf}
        text={null}
        history={{ open: false, onOpenChange: () => undefined, pending: false, entries: [] }}
        commentCount={0}
        conversation={({ lead }) => <div>{lead}</div>}
        onClose={() => undefined}
        todo={{ place: 'later', body: <span>By Ravi Mehta</span>, details: [{ label: 'Found in', value: 'THE-31' }] }}
      />,
    )
    const details = screen.getByRole('region', { name: 'Details' })
    expect(details.textContent).toContain('Found in')
    expect(details.textContent).not.toMatch(/open|Ravi Mehta/)
  })
})

describe('an opened entry’s comments', () => {
  it('say "No comments yet." under its Comments when there are none', () => {
    render(
      <JournalEntryPanel
        entry={decision(ANA)}
        nameOf={nameOf}
        text={null}
        history={{ open: false, onOpenChange: () => undefined, pending: false, entries: [] }}
        commentCount={0}
        conversation={(frame) => <ThreadListView threads={[]} onStart={vi.fn()} onReply={vi.fn()} frame={frame} />}
        onClose={() => undefined}
      />,
    )
    expect(screen.getByText('No comments yet.')).toBeTruthy()
  })
})
