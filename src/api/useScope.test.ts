// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { buildDecline, buildSuggestion, suggestionOf, todoAnswer, type TodoPlace } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'

vi.mock('./store', () => ({ relay: { queryAll: vi.fn() } }))

import { renderHook, waitFor } from '@testing-library/react'
import { relay } from './store'
import { cannotTakeIn, scopeLists, useScope } from './useScope'
import type { JournalEntry } from './useJournal'

/*
 * Scope to decide (SCO-5): where each To-do stands, and the group the suggestion waiting on it puts it in, read with
 * interop's own suggestion reader over signed-shaped events, as the relay hands them back.
 */

const CLAUDE = 'c'.repeat(64)
const MIKY = 'a'.repeat(64)
const TEAM = 'team-1'
const PROJECT = '30850:p:this-project'
const OTHER = '30850:p:other-project'
const GONE = '30850:p:archived-project'
const people = new Set([MIKY])
const isPerson = (key: string) => people.has(key)
const parentGone = (address: string) => address === GONE

let n = 0
const signed = (event: object): SignedEvent => ({ ...(event as SignedEvent), id: (++n).toString(16).padStart(64, '0'), sig: '0'.repeat(128) })

const todo = (d: string, createdAt: number, extra: Partial<JournalEntry> = {}): JournalEntry => ({
  address: `30852:${CLAUDE}:${d}`,
  d,
  author: CLAUDE,
  team: TEAM,
  word: 'todo',
  title: d,
  status: 'proposed',
  about: 'issue-1',
  why: '',
  createdAt,
  heads: new Map(),
  ...extra,
})

const suggest = (t: JournalEntry, place: TodoPlace, at: number, by = CLAUDE): SignedEvent => {
  const built = buildSuggestion({
    pubkey: by,
    file: { address: t.address, id: t.d, type: 'osnova.highlight', team: TEAM },
    answer: todoAnswer(place, { statusHead: '', formHead: '' }),
    reason: `why ${t.d}`,
    createdAtMs: at * 1000,
  })
  if (typeof built === 'string') throw new Error(built)
  return signed(built)
}

const decline = (s: SignedEvent, by: string, at: number): SignedEvent => signed(buildDecline({ pubkey: by, suggestion: suggestionOf(s)!, createdAtMs: at * 1000 }))

const lists = (todos: JournalEntry[], events: SignedEvent[]) => scopeLists(todos, events, { project: PROJECT, isPerson, parentGone })
const headings = (todos: JournalEntry[], events: SignedEvent[]) => lists(todos, events).decide.map((g) => [g.id, g.lines.map((l) => l.todo.d)])

describe('useScope after an answer (SCO-6)', () => {
  it('moves the answered line as soon as the Journal reads it back, before the suggestions are read again', async () => {
    const queryAll = vi.mocked(relay.queryAll)
    queryAll.mockResolvedValueOnce([])
    const waitingOne = todo('a', 1)
    const journal = (todos: JournalEntry[]) => ({ state: 'ready' as const, entries: [], todos, retry: () => undefined })
    const opts = { project: PROJECT, isPerson, parentGone }
    const { result, rerender } = renderHook(({ j }) => useScope(j, opts), { initialProps: { j: journal([waitingOne]) } })
    await waitFor(() => expect(result.current.state).toBe('ready'))
    // The next suggestions read never answers: only the Journal's read says the line was kept.
    queryAll.mockReturnValue(new Promise(() => undefined))
    rerender({ j: journal([{ ...waitingOne, status: 'open', statusBy: MIKY, statusAt: 2, heads: new Map([['status', 'change-1']]) }]) })
    const read = result.current
    expect(read.state === 'ready' && [read.lists.decide.length, read.lists.later.map((l) => l.todo.d)]).toEqual([0, ['a']])
  })
})

describe('scopeLists', () => {
  it('groups waiting To-dos by the move suggested, in the story’s order, newest first in each group', () => {
    const here1 = todo('here-old', 100)
    const here2 = todo('here-new', 300)
    const other = todo('other', 200)
    const fresh = todo('fresh', 200)
    const later = todo('later', 200)
    const not = todo('not', 200)
    const events = [
      suggest(here1, { to: 'issue', project: PROJECT }, 101),
      suggest(here2, { to: 'issue', project: PROJECT }, 301),
      suggest(not, { to: 'turn-down' }, 201),
      suggest(later, { to: 'keep' }, 201),
      suggest(fresh, { to: 'new-project', title: 'Later carried' }, 201),
      suggest(other, { to: 'issue', project: OTHER }, 201),
    ]
    expect(headings([not, later, here1, fresh, other, here2], events)).toEqual([
      ['here', ['here-new', 'here-old']],
      [`project:${OTHER}`, ['other']],
      ['new:Later carried', ['fresh']],
      ['keep', ['later']],
      ['turn-down', ['not']],
    ])
  })

  it('puts a To-do nobody suggested a place for in a last group, No suggestion (Miky, SCO-5 kickoff)', () => {
    const plain = todo('plain', 500)
    const placed = todo('placed', 100)
    expect(headings([plain, placed], [suggest(placed, { to: 'keep' }, 101)])).toEqual([
      ['keep', ['placed']],
      ['none', ['plain']],
    ])
  })

  it('moves a To-do whose suggestion a person turned down to No suggestion, keeping what was suggested', () => {
    const t = todo('declined', 100)
    const s = suggest(t, { to: 'keep' }, 101)
    const out = lists([t], [s, decline(s, MIKY, 102)])
    expect(out.decide.map((g) => g.id)).toEqual(['none'])
    expect(out.decide[0]!.lines[0]!.suggestion?.waiting).toBe(false)
  })

  it('keeps a suggestion an agent turned down waiting: in our workspace only a person answers', () => {
    const t = todo('agent-declined', 100)
    const s = suggest(t, { to: 'keep' }, 101)
    expect(headings([t], [s, decline(s, CLAUDE, 102)])).toEqual([['keep', ['agent-declined']]])
  })

  it('lapses a suggestion for a project that can no longer take it, so the line waits with none', () => {
    const t = todo('gone', 100)
    expect(headings([t], [suggest(t, { to: 'issue', project: GONE }, 101)])).toEqual([['none', ['gone']]])
  })

  it('measures whether a project can take a To-do against the To-do’s team, not the project being looked at', () => {
    // This project sits in an older Folder of its own; the project suggested is in the To-do's team.
    const cannotTake = cannotTakeIn([
      { addr: PROJECT, contentFolder: 'this-projects-own-folder' },
      { addr: OTHER, contentFolder: TEAM },
    ])
    const ours = todo('ours', 100)
    const theirs = todo('theirs', 100, { team: 'team-2' })
    const out = scopeLists([ours, theirs], [suggest(ours, { to: 'issue', project: OTHER }, 101), suggest(theirs, { to: 'issue', project: OTHER }, 101)], {
      project: PROJECT,
      isPerson,
      parentGone: cannotTake,
    })
    const groupOf = (d: string) => out.decide.find((g) => g.lines.some((l) => l.todo.d === d))?.id
    expect(groupOf('ours')).not.toBe('none')
    // A To-do from another team cannot become an issue here: a convert never changes the team.
    expect(groupOf('theirs')).toBe('none')
  })

  it('groups by the newest waiting suggestion when several wait', () => {
    const t = todo('two', 100)
    expect(headings([t], [suggest(t, { to: 'keep' }, 101, CLAUDE), suggest(t, { to: 'turn-down' }, 105, MIKY)])).toEqual([['turn-down', ['two']]])
  })

  it('lists a person’s Open as Later and a person’s Rejected as Not doing, an agent’s as still waiting, and a Resolved one nowhere', () => {
    const kept = todo('kept', 100, { status: 'open', statusBy: MIKY })
    const refused = todo('refused', 100, { status: 'rejected', statusBy: MIKY })
    const agentKept = todo('agent-kept', 100, { status: 'open', statusBy: CLAUDE })
    const done = todo('done', 100, { status: 'resolved', statusBy: MIKY })
    const out = lists([kept, refused, agentKept, done], [])
    expect(out.later.map((l) => l.todo.d)).toEqual(['kept'])
    expect(out.not.map((l) => l.todo.d)).toEqual(['refused'])
    expect(out.decide.flatMap((g) => g.lines.map((l) => l.todo.d))).toEqual(['agent-kept'])
  })

  it('keeps a To-do an agent marked Resolved waiting: only a person’s Resolved takes it off the lists', () => {
    const agentDone = todo('agent-done', 100, { status: 'resolved', statusBy: CLAUDE })
    const out = lists([agentDone], [])
    expect(out.decide.flatMap((g) => g.lines.map((l) => l.todo.d))).toEqual(['agent-done'])
  })
})
