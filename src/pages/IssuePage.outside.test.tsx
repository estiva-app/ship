/**
 * An issue on a private team's front, opened by someone outside the team (PRI-7): an issue they filed keeps its title
 * theirs, and its status, assignee and project are the team's; anyone else's issue is the team's alone. The teams you
 * are in are read as the sidebar reads them; the workspace read is mocked, as `IssuePage.byFields.test.tsx` does.
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkspaceState } from '@/api'

globalThis.fetch = (async () => new Response('[]', { status: 200 })) as typeof fetch

const TEAM = '3167adea-877f-43c4-96fb-517a2b2d5d24'
const FRONT = '3167adea-877f-43c4-96fb-517a2b2d5d25'
const D_PROJECT = '00000000-0000-4000-8000-000000000001'
const D_ISSUE = '00000000-0000-4000-8000-000000000011'
const MEMBER = 'f'.repeat(64)

vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api')>()),
  useWorkspace: vi.fn(),
  useDirectory: vi.fn(),
  resolveInbound: vi.fn(),
  markRead: vi.fn(),
}))
vi.mock('@/auth/estivaId', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/auth/estivaId')>()), signedIn: () => true }))
vi.mock('@/api/clock', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/api/clock')>()), clockProblem: vi.fn(async () => null) }))
vi.mock('@/api/foreign', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/foreign')>()),
  readFolder: vi.fn(() => new Promise(() => {})),
  readFolders: vi.fn(() => Promise.resolve([{ id: TEAM, name: 'Leadership', hasState: true, private: true, front: FRONT }])),
  readFolderListing: vi.fn(() => Promise.resolve([])),
  // Outside Leadership: the roster read names you in no team.
  readTeamsYouAreIn: vi.fn(() => Promise.resolve(new Set<string>())),
}))

import { me, useDirectory, useWorkspace } from '@/api'
import { relay } from '@/api/store'
import App from '@/App'

vi.spyOn(relay, 'queryAll').mockResolvedValue([])

const workspace = (author: string) => {
  const project = `30850:${MEMBER}:${D_PROJECT}`
  const issue = `30851:${author}:${D_ISSUE}`
  const state = {
    projects: [{ addr: project, id: D_PROJECT, author: MEMBER, createdAt: 1, title: 'Ask Leadership', description: '', descriptionFormat: 'marker', contentFolder: FRONT, key: 'ASK', status: 'planned', archived: false, fields: {} }],
    issues: [{ addr: issue, id: D_ISSUE, author, createdAt: 1, title: 'Laptops on day one', description: 'New hires wait a week.', descriptionFormat: 'marker', folder: FRONT, projectAddr: project, ref: 'ASK-1', status: 'todo', fields: {} }],
    activity: [],
    conversations: [],
    anchors: {}, edits: {}, attachments: {}, urgent: {}, parts: {}, embeds: {},
    folders: [FRONT],
    events: [],
    threadsAt: { [FRONT]: 1 },
    mentionsOf: [issue],
  } as unknown as WorkspaceState
  return { state, partial: false, error: null, clock: null, loading: false, busy: false, refresh: vi.fn().mockResolvedValue(undefined), wantThreads: () => {}, live: false }
}

const shut = (el: HTMLElement) => el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true'
const picker = (name: string) => screen.getByRole('combobox', { name })

beforeEach(() => {
  vi.mocked(useDirectory).mockReturnValue({ directory: new Map(), nameOf: () => 'Someone', personOf: () => ({ name: 'Someone' }), profileOf: () => undefined, standing: (k: string) => k } as never)
  history.replaceState(null, '', `/issue/laptops-on-day-one-${D_ISSUE}`)
})

describe('an issue on a private team’s front, from outside the team (PRI-7)', () => {
  it('one you filed: its title stays yours; its status, assignee and project are the team’s', async () => {
    vi.mocked(useWorkspace).mockReturnValue(workspace(me))
    render(<App />)
    expect(await screen.findByRole('textbox', { name: 'Title' })).toBeInTheDocument()
    await vi.waitFor(() => expect(shut(picker('Status'))).toBe(true))
    expect(shut(picker('Assignee'))).toBe(true)
    expect(shut(picker('Project'))).toBe(true)
  })

  it('one someone else filed: its title, status, assignee and project are all the team’s', async () => {
    vi.mocked(useWorkspace).mockReturnValue(workspace(MEMBER))
    render(<App />)
    await vi.waitFor(() => expect(shut(picker('Status'))).toBe(true))
    expect(shut(picker('Project'))).toBe(true)
    expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull()
  })

  it('one you filed: its members show, with no Join or Add, since the relay takes no membership from outside the team', async () => {
    vi.mocked(useWorkspace).mockReturnValue(workspace(me))
    render(<App />)
    await vi.waitFor(() => expect(shut(picker('Status'))).toBe(true))
    fireEvent.click(await screen.findByRole('button', { name: /members?$/ }))
    const dialog = await screen.findByRole('dialog', { name: /Members/ })
    expect(within(dialog).queryByRole('button', { name: /^(Join|Leave)$/ })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /Add/ })).toBeNull()
  })
})
