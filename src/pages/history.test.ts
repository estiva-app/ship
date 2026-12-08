/**
 * A project's History (ONE-6): its own changes, newest first, in words, as an issue's are. It feeds the History
 * section of the Overview panel and "Edited … ago" over the page (step 4); nothing draws it yet.
 */
import { describe, expect, it } from 'vitest'
import type { Change, DirectoryView, FolderState } from '@/api'
import { PROJECT_STATUSES } from '@/nostr/kinds'
import type { SignedEvent } from '@estiva-app/protocol'
import { readState } from '@/nostr/read'
import { editedFor, historyFor, withChangesOf } from './history'

const PROJECT = `30850:${'a'.repeat(64)}:the-project`
const OTHER = `30850:${'a'.repeat(64)}:another`
const AUTHOR = 'b'.repeat(64)
const LEAD = 'c'.repeat(64)

let seq = 0
const change = (field: string, value: string, target = PROJECT): Change => ({
  id: `change-${++seq}`,
  author: AUTHOR,
  createdAt: 1_700_000_000 + seq,
  target,
  field,
  value,
  format: 'marker',
  note: '',
})

const AGENT = 'd'.repeat(64)
const directory = {
  nameOf: (pubkey: string) => (pubkey === LEAD ? 'Ana Duarte' : 'Miky'),
  personOf: (pubkey: string) => (pubkey === AGENT ? { name: 'Claude (steered by Miky)', bot: true } : { name: pubkey === LEAD ? 'Ana Duarte' : 'Miky' }),
} as unknown as DirectoryView

const history = (activity: Change[]) => historyFor(PROJECT, { activity, projects: [] } as unknown as FolderState, directory, PROJECT_STATUSES)

describe("a project's History", () => {
  it('says its status in the project’s own words, newest first, and only its own changes', () => {
    const entries = history([change('status', 'planned'), change('status', 'completed', OTHER), change('status', 'completed')])
    expect(entries.map((entry) => entry.text)).toEqual(['set status to Completed', 'set status to Planned'])
    // The newest is what "Edited … ago" says.
    expect(entries[0]!.at).toBe(1_700_000_000 + seq)
  })

  it("says why under an agent's change, once for a change that set several fields, and leaves out a person's action label", () => {
    const convert = { ...change('form', `30851:${AUTHOR}:x`), author: AGENT, note: 'Miky asked to make it an issue: said in a Claude session' }
    const entries = history([{ ...change('status', 'planned'), note: 'Status → planned' }, convert, { ...convert, field: 'assignee', value: LEAD }])
    expect(entries.map((entry) => [entry.text, entry.note])).toEqual([
      ['assigned Ana Duarte', undefined],
      ['made it an issue', 'Miky asked to make it an issue: said in a Claude session'],
      ['set status to Planned', undefined],
    ])
  })

  it("says an archive's resolution under it, whoever archived it, and never the old placeholder", () => {
    const entries = history([{ ...change('archived', 'true'), note: 'archived' }, { ...change('archived', ''), note: '' }, { ...change('archived', 'true'), note: 'Shipped in 0.45' }])
    expect(entries.map((entry) => entry.note)).toEqual(['Shipped in 0.45', undefined, undefined])
  })

  it("leaves out an agent's note that only says the change again", () => {
    const entries = history([{ ...change('status', 'completed'), author: AGENT, note: 'Status → completed' }, { ...change('title', 'New'), author: AGENT, note: 'Rename' }])
    expect(entries.map((entry) => entry.note)).toEqual([undefined, undefined])
  })

  it('names the lead it was given, and the one it took away', () => {
    expect(history([change('lead', LEAD), change('lead', '')]).map((entry) => entry.text)).toEqual(['removed Ana Duarte as the lead', 'made Ana Duarte the lead'])
  })
})

describe("a project's milestones in its History (ISSU-4)", () => {
  /** One change setting several fields: the fold lists each field it sets under the one change's id. */
  const together = (...sets: [string, string][]): Change[] => {
    const first = change(sets[0]![0], sets[0]![1])
    return sets.map(([field, value]) => ({ ...first, field, value }))
  }
  const lines = (activity: Change[]) => history(activity).map((entry) => entry.text).reverse()

  it('says each add, rename, note, removal and put-back as one line naming the milestone, never its id', () => {
    expect(
      lines([
        ...together(['milestones:m1', 'true'], ['milestone-name:m1', 'Prototype'], ['milestone-note:m1', 'Miky judges it']),
        change('milestone-name:m1', 'The prototype'),
        change('milestone-note:m1', 'Miky judges it on a link'),
        change('milestone-note:m1', ''),
        change('milestones:m1', 'false'),
        change('milestones:m1', 'true'),
      ]),
    ).toEqual([
      'added milestone “Prototype”',
      'renamed milestone “Prototype” to “The prototype”',
      'changed the note of milestone “The prototype”',
      'removed the note of milestone “The prototype”',
      'removed milestone “The prototype”',
      'put back milestone “The prototype”',
    ])
  })

  it('says a move as one line naming the one moved, even when the change places the milestones it passed', () => {
    const add = (id: string, name: string) => together([`milestones:${id}`, 'true'], [`milestone-name:${id}`, name])
    // m3 dragged above m2: m1 and m2 had no place yet, so the one change places m1, then m3 (placesForMove's order).
    const first = together(['milestone-order:m1', 'a0'], ['milestone-order:m3', 'a1'])
    // m2 later moved first: it alone.
    const second = change('milestone-order:m2', 'Zz')
    // Two neighbours swapped in one change, One moved past Three: either left out gives the same order; the last placed is named.
    const third = together(['milestone-order:m3', 'a2'], ['milestone-order:m1', 'a3'])
    expect(lines([...add('m1', 'One'), ...add('m2', 'Two'), ...add('m3', 'Three'), ...first, second, ...third])).toEqual([
      'added milestone “One”',
      'added milestone “Two”',
      'added milestone “Three”',
      'moved milestone “Three”',
      'moved milestone “Two”',
      'moved milestone “One”',
    ])
  })

  it('names the one moved when a milestone it passed has an old place that no longer counts (seen on production, ISSU-4)', () => {
    const add = (id: string, name: string) => together([`milestones:${id}`, 'true'], [`milestone-name:${id}`, name])
    // Old was placed, removed and put back: its place is older than its listing, so it is unplaced, last but one.
    const history = [...add('m1', 'First'), change('milestone-order:m1', 'a0'), ...add('m2', 'Old'), change('milestone-order:m2', 'a1'), change('milestones:m2', 'false'), change('milestones:m2', 'true'), ...add('m3', 'New')]
    // New moved up, right after First: the change places Old, the unplaced one it passed (now below New), then New.
    expect(lines([...history, ...together(['milestone-order:m2', 'a1'], ['milestone-order:m3', 'a0V'])]).at(-1)).toBe('moved milestone “New”')
  })

  it('says a removal that also wrote places, and the put-back that wrote it again, as one line each (ISSU-9)', () => {
    const add = (id: string, name: string) => together([`milestones:${id}`, 'true'], [`milestone-name:${id}`, name])
    // Neither was ever moved: removing Two places One and Two in the same change, so a put-back lands where it was.
    const remove = together(['milestones:m2', 'false'], ['milestone-order:m1', 'a0'], ['milestone-order:m2', 'a1'])
    const putBack = together(['milestones:m2', 'true'], ['milestone-order:m2', 'a1'])
    expect(lines([...add('m1', 'One'), ...add('m2', 'Two'), ...remove, ...putBack])).toEqual([
      'added milestone “One”',
      'added milestone “Two”',
      'removed milestone “Two”',
      'put back milestone “Two”',
    ])
  })

  it('still says a reorder signed beside a removal, when the places change the order of the others', () => {
    const add = (id: string, name: string) => together([`milestones:${id}`, 'true'], [`milestone-name:${id}`, name])
    // Another app removes One and, in the same change, swaps Two and Three: neighbours swapped, the last placed is named.
    const removeAndMove = together(['milestones:m1', 'false'], ['milestone-order:m3', 'a0'], ['milestone-order:m2', 'a1'])
    expect(lines([...add('m1', 'One'), ...add('m2', 'Two'), ...add('m3', 'Three'), ...removeAndMove]).slice(3)).toEqual(['removed milestone “One”', 'moved milestone “Two”'])
  })

  it('says an add that also gave it a place as the add alone', () => {
    expect(lines(together(['milestones:m1', 'true'], ['milestone-name:m1', 'First'], ['milestone-order:m1', 'a0']))).toEqual(['added milestone “First”'])
  })
})

describe("an issue's milestone in its History (ISSU-5)", () => {
  const ISSUE = `30851:${'a'.repeat(64)}:the-issue`
  const plan = [
    { addr: PROJECT, title: 'The project', milestones: [{ id: 'm1', number: 1, name: 'Shared package' }, { id: 'm2', number: 2, name: 'Ship reads it' }] },
    { addr: OTHER, title: 'Another' },
  ]
  const lines = (activity: Change[]) =>
    historyFor(ISSUE, { activity, projects: plan } as unknown as FolderState, directory)
      .map((entry) => entry.text)
      .reverse()

  it('names the milestone it was put in and the one it was taken out of, as the plan numbers them, never an id', () => {
    expect(lines([change('milestone', 'm2', ISSUE), change('milestone', '', ISSUE), change('milestone', 'gone', ISSUE), change('milestone', '', ISSUE)])).toEqual([
      'moved it to milestone 2. Ship reads it',
      'took it out of milestone 2. Ship reads it',
      'moved it to a milestone since removed',
      'took it out of its milestone',
    ])
  })

  it('says a move to another project that empties its milestone, written as one change, as the move alone', () => {
    const move = change('project', OTHER, ISSUE)
    expect(lines([change('milestone', 'm1', ISSUE), move, { ...move, field: 'milestone', value: '' }])).toEqual(['moved it to milestone 1. Shared package', 'moved it to Another'])
  })
})

describe('"Edited … ago" over a page (ONE-6, step 4a)', () => {
  const NOW = Math.floor(Date.now() / 1000)
  const at = (field: string, value: string, secondsAgo: number, author = AUTHOR): Change => ({ ...change(field, value), createdAt: NOW - secondsAgo, author })
  const edited = (activity: Change[]) =>
    editedFor(PROJECT, { activity, projects: [] } as unknown as FolderState, directory, { at: NOW - 86400 * 2, by: LEAD })

  it('says its newest change, and who made it and exactly when under the pointer', () => {
    const time = edited([at('title', 'Old', 7200), at('status', 'completed', 3 * 3600 - 7200)])
    expect(time.label).toBe('Edited 1h ago')
    expect(time.exact).toMatch(/^Edited by Miky · /)
  })

  it('leaves out who follows it: a join is not an edit, as the issues table’s Updated has it (SHI-31)', () => {
    expect(edited([at('title', 'Old', 7200), at(`member:${LEAD}`, 'true', 60, LEAD)]).label).toBe('Edited 2h ago')
  })

  it('a file not changed since it was made says when it was made, and by whom', () => {
    const time = edited([at(`member:${LEAD}`, 'true', 60, LEAD)])
    expect(time.label).toBe('Created 2d ago')
    expect(time.exact).toMatch(/^Created by Ana Duarte · /)
  })
})

describe("a project's History read by its page, where projects are read by their fields (ALO-5)", () => {
  const FOLDER = 'f'.repeat(32)
  const wire = (id: string, field: string, value: string, h: string): SignedEvent =>
    ({ id: id.padEnd(64, '0'), kind: 1851, pubkey: AUTHOR, created_at: 1_700_000_100, content: '', sig: '0'.repeat(128), tags: [['a', PROJECT], ['field', field], ['value', value], ['h', h]] }) as SignedEvent

  const root = (kind: number, d: string, tags: string[][] = []): SignedEvent =>
    ({ id: `root-${d}`.padEnd(64, '0'), kind, pubkey: 'a'.repeat(64), created_at: 1_700_000_000, content: '', sig: '0'.repeat(128), tags: [['d', d], ['title', d], ['h', FOLDER], ...tags] }) as SignedEvent

  it('leaves out a change to it filed in another team, as the shared read does', () => {
    const state = readState([root(30850, 'the-project')])
    const own = withChangesOf(state.projects[0]!, state, [wire('a1', 'title', 'Real', FOLDER), wire('a2', 'title', 'Planted', 'e'.repeat(32))])
    expect(historyFor(PROJECT, own, directory, PROJECT_STATUSES).map((entry) => entry.text)).toEqual(['renamed it to "Real"'])
  })

  it('an issue no list holds, such as a deleted one opened by its link, still shows its every change', () => {
    const ISSUE = `30851:${'a'.repeat(64)}:gone`
    const [issue] = readState([root(30851, 'gone')]).issues
    const onIssue = (id: string, field: string, value: string) => ({ ...wire(id, field, value, FOLDER), tags: [['a', ISSUE], ['field', field], ['value', value], ['h', FOLDER]] }) as SignedEvent
    // The page's state lists no issue: a deleted one is held apart from the lists (`deletedIssues`).
    const own = withChangesOf(issue!, { activity: [], projects: [], issues: [], conversations: [] } as FolderState, [onIssue('b1', 'status', 'done'), onIssue('b2', 'deleted', 'true')])
    expect(historyFor(ISSUE, own, directory).map((entry) => entry.text)).toEqual(['set deleted to true', 'set status to Done'])
  })
})
