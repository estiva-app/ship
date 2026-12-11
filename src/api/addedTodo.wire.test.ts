/**
 * A To-do a project added from a page (HIGH-7), answered and made an issue from Scope to decide, at the wire: the
 * project's answer is a `status:<d>` change beside its add, and a new issue lists the To-do before it carries its
 * words. Over a relay held in memory that answers a file's read (§6.13) with its first record and its changes.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignedEvent, UnsignedEvent } from '@estiva-app/protocol'
import type { Project } from '../nostr/files'

const PK = 'ab'.repeat(32)
const TEAM = '3167adea-877f-43c4-96fb-517a2b2d5d24'
const D = '976ff684-f988-47e3-8c5d-f8a4459e6cbf'
const ADDR = `30850:${PK}:${D}`
const TODO = '5c2f7f0e-2b6e-4a43-9c3c-0d7b4e9d1a11'

let held: SignedEvent[] = []
const sent: SignedEvent[] = []
let count = 0
/** Set, the relay refuses an entry listing a file with these words, as it does one whose readers it would widen. */
let refuseEntry: string | undefined
/** Set, the relay also refuses the delete of the issue begun. */
let refuseDelete = false
/** Set, the relay refuses the new issue's first values after its first record: it is begun, not finished. */
let refuseFinish = false

const tagOf = (event: SignedEvent, name: string) => event.tags.find((t) => t[0] === name)?.[1]
const has = (event: SignedEvent, name: string, values: unknown) => (values as string[]).some((v) => event.tags.some((t) => t[0] === name && t[1] === v))
const addressOf = (r: SignedEvent) => `${r.kind}:${r.pubkey}:${tagOf(r, 'd')}`

function answer(filters: Record<string, unknown>[]): SignedEvent[] {
  return filters.flatMap((f) => {
    const kinds = f.kinds as number[] | undefined
    const byTags = (e: SignedEvent) => Object.entries(f).every(([key, v]) => !key.startsWith('#') || has(e, key.slice(1), v))
    if (!f['#d']) return held.filter((e) => (!kinds || kinds.includes(e.kind)) && byTags(e))
    const roots = held.filter((e) => e.kind !== 1851 && (!kinds || kinds.includes(e.kind)) && has(e, 'd', f['#d']))
    return [...roots, ...held.filter((e) => e.kind === 1851 && roots.some((r) => tagOf(e, 'a') === addressOf(r)))]
  })
}

vi.mock('./store', async () => {
  const { Store } = await import('../nostr/store')
  const signer = { pubkey: PK, sign: async (unsigned: UnsignedEvent) => ({ ...unsigned, id: (++count).toString(16).padStart(64, '0'), sig: '0'.repeat(128) }) }
  const relay = {
    query: async (filters: Record<string, unknown>[]) => answer(filters),
    queryAll: async (filters: Record<string, unknown>[]) => answer(filters),
    queryTimes: async () => [],
    publish: async (event: SignedEvent) => {
      if (refuseEntry && event.kind === 1851 && tagOf(event, 'field')?.startsWith('lists:') && tagOf(event, 'value') === 'true') return { ok: false, reason: refuseEntry }
      if (refuseDelete && tagOf(event, 'field') === 'deleted') return { ok: false, reason: 'blocked: rate limited' }
      const finishing = event.kind === 1851 && tagOf(event, 'a')?.startsWith('30851:') && !['deleted', 'title'].includes(tagOf(event, 'field') ?? '') && !tagOf(event, 'field')?.startsWith('lists:')
      if (refuseFinish && finishing) return { ok: false, reason: 'blocked: rate limited' }
      sent.push(event)
      held.push(event)
      return { ok: true }
    },
  }
  return { relay, signer, store: new Store(relay as never, signer as never, async () => 0) }
})
vi.mock('./clock', () => ({ clockProblem: async () => undefined }))
vi.mock('./foreign', () => ({ loadQuery: () => async (filters: Record<string, unknown>[]) => answer(filters), readFolderListing: async () => [] }))

const { addedTodoWrites } = await import('./writes')

const record = { id: 'e'.repeat(64), kind: 30850, pubkey: PK, created_at: 100, content: '', sig: '0'.repeat(128), tags: [['d', D], ['name', 'Plan'], ['h', TEAM]] } as SignedEvent
const project = { addr: ADDR, id: D, title: 'Plan', key: 'PLAN', contentFolder: TEAM, milestones: [] } as unknown as Project
const visible = { projects: [project], issues: [] }

beforeEach(() => {
  held = [record]
  sent.length = 0
  refuseEntry = undefined
  refuseDelete = false
  refuseFinish = false
})

describe('a To-do the project added, answered in Scope to decide', () => {
  it('keeps Later as a status change on the project beside its add, with its stage, and leaves the To-do alone', async () => {
    expect(await addedTodoWrites.answer(project, TODO, 'open')).toEqual({ ok: true })
    expect(sent).toHaveLength(1)
    const [later] = sent
    expect(later!.kind).toBe(1851)
    expect(later!.pubkey).toBe(PK)
    expect(tagOf(later!, 'a')).toBe(ADDR)
    expect(tagOf(later!, 'O')).toBe(D)
    expect(tagOf(later!, 'h')).toBe(TEAM)
    expect(tagOf(later!, 'field')).toBe(`status:${TODO}`)
    expect(tagOf(later!, 'value')).toBe('open')
    expect(later!.tags).toContainEqual(['stage', `status:${TODO}`, 'accepted'])
    expect(later!.tags).toContainEqual(['o', TODO])
    // The project's first answer follows its first record; the next follows that answer.
    expect(tagOf(later!, 'prev')).toBe(record.id)
    expect(await addedTodoWrites.answer(project, TODO, 'rejected')).toEqual({ ok: true })
    expect(tagOf(sent[1]!, 'prev')).toBe(later!.id)
    expect(sent[1]!.tags).toContainEqual(['stage', `status:${TODO}`, 'dropped'])
    expect(sent.every((e) => tagOf(e, 'a') === ADDR)).toBe(true)
  })
})

describe('a To-do the project added, made an issue', () => {
  it('writes the issue with no title, then its entry listing the To-do, then the title', async () => {
    const made = await addedTodoWrites.makeIssue(project, visible, { d: TODO, title: 'Ask Katerina for the Explore empty state' })
    expect(made.ok).toBe(true)
    const root = sent.find((e) => e.kind === 30851)!
    expect(tagOf(root, 'title')).toBe('')
    expect(tagOf(root, 'a')).toBe(ADDR)
    const issue = addressOf(root)
    expect(made.addr).toBe(issue)
    const entry = sent.findIndex((e) => e.kind === 1851 && tagOf(e, 'field') === `lists:${TODO}`)
    const title = sent.findIndex((e) => e.kind === 1851 && tagOf(e, 'field') === 'title')
    expect(entry).toBeGreaterThan(sent.indexOf(root))
    expect(sent[entry]!.tags).toEqual(expect.arrayContaining([['a', issue], ['O', tagOf(root, 'd')], ['value', 'true'], ['h', TEAM], ['o', TODO]]))
    expect(title).toBeGreaterThan(entry)
    expect(tagOf(sent[title]!, 'value')).toBe('Ask Katerina for the Explore empty state')
    // The To-do itself is never written to.
    expect(sent.some((e) => tagOf(e, 'a')?.startsWith('30852:'))).toBe(false)
  })

  it('its entry tells whoever marked the To-do, and only them (HIGH-8)', async () => {
    const MARKER = 'c'.repeat(64)
    expect((await addedTodoWrites.makeIssue(project, visible, { d: TODO, title: 'Hire a designer for Explore', author: MARKER })).ok).toBe(true)
    const entry = sent.find((e) => e.kind === 1851 && tagOf(e, 'field') === `lists:${TODO}`)!
    expect(entry.tags.filter((t) => t[0] === 'p' || t[0] === 't')).toEqual([['p', MARKER], ['t', 'told']])
    // The issue's other changes tell nobody.
    expect(sent.filter((e) => e !== entry && e.tags.some((t) => t[0] === 'p'))).toEqual([])
  })

  it('refused the entry, deletes the issue it began and never writes the To-do’s words', async () => {
    refuseEntry = 'restricted: some readers of this team cannot read that file'
    const made = await addedTodoWrites.makeIssue(project, visible, { d: TODO, title: 'Hire a designer for Explore' })
    expect(made.ok).toBe(false)
    expect(made.ok ? '' : made.reason).toContain('some readers of this team cannot read that file')
    expect(sent.some((e) => e.tags.some((t) => t.includes('Hire a designer for Explore')))).toBe(false)
    const root = sent.find((e) => e.kind === 30851)!
    expect(sent.some((e) => e.kind === 1851 && tagOf(e, 'a') === addressOf(root) && tagOf(e, 'field') === 'deleted' && tagOf(e, 'value') === 'true')).toBe(true)
  })

  it('begun but not finished, deletes the untitled issue so trying again makes only one', async () => {
    refuseFinish = true
    // Made into a milestone: the issue's first values follow its first record, and those are refused.
    const planned = { ...project, milestones: [{ id: 'm1', name: 'Prototype' }] } as unknown as Project
    const made = await addedTodoWrites.makeIssue(planned, { projects: [planned], issues: [] }, { d: TODO, title: 'Hire a designer for Explore' }, 'm1')
    expect(made).toEqual({ ok: false, reason: 'The issue couldn’t be made just now. Try again.' })
    const root = sent.find((e) => e.kind === 30851)!
    expect(sent.some((e) => tagOf(e, 'a') === addressOf(root) && tagOf(e, 'field') === 'deleted' && tagOf(e, 'value') === 'true')).toBe(true)
    expect(sent.some((e) => tagOf(e, 'field')?.startsWith('lists:') || e.tags.some((t) => t.includes('Hire a designer for Explore')))).toBe(false)
  })

  it('refused the entry and then the delete, says an untitled issue was left, and names it', async () => {
    refuseEntry = 'restricted: some readers of this team cannot read that file'
    refuseDelete = true
    const made = await addedTodoWrites.makeIssue(project, visible, { d: TODO, title: 'Hire a designer for Explore' })
    const root = sent.find((e) => e.kind === 30851)!
    expect(made).toMatchObject({ ok: false, addr: addressOf(root) })
    expect(made.ok ? '' : made.reason).toContain('wasn’t deleted')
    expect(sent.some((e) => e.tags.some((t) => t.includes('Hire a designer for Explore')))).toBe(false)
  })
})
