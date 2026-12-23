import { beforeEach, expect, it, vi } from 'vitest'
import { withAddedApps } from '@/test/addedApps'

/*
  What a project's card asks the relay for its issues (e52a0229). In its own file: `foreign.ts` keeps which app draws a
  kind for the page's life, and `foreign.test.ts` gives the project kind another app.
*/
const query = vi.fn()
const queryAll = vi.fn()
vi.mock('./store', () => ({
  signer: { kind: 'estiva-id' },
  relay: { query: (filters: unknown[]) => query(filters), queryAll: (filters: unknown[]) => queryAll(filters) },
}))

import { readTopicDocuments, resolveForeign } from './foreign'

const WRITER = 'e'.repeat(64)
const PROJECT = 30850
const ISSUE = 30851
const CHANGE = 1851
const BOARD = `${PROJECT}:${WRITER}:board`

let seq = 0
const event = (kind: number, tags: string[][], content = '') => ({
  id: String(++seq).padStart(64, '0'),
  sig: '',
  pubkey: WRITER,
  created_at: 1_700_000_000 + seq,
  kind,
  tags,
  content,
})
const drawnBy = event(
  31990,
  [['d', 'boards'], ['k', String(PROJECT)], ['k', String(ISSUE)]],
  JSON.stringify({
    name: 'Boards',
    records: { changeKind: CHANGE },
    projections: {
      [PROJECT]: { widget: 'card', slots: { title: { tag: 'title' }, list: { children: { kind: ISSUE, via: 'a', limit: 2 } } } },
      [ISSUE]: { widget: 'row', slots: { title: { tag: 'title', field: 'title' } } },
    },
  }),
)
const issues = ['Oldest', 'Middle', 'Newest'].map((title, i) => event(ISSUE, [['d', `i${i}`], ['title', title], ['a', BOARD]]))
// The oldest issue's rename: its first record is past the limit, so its change must not bring it back.
const renamed = event(CHANGE, [['a', `${ISSUE}:${WRITER}:i0`], ['field', 'title'], ['value', 'Oldest, renamed']])
const world = [...withAddedApps([drawnBy]), event(PROJECT, [['d', 'board'], ['title', 'A board']]), ...issues]

const lists = (calls: unknown[][]) => calls.flatMap(([filters]) => filters as Record<string, unknown>[]).filter(isIssueList)
const isIssueList = (filter: Record<string, unknown>) => !!filter['#a'] && (filter.kinds as number[]).includes(ISSUE)
const answer = async (filters: Record<string, unknown>[]) => [
  ...world.filter((e) =>
    filters.some(
      (f) =>
        (!f.kinds || (f.kinds as number[]).includes(e.kind)) &&
        ['a', 'd', 'k'].every((name) => !f[`#${name}`] || e.tags.some((t) => t[0] === name && (f[`#${name}`] as string[]).includes(t[1]))),
    ),
  ),
  // A list read brings each file's current changes with it (SPEC §6.13).
  ...(filters.some(isIssueList) ? [renamed] : []),
]

beforeEach(() => {
  query.mockReset().mockImplementation(answer)
  queryAll.mockReset().mockImplementation(answer)
})

it('a project’s card asks for its issues with no limit, so the copy can compare them, and draws the newest the limit allows', async () => {
  const card = await resolveForeign(BOARD)
  expect(lists(queryAll.mock.calls)).toEqual([{ fields: 'newest', kinds: [ISSUE], '#a': [BOARD] }])
  expect(lists(query.mock.calls)).toEqual([])
  expect(card?.children?.map((child) => child.slots.title?.value).sort()).toEqual(['Middle', 'Newest'])
})

it('many files’ lists asked at once stay one request, never a socket question each', async () => {
  const many = Array.from({ length: 12 }, (_, i) => `${PROJECT}:${WRITER}:many${i}`)
  await readTopicDocuments(many)
  expect(queryAll).not.toHaveBeenCalled()
  const asking = query.mock.calls.filter((call) => lists([call]).length)
  expect(asking).toHaveLength(1)
  expect(lists(asking).map((f) => (f['#a'] as string[])[0]).sort()).toEqual([...many].sort())
})
