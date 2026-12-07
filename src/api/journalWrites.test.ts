/**
 * What Ship sends when a person answers a Journal entry, marks a decision replaced, or writes one by hand (THE-27),
 * checked on the signed events that reach the relay, and read back the way the Journal reads them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildDecline, buildSuggestion, filesOf, suggestionOf, suggestionsFor, todoAnswer, type TodoPlace } from '@estiva-app/interop'
import type { SignedEvent, UnsignedEvent } from '@estiva-app/protocol'

const ME = 'a'.repeat(64)
const CLAUDE = 'b'.repeat(64)
const ISSUE_TEAM = '11111111-1111-4111-8111-111111111111'
const PROJECT_TEAM = '22222222-2222-4222-8222-222222222222'
const PROJECT = '636ba7cd-9100-42cd-94c6-793eda3eb2fc'
const ISSUE = 'c2293ca6-7be3-4969-9386-859a0522210b'
const D = 'f34cf3d3-64ea-4e97-ab1b-256f5cdedada'
const NEW = '9e1c0c2a-1f53-4c9e-9d7e-2f1f1b0f8d11'

let relayEvents: SignedEvent[] = []
let n = 0
/** Set, the relay refuses every write with these words. */
let refuse: string | undefined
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
/** The relay's answer: a `fields: "newest"` read (§6.13) returns each file with its changes, which the fold narrows. */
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
      if (refuse) return { ok: false, reason: refuse }
      relayEvents.push(event)
      return { ok: true }
    },
  },
  signer: { pubkey: 'a'.repeat(64), sign: async (event: UnsignedEvent) => ({ ...event, id: (++n).toString(16).padStart(64, '0'), sig: '0'.repeat(128) }) },
}))
vi.mock('./foreign', () => ({ loadQuery: () => query }))
vi.mock('./clock', () => ({ clockProblem: async () => null }))
// Numbering is writes.ts's own (SHI-4), tested there: here the next ref under the project's key is SCOPE-9.
vi.mock('./writes', () => ({ forgetNumbering: () => {}, refForIssueIn: async (_project: unknown, _visible: unknown, held?: string) => (held?.startsWith('SCOPE-') ? held : 'SCOPE-9') }))

const { makeTodoAnIssue, setJournalDecider, setJournalStatus, turnBackIntoTodo, writeJournalEntry } = await import('./journalWrites')
const { entryOf, todoOf } = await import('./useJournal')

/** Claude's own call about an issue, filed in the issue's team, as the agent records it: Proposed, nobody's status yet. */
function claudesCall(d = D): SignedEvent[] {
  const address = `30852:${CLAUDE}:${d}`
  const root = { id: (++n).toString(16).padStart(64, '0'), sig: '0'.repeat(128), pubkey: CLAUDE, kind: 30852, created_at: 1_795_970_000, content: '', tags: [['d', d], ['k', 'osnova.highlight'], ['h', ISSUE_TEAM], ['set', 'title', 'Keep 5 min'], ['set', 'word', 'decision']] }
  const about = { id: (++n).toString(16).padStart(64, '0'), sig: '0'.repeat(128), pubkey: CLAUDE, kind: 1851, created_at: 1_795_970_001, content: 'Claude’s own call', tags: [['a', address], ['O', d], ['K', 'osnova.highlight'], ['h', ISSUE_TEAM], ['ts', '1795970001000'], ['field', 'about'], ['value', ISSUE], ['prev', root.id], ['o', ISSUE]] }
  return [root, about] as SignedEvent[]
}
const entryFor = (d = D) => ({ address: `30852:${CLAUDE}:${d}`, d, team: ISSUE_TEAM, author: CLAUDE })
const readBack = (d = D) => entryOf(filesOf(relayEvents).find((f) => f.address.endsWith(d))!, new Set([ISSUE, PROJECT]))
const mine = () => relayEvents.filter((e) => e.pubkey === ME)

beforeEach(() => {
  relayEvents = claudesCall()
})
afterEach(() => vi.clearAllMocks())

describe('answering an entry that waits', () => {
  it('a turn-down is one status change at stage dropped, filed in the entry’s own team, naming no file', async () => {
    expect(await setJournalStatus(entryFor(), 'rejected')).toEqual({ ok: true })
    const [change] = mine()
    expect(change.kind).toBe(1851)
    expect(tag(change, 'h')).toBe(ISSUE_TEAM)
    expect(tag(change, 'K')).toBe('osnova.highlight')
    expect(change.tags).toContainEqual(['stage', 'status', 'dropped'])
    expect(change.tags.some((t) => t[0] === 'o')).toBe(false)
    expect(readBack()).toMatchObject({ status: 'rejected', statusBy: ME })
  })

  it('an accept reads back as accepted, by whoever signed it', async () => {
    await setJournalStatus(entryFor(), 'accepted')
    expect(mine()[0].tags).toContainEqual(['stage', 'status', 'accepted'])
    expect(readBack()).toMatchObject({ status: 'accepted', statusBy: ME })
  })
})

describe('answering a To-do (SCO-6)', () => {
  /** Claude's suggestion that this To-do be kept, or turned down, as the agent records it: based on no status change yet. */
  const suggestion = (place: TodoPlace): SignedEvent => {
    const built = buildSuggestion({
      pubkey: CLAUDE,
      file: { address: `30852:${CLAUDE}:${D}`, id: D, type: 'osnova.highlight', team: ISSUE_TEAM },
      answer: todoAnswer(place, { statusHead: '', formHead: '' }),
      reason: 'nobody needs it yet',
      createdAtMs: 1_795_970_002_000,
    })
    if (typeof built === 'string') throw new Error(built)
    return { ...built, id: (++n).toString(16).padStart(64, '0'), sig: '0'.repeat(128) } as SignedEvent
  }
  // Claude's call, worded a To-do, as the agent parks one.
  beforeEach(() => {
    relayEvents[0] = { ...relayEvents[0]!, tags: relayEvents[0]!.tags.map((t) => (t[0] === 'set' && t[1] === 'word' ? ['set', 'word', 'todo'] : t)) }
  })
  /** What the suggestion reads as now, read as Scope to decide reads it, to a reader for whom only this session's signer answers. */
  const todoBack = () => todoOf(filesOf(relayEvents).find((f) => f.address.endsWith(D))!, new Set([ISSUE, PROJECT]))!
  const stateOf = (s: SignedEvent) => {
    const entry = todoBack()
    const [read] = suggestionsFor({ id: D, team: ISSUE_TEAM }, { events: relayEvents, heads: entry.heads ?? new Map(), ...(entry.first ? { first: entry.first } : {}), mayAnswer: (k) => k === ME })
    expect(read?.suggestion.id).toBe(s.id)
    return read!.state.state
  }

  it('kept for Later and marked Done are written at their stages, accepted and done', async () => {
    await setJournalStatus(entryFor(), 'open')
    await setJournalStatus(entryFor(), 'resolved')
    expect(mine().map((e) => [tag(e, 'value'), e.tags.find((t) => t[0] === 'stage')?.[2]])).toEqual([
      ['open', 'accepted'],
      ['resolved', 'done'],
    ])
    expect(todoBack()).toMatchObject({ status: 'resolved', statusBy: ME })
  })

  it('keeping a To-do Claude suggested keeping names that suggestion, so it reads accepted, not lapsed', async () => {
    const keep = suggestion({ to: 'keep' })
    relayEvents.push(keep)
    expect(stateOf(keep)).toBe('waiting')
    await setJournalStatus(entryFor(), 'open', '', { suggestion: keep.id, marker: 'accepts' })
    expect(stateOf(keep)).toBe('accepted')
    expect(todoBack()).toMatchObject({ status: 'open', statusBy: ME })
  })

  it('another answer than the one suggested names it as passed over, so the no is signed and kept', async () => {
    const keep = suggestion({ to: 'keep' })
    relayEvents.push(keep)
    await setJournalStatus(entryFor(), 'rejected', '', { suggestion: keep.id, marker: 'declines' })
    expect(stateOf(keep)).toBe('declined')
    expect(todoBack()).toMatchObject({ status: 'rejected', statusBy: ME })
  })

  it('never accepts a suggestion someone turned down since the screen was read: the answer names nothing', async () => {
    const keep = suggestion({ to: 'keep' })
    // Turned down in another tab, signed by the same person, after this screen was read.
    const no = buildDecline({ pubkey: ME, suggestion: suggestionOf(keep)!, createdAtMs: 1_795_970_003_000 })
    relayEvents.push(keep, { ...no, id: (++n).toString(16).padStart(64, '0'), sig: '0'.repeat(128) } as SignedEvent)
    await setJournalStatus(entryFor(), 'open', '', { suggestion: keep.id, marker: 'accepts' })
    const [change] = mine().filter((e) => e.kind === 1851)
    expect(tag(change!, 'value')).toBe('open')
    expect(change!.tags.some((t) => t.includes(keep.id))).toBe(false)
    expect(stateOf(keep)).toBe('declined')
  })

  it('a different answer than the one suggested names nothing, and the suggestion lapses', async () => {
    const keep = suggestion({ to: 'keep' })
    relayEvents.push(keep)
    await setJournalStatus(entryFor(), 'rejected')
    expect(mine()[0]!.tags.some((t) => t.includes(keep.id))).toBe(false)
    expect(stateOf(keep)).toBe('lapsed')
  })
})

describe('correcting who decided (THE-26)', () => {
  it('one change sets the decider and names them in p, so they become a member of the entry', async () => {
    expect(await setJournalDecider(entryFor(), CLAUDE)).toEqual({ ok: true })
    const [change] = mine()
    expect(change.kind).toBe(1851)
    expect(tag(change, 'h')).toBe(ISSUE_TEAM)
    expect(tag(change, 'K')).toBe('osnova.highlight')
    expect(tag(change, 'field')).toBe('decider')
    expect(tag(change, 'value')).toBe(CLAUDE)
    expect(change.tags).toContainEqual(['p', CLAUDE])
    expect(readBack()).toMatchObject({ decider: CLAUDE })
  })

  it('a refused write says so in words and leaves the decider as it was', async () => {
    refuse = 'restricted: not a member'
    const result = await setJournalDecider(entryFor(), CLAUDE)
    refuse = undefined
    expect(result).toEqual({ ok: false, reason: 'You can’t write in this team’s Journal.' })
    expect(mine()).toEqual([])
  })
})

describe('a decision replaced by a newer one', () => {
  it('Superseded and what replaced it go in one change, the replacement named in o', async () => {
    await setJournalStatus(entryFor(), 'accepted')
    await setJournalStatus(entryFor(), 'superseded', NEW)
    const change = mine()[1]
    expect(mine()).toHaveLength(2)
    expect(change.tags.filter((t) => t[0] === 'set').map((t) => [t[1], t[2]])).toEqual([
      ['status', 'superseded'],
      ['replacement', NEW],
    ])
    expect(change.tags).toContainEqual(['o', NEW])
    expect(change.tags).toContainEqual(['stage', 'status', 'superseded'])
    expect(readBack()).toMatchObject({ status: 'superseded', replacement: NEW })
  })

  it('setting it back clears what replaced it in the same change, so it no longer reads Replaced by', async () => {
    await setJournalStatus(entryFor(), 'superseded', NEW)
    await setJournalStatus(entryFor(), 'accepted')
    const back = mine()[1]
    expect(back.tags.filter((t) => t[0] === 'set').map((t) => [t[1], t[2]])).toEqual([
      ['status', 'accepted'],
      ['replacement', ''],
    ])
    expect(readBack()?.replacement).toBeUndefined()
  })
})

describe('writing an entry by hand', () => {
  it('an Update lands accepted about the project, in the project’s team, naming no decider', async () => {
    relayEvents = []
    expect(await writeJournalEntry({ word: 'update', title: 'Shipped the tab', text: 'More below.', team: PROJECT_TEAM, about: PROJECT })).toEqual({ ok: true })
    const [root] = mine()
    expect(root.kind).toBe(30852)
    expect(root.tags).toEqual(expect.arrayContaining([['k', 'osnova.highlight'], ['h', PROJECT_TEAM], ['set', 'title', 'Shipped the tab'], ['set', 'word', 'update']]))
    expect(mine().some((e) => e.tags.some((t) => t[0] === 'p'))).toBe(false)
    const entry = entryOf(filesOf(relayEvents)[0], new Set([PROJECT]))
    expect(entry).toMatchObject({ word: 'update', title: 'Shipped the tab', status: 'accepted', statusBy: ME, about: PROJECT, team: PROJECT_TEAM })
    expect(entry?.decider).toBeUndefined()
  })

  it('a Decision names its writer as who decided', async () => {
    relayEvents = []
    await writeJournalEntry({ word: 'decision', title: 'Keep the box', text: '', team: PROJECT_TEAM, about: PROJECT })
    expect(entryOf(filesOf(relayEvents)[0], new Set([PROJECT]))).toMatchObject({ word: 'decision', status: 'accepted', decider: ME })
    expect(mine().at(-1)!.tags).toContainEqual(['p', ME])
  })

  it('its text is plain text: the description change carries no content format', async () => {
    relayEvents = []
    await writeJournalEntry({ word: 'update', title: 'Shipped', text: 'A *star* stays a star.', team: PROJECT_TEAM, about: PROJECT })
    const description = mine().find((e) => tag(e, 'field') === 'description')!
    expect(tag(description, 'value')).toBe('A *star* stays a star.')
    expect(description.tags.some((t) => t[0] === 'content-format')).toBe(false)
  })
})

describe('making a To-do an issue (SCO-7)', () => {
  const PROJECT_ADDR = `30850:${CLAUDE}:${PROJECT}`
  const OTHER_ADDR = `30850:${CLAUDE}:${NEW}`
  const project = (addr = PROJECT_ADDR) => ({ addr, key: 'SCOPE' }) as never
  const visible = { projects: [], issues: [] }
  // Claude's To-do about the project, as the agent parks one: written by Claude, Proposed, in the issue's team.
  beforeEach(() => {
    relayEvents[0] = { ...relayEvents[0]!, tags: relayEvents[0]!.tags.map((t) => (t[0] === 'set' && t[1] === 'word' ? ['set', 'word', 'todo'] : t)) }
  })
  /** The file as a reader folds it now: its current form, and each field's value. */
  const fileNow = () => {
    const file = filesOf(relayEvents).find((f) => tag(f.root, 'd') === D)!
    return { address: file.address, ...Object.fromEntries(Object.entries(file.fields).map(([field, held]) => [field, held?.value])) }
  }
  const sets = (e: SignedEvent) => Object.fromEntries(e.tags.filter((t) => t[0] === 'set').map((t) => [t[1], t[2]]))

  it('writes an empty issue form signed as you, then one change on the To-do that makes it a To do issue of the project', async () => {
    expect(await makeTodoAnIssue(entryFor(), project(), visible)).toEqual({ ok: true, issue: `30851:${ME}:${D}`, ref: 'SCOPE-9' })
    const [form, convert] = mine()
    // The issue form: the To-do's id and team only, as the relay keeps a form (SPEC §6.15).
    expect(form).toMatchObject({ kind: 30851, pubkey: ME, content: '' })
    expect(form!.tags).toEqual([['d', D], ['h', ISSUE_TEAM]])
    // One change, written on the To-do it leaves, setting every value an issue shows.
    expect(convert).toMatchObject({ kind: 1851, pubkey: ME })
    expect(tag(convert!, 'a')).toBe(`30852:${CLAUDE}:${D}`)
    expect(tag(convert!, 'K')).toBe('osnova.highlight')
    expect(sets(convert!)).toEqual({ form: `30851:${ME}:${D}`, title: 'Keep 5 min', status: 'todo', project: PROJECT_ADDR, ref: 'SCOPE-9' })
    expect(convert!.tags).toContainEqual(['stage', 'status', 'open'])
    expect(convert!.tags).toContainEqual(['A', PROJECT_ADDR])
    expect(fileNow()).toMatchObject({ address: `30851:${ME}:${D}`, status: 'todo', project: PROJECT_ADDR, ref: 'SCOPE-9', title: 'Keep 5 min' })
  })

  it('in another project of the team, it is that project’s issue, still filed in the To-do’s team', async () => {
    await makeTodoAnIssue(entryFor(), project(OTHER_ADDR), visible)
    const convert = mine().find((e) => e.kind === 1851)!
    expect(tag(convert, 'h')).toBe(ISSUE_TEAM)
    expect(fileNow()).toMatchObject({ address: `30851:${ME}:${D}`, project: OTHER_ADDR })
  })

  it('Undo turns it back into the To-do, kept for Later as it was, with no second issue form', async () => {
    await setJournalStatus(entryFor(), 'open')
    await makeTodoAnIssue(entryFor(), project(), visible)
    expect(await turnBackIntoTodo({ d: D, team: ISSUE_TEAM, issue: `30851:${ME}:${D}` })).toEqual({ ok: true, issue: `30851:${ME}:${D}` })
    const back = mine().at(-1)!
    expect(tag(back, 'a')).toBe(`30851:${ME}:${D}`)
    expect(tag(back, 'K')).toBe('osnova.issue')
    expect(sets(back)).toMatchObject({ form: `30852:${CLAUDE}:${D}`, status: 'open' })
    expect(back.tags).toContainEqual(['stage', 'status', 'accepted'])
    expect(fileNow()).toMatchObject({ address: `30852:${CLAUDE}:${D}`, status: 'open' })
    // Made an issue again, it takes the form it had and keeps its ref, never a second one.
    await makeTodoAnIssue(entryFor(), project(), visible)
    expect(mine().filter((e) => e.kind === 30851)).toHaveLength(1)
    expect(fileNow()).toMatchObject({ address: `30851:${ME}:${D}`, status: 'todo', ref: 'SCOPE-9' })
  })

  it('making it an issue in the project Claude suggested names that suggestion, so it reads accepted', async () => {
    const built = buildSuggestion({
      pubkey: CLAUDE,
      file: { address: `30852:${CLAUDE}:${D}`, id: D, type: 'osnova.highlight', team: ISSUE_TEAM },
      answer: todoAnswer({ to: 'issue', project: PROJECT_ADDR }, { statusHead: '', formHead: '' }),
      reason: 'build it next',
      createdAtMs: 1_795_970_002_000,
    })
    if (typeof built === 'string') throw new Error(built)
    const suggested = { ...built, id: (++n).toString(16).padStart(64, '0'), sig: '0'.repeat(128) } as SignedEvent
    relayEvents.push(suggested)
    await makeTodoAnIssue(entryFor(), project(), visible, { suggestion: suggested.id, marker: 'accepts' })
    const convert = mine().find((e) => e.kind === 1851)!
    expect(convert.tags.some((t) => t.includes(suggested.id))).toBe(true)
  })

  it('accepting a suggestion into a milestone puts the milestone in the same change, so it reads accepted (ISSU-6)', async () => {
    const built = buildSuggestion({
      pubkey: CLAUDE,
      file: { address: `30852:${CLAUDE}:${D}`, id: D, type: 'osnova.highlight', team: ISSUE_TEAM },
      answer: todoAnswer({ to: 'issue', project: PROJECT_ADDR, milestone: 'm-ship' }, { statusHead: '', formHead: '' }),
      reason: 'build it in Ship',
      createdAtMs: 1_795_970_002_000,
    })
    if (typeof built === 'string') throw new Error(built)
    const suggested = { ...built, id: (++n).toString(16).padStart(64, '0'), sig: '0'.repeat(128) } as SignedEvent
    relayEvents.push(suggested)
    await makeTodoAnIssue(entryFor(), project(), visible, { suggestion: suggested.id, marker: 'accepts' }, 'm-ship')
    const convert = mine().find((e) => e.kind === 1851)!
    expect(convert.tags.filter((t) => t[0] === 'set' && t[1] === 'milestone').map((t) => t[2])).toEqual(['m-ship'])
    expect(convert.tags.some((t) => t.includes(suggested.id) && t.includes('accepts'))).toBe(true)
    // The reader every app uses reads it accepted by that change.
    const heads = new Map(convert.tags.filter((t) => t[0] === 'set').map((t) => [t[1]!, convert.id]))
    expect(suggestionsFor({ id: D, team: ISSUE_TEAM }, { events: [suggested, convert], heads })[0]?.state.state).toBe('accepted')
  })

  it('a convert into no milestone writes none on a To-do that never held one', async () => {
    await makeTodoAnIssue(entryFor(), project(), visible)
    const convert = mine().find((e) => e.kind === 1851)!
    expect(convert.tags.some((t) => t[0] === 'set' && t[1] === 'milestone')).toBe(false)
  })

  it('a convert someone made first is theirs: the relay’s refusal is said in plain words, never written over', async () => {
    await makeTodoAnIssue(entryFor(), project(), visible)
    const before = mine().length
    refuse = 'conflict: form follows ' + 'f'.repeat(64)
    expect(await turnBackIntoTodo({ d: D, team: ISSUE_TEAM, issue: `30851:${ME}:${D}` })).toEqual({ ok: false, reason: 'Someone changed it at the same time. Reload to see where it is now.' })
    refuse = undefined
    expect(mine()).toHaveLength(before)
  })

  it('an issue already is not converted again', async () => {
    await makeTodoAnIssue(entryFor(), project(), visible)
    const before = mine().length
    expect(await makeTodoAnIssue(entryFor(), project(), visible)).toEqual({ ok: false, reason: 'It is an issue already. Reload to see it.' })
    expect(mine()).toHaveLength(before)
  })
})

describe('a write the relay refuses', () => {
  afterEach(() => {
    refuse = undefined
  })

  it('a refused answer says, in plain words, that you can’t write in that team', async () => {
    refuse = 'restricted: not a member of this group'
    expect(await setJournalStatus(entryFor(), 'accepted')).toEqual({ ok: false, reason: 'You can’t write in this team’s Journal.' })
    expect(readBack()).toMatchObject({ status: 'proposed' })
  })

  it('any other refusal is a plain try-again, never the relay’s own words', async () => {
    relayEvents = []
    refuse = 'error: rate-limited 30/min'
    expect(await writeJournalEntry({ word: 'update', title: 'Shipped', text: '', team: PROJECT_TEAM, about: PROJECT })).toEqual({ ok: false, reason: 'Couldn’t save. Try again.' })
  })
})
