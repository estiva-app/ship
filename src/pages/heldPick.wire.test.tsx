/**
 * A pick made on a page drawn from the copy on the device (SPD-5), at the wire. Miky, at the kickoff: "Hold, then send
 * or drop" — the picked status shows at once, goes on the wire only once the relay's read has landed, and is not sent
 * when someone changed that field while Ship was closed: the page says so under its fields, as Peek's held card does.
 *
 * Nothing between the click and the relay is mocked but the workspace read, which hands the page the copy's state
 * (`fromCopy: true`) and then the relay's. The relay is faked at `fetch`, as in `summary.wire.test.tsx`.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
const D_ISSUE = '00000000-0000-4000-8000-000000000011'
const AUTHOR = 'f'.repeat(64)
const PROJECT_ADDR = `30850:${AUTHOR}:${D_PROJECT}`
const ISSUE_ADDR = `30851:${AUTHOR}:${D_ISSUE}`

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
import { MANIFEST_ADDRESS } from '@/nostr/manifest-address'
import { takeStatusWords } from '@/nostr/statusWords'
import { HELD_PICK_MS } from './useHeldPick'

const stateWith = (issueStatus: string, projectStatus = 'planned'): WorkspaceState =>
  ({
    projects: [{ addr: PROJECT_ADDR, id: D_PROJECT, author: AUTHOR, createdAt: 1, rootId: 'a'.repeat(64), title: 'Billing', description: '', descriptionFormat: 'marker', contentFolder: TEAM, key: 'BIL', status: projectStatus, archived: false, fields: {} }],
    issues: [{ addr: ISSUE_ADDR, id: D_ISSUE, author: AUTHOR, createdAt: 1, rootId: 'b'.repeat(64), title: 'Invoice totals', description: '', descriptionFormat: 'marker', folder: TEAM, projectAddr: PROJECT_ADDR, ref: 'BIL-1', status: issueStatus, fields: {} }],
    activity: [],
    conversations: [],
    anchors: {},
    edits: {},
    attachments: {},
    urgent: {},
    parts: {},
    embeds: {},
    folders: [],
    events: [],
  }) as unknown as WorkspaceState

/** The workspace as the page gets it: drawn from the copy, or from the relay's read. */
const workspace = (state: WorkspaceState, fromCopy: boolean) =>
  vi.mocked(useWorkspace).mockReturnValue({ state, partial: false, error: null, clock: null, loading: false, busy: false, refresh: vi.fn().mockResolvedValue(undefined), wantThreads: () => {}, live: false, fromCopy })

const goTo = (path: string) => {
  history.replaceState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}
const tag = (event: Signed, name: string) => event.tags.find((t) => t[0] === name)?.[1]
const statusChanges = () => published.filter((event) => event.kind === 1851 && tag(event, 'field') === 'status')

beforeEach(() => {
  published.length = 0
  vi.mocked(useDirectory).mockReturnValue({ directory: new Map(), nameOf: () => 'Someone', personOf: () => ({ name: 'Someone' }), profileOf: () => undefined, standing: (k: string) => k })
})
afterEach(() => {
  vi.useRealTimers()
})

stubLayout()

/** Open the issue drawn from the copy, its status Todo there, and pick In Progress. */
async function pickOnCopy(user = userEvent.setup()) {
  workspace(stateWith('todo'), true)
  goTo(`/issue/invoice-totals-${D_ISSUE}`)
  const view = render(<App />)
  const main = within(screen.getByRole('main'))
  await user.click(main.getByRole('combobox', { name: 'Status' }))
  await user.click(await screen.findByRole('option', { name: 'In Progress' }))
  return { main, rerender: () => view.rerender(<App />) }
}

describe('an issue’s title drawn from the copy', () => {
  it('cannot be renamed until the relay’s read has landed, so no rename is written over one made meanwhile', async () => {
    // The editors' code already here, as on a reopen that has it cached: the title would be editable at once.
    await import('@/components/editing/HeaderEditing')
    workspace(stateWith('todo'), true)
    goTo(`/issue/invoice-totals-${D_ISSUE}`)
    const view = render(<App />)
    const main = within(screen.getByRole('main'))
    await act(async () => {
      await new Promise((resolve) => queueMicrotask(() => resolve(undefined)))
    })
    expect(main.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(main.queryByRole('textbox', { name: 'Title' })).toBeNull()

    workspace(stateWith('todo'), false)
    view.rerender(<App />)
    expect(await main.findByRole('textbox', { name: 'Title' })).toBeInTheDocument()
  })
})

describe('a status Ship’s own manifest words anew while the issue is open (ANE-4)', () => {
  const manifest = (value: string, label: string) => {
    const [kind, pubkey, d] = MANIFEST_ADDRESS.split(':')
    return { id: label, sig: 's', kind: Number(kind), pubkey, created_at: 1, tags: [['d', d]], content: JSON.stringify({ vocabularies: { statuses: [{ value, label }], issueStatuses: [{ value, label }] } }) }
  }
  afterEach(() => act(() => takeStatusWords([])))

  it('says the new word on the page and in the open picker, which stays open', async () => {
    const user = userEvent.setup()
    workspace(stateWith('cancelled'), false)
    goTo(`/issue/invoice-totals-${D_ISSUE}`)
    render(<App />)
    const status = within(screen.getByRole('main')).getByRole('combobox', { name: 'Status' })
    expect(status).toHaveTextContent('Cancelled')
    await user.click(status)
    expect(await screen.findByRole('option', { name: 'Cancelled' })).toBeInTheDocument()
    act(() => takeStatusWords([manifest('cancelled', 'Canceled')]))
    expect(screen.getByRole('option', { name: 'Canceled' })).toBeInTheDocument()
    expect(status).toHaveTextContent('Canceled')
  })

  it('says it in the lists of issues and projects, made from the workspace before', async () => {
    const user = userEvent.setup()
    workspace(stateWith('todo'), false)
    goTo('/issues')
    render(<App />)
    const main = screen.getByRole('main')
    await user.click(within(main).getByRole('tab', { name: /All/ }))
    expect(main).toHaveTextContent('Todo')
    act(() => takeStatusWords([manifest('todo', 'Up next')]))
    expect(main).toHaveTextContent('Up next')
    expect(main).not.toHaveTextContent('Todo')
    // The projects' rows are held for as long as the workspace is the same.
    const state = stateWith('todo', 'in_progress')
    workspace({ ...state, projects: state.projects.map((project) => ({ ...project, stage: 'started' })) }, false)
    act(() => goTo('/projects'))
    const projects = screen.getByRole('main')
    await user.click(await within(projects).findByRole('tab', { name: /All/ }))
    expect(projects).toHaveTextContent('In Progress')
    act(() => takeStatusWords([manifest('in_progress', 'Underway')]))
    expect(projects).toHaveTextContent('Underway')
    expect(projects).not.toHaveTextContent('In Progress')
  })
})

describe('a status picked on an issue drawn from the copy', () => {
  it('shows at once, and goes on the wire only once the relay’s read has landed with the status the page showed', async () => {
    const { main, rerender } = await pickOnCopy()
    expect(main.getByRole('combobox', { name: 'Status' })).toHaveTextContent('In Progress')
    expect(statusChanges()).toHaveLength(0)

    workspace(stateWith('todo'), false)
    rerender()
    await waitFor(() => expect(statusChanges()).toHaveLength(1))
    const [change] = statusChanges()
    expect(tag(change, 'value')).toBe('in_progress')
    expect(tag(change, 'a')).toBe(ISSUE_ADDR)
    expect(tag(change, 'h')).toBe(TEAM)
    expect(main.queryByText(/Not sent/)).toBeNull()
  })

  it('is not sent when someone changed the status while Ship was closed, and the page says what it is now', async () => {
    const { main, rerender } = await pickOnCopy()

    workspace(stateWith('cancelled'), false)
    rerender()
    expect(await main.findByText('Not sent: changed meanwhile to Cancelled.')).toBeInTheDocument()
    expect(main.getByRole('combobox', { name: 'Status' })).toHaveTextContent('Cancelled')
    expect(statusChanges()).toHaveLength(0)
  })

  it('is not sent when the issue was deleted while Ship was closed, though its status is the one the page showed', async () => {
    const { main, rerender } = await pickOnCopy()
    const deleted = stateWith('todo')
    Object.assign(deleted.issues[0], { deleted: true })

    workspace(deleted, false)
    rerender()
    expect(await main.findByText('Not sent: deleted meanwhile.')).toBeInTheDocument()
    expect(statusChanges()).toHaveLength(0)
  })

  it('is not sent, and says so, when the relay has not answered within the wait', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { main } = await pickOnCopy(userEvent.setup({ advanceTimers: vi.advanceTimersByTime }))
    act(() => {
      vi.advanceTimersByTime(HELD_PICK_MS)
    })
    expect(main.getByText('Not sent: Ship could not reach the server. Try again.')).toBeInTheDocument()
    expect(main.getByRole('combobox', { name: 'Status' })).toHaveTextContent('Todo')
    expect(statusChanges()).toHaveLength(0)
  })

  it('control: picked on a page drawn from the relay, it goes on the wire at once', async () => {
    workspace(stateWith('todo'), false)
    goTo(`/issue/invoice-totals-${D_ISSUE}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    await userEvent.click(main.getByRole('combobox', { name: 'Status' }))
    await userEvent.click(await screen.findByRole('option', { name: 'In Progress' }))
    await waitFor(() => expect(statusChanges()).toHaveLength(1))
  })
})

describe('a status picked on a project drawn from the copy', () => {
  it('goes on the wire once the relay’s read has landed, on the project', async () => {
    workspace(stateWith('todo'), true)
    goTo(`/project/billing-${D_PROJECT}`)
    const view = render(<App />)
    const main = within(screen.getByRole('main'))
    await userEvent.click(main.getByRole('combobox', { name: 'Status' }))
    await userEvent.click(await screen.findByRole('option', { name: 'In Progress' }))
    expect(statusChanges()).toHaveLength(0)

    workspace(stateWith('todo'), false)
    view.rerender(<App />)
    await waitFor(() => expect(statusChanges()).toHaveLength(1))
    expect(tag(statusChanges()[0], 'a')).toBe(PROJECT_ADDR)
  })
})
