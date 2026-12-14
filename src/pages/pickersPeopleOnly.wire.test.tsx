/**
 * Ship's lead picker offers people only, never an agent, while the assignee picker keeps them until an issue can be
 * handed to your agent (NOA-6; the project's Decision of 10 Dec). Drawn on the real pages, with the directory saying
 * whom each key stands for, as the shared `personOfFrom` answers it.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-persons-agent-is-with-them-wherever-they-are-and-is-never-a-member-beside-them.md
 */
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkspaceState } from '@/api'
import { stubLayout } from '@/test/inlineText'

vi.hoisted(() => {
  // Before any module loads: every read answers nothing, and nothing is written here.
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname
    if (init?.method === 'POST' && path.endsWith('/query')) return new Response(String(init.body).includes('"times"') ? '{"times":[]}' : '[]', { status: 200 })
    return new Response('{}', { status: 404 })
  }) as typeof fetch
})

const MIKY = 'a'.repeat(64)
const KATERINA = 'b'.repeat(64)
/** Miky's Claude: its profile names Miky. */
const CLAUDE = 'c'.repeat(64)
/** A service's bot: its profile names nobody. */
const SERVICE = 'd'.repeat(64)
const FOLDER = '11111111-1111-4111-8111-111111111111'
const D_PROJECT = '00000000-0000-4000-8000-000000000001'
const D_ISSUE = '00000000-0000-4000-8000-000000000002'
const D_OTHER = '00000000-0000-4000-8000-000000000003'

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
  readFolders: vi.fn(() => Promise.resolve([{ id: FOLDER, name: 'Team', hasState: true, addresses: [] }])),
  readFolderListing: vi.fn(() => Promise.resolve([])),
}))

import { useDirectory, useWorkspace } from '@/api'
import App from '@/App'

const PROJECT_ADDR = `30850:${MIKY}:${D_PROJECT}`
const issue = (id: string, author: string, title: string) =>
  ({ addr: `30851:${author}:${id}`, id, author, createdAt: 1, title, description: '', descriptionFormat: 'marker', projectAddr: PROJECT_ADDR, contentFolder: FOLDER, key: 'BIL-1', status: 'todo', fields: {} })

const STATE = {
  projects: [{ addr: PROJECT_ADDR, id: D_PROJECT, author: MIKY, createdAt: 1, title: 'Billing', description: '', descriptionFormat: 'marker', contentFolder: FOLDER, key: 'BIL', status: 'planned', archived: false, fields: {} }],
  // Claude filed one and a service's bot the other: both are among the people the workspace snapshot names.
  issues: [{ ...issue(D_ISSUE, CLAUDE, 'Rounding'), assignee: KATERINA }, issue(D_OTHER, SERVICE, 'Nightly import')],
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
} as unknown as WorkspaceState

const NAMES: Record<string, string> = { [MIKY]: 'Miky', [KATERINA]: 'Katerina', [CLAUDE]: 'Claude (steered by Miky)', [SERVICE]: 'Importer' }
const BOTS = new Set([CLAUDE, SERVICE])

const goTo = (path: string) => {
  history.replaceState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}

beforeEach(() => {
  vi.mocked(useWorkspace).mockReturnValue({ state: STATE, partial: false, error: null, clock: null, loading: false, busy: false, refresh: vi.fn(), wantThreads: () => {}, live: false })
  vi.mocked(useDirectory).mockReturnValue({
    directory: new Map(),
    nameOf: (k: string) => NAMES[k] ?? k.slice(0, 8),
    personOf: (k: string) => ({ name: NAMES[k] ?? k.slice(0, 8), bot: BOTS.has(k) }),
    profileOf: (k: string) => (NAMES[k] ? { pubkey: k, name: NAMES[k], createdAt: 1, bot: BOTS.has(k), ...(k === CLAUDE ? { owner: MIKY } : {}) } : undefined),
    standing: (k: string) => (k === CLAUDE ? MIKY : k === SERVICE ? null : k),
  })
})

stubLayout()

async function optionsOf(picker: string): Promise<string[]> {
  const main = within(screen.getByRole('main'))
  await userEvent.click(await main.findByRole('combobox', { name: picker }))
  return (await screen.findAllByRole('option')).map((option) => option.textContent ?? '')
}

describe('who a picker offers (NOA-6)', () => {
  it("a project's lead picker offers people, and no agent: neither a person's Claude nor a bot nobody owns", async () => {
    goTo(`/project/billing-${D_PROJECT}`)
    render(<App />)
    const offered = await optionsOf('Assignee')
    expect(offered.some((label) => label.includes('Miky'))).toBe(true)
    expect(offered.some((label) => label.includes('Katerina'))).toBe(true)
    expect(offered.some((label) => label.includes('Claude'))).toBe(false)
    expect(offered.some((label) => label.includes('Importer'))).toBe(false)
  })

  it("an issue's assignee picker still offers Claude, until an issue can be handed to your agent", async () => {
    goTo(`/issue/${D_ISSUE}`)
    render(<App />)
    const offered = await optionsOf('Assignee')
    expect(offered.some((label) => label.includes('Claude (steered by Miky)'))).toBe(true)
  })
})
