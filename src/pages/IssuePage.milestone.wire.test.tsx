/**
 * An issue's milestone on its page (ISSU-5), at the wire: after its project in the fields row, its project's milestones
 * in the plan's order and "No milestone" last, only when its project has milestones; a pick is one `milestone` change,
 * and a move into another project empties it in the same change.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-milestone-is-a-property-of-its-project-and-an-issue-names-the-one-it-is-in.md
 *
 * Nothing between the click and the relay is mocked but the workspace read. The relay is faked at `fetch`, as in
 * `heldPick.wire.test.tsx`.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkspaceState } from '@/api'
import { stubLayout } from '@/test/inlineText'

type Signed = { id: string; kind: number; pubkey: string; sig: string; tags: string[][]; content: string }

const { published } = vi.hoisted(() => {
  const published: Signed[] = []
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname
    if (init?.method === 'POST' && path.endsWith('/events')) {
      const event = JSON.parse(String(init.body)) as Signed
      published.push(event)
      return new Response(JSON.stringify({ accepted: true, event_id: event.id }), { status: 200 })
    }
    if (init?.method === 'POST' && path.endsWith('/query')) return new Response(String(init.body).includes('"times"') ? '{"times":[]}' : '[]', { status: 200 })
    return new Response('{}', { status: 404 })
  }) as typeof fetch
  return { published }
})

const TEAM = '3167adea-877f-43c4-96fb-517a2b2d5d24'
const D_PROJECT = '00000000-0000-4000-8000-000000000001'
const D_OTHER = '00000000-0000-4000-8000-000000000002'
const D_ISSUE = '00000000-0000-4000-8000-000000000011'
const AUTHOR = 'f'.repeat(64)
const PROJECT_ADDR = `30850:${AUTHOR}:${D_PROJECT}`
const OTHER_ADDR = `30850:${AUTHOR}:${D_OTHER}`
const ISSUE_ADDR = `30851:${AUTHOR}:${D_ISSUE}`
const PLACED = 'c'.repeat(64)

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
  readFolders: vi.fn(() => Promise.resolve([{ id: TEAM, name: 'Ship', hasState: true, addresses: [PROJECT_ADDR] }])),
  readFolderListing: vi.fn(() => Promise.resolve([])),
}))

import { useDirectory, useWorkspace } from '@/api'
import App from '@/App'

const milestone = (id: string, number: number, name: string) => ({ id, number, name, listed: true, prev: { listed: '', name: '', note: '', order: '' }, prevAt: 0 })
const PLAN = [milestone('m1aaaaaaaaaa', 1, 'Shared package'), milestone('m2aaaaaaaaaa', 2, 'Ship reads it')]

/** The issue in Billing, in the milestone `placedIn` (none for `''`); Billing has `milestones`, Payroll none. */
const stateWith = (placedIn: string, milestones: typeof PLAN | null = PLAN): WorkspaceState =>
  ({
    projects: [
      { addr: PROJECT_ADDR, id: D_PROJECT, author: AUTHOR, createdAt: 1, rootId: 'a'.repeat(64), title: 'Billing', description: '', descriptionFormat: 'marker', contentFolder: TEAM, key: 'BIL', status: 'planned', archived: false, fields: {}, ...(milestones ? { milestones } : {}) },
      { addr: OTHER_ADDR, id: D_OTHER, author: AUTHOR, createdAt: 1, rootId: 'd'.repeat(64), title: 'Payroll', description: '', descriptionFormat: 'marker', contentFolder: TEAM, key: 'PAY', status: 'planned', archived: false, fields: {} },
    ],
    issues: [
      {
        addr: ISSUE_ADDR, id: D_ISSUE, author: AUTHOR, createdAt: 1, rootId: 'b'.repeat(64), title: 'Invoice totals', description: '', descriptionFormat: 'marker', folder: TEAM, projectAddr: PROJECT_ADDR, ref: 'BIL-1', status: 'todo',
        fields: placedIn ? { milestone: { value: placedIn, by: AUTHOR, at: 2, format: 'marker', id: PLACED } } : {},
      },
    ],
    activity: [],
    conversations: [],
    anchors: {}, edits: {}, attachments: {}, urgent: {}, parts: {}, embeds: {},
    folders: [],
    events: [],
  }) as unknown as WorkspaceState

const open = (state: WorkspaceState) => {
  vi.mocked(useWorkspace).mockReturnValue({ state, partial: false, error: null, clock: null, loading: false, busy: false, refresh: vi.fn().mockResolvedValue(undefined), wantThreads: () => {}, live: false, fromCopy: false })
  history.replaceState(null, '', `/issue/invoice-totals-${D_ISSUE}`)
  render(<App />)
  return within(screen.getByRole('main'))
}
const tag = (event: Signed, name: string) => event.tags.find((t) => t[0] === name)?.[1]
const changes = () => published.filter((event) => event.kind === 1851)

beforeEach(() => {
  published.length = 0
  vi.mocked(useDirectory).mockReturnValue({ directory: new Map(), nameOf: () => 'Someone', personOf: () => ({ name: 'Someone' }), profileOf: () => undefined, standing: (k: string) => k })
})

stubLayout()

describe("an issue's milestone on its page (ISSU-5)", () => {
  it("shows the one it is in, and offers its project's milestones in the plan's order with No milestone last", async () => {
    const main = open(stateWith('m2aaaaaaaaaa'))
    const picker = main.getByRole('combobox', { name: 'Milestone' })
    expect(picker).toHaveTextContent('2. Ship reads it')
    await userEvent.click(picker)
    // The one it is in carries the picker's tick after its name.
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual(['1. Shared package', expect.stringMatching(/^2\. Ship reads it/), 'No milestone'])
  })

  it('reads No milestone for an issue in none', () => {
    expect(open(stateWith('')).getByRole('combobox', { name: 'Milestone' })).toHaveTextContent('No milestone')
  })

  it('reads No milestone when the milestone it names is not on its project', () => {
    expect(open(stateWith('removed00000')).getByRole('combobox', { name: 'Milestone' })).toHaveTextContent('No milestone')
  })

  it('has no picker when its project has no milestones', () => {
    const main = open(stateWith('', null))
    expect(main.getByRole('combobox', { name: 'Status' })).toBeInTheDocument()
    expect(main.queryByRole('combobox', { name: 'Milestone' })).toBeNull()
  })

  it('a pick is one milestone change on the issue, after the one it follows; No milestone empties it', async () => {
    const main = open(stateWith('m2aaaaaaaaaa'))
    await userEvent.click(main.getByRole('combobox', { name: 'Milestone' }))
    await userEvent.click(await screen.findByRole('option', { name: 'No milestone' }))
    await waitFor(() => expect(changes()).toHaveLength(1))
    const [out] = changes()
    expect([tag(out!, 'a'), tag(out!, 'field'), tag(out!, 'value'), tag(out!, 'prev'), tag(out!, 'h')]).toEqual([ISSUE_ADDR, 'milestone', '', PLACED, TEAM])
  })

  it('a move into another project empties its milestone in the same change', async () => {
    const main = open(stateWith('m1aaaaaaaaaa'))
    await userEvent.click(main.getByRole('combobox', { name: 'Project' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Payroll' }))
    await waitFor(() => expect(changes()).toHaveLength(1))
    expect(changes()[0]!.tags.filter((t) => t[0] === 'set')).toEqual([
      ['set', 'project', OTHER_ADDR, 'b'.repeat(64)],
      ['set', 'milestone', '', PLACED],
    ])
  })
})
