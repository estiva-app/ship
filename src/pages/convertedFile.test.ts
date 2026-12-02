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
