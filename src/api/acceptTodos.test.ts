/**
 * Accept and Accept all (SCO-8), checked on the signed events that reach the relay: each To-do lands where Claude's
 * suggestion says, by one change signed as you that names the suggestion, so it reads accepted; a run numbers its
 * issues one after another, makes a follow-up project once, and stops at the first To-do that fails.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildSuggestion, filesOf, suggestionsFor, todoAnswer, type TodoPlace } from '@estiva-app/interop'
import type { SignedEvent, UnsignedEvent } from '@estiva-app/protocol'
import type { ScopeLine } from './useScope'

const ME = 'a'.repeat(64)
const CLAUDE = 'b'.repeat(64)
const TEAM = '11111111-1111-4111-8111-111111111111'
const HERE = `30850:${CLAUDE}:636ba7cd-9100-42cd-94c6-793eda3eb2fc`
const MADE = `30850:${ME}:9e1c0c2a-1f53-4c9e-9d7e-2f1f1b0f8d11`
const SUGGESTED_AT = 1_795_970_002_000

let relayEvents: SignedEvent[] = []
let n = 0
const id = () => (++n).toString(16).padStart(64, '0')
const tag = (e: { tags: string[][] }, name: string) => e.tags.find((t) => t[0] === name)?.[1]
const matches = (e: SignedEvent, f: Record<string, unknown>) =>
  Object.entries(f).every(([key, want]) => {
    const values = want as unknown[]
    if (key === 'kinds') return values.includes(e.kind)
    if (key === 'ids') return values.includes(e.id)
    if (key === 'authors') return values.includes(e.pubkey)
    if (key.startsWith('#')) return e.tags.some((t) => t[0] === key.slice(1) && values.includes(t[1]))
    return true
  })
const query = async (filters: Record<string, unknown>[]) =>
  relayEvents.filter((e) =>
    filters.some((f) => {
      if (f.fields !== 'newest') return matches(e, f)
      const roots = relayEvents.filter((r) => matches(r, { kinds: f.kinds, '#d': f['#d'] }))
      return roots.includes(e) || roots.some((r) => e.kind === 1851 && tag(e, 'a') === `${r.kind}:${r.pubkey}:${tag(r, 'd')}`)
    }),
  )

vi.mock('./store', () => ({
  relay: {
    publish: async (event: SignedEvent) => {
      relayEvents.push(event)
      return { ok: true }
    },
  },
  signer: { pubkey: 'a'.repeat(64), sign: async (event: UnsignedEvent) => ({ ...event, id: id(), sig: '0'.repeat(128) }) },
}))
vi.mock('./foreign', () => ({ loadQuery: () => query }))
vi.mock('./clock', () => ({ clockProblem: async () => null }))
// Numbering as writes.ts numbers (SHI-4), from the refs the reader holds; a project made is recorded, not written.
// writes.ts's own numbering and createProject are tested on the wire in writes.test.ts and creation.test.ts.
const created: { title: string; key: string; team: { folder: string } }[] = []
vi.mock('./writes', async () => {
  const { nextRef } = await import('../nostr/keys')
  return {
    refForIssueIn: async (project: { key: string }, visible: { issues: { ref?: string }[] }) => nextRef(project.key, visible.issues.map((i) => i.ref)),
    createProject: async (draft: { title: string; key: string; team: { folder: string } }) => {
      created.push(draft)
      return { ok: true, addr: MADE }
    },
  }
})

const { acceptSuggestions } = await import('./acceptTodos')
const { todoOf } = await import('./useJournal')

/** Claude's To-do, as the agent parks one, and its suggestion: the line Scope to decide shows for it. */
function parked(d: string, place: TodoPlace): ScopeLine {
  const address = `30852:${CLAUDE}:${d}`
  relayEvents.push({ id: id(), sig: '0'.repeat(128), pubkey: CLAUDE, kind: 30852, created_at: 1_795_970_000, content: '', tags: [['d', d], ['k', 'osnova.highlight'], ['h', TEAM], ['set', 'title', `To-do ${d}`], ['set', 'word', 'todo']] } as SignedEvent)
  const built = buildSuggestion({ pubkey: CLAUDE, file: { address, id: d, type: 'osnova.highlight', team: TEAM }, answer: todoAnswer(place, { statusHead: '', formHead: '' }), reason: 'why', createdAtMs: SUGGESTED_AT })
  if (typeof built === 'string') throw new Error(built)
  const suggestion = { ...built, id: id(), sig: '0'.repeat(128) } as SignedEvent
  relayEvents.push(suggestion)
  return {
    todo: { address, d, team: TEAM, author: CLAUDE, word: 'todo', title: `To-do ${d}`, status: 'proposed', about: 'x', why: '', createdAt: 1_795_970_000 },
    place: 'decide',
    suggestion: { id: suggestion.id, place, reason: 'why', by: CLAUDE, at: SUGGESTED_AT, waiting: true },
  }
}

const here = { addr: HERE, id: 'here', title: 'This project', key: 'SCOPE', contentFolder: TEAM, createdAt: 1_795_960_000, fields: {} }
const run = (projects: object[] = [here]) => ({ team: { folder: TEAM, hasState: true }, visible: { projects, issues: [] } as never, me: ME })
/** Each To-do as a reader folds it now, and how its suggestion reads to that reader. */
const now = (line: ScopeLine) => {
  const file = filesOf(relayEvents).find((f) => tag(f.root, 'd') === line.todo.d)!
  const fields = Object.fromEntries(Object.entries(file.fields).map(([field, held]) => [field, held?.value]))
  // Read as Scope to decide reads it (useScope), to a reader for whom only this session's signer answers.
  const entry = todoOf(file, new Set())
  const [read] = suggestionsFor({ id: line.todo.d, team: TEAM }, { events: relayEvents, heads: entry?.heads ?? new Map(), first: entry?.first ?? file.root.id, mayAnswer: (k) => k === ME })
  return { ...fields, suggestion: read?.state.state }
}
const converts = () => relayEvents.filter((e) => e.pubkey === ME && e.kind === 1851 && e.tags.some((t) => t[0] === 'set' && t[1] === 'form'))

beforeEach(() => {
  relayEvents = []
  created.length = 0
})
afterEach(() => vi.clearAllMocks())

describe('Accept and Accept all (SCO-8)', () => {
  it('Accept all on two To-dos suggested for this project makes two issues of it, numbered one after the other, each suggestion accepted', async () => {
    const lines = [parked('t1', { to: 'issue', project: HERE }), parked('t2', { to: 'issue', project: HERE })]
    expect(await acceptSuggestions(lines, run())).toEqual({ accepted: 2, made: [] })
    expect(converts().map((e) => Object.fromEntries(e.tags.filter((t) => t[0] === 'set' && (t[1] === 'ref' || t[1] === 'project')).map((t) => [t[1], t[2]])))).toEqual([
      { project: HERE, ref: 'SCOPE-1' },
      { project: HERE, ref: 'SCOPE-2' },
    ])
    expect(lines.map((l) => now(l))).toEqual([expect.objectContaining({ status: 'todo', suggestion: 'accepted' }), expect.objectContaining({ status: 'todo', suggestion: 'accepted' })])
  })

  it('Accept all on To-dos suggested into a milestone makes each an issue in that milestone, each suggestion accepted (ISSU-6)', async () => {
    const lines = [parked('m1', { to: 'issue', project: HERE, milestone: 'm-ship' }), parked('m2', { to: 'issue', project: HERE, milestone: 'm-ship' })]
    expect(await acceptSuggestions(lines, run())).toEqual({ accepted: 2, made: [] })
    expect(converts().map((e) => e.tags.find((t) => t[0] === 'set' && t[1] === 'milestone')?.[2])).toEqual(['m-ship', 'm-ship'])
    expect(lines.map((l) => now(l))).toEqual([expect.objectContaining({ milestone: 'm-ship', suggestion: 'accepted' }), expect.objectContaining({ milestone: 'm-ship', suggestion: 'accepted' })])
  })

  it('Accept on Later keeps it Open, and on Not doing marks it Rejected, each naming its suggestion as accepted', async () => {
    const keep = parked('k', { to: 'keep' })
    const down = parked('n', { to: 'turn-down' })
    const answered = vi.fn()
    expect(await acceptSuggestions([keep, down], { ...run(), answered })).toEqual({ accepted: 2, made: [] })
    expect(now(keep)).toMatchObject({ status: 'open', suggestion: 'accepted' })
    expect(now(down)).toMatchObject({ status: 'rejected', suggestion: 'accepted' })
    expect(relayEvents.filter((e) => e.pubkey === ME).every((e) => e.kind === 1851)).toBe(true)
    expect(answered).toHaveBeenCalledTimes(2)
  })

  it('two To-dos suggested for the same follow-up project go into one project, made in this team with Claude’s title', async () => {
    const lines = [parked('f1', { to: 'new-project', title: 'Later carried' }), parked('f2', { to: 'new-project', title: 'Later carried' })]
    expect(await acceptSuggestions(lines, run())).toEqual({ accepted: 2, made: [MADE] })
    expect(created).toEqual([expect.objectContaining({ title: 'Later carried', team: expect.objectContaining({ folder: TEAM }) })])
    expect(converts().map((e) => [tag(e, 'A'), e.tags.find((t) => t[1] === 'ref')?.[2]])).toEqual([
      [MADE, `${created[0]!.key}-1`],
      [MADE, `${created[0]!.key}-2`],
    ])
    expect(lines.map((l) => now(l).suggestion)).toEqual(['accepted', 'accepted'])
  })

  it('a follow-up project of that title you made since Claude suggested it takes the To-do, rather than a second one', async () => {
    const earlier = { ...here, addr: MADE, id: 'made', author: ME, title: 'Later carried', key: 'LATE', createdAt: SUGGESTED_AT / 1000 + 60 }
    await acceptSuggestions([parked('f3', { to: 'new-project', title: 'Later carried' })], run([here, earlier]))
    expect(created).toEqual([])
    expect(tag(converts()[0]!, 'A')).toBe(MADE)
  })

  it('never files a To-do into someone else’s project of the suggested name: it makes the new project', async () => {
    const theirs = { ...here, addr: `30850:${CLAUDE}:theirs`, id: 'theirs', author: CLAUDE, title: 'Later carried', key: 'LATE', createdAt: SUGGESTED_AT / 1000 + 60 }
    await acceptSuggestions([parked('f4', { to: 'new-project', title: 'Later carried' })], run([here, theirs]))
    expect(created).toHaveLength(1)
    expect(tag(converts()[0]!, 'A')).toBe(MADE)
  })

  it('writes nothing for a To-do whose suggestion someone answered since the page was read, and says so', async () => {
    const line = parked('x', { to: 'keep' })
    // Turned down in another tab, after this screen was read: Katerina marked it Not doing.
    const { buildDecline, suggestionOf } = await import('@estiva-app/interop')
    const suggestion = relayEvents.at(-1)!
    relayEvents.push({ ...buildDecline({ pubkey: ME, suggestion: suggestionOf(suggestion)!, createdAtMs: SUGGESTED_AT + 1000 }), id: id(), sig: '0'.repeat(128) } as SignedEvent)
    const before = relayEvents.length
    const result = await acceptSuggestions([line], run())
    expect(result).toMatchObject({ accepted: 0, failed: { reason: expect.stringContaining('answered this To-do since') } })
    expect(relayEvents).toHaveLength(before)
    // The same for a convert: no issue form, no change.
    const other = parked('y', { to: 'issue', project: HERE })
    relayEvents.push({ ...buildDecline({ pubkey: ME, suggestion: suggestionOf(relayEvents.at(-1)!)!, createdAtMs: SUGGESTED_AT + 1000 }), id: id(), sig: '0'.repeat(128) } as SignedEvent)
    const count = relayEvents.length
    expect((await acceptSuggestions([other], run())).failed?.reason).toContain('answered this To-do since')
    expect(relayEvents).toHaveLength(count)
  })

  it('a second Accept pressed before Ship reads the first back numbers after it and joins its follow-up project', async () => {
    const earlier = { refs: [] as string[], projects: [] }
    await acceptSuggestions([parked('s1', { to: 'issue', project: HERE }), parked('s2', { to: 'new-project', title: 'Later carried' })], { ...run(), earlier })
    // The same screen, read before the first run landed: neither its issue nor its project is held yet.
    await acceptSuggestions([parked('s3', { to: 'issue', project: HERE }), parked('s4', { to: 'new-project', title: 'Later carried' })], { ...run(), earlier })
    expect(created).toHaveLength(1)
    const into = (d: string) => converts().find((e) => e.tags.some((t) => t[0] === 'a' && t[1]!.endsWith(d)))!
    expect([tag(into('s1'), 'A'), tag(into('s3'), 'A')]).toEqual([HERE, HERE])
    expect([into('s1'), into('s3')].map((e) => e.tags.find((t) => t[1] === 'ref')?.[2])).toEqual(['SCOPE-1', 'SCOPE-2'])
    expect(tag(into('s4'), 'A')).toBe(MADE)
  })

  it('stops at the first To-do that fails, says which, and writes nothing for the ones after it', async () => {
    const lines = [parked('ok', { to: 'keep' }), parked('gone', { to: 'issue', project: `30850:${CLAUDE}:not-held` }), parked('after', { to: 'keep' })]
    const result = await acceptSuggestions(lines, run())
    expect(result).toMatchObject({ accepted: 1, failed: { line: lines[1], reason: expect.stringContaining('nothing was changed') } })
    // No change at all on the To-do after it: no status, its suggestion still waiting.
    expect(now(lines[2]!)).toEqual({ suggestion: 'waiting' })
  })
})
