/**
 * A project's milestones written from its Milestones section (ISSU-4), at the wire: the change Ship signs for each
 * add, edit, move and removal, over a relay held in memory that answers the project's read (§6.13) with its first
 * record and every change to it, as interop folds them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fieldsSetBy, milestonesOf, openFile } from '@estiva-app/interop'
import type { SignedEvent, UnsignedEvent } from '@estiva-app/protocol'
import type { Project } from '../nostr/files'

const PK = 'ab'.repeat(32)
const TEAM = '3167adea-877f-43c4-96fb-517a2b2d5d24'
const D = '976ff684-f988-47e3-8c5d-f8a4459e6cbf'
const ADDR = `30850:${PK}:${D}`

let held: SignedEvent[] = []
const sent: SignedEvent[] = []
let count = 0
/** While above 0, the relay refuses the next publishes as a conflict, as it does when someone changed the field first. */
let conflicts = 0
/** Someone else's change that lands on the relay just before it refuses the next publish. */
let landsFirst: SignedEvent | undefined
const refused: SignedEvent[] = []

const dOf = (event: SignedEvent) => event.tags.find((t) => t[0] === 'd')?.[1]
const tagOf = (event: SignedEvent, name: string) => event.tags.find((t) => t[0] === name)?.[1]

function answer(filters: Record<string, unknown>[]): SignedEvent[] {
  return filters.flatMap((f) => {
    const roots = held.filter((e) => e.kind !== 1851 && (f.kinds as number[]).includes(e.kind) && (f['#d'] as string[]).includes(dOf(e) ?? ''))
    return [...roots, ...held.filter((e) => e.kind === 1851 && roots.some((r) => tagOf(e, 'a') === `${r.kind}:${r.pubkey}:${dOf(r)}`))]
  })
}

vi.mock('./store', async () => {
  const { Store } = await import('../nostr/store')
  const signer = {
    pubkey: PK,
    sign: async (unsigned: UnsignedEvent) => ({ ...unsigned, id: (++count).toString(16).padStart(64, '0'), sig: '0'.repeat(128) }),
  }
  const relay = {
    query: async (filters: Record<string, unknown>[]) => answer(filters),
    queryAll: async (filters: Record<string, unknown>[]) => answer(filters),
    publish: async (event: SignedEvent) => {
      if (conflicts > 0) {
        conflicts--
        refused.push(event)
        if (landsFirst) held.push(landsFirst)
        landsFirst = undefined
        return { ok: false, reason: `conflict: ${fieldsSetBy(event)[0]!.field} follows ${'c'.repeat(64)}` }
      }
      sent.push(event)
      held.push(event)
      return { ok: true }
    },
  }
  return { relay, signer, store: new Store(relay as never, signer as never, async () => 0) }
})
vi.mock('./clock', () => ({ clockProblem: async () => undefined }))

const { milestoneWrites } = await import('./writes')

const record = { id: 'r'.padEnd(64, '0'), kind: 30850, pubkey: PK, created_at: 100, content: '', sig: '0'.repeat(128), tags: [['d', D], ['name', 'Plan'], ['h', TEAM]] } as SignedEvent
/** The section is handed the project as Ship reads it: its address and the team its changes carry. */
const project = { addr: ADDR, id: D, contentFolder: TEAM } as Project
const sets = (event: SignedEvent) => Object.fromEntries(fieldsSetBy(event).map((s) => [s.field, s.value]))
const milestones = async () => milestonesOf((await openFile(async (f) => answer(f as never), { kind: 30850, pubkey: PK, d: D }, { text: false }))!)

beforeEach(() => {
  held = [record]
  sent.length = 0
  refused.length = 0
  conflicts = 0
  landsFirst = undefined
})

describe("a project's milestones, from its Milestones section", () => {
  it('adds one as one change on the project, in its team, with its name and note, and last in the plan', async () => {
    expect(await milestoneWrites.add(project, 'Prototype', '')).toEqual({ ok: true })
    expect(await milestoneWrites.add(project, 'Ship it', 'Miky reads the plan')).toEqual({ ok: true })
    expect(sent).toHaveLength(2)
    const second = sent[1]!
    expect(second.kind).toBe(1851)
    expect(tagOf(second, 'a')).toBe(ADDR)
    expect(tagOf(second, 'h')).toBe(TEAM)
    const id = Object.keys(sets(second)).find((f) => f.startsWith('milestones:'))!.slice('milestones:'.length)
    expect(sets(second)).toEqual({ [`milestones:${id}`]: 'true', [`milestone-name:${id}`]: 'Ship it', [`milestone-note:${id}`]: 'Miky reads the plan' })
    expect((await milestones()).map((m) => `${m.number}. ${m.name}`)).toEqual(['1. Prototype', '2. Ship it'])
  })

  it('saves a new name and note together as one change, and nothing when neither changed', async () => {
    await milestoneWrites.add(project, 'Prototype', '')
    const [m] = await milestones()
    expect(await milestoneWrites.edit(project, m!.id, 'Prototype', '')).toEqual({ ok: true })
    expect(sent).toHaveLength(1)
    await milestoneWrites.edit(project, m!.id, 'The prototype', 'Miky judges it')
    expect(sent).toHaveLength(2)
    expect(sets(sent[1]!)).toEqual({ [`milestone-name:${m!.id}`]: 'The prototype', [`milestone-note:${m!.id}`]: 'Miky judges it' })
    expect((await milestones())[0]).toMatchObject({ name: 'The prototype', note: 'Miky judges it' })
  })

  it('moves one to its new place, first or after another, and the plan reads that order', async () => {
    for (const name of ['One', 'Two', 'Three']) await milestoneWrites.add(project, name, '')
    const [, two, three] = await milestones()
    await milestoneWrites.move(project, three!.id, null)
    expect((await milestones()).map((m) => m.name)).toEqual(['Three', 'One', 'Two'])
    await milestoneWrites.move(project, three!.id, two!.id)
    expect((await milestones()).map((m) => m.name)).toEqual(['One', 'Two', 'Three'])
    expect(Object.keys(sets(sent.at(-1)!)).every((f) => f.startsWith('milestone-order:'))).toBe(true)
  })

  it('plans a move again on the project as it is after a conflict, never sending the same places twice', async () => {
    for (const name of ['One', 'Two', 'Three']) await milestoneWrites.add(project, name, '')
    const [, two, three] = await milestones()
    // Someone else moves Two to the top; their change reaches the relay just before ours, which is refused.
    await milestoneWrites.move(project, two!.id, null)
    expect(sets(held.at(-1)!)).toHaveProperty(`milestone-order:${two!.id}`)
    landsFirst = held.pop()
    sent.pop()
    conflicts = 1
    expect(await milestoneWrites.move(project, three!.id, null)).toEqual({ ok: true })
    expect(refused).toHaveLength(1)
    const retried = sent.at(-1)!
    expect(sets(retried)).not.toEqual(sets(refused[0]!))
    // Both moves hold: Three on top, as we asked, then Two above One, as they did.
    expect((await milestones()).map((m) => m.name)).toEqual(['Three', 'Two', 'One'])
  })

  it('removes one by its listing and its place, in one change: no issue is rewritten, and the plan no longer lists it', async () => {
    for (const name of ['One', 'Two']) await milestoneWrites.add(project, name, '')
    const [one] = await milestones()
    sent.length = 0
    expect(await milestoneWrites.remove(project, one!.id)).toEqual({ ok: true })
    expect(sent).toHaveLength(1)
    const written = sets(sent[0]!)
    expect(written[`milestones:${one!.id}`]).toBe('false')
    expect(Object.keys(written).sort()).toEqual([`milestone-order:${one!.id}`, `milestones:${one!.id}`])
    expect((await milestones()).map((m) => `${m.number}. ${m.name}`)).toEqual(['1. Two'])
  })

  it('Undo puts a removed one back where it was, in one change (ISSU-9)', async () => {
    for (const name of ['One', 'Two', 'Three']) await milestoneWrites.add(project, name, '')
    const [, two] = await milestones()
    await milestoneWrites.remove(project, two!.id)
    sent.length = 0
    expect(await milestoneWrites.restore(project, two!.id)).toEqual({ ok: true })
    expect(sent).toHaveLength(1)
    expect(sets(sent[0]!)[`milestones:${two!.id}`]).toBe('true')
    expect((await milestones()).map((m) => `${m.number}. ${m.name}`)).toEqual(['1. One', '2. Two', '3. Three'])
  })

  it('says why a removal of one someone else already removed is refused, and sends nothing', async () => {
    await milestoneWrites.add(project, 'One', '')
    const [one] = await milestones()
    await milestoneWrites.remove(project, one!.id)
    sent.length = 0
    const result = await milestoneWrites.remove(project, one!.id)
    expect(result.ok).toBe(false)
    expect(sent).toHaveLength(0)
  })
})
