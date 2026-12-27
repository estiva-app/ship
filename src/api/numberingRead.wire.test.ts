// @vitest-environment jsdom
/**
 * The deleted issues numbering counts (SPEC §6.1, §6.5), read at the wire: the pages are asked for at once, from when
 * the issues the page holds were created, and however wrong that guess is no deleted issue is missed (SHI-101).
 */
import { beforeEach, expect, it, vi } from 'vitest'

type Row = { a: string; created_at: number; h: string; changes: { id: string; created_at: number; fields: string[] }[] }

const { relay } = vi.hoisted(() => {
  /**
   * `rows` newest first, a page as long as the filter's `limit`; `turnedBack`: rows every page carries beside its own,
   * however old, as the relay answers the other forms of a file (SPEC §6.15); `held`: times answers waiting to be let go.
   */
  const relay = { rows: [] as Row[], turnedBack: [] as Row[], asked: [] as (number | undefined)[], held: undefined as (() => void)[] | undefined, events: [] as { id: string; kind: number; tags: string[][] }[] }
  const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 })
  globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const filters = JSON.parse(String(init?.body ?? '[]')) as { fields?: string; until?: number; limit?: number; ids?: string[]; '#d'?: string[] }[]
    const times = filters.find((f) => f.fields === 'times')
    if (times) {
      relay.asked.push(times.until)
      if (relay.held) await new Promise<void>((go) => relay.held!.push(go))
      const below = (rows: Row[]) => rows.filter((row) => row.created_at <= (times.until ?? Infinity))
      return json({ times: [...below(relay.rows).slice(0, times.limit), ...below(relay.turnedBack)] })
    }
    return json(relay.events.filter((e) => filters.some((f) => f.ids?.includes(e.id) || (e.kind === 30851 && f['#d']?.includes(e.tags[0]![1]!)))))
  }) as typeof fetch
  return { relay }
})

import { forgetNumbering, noteRefs, readDeletedIssues } from './writes'

const AUTHOR = 'f'.repeat(64)
const hex = (n: number) => n.toString(16).padStart(64, '0')

/** 3,000 issues, one a second, every fifth deleted; what the page holds is the rest. */
function workspace(createdAt: (n: number) => number = (n) => 10_000 - n) {
  const rows = Array.from({ length: 3000 }, (_, n) => ({ n, gone: n % 5 === 0, at: createdAt(n) }))
  relay.rows = rows.map(({ n, gone, at }) => ({ a: `30851:${AUTHOR}:i${n}`, created_at: at, h: 'team', changes: gone ? [{ id: hex(n), created_at: at, fields: ['deleted'] }] : [] }))
  relay.events = rows.filter((row) => row.gone).flatMap(({ n, at }) => {
    const signed = { pubkey: AUTHOR, sig: '0'.repeat(128), created_at: at, content: '' }
    return [
      { ...signed, id: hex(10_000 + n), kind: 30851, tags: [['d', `i${n}`], ['title', 'Gone'], ['h', 'team'], ['ref', `BIL-${n}`]] },
      { ...signed, id: hex(n), kind: 1851, tags: [['a', `30851:${AUTHOR}:i${n}`], ['O', `i${n}`], ['K', '30851'], ['field', 'deleted'], ['value', 'true'], ['h', 'team'], ['ts', String(at * 1000)]] },
    ]
  })
  return rows.filter((row) => !row.gone).map((row) => ({ ref: undefined, createdAt: row.at }))
}

const everyGone = Array.from({ length: 600 }, (_, i) => `BIL-${i * 5}`).sort()
const refsRead = async () => (await readDeletedIssues()).map((issue) => issue.ref).sort()

beforeEach(() => {
  relay.asked = []
  relay.turnedBack = []
  relay.held = undefined
  forgetNumbering()
})

it('asks for every page at once, before the first one answers', async () => {
  noteRefs(workspace())
  relay.held = []
  const read = refsRead()
  await vi.waitFor(() => expect(relay.asked.length).toBeGreaterThanOrEqual(4))
  const waiting = relay.held
  relay.held = undefined
  for (const go of waiting) go()
  expect(await read).toEqual(everyGone)
})

it('finds every deleted issue when the ones the page holds say nothing of where the deleted ones are', async () => {
  workspace()
  // All held ones were made in the newest stretch: the last lane has two pages and more left below it.
  noteRefs(Array.from({ length: 1300 }, (_, n) => ({ ref: undefined, createdAt: 10_000 - Math.floor(n / 4) })))
  expect(await refsRead()).toEqual(everyGone)
})

it('finds every deleted issue between two starts further apart than a page', async () => {
  workspace()
  // The starts fall at the newest second and the oldest, with 3,000 issues between them.
  noteRefs(Array.from({ length: 1300 }, (_, n) => ({ ref: undefined, createdAt: n < 700 ? 10_000 : 7001 })))
  expect(await refsRead()).toEqual(everyGone)
})

it('finds every deleted issue when several share the second a stretch starts at', async () => {
  noteRefs(workspace((n) => 10_000 - Math.floor(n / 7)))
  expect(await refsRead()).toEqual(everyGone)
})

const turnedBack = (n: number, at: number): Row => ({ a: `30851:${AUTHOR}:t${n}`, created_at: at, h: 'team', changes: [{ id: hex(20_000 + n), created_at: at, fields: ['form'] }] })

it('an old issue turned back into a To-do, carried by every page, hides no deleted issue', async () => {
  noteRefs(workspace())
  relay.turnedBack = [turnedBack(1, 7100)]
  expect(await refsRead()).toEqual(everyGone)
})

it('nor does it when nothing says where the pages fall', async () => {
  workspace()
  noteRefs([])
  relay.turnedBack = [turnedBack(1, 7100)]
  expect(await refsRead()).toEqual(everyGone)
})

it('gives no answer, rather than part of one, when a full page does not say how far it reached', async () => {
  workspace(() => 5000)
  noteRefs([])
  await expect(readDeletedIssues()).rejects.toThrow('could not all be read')
})
