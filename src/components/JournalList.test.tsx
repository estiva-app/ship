/**
 * A project's Journal tab and an issue's own entries as a person sees them (THE-28): newest first, the blue dot on
 * what is new, the filters with their counts, the empty and error states, and no section on an issue with none.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JournalEntry } from '@/api/useJournal'
import { IssueJournal, ProjectJournal } from './JournalList'

const CLAUDE = 'c'.repeat(64)
const at = (n: number) => 1_795_970_000 + n
const entry = (d: string, word: JournalEntry['word'], status: string, title: string, createdAt: number): JournalEntry => ({
  address: `30852:${CLAUDE}:${d}`,
  d,
  author: CLAUDE,
  team: 'a78e60b1-a41f-48c9-bcb0-6ceacdee8c69',
  word,
  title,
  status,
  about: '636ba7cd-9100-42cd-94c6-793eda3eb2fc',
  why: 'said in a Claude session, 2026-11-29',
  createdAt,
})
const UPDATE = entry('1', 'update', 'accepted', 'The Journal tab is built', at(3))
const OWN_CALL = entry('2', 'decision', 'proposed', 'Keep 5 min in OPT-3', at(2))
const DECIDED = entry('3', 'decision', 'accepted', 'One type, its word a field', at(1))
const people = { nameOf: () => 'Claude (steered by Miky)' }

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const titles = () => within(screen.getByRole('list', { name: 'Journal' })).getAllByRole('listitem').map((li) => li.textContent ?? '')

describe('a project’s Journal tab', () => {
  it('lists its entries in the order given, newest first, the new one with its dot', () => {
    render(<ProjectJournal read={{ state: 'ready', entries: [UPDATE, OWN_CALL, DECIDED] }} isNew={(e) => e === UPDATE} onOpen={vi.fn()} {...people} />)
    const rows = titles()
    expect(rows[0]).toContain('The Journal tab is built')
    expect(rows[2]).toContain('One type, its word a field')
    expect(within(screen.getAllByRole('listitem')[0]).getByLabelText('New')).toBeTruthy()
    expect(within(screen.getAllByRole('listitem')[1]).queryByLabelText('New')).toBeNull()
  })

  it('To decide keeps only what waits for a yes, Decided only accepted Decisions, Updates only Updates', () => {
    render(<ProjectJournal read={{ state: 'ready', entries: [UPDATE, OWN_CALL, DECIDED] }} isNew={() => false} onOpen={vi.fn()} {...people} />)
    fireEvent.click(screen.getByRole('tab', { name: /To decide/ }))
    expect(titles()).toEqual([expect.stringContaining('Keep 5 min in OPT-3')])
    fireEvent.click(screen.getByRole('tab', { name: /Decided/ }))
    expect(titles()).toEqual([expect.stringContaining('One type, its word a field')])
    fireEvent.click(screen.getByRole('tab', { name: /Updates/ }))
    expect(titles()).toEqual([expect.stringContaining('The Journal tab is built')])
  })

  it('heads its entries Today, Yesterday, the day this week, then the month, once per stretch, an old one dated in words', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 1, 12, 0))
    const on = (month: number, date: number, hour: number) => Math.floor(new Date(2026, month, date, hour).getTime() / 1000)
    const entries = [
      entry('t1', 'update', 'accepted', 'Written this morning', on(11, 1, 9)),
      entry('t2', 'decision', 'accepted', 'Written early today', on(11, 1, 7)),
      entry('y', 'update', 'accepted', 'Written yesterday', on(10, 30, 9)),
      entry('s', 'decision', 'accepted', 'Written on Sunday', on(10, 29, 9)),
      entry('o', 'update', 'accepted', 'Written in October', on(9, 20, 9)),
    ]
    render(<ProjectJournal read={{ state: 'ready', entries }} isNew={() => false} onOpen={vi.fn()} {...people} />)
    const rows = titles()
    expect(rows[0]).toMatch(/^Today.*Written this morning/)
    expect(rows[1]).not.toMatch(/Today/)
    expect(rows[2]).toMatch(/^Yesterday.*Written yesterday/)
    expect(rows[3]).toMatch(/^Sun, Nov 29.*Written on Sunday/)
    expect(rows[4]).toMatch(/^October.*Written in October/)
    // Past a week a row says its date in words, not the browser's 10/20/2026.
    expect(rows[4]).toContain('Oct 20')
  })

  it('opening an entry hands it to the page', () => {
    const onOpen = vi.fn()
    render(<ProjectJournal read={{ state: 'ready', entries: [OWN_CALL] }} isNew={() => false} onOpen={onOpen} {...people} />)
    fireEvent.click(screen.getByText('Keep 5 min in OPT-3'))
    expect(onOpen).toHaveBeenCalledWith(OWN_CALL)
  })

  it('says so when there is nothing yet, and when the read failed', () => {
    const { rerender } = render(<ProjectJournal read={{ state: 'ready', entries: [] }} isNew={() => false} onOpen={vi.fn()} {...people} />)
    expect(screen.getByText(/Nothing in the Journal yet/)).toBeTruthy()
    const retry = vi.fn()
    rerender(<ProjectJournal read={{ state: 'error' }} onRetry={retry} isNew={() => false} onOpen={vi.fn()} {...people} />)
    expect(screen.getByText('Couldn’t load the Journal.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('keeps the box to write in while its entries are read, and when the read failed', () => {
    const box = <p>Write an update or a decision…</p>
    const { rerender } = render(<ProjectJournal read={{ state: 'loading' }} box={box} isNew={() => false} onOpen={vi.fn()} {...people} />)
    expect(screen.getByText('Write an update or a decision…')).toBeTruthy()
    rerender(<ProjectJournal read={{ state: 'error' }} box={box} isNew={() => false} onOpen={vi.fn()} {...people} />)
    expect(screen.getByText('Write an update or a decision…')).toBeTruthy()
    expect(screen.getByText('Couldn’t load the Journal.')).toBeTruthy()
  })
})

describe('an issue’s own entries', () => {
  it('draw nothing while they load and nothing when there are none, so the page never moves', () => {
    const { container, rerender } = render(<IssueJournal read={{ state: 'loading' }} isNew={() => false} onOpen={vi.fn()} {...people} />)
    expect(container.textContent).toBe('')
    rerender(<IssueJournal read={{ state: 'ready', entries: [] }} isNew={() => false} onOpen={vi.fn()} {...people} />)
    expect(container.textContent).toBe('')
  })

  it('draw two or more entries with their line, without drawing again for ever', () => {
    render(<IssueJournal read={{ state: 'ready', entries: [UPDATE, OWN_CALL] }} isNew={() => false} onOpen={vi.fn()} {...people} />)
    const region = within(screen.getByRole('region', { name: 'About this issue' }))
    expect(region.getByText('The Journal tab is built')).toBeTruthy()
    expect(region.getByText('Keep 5 min in OPT-3')).toBeTruthy()
  })

  it('list its entries under About this issue', () => {
    render(<IssueJournal read={{ state: 'ready', entries: [OWN_CALL] }} isNew={() => false} onOpen={vi.fn()} {...people} />)
    expect(within(screen.getByRole('region', { name: 'About this issue' })).getByText('Keep 5 min in OPT-3')).toBeTruthy()
  })

  it('say so when the read failed, with Try again, rather than looking like none', () => {
    const retry = vi.fn()
    render(<IssueJournal read={{ state: 'error' }} onRetry={retry} isNew={() => false} onOpen={vi.fn()} {...people} />)
    expect(within(screen.getByRole('region', { name: 'About this issue' })).getByText('Couldn’t load this issue’s Journal entries.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('link to the project’s Journal, where they are kept and written', () => {
    render(<IssueJournal read={{ state: 'ready', entries: [OWN_CALL] }} journalHref="/app/projects/p1/journal" isNew={() => false} onOpen={vi.fn()} {...people} />)
    expect(screen.getByRole('link', { name: 'Open Journal' }).getAttribute('href')).toBe('/app/projects/p1/journal')
  })
})
