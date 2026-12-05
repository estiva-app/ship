/**
 * Scope to decide on a project's Issues tab as a person sees it (SCO-5): the waiting To-dos under a heading per move
 * Claude suggests, No suggestion last, Later and Not doing folded with their counts, and the empty, loading and error
 * states. Nothing here answers a To-do yet, so no Accept is drawn.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JournalEntry } from '@/api/useJournal'
import type { ScopeLine, ScopeLists } from '@/api/useScope'
import { ScopeToDecide, todoStanding } from './ScopeToDecide'

const CLAUDE = 'c'.repeat(64)
const MIKY = 'a'.repeat(64)
const PROJECT = '30850:p:this-project'
const at = (n: number) => 1_795_970_000 + n

const todo = (d: string, title: string, extra: Partial<JournalEntry> = {}): JournalEntry => ({
  address: `30852:${CLAUDE}:${d}`,
  d,
  author: CLAUDE,
  team: 'team-1',
  word: 'todo',
  title,
  status: 'proposed',
  about: 'issue-1',
  why: '',
  createdAt: at(1),
  ...extra,
})
const waiting = (t: JournalEntry, place: NonNullable<ScopeLine['suggestion']>['place']): ScopeLine => ({
  todo: t,
  place: 'decide',
  suggestion: { id: `s-${t.d}`, place, reason: `Because of ${t.d}`, by: CLAUDE, at: at(2) * 1000, waiting: true },
})

const LISTS: ScopeLists = {
  decide: [
    { id: 'here', key: { to: 'here' }, lines: [waiting(todo('a', 'Fix the chip icon'), { to: 'issue', project: PROJECT }), waiting(todo('b', 'Second here'), { to: 'issue', project: PROJECT })] },
    { id: 'keep', key: { to: 'keep' }, lines: [waiting(todo('c', 'Leaf names it highlight'), { to: 'keep' })] },
    { id: 'none', key: { to: 'none' }, lines: [{ todo: todo('d', 'Put back by Miky'), place: 'decide' }] },
  ],
  later: [{ todo: todo('e', 'Kept one', { status: 'open', statusBy: MIKY, statusAt: at(5) }), place: 'later' }],
  not: [],
}

const props = {
  hrefOf: (d: string) => `/project/p?tab=issues&entry=${d}`,
  foundIn: () => ({ ref: 'SCO-4', title: 'A To-do kept for Later' }),
  projectTitle: () => undefined,
}

afterEach(cleanup)

describe('Scope to decide', () => {
  it('lists the waiting To-dos under a heading per move, No suggestion last, each with Claude’s reason and where it was found', () => {
    const { container } = render(<ScopeToDecide read={{ state: 'ready', lists: LISTS, retry: vi.fn() }} {...props} />)
    const section = container.querySelector<HTMLElement>('[data-scope]')!
    expect(section.textContent).toContain('Scope to decide')
    expect(within(section).getAllByRole('table').map((t) => t.getAttribute('aria-label'))).toEqual(['Add to this project', 'Keep for Later', 'No suggestion'])
    const first = within(section).getByRole('table', { name: 'Add to this project' })
    expect(first.textContent).toContain('Fix the chip icon')
    expect(first.textContent).toContain('Because of a')
    expect(first.textContent).toContain('SCO-4')
    // The line nobody suggested a place for has no reason under it.
    expect(within(section).getByRole('table', { name: 'No suggestion' }).textContent).not.toContain('Because of')
  })

  it('draws no Accept or Accept all while nothing here answers a To-do', () => {
    render(<ScopeToDecide read={{ state: 'ready', lists: LISTS, retry: vi.fn() }} {...props} />)
    expect(screen.queryByRole('button', { name: /Accept/ })).toBeNull()
  })

  it('opens a line beside the list by its link', () => {
    render(<ScopeToDecide read={{ state: 'ready', lists: LISTS, retry: vi.fn() }} {...props} />)
    expect(screen.getByRole('link', { name: /Fix the chip icon/ }).getAttribute('href')).toBe('/project/p?tab=issues&entry=a')
  })

  it('folds Later with its count, and opens it when the To-do beside the list is in it', () => {
    const { rerender } = render(<ScopeToDecide read={{ state: 'ready', lists: LISTS, retry: vi.fn() }} {...props} />)
    const later = () => screen.getByRole('button', { name: /^Later/ })
    expect(later().textContent).toContain('1')
    expect(later().getAttribute('aria-expanded')).toBe('false')
    rerender(<ScopeToDecide read={{ state: 'ready', lists: LISTS, retry: vi.fn() }} {...props} openId="e" />)
    expect(later().getAttribute('aria-expanded')).toBe('true')
  })

  it('says Nothing to decide when every To-do is answered, and draws nothing for a project with none', () => {
    const answered = { ...LISTS, decide: [] }
    const { rerender, container } = render(<ScopeToDecide read={{ state: 'ready', lists: answered, retry: vi.fn() }} {...props} />)
    expect(screen.getByText('Nothing to decide.')).toBeTruthy()
    rerender(<ScopeToDecide read={{ state: 'ready', lists: { decide: [], later: [], not: [] }, retry: vi.fn() }} {...props} />)
    expect(container.querySelector('[data-scope]')).toBeNull()
  })

  it('says the To-dos didn’t load, and Try again reads them again', () => {
    const retry = vi.fn()
    render(<ScopeToDecide read={{ state: 'error', retry }} {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText('The To-dos didn’t load.')).toBeTruthy()
    expect(retry).toHaveBeenCalledOnce()
  })
})

describe('an opened To-do', () => {
  const nameOf = (key: string) => (key === MIKY ? 'Miky' : 'Claude')
  const opts = { project: PROJECT, projectTitle: () => undefined, foundIn: props.foundIn, nameOf }

  it('says who suggests what and why while it waits', () => {
    const standing = todoStanding(LISTS.decide[0]!.lines[0]!, opts)
    render(<>{standing.body}</>)
    expect(standing.place).toBe('decide')
    expect(document.body.textContent).toContain('Claude suggests: Make it an issue in this project. Because of a')
  })

  it('says no suggestion waits on it when none waits, and says nothing while the suggestions are still read', () => {
    render(<>{todoStanding(LISTS.decide[2]!.lines[0]!, opts).body}</>)
    expect(screen.getByText('No suggestion waits on it.')).toBeTruthy()
    expect(todoStanding(LISTS.decide[2]!.lines[0]!, { ...opts, pending: true }).body).toBeUndefined()
  })

  it('links Found in to the issue, with where it came up under it', () => {
    const line = { todo: todo('f', 'Found while reviewing', { why: 'Review of ship#511' }), place: 'decide' as const }
    const found = () => ({ ref: 'SCO-4', title: 'A To-do kept for Later', href: '/issue/sco-4' })
    const { details } = todoStanding(line, { ...opts, foundIn: found })
    render(<>{details?.find((d) => d.label === 'Found in')?.value}</>)
    expect(screen.getByRole('link', { name: 'SCO-4 · A To-do kept for Later' }).getAttribute('href')).toBe('/issue/sco-4')
    expect(screen.getByText('Review of ship#511')).toBeTruthy()
  })

  it('says who kept it for Later', () => {
    const standing = todoStanding(LISTS.later[0]!, opts)
    render(<>{standing.body}</>)
    expect(standing.place).toBe('later')
    expect(document.body.textContent).toContain('By Miky')
  })
})
