/**
 * Scope to decide on a project's Issues tab as a person sees it (SCO-5): the waiting To-dos under a heading per move
 * Claude suggests, No suggestion last, Later and Not doing folded with their counts, and the empty, loading and error
 * states; Accept on a line with a suggestion and Accept all on a group of two or more (SCO-8).
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JournalEntry } from '@/api/useJournal'
import type { ScopeLine, ScopeLists } from '@/api/useScope'
import userEvent from '@testing-library/user-event'
import { issueAnswerOf, moveOf, ScopeToDecide, todoStanding } from './ScopeToDecide'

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
    { id: 'here', key: { to: 'here', project: PROJECT }, lines: [waiting(todo('a', 'Fix the chip icon'), { to: 'issue', project: PROJECT }), waiting(todo('b', 'Second here'), { to: 'issue', project: PROJECT })] },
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

afterEach(() => {
  cleanup()
  // A folded list remembers being opened: each test starts with Later and Not doing shut.
  localStorage.clear()
})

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

  it('ends a Later line in its ⋮, whose Done and Put back answer that line', () => {
    const answers = { answer: vi.fn(), accept: vi.fn(), busy: () => false }
    render(<ScopeToDecide read={{ state: 'ready', lists: LISTS, retry: () => undefined }} openId="e" {...props} answers={answers} />)
    expect(screen.queryAllByRole('button', { name: /^Answer “/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Answer “Kept one”'])
    fireEvent.click(screen.getByRole('button', { name: 'Answer “Kept one”' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Put back/ }))
    expect(answers.answer).toHaveBeenCalledWith(LISTS.later[0], 'back')
  })

  it('draws no Accept or Accept all while nothing here answers a To-do', () => {
    render(<ScopeToDecide read={{ state: 'ready', lists: LISTS, retry: vi.fn() }} {...props} />)
    expect(screen.queryByRole('button', { name: /Accept/ })).toBeNull()
  })

  it('ends each line with a suggestion in Accept, none on a line nobody suggested a place for, and Accept accepts that line (SCO-8)', () => {
    const answers = { answer: vi.fn(), accept: vi.fn(), busy: () => false }
    render(<ScopeToDecide read={{ state: 'ready', lists: LISTS, retry: vi.fn() }} {...props} answers={answers} />)
    const acceptIn = (group: string) => within(screen.getByRole('table', { name: group })).queryAllByRole('button', { name: 'Accept' })
    expect([acceptIn('Add to this project').length, acceptIn('Keep for Later').length, acceptIn('No suggestion').length]).toEqual([2, 1, 0])
    fireEvent.click(acceptIn('Keep for Later')[0]!)
    expect(answers.accept).toHaveBeenCalledWith([LISTS.decide[1]!.lines[0]])
  })

  it('puts Accept all on a group of two or more only, and it accepts every line of that group (SCO-8)', () => {
    const answers = { answer: vi.fn(), accept: vi.fn(), busy: () => false }
    render(<ScopeToDecide read={{ state: 'ready', lists: LISTS, retry: vi.fn() }} {...props} answers={answers} />)
    const all = screen.getAllByRole('button', { name: 'Accept all' })
    expect(all).toHaveLength(1)
    fireEvent.click(all[0]!)
    expect(answers.accept).toHaveBeenCalledWith(LISTS.decide[0]!.lines)
  })

  it('holds Accept and Accept all while one of their lines is out', () => {
    const answers = { answer: vi.fn(), accept: vi.fn(), busy: (address: string) => address.endsWith(':b') }
    render(<ScopeToDecide read={{ state: 'ready', lists: LISTS, retry: vi.fn() }} {...props} answers={answers} />)
    expect((screen.getByRole('button', { name: 'Accept all' }) as HTMLButtonElement).disabled).toBe(true)
    const accepts = within(screen.getByRole('table', { name: 'Add to this project' })).getAllByRole('button', { name: 'Accept' }) as HTMLButtonElement[]
    expect(accepts.map((b) => b.disabled)).toEqual([false, true])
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

  it('says Claude suggested a milestone removed since, with its reason, when that is why none waits (ISSU-6)', () => {
    const line = LISTS.decide[0]!.lines[0]!
    const paused = { ...line, suggestion: { ...line.suggestion!, place: { to: 'issue' as const, project: PROJECT, milestone: 'm-gone' }, waiting: false, milestoneRemoved: true } }
    render(<>{todoStanding(paused, opts).body}</>)
    expect(document.body.textContent).toContain('Claude suggested a milestone that has been removed since. Because of a')
    expect(document.body.textContent).not.toContain('No suggestion waits on it.')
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

  it('offers Accept, then Later and Not doing while it waits, Done and Put back once kept, Put back once turned down, Undo once done', () => {
    const answers = { answer: vi.fn(), accept: vi.fn(), busy: () => false }
    const labels = (line: ScopeLine) => {
      cleanup()
      render(<>{todoStanding(line, { ...opts, answers }).actions}</>)
      return screen.queryAllByRole('button').map((b) => b.textContent)
    }
    expect(labels(LISTS.decide[0]!.lines[0]!)).toEqual(['Accept', 'Later', 'Not doing'])
    // Nobody suggested a place: no Accept, every answer.
    expect(labels(LISTS.decide[2]!.lines[0]!)).toEqual(['Later', 'Not doing'])
    expect(labels(LISTS.later[0]!)).toEqual(['Done', 'Put back'])
    expect(labels({ todo: todo('n', 'Turned down', { status: 'rejected', statusBy: MIKY, statusAt: at(5) }), place: 'not' })).toEqual(['Put back'])
    const done = { todo: todo('o', 'Done one', { status: 'resolved', statusBy: MIKY, statusAt: at(6) }), place: 'done' as const }
    expect(labels(done)).toEqual(['Undo'])
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(answers.answer).toHaveBeenCalledWith(done, 'later')
  })

  it('hides Later when Claude suggested keeping it, and Not doing when it suggested that, since Accept is that answer (SCO-8)', () => {
    const answers = { answer: vi.fn(), accept: vi.fn(), busy: () => false }
    const keep = LISTS.decide[1]!.lines[0]!
    render(<>{todoStanding(keep, { ...opts, answers }).actions}</>)
    expect(screen.queryAllByRole('button').map((b) => b.textContent)).toEqual(['Accept', 'Not doing'])
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
    expect(answers.accept).toHaveBeenCalledWith([keep])
    cleanup()
    render(<>{todoStanding(waiting(todo('t', 'Turn down'), { to: 'turn-down' }), { ...opts, answers }).actions}</>)
    expect(screen.queryAllByRole('button').map((b) => b.textContent)).toEqual(['Accept', 'Later'])
  })

  it('writes Later as Open, Not doing as Rejected, Done as Resolved and Put back as Proposed, accepting only the very move suggested', () => {
    const keep = LISTS.decide[1]!.lines[0]!
    const here = LISTS.decide[0]!.lines[0]!
    expect(moveOf(keep, 'later')).toEqual({ status: 'open', answers: { suggestion: 's-c', marker: 'accepts' } })
    expect(moveOf(keep, 'not')).toEqual({ status: 'rejected', answers: { suggestion: 's-c', marker: 'declines' } })
    expect(moveOf(waiting(todo('t', 'Turn down'), { to: 'turn-down' }), 'not')).toEqual({ status: 'rejected', answers: { suggestion: 's-t', marker: 'accepts' } })
    expect(moveOf(here, 'later')).toEqual({ status: 'open', answers: { suggestion: 's-a', marker: 'declines' } })
    expect(moveOf({ ...keep, suggestion: { ...keep.suggestion!, waiting: false } }, 'later')).toEqual({ status: 'open' })
    expect(moveOf(LISTS.later[0]!, 'done')).toEqual({ status: 'resolved' })
    expect(moveOf(LISTS.later[0]!, 'back')).toEqual({ status: 'proposed' })
  })

  it('draws no answers for someone who may not give one, and holds them while one is out', () => {
    expect(todoStanding(LISTS.later[0]!, opts).actions).toBeUndefined()
    render(<>{todoStanding(LISTS.later[0]!, { ...opts, answers: { answer: vi.fn(), accept: vi.fn(), busy: () => true } }).actions}</>)
    expect(screen.getAllByRole('button').every((b) => (b as HTMLButtonElement).disabled)).toBe(true)
  })

  it('reads Done with who marked it, and Put back with who put it back', () => {
    const done = todoStanding({ todo: todo('o', 'Done one', { status: 'resolved', statusBy: MIKY, statusAt: at(6) }), place: 'done' }, opts)
    expect(done.place).toBe('done')
    render(<>{done.body}</>)
    expect(document.body.textContent).toContain('By Miky')
    cleanup()
    render(<>{todoStanding({ todo: todo('p', 'Back again', { statusBy: MIKY, statusAt: at(7) }), place: 'decide' }, opts).body}</>)
    expect(document.body.textContent).toContain('No suggestion waits on it.Put back by Miky')
  })

  it('says who kept it for Later', () => {
    const standing = todoStanding(LISTS.later[0]!, opts)
    render(<>{standing.body}</>)
    expect(standing.place).toBe('later')
    expect(document.body.textContent).toContain('By Miky')
  })
})

describe('a suggestion into a milestone (ISSU-6)', () => {
  const OTHER = '30850:p:other-project'
  const plan: Record<string, { value: string; label: string }[]> = {
    [PROJECT]: [
      { value: 'm-build', label: '1. Build' },
      { value: 'm-ship', label: '2. Ship' },
    ],
    [OTHER]: [{ value: 'm-polish', label: '1. Polish' }],
  }
  const milestoneLabel = (project: string, id: string) => plan[project]?.find((m) => m.value === id)?.label
  const titled = { ...props, projectTitle: (address: string) => (address === OTHER ? 'Payroll' : undefined), milestoneLabel }
  const intoShip = [waiting(todo('s1', 'Into ship'), { to: 'issue', project: PROJECT, milestone: 'm-ship' }), waiting(todo('s2', 'Also ship'), { to: 'issue', project: PROJECT, milestone: 'm-ship' })]
  const removedLine = (d: string): ScopeLine => ({
    todo: todo(d, `Removed ${d}`),
    place: 'decide',
    suggestion: { id: `s-${d}`, place: { to: 'issue', project: PROJECT, milestone: 'm-gone' }, reason: 'r', by: CLAUDE, at: at(2) * 1000, waiting: false, milestoneRemoved: true },
  })
  const MILESTONE_LISTS: ScopeLists = {
    decide: [
      { id: 'here:m-ship', key: { to: 'here', project: PROJECT, milestone: 'm-ship' }, lines: intoShip },
      { id: `project:${OTHER}:m-polish`, key: { to: 'project', project: OTHER, milestone: 'm-polish' }, lines: [waiting(todo('p1', 'Polish it'), { to: 'issue', project: OTHER, milestone: 'm-polish' })] },
      { id: 'removed', key: { to: 'removed' }, lines: [removedLine('r1'), removedLine('r2')] },
    ],
    later: [],
    not: [],
  }

  it('heads each group with the milestone, naming another project’s, and offers no Accept for one removed since', () => {
    const answers = { answer: vi.fn(), accept: vi.fn(), busy: () => false }
    render(<ScopeToDecide read={{ state: 'ready', lists: MILESTONE_LISTS, retry: vi.fn() }} {...titled} answers={answers} />)
    const acceptIn = (group: string) => within(screen.getByRole('table', { name: group })).queryAllByRole('button', { name: 'Accept' })
    expect([acceptIn('Into 2. Ship').length, acceptIn('Into Payroll · 1. Polish').length, acceptIn('Into a milestone removed since').length]).toEqual([2, 1, 0])
    // Accept all on the milestone's group, none on the removed one's, though it has two lines.
    const all = screen.getAllByRole('button', { name: 'Accept all' })
    expect(all).toHaveLength(1)
    fireEvent.click(all[0]!)
    expect(answers.accept).toHaveBeenCalledWith(intoShip)
  })

  it('says the milestone in the opened To-do’s sentence, and whose it is when another project’s', () => {
    const opts = { project: PROJECT, projectTitle: titled.projectTitle, milestoneLabel, foundIn: props.foundIn, nameOf: () => 'Claude' }
    render(<>{todoStanding(intoShip[0]!, opts).body}</>)
    expect(document.body.textContent).toContain('Claude suggests: Make it an issue in 2. Ship.')
    cleanup()
    render(<>{todoStanding(MILESTONE_LISTS.decide[1]!.lines[0]!, opts).body}</>)
    expect(document.body.textContent).toContain('Claude suggests: Make it an issue in Payroll, 1. Polish.')
  })

  it('a suggestion read after the line opened starts the picker on its milestone, but never replaces a pick made before it', async () => {
    const make = vi.fn()
    const issue = { here: { addr: PROJECT, title: 'This project' }, projects: [{ value: PROJECT, label: 'This project' }], milestones: (p: string) => plan[p] ?? [], make, makeInNew: vi.fn() }
    const answers = { answer: vi.fn(), accept: vi.fn(), busy: () => false, issue }
    const { suggestion: _read, ...unread } = intoShip[0]!
    const actions = (line: ScopeLine) =>
      todoStanding(line, { project: PROJECT, projectTitle: titled.projectTitle, milestoneLabel, foundIn: props.foundIn, nameOf: () => 'Claude', answers }).actions
    const view = render(<>{actions(unread)}</>)
    expect(screen.getByRole('combobox', { name: 'Milestone' }).textContent).toContain('No milestone')
    view.rerender(<>{actions(intoShip[0]!)}</>)
    expect(screen.getByRole('combobox', { name: 'Milestone' }).textContent).toContain('2. Ship')
    view.unmount()

    // The project's milestones read after the suggestion: the picker still starts on the suggested one.
    let known: typeof plan = {}
    issue.milestones = (p: string) => known[p] ?? []
    const late = render(<>{actions(intoShip[0]!)}</>)
    expect(screen.queryByRole('combobox', { name: 'Milestone' })).toBeNull()
    known = plan
    late.rerender(<>{actions(intoShip[0]!)}</>)
    expect(screen.getByRole('combobox', { name: 'Milestone' }).textContent).toContain('2. Ship')
    late.unmount()
    issue.milestones = (p: string) => plan[p] ?? []

    const picked = render(<>{actions(unread)}</>)
    await userEvent.click(screen.getByRole('combobox', { name: 'Milestone' }))
    await userEvent.click(await screen.findByRole('option', { name: '1. Build' }))
    picked.rerender(<>{actions(intoShip[0]!)}</>)
    expect(screen.getByRole('combobox', { name: 'Milestone' }).textContent).toContain('1. Build')
    fireEvent.click(screen.getByRole('button', { name: 'Make it an issue' }))
    expect(make).toHaveBeenLastCalledWith(intoShip[0], PROJECT, 'm-build')
  })

  it('Make it an issue starts on the suggested milestone, another project starts it on No milestone, and the pick is what is made', async () => {
    const make = vi.fn()
    const answers = {
      answer: vi.fn(),
      accept: vi.fn(),
      busy: () => false,
      issue: {
        here: { addr: PROJECT, title: 'This project' },
        projects: [
          { value: PROJECT, label: 'This project' },
          { value: OTHER, label: 'Payroll' },
        ],
        milestones: (p: string) => plan[p] ?? [],
        make,
        makeInNew: vi.fn(),
      },
    }
    render(<>{todoStanding(intoShip[0]!, { project: PROJECT, projectTitle: titled.projectTitle, milestoneLabel, foundIn: props.foundIn, nameOf: () => 'Claude', answers }).actions}</>)
    expect(screen.getByRole('combobox', { name: 'Milestone' }).textContent).toContain('2. Ship')
    fireEvent.click(screen.getByRole('button', { name: 'Make it an issue' }))
    expect(make).toHaveBeenLastCalledWith(intoShip[0], PROJECT, 'm-ship')

    await userEvent.click(screen.getByRole('combobox', { name: 'Project' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Payroll' }))
    expect(screen.getByRole('combobox', { name: 'Milestone' }).textContent).toContain('No milestone')
    fireEvent.click(screen.getByRole('button', { name: 'Make it an issue' }))
    expect(make).toHaveBeenLastCalledWith(intoShip[0], OTHER, '')

    await userEvent.click(screen.getByRole('combobox', { name: 'Milestone' }))
    await userEvent.click(await screen.findByRole('option', { name: '1. Polish' }))
    fireEvent.click(screen.getByRole('button', { name: 'Make it an issue' }))
    expect(make).toHaveBeenLastCalledWith(intoShip[0], OTHER, 'm-polish')
  })

  it('accepts a milestone suggestion only in that milestone, and a project-only one in any milestone of it', () => {
    const line = intoShip[0]!
    const here = { addr: PROJECT, title: 'This project' }
    expect(issueAnswerOf(line, here, 'm-ship')).toEqual({ suggestion: line.suggestion!.id, marker: 'accepts' })
    expect(issueAnswerOf(line, here, 'm-build')?.marker).toBe('declines')
    expect(issueAnswerOf(line, here, '')?.marker).toBe('declines')
    // Claude named only the project: picking one of its milestones fills that in, it does not overrule it.
    const projectOnly = waiting(todo('p1', 'Project only'), { to: 'issue', project: PROJECT })
    expect(issueAnswerOf(projectOnly, here, 'm-ship')?.marker).toBe('accepts')
    expect(issueAnswerOf(projectOnly, here, '')?.marker).toBe('accepts')
  })
})
