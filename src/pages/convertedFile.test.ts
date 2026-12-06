/**
 * ATO-4: an issue converted from a To-do (SPEC §6.15). The convert is written on the To-do's address, so its title
 * and project carry the To-do's `a`; what was said on the To-do is the issue's; and its History says it was made an
 * issue. Read as Ship reads a team's events (`readState`), from the events a relay hands back.
 */
import { describe, expect, it } from 'vitest'
import type { SignedEvent } from '@estiva-app/protocol'
import type { DirectoryView } from '@/api'
import { historyFor, withChangesOf } from '@/pages/history'
import { topicReadMarkers } from '@/lib/readMarkers'
import { readState } from '@/nostr/read'
import { anchorIndex, commentsOn, commentsOnForms } from '@/nostr/references'

const ME = 'a'.repeat(64)
const STRANGER = 'c'.repeat(64)
const TEAM = 'ffffffff-0000-0000-0000-000000000000'
const X = 'ad9513e6-773e-4912-a477-b00935132d85'
const TODO = `30852:${ME}:${X}`
const ISSUE = `30851:${ME}:${X}`
const PROJECT = `30850:${ME}:30275460-ab53-4b0d-8967-75425565e2bd`

let seq = 0
const event = (kind: number, tags: string[][], extra: Partial<SignedEvent> = {}): SignedEvent =>
  ({ id: `${++seq}`.padStart(64, '0'), pubkey: ME, created_at: 1_700_000_000 + seq, kind, tags: [...tags, ['h', TEAM]], content: '', sig: '0'.repeat(128), ...extra }) as SignedEvent

const todo = event(30852, [['d', X], ['k', 'osnova.highlight'], ['set', 'title', 'Show the empty state'], ['set', 'word', 'todo']])
const project = event(30850, [['d', PROJECT.split(':')[2]!], ['title', 'Issues page']])
const issue = event(30851, [['d', X]])
const convert = event(1851, [['a', TODO], ['O', X], ['K', 'osnova.highlight'], ['set', 'form', ISSUE, todo.id], ['set', 'title', 'Show the empty state', todo.id], ['set', 'project', PROJECT, todo.id], ['set', 'status', 'todo', todo.id]])
const comment = (on: string, content: string, pubkey = ME) =>
  event(1111, [['A', on], ['K', on.split(':')[0]!], ['O', X], ['a', on], ['k', on.split(':')[0]!], ['o', X]], { content, pubkey })
const onTodo = comment(TODO, 'Do this first.')
const onIssue = comment(ISSUE, 'Picked it up.')
const events = [project, todo, issue, convert, onTodo, onIssue]

describe('an issue converted from a To-do (ATO-4)', () => {
  const state = readState(events)
  const converted = state.issues.find((i) => i.id === X)!

  it('is the issue, with the title and project the convert gave it, and knows the To-do it was', () => {
    expect(converted.addr).toBe(ISSUE)
    expect(converted.title).toBe('Show the empty state')
    expect(converted.projectAddr).toBe(PROJECT)
    expect(converted.forms).toEqual([ISSUE, TODO])
  })

  it('shows what was said on the To-do beside what is said on the issue', () => {
    const shown = commentsOnForms(state.conversations, converted.forms!, anchorIndex(events)).map((c) => c.root.id)
    expect(shown.sort()).toEqual([onIssue.id, onTodo.id].sort())
    // The issue's address alone drops the To-do's: why the page asks every form.
    expect(commentsOn(state.conversations, ISSUE, anchorIndex(events)).map((c) => c.root.id)).toEqual([onIssue.id])
  })

  it("does not take a comment on somebody else's file that shares the id", () => {
    const theirs = comment(`30852:${STRANGER}:${X}`, 'Not yours.', STRANGER)
    const all = [...events, theirs]
    const shown = commentsOnForms(readState(all).conversations, converted.forms!, anchorIndex(all)).map((c) => c.root.id)
    expect(shown).not.toContain(theirs.id)
  })

  it('says in its History that it was made an issue, and under which project', () => {
    const directory = { nameOf: () => 'QA-1', personOf: () => ({ name: 'QA-1' }) } as unknown as DirectoryView
    const about = event(1851, [['a', ISSUE], ['O', X], ['K', 'osnova.issue'], ['set', 'about', PROJECT.split(':')[2]!, convert.id]])
    const own = withChangesOf(converted, state, [convert, about])
    const lines = historyFor(ISSUE, own, directory).map((entry) => entry.text)
    expect(lines).toContain('made it an issue')
    expect(lines).toContain('put it under Issues page')
  })

  it('a To-do turned back from an issue is marked read under its id too, as the issue was, and a To-do that never converted under its address alone', () => {
    expect(topicReadMarkers({ address: TODO, forms: [TODO, ISSUE] }).sort()).toEqual([TODO, `file:${X}`].sort())
    expect(topicReadMarkers({ address: TODO })).toEqual([TODO])
  })

  it('names the issue a To-do was about in its History, not "a file you can’t see"', () => {
    const directory = { nameOf: () => 'QA-1', personOf: () => ({ name: 'QA-1' }) } as unknown as DirectoryView
    const PARENT = '5b7c9d1e-2f3a-4b5c-8d6e-7f8091a2b3c4'
    const parent = event(30851, [['d', PARENT], ['title', 'Sign-in page'], ['project', PROJECT]])
    const withParent = readState([...events, parent])
    const about = event(1851, [['a', ISSUE], ['O', X], ['K', 'osnova.issue'], ['set', 'about', PARENT, convert.id]])
    const own = withChangesOf(withParent.issues.find((i) => i.id === X)!, withParent, [convert, about])
    expect(historyFor(ISSUE, own, directory).map((entry) => entry.text)).toContain('put it under Sign-in page')
  })

  it('a file that never converted has no other form', () => {
    const plain = event(30851, [['d', '0f7d2c1e-2b0a-4a25-9a2a-1a2b3c4d5e6f'], ['title', 'Plain']])
    expect(readState([plain]).issues[0]!.forms).toBeUndefined()
  })
})

describe('a person makes Claude’s To-do an issue (SCO-7)', () => {
  const CLAUDE = 'b'.repeat(64)
  const Y = '7d0b1c2e-3f4a-4b5c-9d6e-0f1a2b3c4d5e'
  const theirTodo = `30852:${CLAUDE}:${Y}`
  const mine = `30851:${ME}:${Y}`
  const written = event(30852, [['d', Y], ['k', 'osnova.highlight'], ['set', 'title', 'Show the empty state'], ['set', 'word', 'todo']], { pubkey: CLAUDE })
  const said = event(1851, [['a', theirTodo], ['O', Y], ['K', 'osnova.highlight'], ['set', 'about', PROJECT.split(':')[2]!, written.id]], { pubkey: CLAUDE })
  const form = event(30851, [['d', Y]])
  // As Ship writes it: every value an issue shows, the title and status the To-do already had among them.
  const made = event(1851, [['a', theirTodo], ['O', Y], ['K', 'osnova.highlight'], ['set', 'form', mine, written.id], ['set', 'title', 'Show the empty state', written.id], ['set', 'status', 'todo', written.id], ['set', 'project', PROJECT, written.id], ['set', 'ref', 'ISS-4', written.id], ['A', PROJECT], ['stage', 'status', 'open']])
  const all = [project, written, said, form, made]
  const directory = { nameOf: (key: string) => (key === CLAUDE ? 'Claude' : 'QA-1'), personOf: (key: string) => (key === CLAUDE ? { name: 'Claude', bot: true } : { name: 'QA-1' }) } as unknown as DirectoryView

  it('reads as written by Claude, who wrote the To-do, not by the person who made it an issue (SPEC §6.15)', () => {
    const issue = readState(all).issues.find((i) => i.id === Y)!
    expect(issue.addr).toBe(mine)
    expect(issue.author).toBe(CLAUDE)
  })

  it('says once that QA-1 made it an issue: no "renamed it from X to X", no status or ref line beside it', () => {
    const state = readState(all)
    const issue = state.issues.find((i) => i.id === Y)!
    const lines = historyFor(mine, withChangesOf(issue, state, [said, made]), directory).map((entry) => `${entry.by.name} ${entry.text}`)
    // Newest first; the one change's two lines in the order it names them, read back to front.
    expect(lines).toEqual(['QA-1 moved it to Issues page', 'QA-1 made it an issue', 'Claude put it under Issues page'])
  })

  it('an issue someone wrote, made a To-do by another member and back, still reads as written by its writer', () => {
    const Z = '1e2d3c4b-5a69-4788-9a0b-1c2d3e4f5a6b'
    const MALLORY = 'e'.repeat(64)
    const theirs = `30851:${CLAUDE}:${Z}`
    const planted = `30852:${MALLORY}:${Z}`
    const wrote = event(30851, [['d', Z], ['title', 'Real issue']], { pubkey: CLAUDE })
    const added = event(30852, [['d', Z]], { pubkey: MALLORY })
    const away = event(1851, [['a', theirs], ['O', Z], ['K', 'osnova.issue'], ['set', 'form', planted, wrote.id]], { pubkey: MALLORY })
    const back = event(1851, [['a', planted], ['O', Z], ['K', 'osnova.highlight'], ['set', 'form', theirs, added.id]], { pubkey: MALLORY })
    const issue = readState([wrote, added, away, back]).issues.find((i) => i.id === Z)!
    expect(issue.author).toBe(CLAUDE)
  })

  it('a rename written inside the convert keeps its line beside "made it an issue"', () => {
    // Its title as a change before (one written with the To-do is not a change, so History cannot say what it was).
    const titled = event(1851, [['a', theirTodo], ['O', Y], ['K', 'osnova.highlight'], ['set', 'title', 'Show the empty state', written.id]], { pubkey: CLAUDE })
    const renamed = { ...made, id: 'f'.repeat(64), created_at: titled.created_at + 1, tags: made.tags.map((t) => (t[1] === 'title' ? ['set', 'title', 'Draw the empty state', titled.id] : t)) } as SignedEvent
    const state = readState([project, written, said, titled, form, renamed])
    const issue = state.issues.find((i) => i.id === Y)!
    const lines = historyFor(mine, withChangesOf(issue, state, [said, titled, renamed]), directory).map((entry) => entry.text)
    expect(lines).toContain('renamed it from "Show the empty state" to "Draw the empty state"')
    expect(lines).toContain('made it an issue')
  })

  it('a later rename still says what it was renamed from', () => {
    const state = readState(all)
    const issue = state.issues.find((i) => i.id === Y)!
    const rename = event(1851, [['a', mine], ['O', Y], ['K', 'osnova.issue'], ['set', 'title', 'Draw the empty state', made.id]])
    const lines = historyFor(mine, withChangesOf(issue, state, [said, made, rename]), directory).map((entry) => entry.text)
    expect(lines[0]).toBe('renamed it from "Show the empty state" to "Draw the empty state"')
  })

  it('turned back, it says it was made a To-do again, and no "set status to Proposed"', () => {
    // The turn-back's lines, as a page holding the file's changes lists them.
    const line = (field: string, value: string) => ({ id: 'back', author: ME, createdAt: 1_800_000_000, target: mine, field, value, format: 'marker', note: 'Undo' })
    const activity = [line('form', theirTodo), line('title', 'Show the empty state'), line('status', 'proposed')]
    const texts = historyFor(mine, { ...readState(all), activity } as never, directory).map((entry) => entry.text)
    expect(texts).toEqual(['made it a To-do'])
  })
})

describe('a file that never converted, read alone', () => {
  it('has no other form', () => {
    const plain = event(30851, [['d', '0f7d2c1e-2b0a-4a25-9a2a-1a2b3c4d5e6f'], ['title', 'Plain']])
    expect(readState([plain]).issues[0]!.forms).toBeUndefined()
  })
})
