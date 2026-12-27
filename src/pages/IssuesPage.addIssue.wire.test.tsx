/**
 * Adding an issue from the Issues page, at the wire (SHI-101): the number it takes passes every deleted issue's and
 * every one a file turned back into a To-do holds (SPEC §6.1, §6.15), read while the title is typed, and only the
 * issue's own team is read again before the dialog closes. Nothing between the click and the relay is mocked but the
 * workspace read; the relay is faked at `fetch`, as in `projectFolder.wire.test.tsx`.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { WorkspaceState } from '@/api'
import { stubLayout } from '@/test/inlineText'

type Signed = { id: string; kind: number; pubkey: string; sig: string; created_at: number; tags: string[][]; content: string }

const { published, asked, relay } = vi.hoisted(() => {
  const published: Signed[] = []
  const asked: Record<string, unknown>[] = []
  /** `rows` newest first, two to a page; `broken`: reads of the files themselves fail. */
  const relay = { rows: [] as { created_at: number }[], events: [] as Signed[], broken: false }
  const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 })
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname
    if (init?.method === 'POST' && path.endsWith('/events')) {
      const event = JSON.parse(String(init.body)) as Signed
      published.push(event)
      return json({ accepted: true, event_id: event.id })
    }
    if (init?.method === 'POST' && path.endsWith('/query')) {
      const filters = JSON.parse(String(init.body)) as Record<string, unknown>[]
      asked.push(...filters)
      const times = filters.find((f) => f.fields === 'times')
      if (times) {
        const until = (times.until as number | undefined) ?? Infinity
        return json({ times: (times.kinds as number[])?.includes(30851) ? relay.rows.filter((row) => row.created_at <= until).slice(0, 2) : [] })
      }
      if (relay.broken && filters.some((f) => f.ids)) return new Response('{}', { status: 400 })
      const named = (f: Record<string, unknown>, event: Signed) => {
        const has = (name: string) => event.tags.some((t) => t[0] === name && (f[`#${name}`] as string[]).includes(t[1]!))
        if (f.ids) return (f.ids as string[]).includes(event.id)
        if (!(f.kinds as number[] | undefined)?.includes(event.kind)) return false
        return f['#d'] ? has('d') : f['#O'] ? has('O') : false
      }
      return json(relay.events.filter((event) => filters.some((f) => named(f, event))))
    }
    return new Response('{}', { status: 404 })
  }) as typeof fetch
  return { published, asked, relay }
})

const TEAM = '3167adea-877f-43c4-96fb-517a2b2d5d24'
const D_PROJECT = '00000000-0000-4000-8000-000000000001'
const D_DELETED = '00000000-0000-4000-8000-000000000008'
const D_TODO = '00000000-0000-4000-8000-000000000009'
const AUTHOR = 'f'.repeat(64)
const PROJECT_ADDR = `30850:${AUTHOR}:${D_PROJECT}`

vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api')>()),
  useWorkspace: vi.fn(),
  useDirectory: vi.fn(),
  resolveInbound: vi.fn(),
}))
vi.mock('@/api/clock', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/api/clock')>()), clockProblem: vi.fn(async () => null) }))
vi.mock('@/api/foreign', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/foreign')>()),
  readFolder: vi.fn(() => new Promise(() => {})),
  readFolders: vi.fn(() => Promise.resolve([{ id: TEAM, name: 'Team', hasState: true, addresses: [PROJECT_ADDR] }])),
  readFolderListing: vi.fn(() => Promise.resolve([])),
}))

import { useDirectory, useWorkspace } from '@/api'
import { forgetNumbering } from '@/api/writes'
import App from '@/App'

const STATE = {
  projects: [{ addr: PROJECT_ADDR, id: D_PROJECT, author: AUTHOR, createdAt: 1, title: 'Billing', description: '', descriptionFormat: 'marker', contentFolder: TEAM, key: 'BIL', status: 'planned', archived: false, fields: {} }],
  issues: [{ addr: `30851:${AUTHOR}:00000000-0000-4000-8000-000000000002`, id: '00000000-0000-4000-8000-000000000002', author: AUTHOR, createdAt: 1, title: 'Seen', description: '', descriptionFormat: 'marker', folder: TEAM, projectAddr: PROJECT_ADDR, ref: 'BIL-2', status: 'todo', fields: {} }],
  activity: [], conversations: [], anchors: {}, edits: {}, attachments: {}, urgent: {}, parts: {}, embeds: {}, folders: [], events: [],
} as unknown as WorkspaceState

const event = (id: string, kind: number, tags: string[][]): Signed => ({ id: id.repeat(64), kind, pubkey: AUTHOR, sig: '0'.repeat(128), created_at: 100, tags, content: '' })
const change = (id: string, address: string, field: string, value: string) =>
  event(id, 1851, [['a', address], ['O', address.split(':')[2]!], ['K', address.split(':')[0]!], ['field', field], ['value', value], ['h', TEAM], ['ts', '100000']])
const row = (address: string, changes: { id: string; fields: string[] }[], created_at = 100) => ({ a: address, created_at, h: TEAM, changes: changes.map((c) => ({ created_at: 100, ...c })) })

const refresh = vi.fn()
const timesOfIssues = () => asked.filter((f) => f.fields === 'times' && (f.kinds as number[])?.includes(30851) && !f['#d'])

beforeEach(() => {
  published.length = 0
  asked.length = 0
  relay.rows = []
  relay.events = []
  relay.broken = false
  // The read is kept for the tab: each test is a new one.
  forgetNumbering()
  refresh.mockReset().mockResolvedValue(undefined)
  vi.mocked(useWorkspace).mockReturnValue({ state: STATE, partial: false, error: null, clock: null, loading: false, busy: false, refresh, wantThreads: () => {}, live: false, fromCopy: false })
  vi.mocked(useDirectory).mockReturnValue({ directory: new Map(), nameOf: () => 'Someone', personOf: () => ({ name: 'Someone' }), profileOf: () => undefined, standing: (k: string) => k })
})

stubLayout()

async function openDialog() {
  history.replaceState(null, '', '/issues')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Add issue' }))
  return within(screen.getByRole('dialog', { name: /New issue/ }))
}

function create(dialog: ReturnType<typeof within>) {
  fireEvent.change(dialog.getByRole('textbox', { name: /^Title/ }), { target: { value: 'Rounding' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Create issue' }))
}

const refSent = async () => {
  await waitFor(() => expect(published.filter((e) => e.kind === 30851)).toHaveLength(1))
  return published.find((e) => e.kind === 30851)!.tags.find((t) => t[0] === 'ref')?.[1]
}

it('reads the deleted issues as the dialog opens, before Create issue, and once', async () => {
  const dialog = await openDialog()
  await waitFor(() => expect(timesOfIssues().length).toBeGreaterThan(0))
  const before = timesOfIssues().length
  expect(published).toHaveLength(0)
  create(dialog)
  expect(await refSent()).toBe('BIL-3')
  expect(timesOfIssues()).toHaveLength(before)
})

it('a new issue never takes the number of a deleted one', async () => {
  const deleted = `30851:${AUTHOR}:${D_DELETED}`
  relay.rows = [row(deleted, [{ id: '1'.repeat(64), fields: ['deleted'] }])]
  relay.events = [event('2', 30851, [['d', D_DELETED], ['title', 'Gone'], ['h', TEAM], ['a', PROJECT_ADDR], ['ref', 'BIL-8']]), change('1', deleted, 'deleted', 'true')]
  create(await openDialog())
  expect(await refSent()).toBe('BIL-9')
})

it('a new issue never takes the number of a deleted one on a later page of the read', async () => {
  const deleted = `30851:${AUTHOR}:${D_DELETED}`
  relay.rows = [row(`30851:${AUTHOR}:live-1`, [], 300), row(`30851:${AUTHOR}:live-2`, [], 200), row(deleted, [{ id: '1'.repeat(64), fields: ['deleted'] }])]
  relay.events = [event('2', 30851, [['d', D_DELETED], ['title', 'Gone'], ['h', TEAM], ['a', PROJECT_ADDR], ['ref', 'BIL-8']]), change('1', deleted, 'deleted', 'true')]
  create(await openDialog())
  expect(await refSent()).toBe('BIL-9')
})

it('makes no issue while the deleted ones cannot be read, and keeps the dialog open; Create again makes it', async () => {
  const deleted = `30851:${AUTHOR}:${D_DELETED}`
  relay.rows = [row(deleted, [{ id: '1'.repeat(64), fields: ['deleted'] }])]
  relay.events = [event('2', 30851, [['d', D_DELETED], ['title', 'Gone'], ['h', TEAM], ['a', PROJECT_ADDR], ['ref', 'BIL-8']]), change('1', deleted, 'deleted', 'true')]
  relay.broken = true
  const dialog = await openDialog()
  create(dialog)
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Create issue' })).toBeEnabled())
  expect(published).toHaveLength(0)
  relay.broken = false
  fireEvent.click(dialog.getByRole('button', { name: 'Create issue' }))
  expect(await refSent()).toBe('BIL-9')
})

it('a new issue never takes the number of an issue turned back into a To-do', async () => {
  relay.rows = [row(`30851:${AUTHOR}:${D_TODO}`, [{ id: '3'.repeat(64), fields: ['form'] }])]
  relay.events = [change('4', `30852:${AUTHOR}:${D_TODO}`, 'ref', 'BIL-11')]
  create(await openDialog())
  expect(await refSent()).toBe('BIL-12')
})

it("closes once the issue's own team is read again, not the whole workspace", async () => {
  create(await openDialog())
  await waitFor(() => expect(screen.queryByRole('dialog', { name: /New issue/ })).toBeNull())
  expect(published.filter((e) => e.kind === 30851)).toHaveLength(1)
  expect(refresh.mock.calls).toEqual([[[TEAM]]])
})

// Last: the tab keeps every number it has seen, so BIL-20 stays taken for any test after this one.
it('a new issue never takes the number of an issue removed by somebody else after the dialog opened', async () => {
  const highest = { ...STATE.issues[0]!, addr: `30851:${AUTHOR}:${D_TODO}`, id: D_TODO, ref: 'BIL-20' }
  const workspace = (state: WorkspaceState) => ({ state, partial: false, error: null, clock: null, loading: false, busy: false, refresh, wantThreads: () => {}, live: false, fromCopy: false })
  vi.mocked(useWorkspace).mockReturnValue(workspace({ ...STATE, issues: [...STATE.issues, highest] }))
  history.replaceState(null, '', '/issues')
  const { rerender } = render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Add issue' }))
  await waitFor(() => expect(timesOfIssues().length).toBeGreaterThan(0))
  // Turned back into a To-do elsewhere: it leaves the workspace, and is not among the deleted ones it hears.
  vi.mocked(useWorkspace).mockReturnValue(workspace({ ...STATE }))
  rerender(<App />)
  create(within(screen.getByRole('dialog', { name: /New issue/ })))
  expect(await refSent()).toBe('BIL-21')
})
