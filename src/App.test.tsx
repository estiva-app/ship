import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { WorkspaceState } from '@/api'
import { RelayBusyError, addrToNaddr } from '@estiva-app/protocol'

const { ME, OTHER } = vi.hoisted(() => ({ ME: 'e'.repeat(64), OTHER: 'f'.repeat(64) }))

vi.mock('@/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api')>()
  return {
    ...actual,
    me: ME,
    useWorkspace: vi.fn(),
    useDirectory: vi.fn(),
    resolveInbound: vi.fn(),
    createProject: vi.fn(),
    createIssue: vi.fn(),
    setIssueField: vi.fn(),
    setProjectField: vi.fn(),
    archiveProject: vi.fn(),
    deleteProject: vi.fn(),
    deleteIssue: vi.fn(),
    startConversation: vi.fn(),
    // The listing read is the relay's; here the project lists in its own Folder.
    workFolder: vi.fn((project: { contentFolder: string }) => project.contentFolder),
    reply: vi.fn(),
  }
})

/** Whether the signer on the device is being asked again; `auth/deviceKeys.test.tsx` holds the hook to the real signer. */
const signer = vi.hoisted(() => ({ silent: false }))
vi.mock('./auth/deviceKeys', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./auth/deviceKeys')>()),
  useSignerSilent: () => signer.silent,
}))
/* A Folder is read through the projection layer, not the workspace: held
   pending here, so the folder page stays in its own loading state. */
vi.mock('@/api/foreign', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/foreign')>()),
  readFolder: vi.fn(() => new Promise(() => {})),
  // One team, so a new project has somewhere to be filed (FOL-2); its state lists Live, so the rail names it (FOL-3).
  readFolders: vi.fn(() =>
    Promise.resolve([{ id: '3167adea-877f-43c4-96fb-517a2b2d5d24', name: 'Ship', hasState: true, addresses: ['30850:x:00000000-0000-4000-8000-000000000001'] }]),
  ),
}))

import { archiveProject, createIssue, createProject, deleteIssue, deleteProject, resolveInbound, setIssueField, startConversation, useDirectory, useWorkspace } from '@/api'
import { fireEvent } from '@testing-library/react'
import { sayAppsChanged } from '@/api/appsVersion'
import App, { sidebarProps } from './App'

/**
 * Fixture identities are real uuids, because a route now carries the `d` alone
 * (RFC 0.5 §7.2) and `identifierFromRef` reads it off the tail. An `id` like
 * `30850:x:live` builds a path that parses back to nothing, so a test using one
 * would land on the issue list and look like a routing bug.
 */
const D = (n: string) => `00000000-0000-4000-8000-0000000000${n}`
const LIVE = D('01')
const OLD = D('02')
const MINE = D('03')

/** What each of Ship's issue statuses means, as the fold puts it beside the status (EAC-3). */
const STAGE: Record<string, 'open' | 'started' | 'done' | 'dropped'> = { todo: 'open', in_progress: 'started', done: 'done', cancelled: 'dropped' }

// `archived` and the field it is folded from, together, as the fold writes them (FOL-46 reads the field).
const project = (d: string, title: string, archived = false) => ({
  addr: `30850:x:${d}`, id: d, author: OTHER, createdAt: 1, title, description: '', descriptionFormat: 'marker' as const, contentFolder: 'f', status: 'planned', stage: 'open' as const, archived,
  // The winning change is the one the tests below put in the activity list, by its id.
  fields: (archived ? { archived: { value: 'true', by: OTHER, at: 1, format: 'marker' as const, id: 'c'.repeat(64) } } : {}) as WorkspaceState['projects'][number]['fields'],
})
const issue = (d: string, projectAddr: string | undefined, status: string) => ({
  addr: `30851:x:${d}`, id: d, author: OTHER, createdAt: 1, title: `issue ${d.slice(-2)}`, description: '', descriptionFormat: 'marker' as const, folder: 'f', projectAddr, status, stage: STAGE[status], fields: {},
})

const STATE: WorkspaceState = {
  projects: [project(LIVE, 'Live'), project(OLD, 'Old', true), { ...project(MINE, 'Mine'), author: ME, lead: OTHER }],
  issues: [
    issue(D('11'), `30850:x:${LIVE}`, 'todo'),
    issue(D('12'), `30850:x:${LIVE}`, 'done'),
    issue(D('13'), `30850:x:${OLD}`, 'todo'),
    { ...issue(D('14'), undefined, 'in_progress'), assignee: ME, ref: 'X-4' },
  ],
  activity: [
    { id: 'ch1', author: OTHER, createdAt: 99, target: `30851:x:${D('11')}`, field: 'status', value: 'todo', note: '', format: 'marker' as const },
    { id: 'ch2', author: OTHER, createdAt: 100, target: `30851:x:${D('14')}`, field: 'assignee', value: ME, note: '', format: 'marker' as const },
    { id: 'ch3', author: ME, createdAt: 101, target: `30851:x:${D('14')}`, field: 'status', value: 'in_progress', note: '', format: 'marker' as const },
  ],
  conversations: [
    { id: 'c1', root: { id: 'c1', author: OTHER, createdAt: 5, body: 'hi nostr:naddr1qqxyz', folder: 'f', about: [`30851:x:${D('14')}`] }, replies: [], about: [`30851:x:${D('14')}`], createdAt: 5, lastAt: 5 },
    { id: 'c2', root: { id: 'c2', author: ME, createdAt: 6, body: 'about the project', folder: 'f', about: [] }, replies: [{ id: 'c3', author: OTHER, createdAt: 7, body: 'reply', folder: 'f', about: [] }], about: [], createdAt: 6, lastAt: 7 },
  ],
  // `c1` names the issue in its *tags*, so it is that issue's own comment
  // rather than a passing mention of it — SPEC §6.4, CON-7.
  anchors: { c1: [`30851:x:${D('14')}`] },
  // No edits in the fixture: an unedited workspace is the ordinary case, and
  // `edits.test.ts` covers the fold itself (CON-4).
  edits: {},
  // Nor attachments: `scripts/attachments.test.ts` covers the fold and
  // `ui/Attachment.test.tsx` the drawing (CON-12).
  attachments: {},
  urgent: {},
  parts: {},
  embeds: {},
  folders: [],
  events: [],
}
// Every conversation the pages draw is held, as once a page's read of them has landed (APP-5).
STATE.threadsAt = { f: 0 }
STATE.mentionsOf = [...STATE.projects, ...STATE.issues].map((file) => file.addr)

const refresh = vi.fn().mockResolvedValue(undefined)

const goTo = (path: string) => {
  history.replaceState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}

beforeEach(() => {
  goTo('/')
  refresh.mockClear()
  for (const write of [createProject, createIssue, setIssueField, archiveProject, deleteProject, deleteIssue, startConversation]) vi.mocked(write).mockReset()
  vi.mocked(useWorkspace).mockReturnValue({ state: STATE, partial: false, error: null, clock: null, loading: false, busy: false, refresh , wantThreads: () => {}, live: false })
  vi.mocked(useDirectory).mockReturnValue({
    directory: new Map(),
    nameOf: (k: string) => (k === ME ? 'Me Myself' : 'Someone'),
    personOf: (k: string) => ({ name: k === ME ? 'Me Myself' : 'Someone' }),
    profileOf: () => undefined,
    standing: (k: string) => k,
  })
  vi.mocked(resolveInbound).mockReset()
})

describe('sidebarProps — the old app\'s counting rules', () => {
  it('counts open issues outside archived projects, and the projects on the Active tab', () => {
    const props = sidebarProps(STATE, { name: 'issues' })
    // 1 (todo, live) + 4 (in_progress, no project); 2 is done, 3 is in an archived project.
    expect(props.openIssues).toBe(2)
    // Every project here is Planned, so none is on Active, the tab the entry opens (SHIPS-7).
    expect(props.activeProjects).toBe(0)
    const started = { ...STATE, projects: STATE.projects.map((p) => ({ ...p, status: 'in_progress', stage: 'started' as const })) }
    // Old is archived; Live and Mine are in progress.
    expect(sidebarProps(started, { name: 'issues' }).activeProjects).toBe(2)
    expect(props.current).toEqual({ entry: 'issues' })
  })

  // SHIPS-5: a project or an issue marks its team's entry; one in no team, the top entry.
  it("marks the open project's team's Projects, and an issue's project's team's Issues", () => {
    const teams = [{ id: 'f', name: 'Team' }]
    expect(sidebarProps(STATE, { name: 'project', d: LIVE, view: 'table' }, teams).current).toEqual({ entry: 'projects', folder: 'f' })
    expect(sidebarProps(STATE, { name: 'issue', d: D('11') }, teams).current).toEqual({ entry: 'issues', folder: 'f' })
    expect(sidebarProps(STATE, { name: 'issue', d: D('14') }, teams).current).toEqual({ entry: 'issues', folder: undefined })
    expect(sidebarProps(STATE, { name: 'project', d: LIVE, view: 'table' }).current).toEqual({ entry: 'projects', folder: undefined })
    expect(sidebarProps(STATE, { name: 'issues', folder: 'f' }, teams).hrefFor('projects', 'f')).toBe('/app/teams/f/projects')
  })
})

describe('App — the browser tab names the page, then Ship (SFX-2)', () => {
  it('names a list page by its heading, and an issue by its ref and title', async () => {
    goTo('/issues')
    const { unmount } = render(<App />)
    await waitFor(() => expect(document.title).toBe('Issues – Ship'))
    unmount()
    goTo(`/issue/${D('14')}`)
    render(<App />)
    await waitFor(() => expect(document.title).toBe('X-4 issue 14 – Ship'))
  })

  it('says only Ship while the next page loads, not the title of the page before', async () => {
    goTo(`/issue/${D('14')}`)
    render(<App />)
    await waitFor(() => expect(document.title).toBe('X-4 issue 14 – Ship'))
    // The next issue is not in the workspace yet: the same app moves on, and the tab lets go of issue 14.
    vi.mocked(useWorkspace).mockReturnValue({ state: { ...STATE, issues: STATE.issues.filter((issue) => issue.id !== D('11')) }, partial: false, error: null, clock: null, loading: true, busy: false, refresh, wantThreads: () => {}, live: false })
    act(() => goTo(`/issue/${D('11')}`))
    await waitFor(() => expect(document.title).toBe('Ship'))
  })
})

describe('App — the shell around the route', () => {
  it('shows the viewer by name, the counts from the relay, and opens an empty address on Topics (SHIPS-5)', async () => {
    render(<App />)
    expect(within(screen.getByRole('banner')).getByText('Me Myself')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Issues/ })).toHaveTextContent('2')
    await waitFor(() => expect(location.pathname).toBe('/topics'))
  })

  it('shows a read error as plain words in a banner, never the server’s, and keeps the shell', () => {
    vi.mocked(useWorkspace).mockReturnValue({ state: STATE, partial: false, error: 'query failed: NIP-98: replay detected', clock: null, loading: false, busy: false, refresh: async () => {} , wantThreads: () => {}, live: false })
    render(<App />)
    expect(screen.getByText('Could not load. Try again in a moment.')).toBeInTheDocument()
    expect(screen.queryByText(/NIP-98|query failed|relay/)).toBeNull()
    expect(within(screen.getByRole('banner')).getByText('Me Myself')).toBeInTheDocument()
  })

  it('an issue opened past the relay’s per-minute limit shows the issue’s loading shape, not a blank page (SHI-61)', () => {
    goTo(`/issue/${D('14')}`)
    vi.mocked(useWorkspace).mockReturnValue({ state: null, partial: false, error: null, clock: null, loading: false, busy: true, refresh, wantThreads: () => {}, live: false })
    render(<App />)
    expect(document.querySelector('[data-loading="workspace"]')).toHaveAttribute('data-shape', 'issue')
  })

  it('says to wait while a page that never drew waits on a silent signer, and nothing over one that did (PEEKS-26)', () => {
    signer.silent = true
    onTestFinished(() => void (signer.silent = false))
    vi.mocked(useWorkspace).mockReturnValue({ state: null, partial: false, error: null, clock: null, loading: true, busy: false, refresh, wantThreads: () => {}, live: false })
    const { unmount } = render(<App />)
    expect(screen.getByText('Wait a moment…')).toBeInTheDocument()
    unmount()

    vi.mocked(useWorkspace).mockReturnValue({ state: STATE, partial: false, error: null, clock: null, loading: false, busy: false, refresh, wantThreads: () => {}, live: false })
    render(<App />)
    expect(screen.queryByText('Wait a moment…')).toBeNull()
  })

  it('offers Try again when the page could not load, and reads it anew (PEEKS-26)', async () => {
    const again = vi.fn(async () => {})
    vi.mocked(useWorkspace).mockReturnValue({ state: null, partial: false, error: 'Estiva ID did not answer. Try again.', clock: null, loading: true, busy: false, refresh: again, wantThreads: () => {}, live: false })
    render(<App />)
    expect(screen.getByText('Could not load. Try again in a moment.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(again).toHaveBeenCalledWith()
  })

  it('says the clock sentence, not the read error, when a wrong clock is why the read failed (SHI-53)', () => {
    const sentence = "This computer's clock is 20 minutes ahead of the relay's — the relay would refuse anything signed now. Set the clock and try again."
    vi.mocked(useWorkspace).mockReturnValue({ state: STATE, partial: false, error: 'NIP-98 created_at out of range (delta: 1200s)', clock: sentence, loading: false, busy: false, refresh: async () => {}, wantThreads: () => {}, live: false })
    render(<App />)
    expect(screen.getByText(sentence)).toBeInTheDocument()
    expect(screen.queryByText('Could not load. Try again in a moment.')).not.toBeInTheDocument()
  })

  it('lands an inbound reference on the object it names', async () => {
    vi.mocked(resolveInbound).mockResolvedValue({ addr: `30851:x:${D('11')}`, kind: 'issue' })
    goTo('/o/naddr1abc')
    render(<App />)
    // The address it resolved to becomes a §7.2 path — the `d` alone.
    await waitFor(() => expect(location.pathname).toBe(`/issue/${D('11')}`))
    expect(resolveInbound).toHaveBeenCalledWith('naddr1abc')
  })

  describe('a link to a highlight no project has added (HIGH-4)', () => {
    /** Ship at its real host, with the tab's own navigation watched. */
    const atShip = () => {
      goTo('/o/naddr1highlight')
      const replace = vi.fn()
      const spy = vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, hostname: 'ship.estiva.app', replace } as Location)
      return { replace, restore: () => spy.mockRestore() }
    }

    it('sends the tab to its page, in the app beside Ship that draws it, with no error', async () => {
      const { replace, restore } = atShip()
      try {
        const leaf = 'https://leaf.estiva.app/o/naddr1highlight'
        vi.mocked(resolveInbound).mockResolvedValue({ addr: `30852:x:${D('13')}`, kind: 'elsewhere', url: leaf })
        render(<App />)
        await waitFor(() => expect(replace).toHaveBeenCalledWith(leaf))
        expect(screen.queryByText(/Could not resolve that reference/)).toBeNull()
      } finally {
        restore()
      }
    })

    it('never sends the tab, by itself, to a site a manifest names that is not beside Ship, nor back to Ship', async () => {
      for (const url of ['https://evil.example/o/naddr1highlight', 'https://ship.estiva.app/o/naddr1highlight']) {
        const { replace, restore } = atShip()
        try {
          vi.mocked(resolveInbound).mockResolvedValue({ addr: `30852:x:${D('13')}`, kind: 'elsewhere', url })
          const { unmount } = render(<App />)
          expect(await screen.findByText('Couldn’t open the page this signal is on.')).toBeTruthy()
          expect(replace).not.toHaveBeenCalled()
          unmount()
        } finally {
          restore()
        }
      }
    })

    it('says it could not open the page, not that the reader may lack access, when its page has no link', async () => {
      const { replace, restore } = atShip()
      try {
        vi.mocked(resolveInbound).mockResolvedValue({ addr: `30852:x:${D('13')}`, kind: 'elsewhere' })
        render(<App />)
        expect(await screen.findByText('Couldn’t open the page this signal is on.')).toBeTruthy()
        expect(screen.queryByText(/you may not have access/)).toBeNull()
        expect(replace).not.toHaveBeenCalled()
      } finally {
        restore()
      }
    })
  })

  /*
    APP-9: a relay that stayed busy through protocol's quiet retries throws a
    `RelayBusyError`. That says nothing about the link, so it is not "not a
    valid nostr address": the route stays, the person reads that it is busy,
    and the link lands once the relay answers.
  */
  it('keeps an inbound reference, says the server is busy, and lands it once the relay answers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      vi.mocked(resolveInbound).mockRejectedValue(new RelayBusyError(503))
      goTo('/o/naddr1busy')
      render(<App />)
      await waitFor(() => expect(screen.getByText('Server busy. Try again in a moment.')).toBeInTheDocument())
      expect(screen.queryByText(/not a valid nostr address/)).toBeNull()
      expect(location.pathname).toBe('/o/naddr1busy')

      // The relay answers again; the next ask lands the link.
      vi.mocked(resolveInbound).mockResolvedValue({ addr: `30851:x:${D('12')}`, kind: 'issue' })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })
      await waitFor(() => expect(location.pathname).toBe(`/issue/${D('12')}`))
      // The relay answered, so the busy words come down: no red over a correct page (SHI-12).
      expect(screen.queryByText('Server busy. Try again in a moment.')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['a busy relay', () => new RelayBusyError(503)],
    ['the per-minute limit', () => new Error('rate-limited: quota exceeded')],
  ])('asks a plain page’s link again when an app changes, and keeps the page over %s (ANE-4)', async (_why, refusal) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const file = { ref: 'r', eventId: 'e'.repeat(64), kind: 30852, widget: 'card', noun: 'customer', slots: { title: { value: 'Ana Duarte' } }, meta: [], comments: [], actions: [], unclaimed: true }
      vi.mocked(resolveInbound).mockResolvedValue({ kind: 'plain', file } as never)
      goTo('/o/naddr1plain')
      render(<App />)
      await waitFor(() => expect(screen.getByText('Ana Duarte')).toBeInTheDocument())
      vi.mocked(resolveInbound).mockRejectedValue(refusal())
      await act(async () => {
        sayAppsChanged()
        await vi.advanceTimersByTimeAsync(1000)
      })
      expect(screen.getByText('Ana Duarte')).toBeInTheDocument()
      expect(screen.queryByText('Server busy. Try again in a moment.')).toBeNull()
      vi.mocked(resolveInbound).mockResolvedValue({ kind: 'plain', file: { ...file, slots: { title: { value: 'Ana Duarte, again' } } } } as never)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })
      await waitFor(() => expect(screen.getByText('Ana Duarte, again')).toBeInTheDocument())
    } finally {
      vi.useRealTimers()
    }
  })

  it('says which app opens a plain page’s file once that app is added, and stays on the page (ANE-4)', async () => {
    const file = { ref: 'r', eventId: 'e'.repeat(64), kind: 30852, widget: 'card', noun: 'customer', slots: { title: { value: 'Ana Duarte' } }, meta: [], comments: [], actions: [], unclaimed: true }
    vi.mocked(resolveInbound).mockResolvedValue({ kind: 'plain', file } as never)
    goTo('/o/naddr1plain')
    render(<App />)
    await waitFor(() => expect(screen.getByText('No app here opens this file.')).toBeInTheDocument())
    vi.mocked(resolveInbound).mockResolvedValue({ kind: 'claimed', file: { ...file, unclaimed: undefined, appName: 'Acme', openUrl: 'https://acme.test/customer/ana' } } as never)
    await act(async () => sayAppsChanged())
    expect(await screen.findByRole('link', { name: 'Open in Acme' })).toHaveAttribute('href', 'https://acme.test/customer/ana')
    expect(screen.queryByText('No app here opens this file.')).toBeNull()
    expect(location.pathname).toBe('/o/naddr1plain')
  })

  it('keeps an inbound reference when the signer did not answer, and never calls it invalid (PEEKS-26)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      vi.mocked(resolveInbound).mockRejectedValue(Object.assign(new Error('Estiva ID did not answer. Try again.'), { name: 'SignerNoAnswer' }))
      goTo('/o/naddr1silent')
      render(<App />)
      await waitFor(() => expect(screen.getByText('Could not load. Try again in a moment.')).toBeInTheDocument())
      expect(screen.queryByText(/not a valid nostr address/)).toBeNull()
      expect(location.pathname).toBe('/o/naddr1silent')

      vi.mocked(resolveInbound).mockResolvedValue({ addr: `30851:x:${D('12')}`, kind: 'issue' })
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      await waitFor(() => expect(location.pathname).toBe(`/issue/${D('12')}`))
      expect(screen.queryByText('Could not load. Try again in a moment.')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('takes a link’s failure down when the person goes elsewhere (PEEKS-26)', async () => {
    vi.mocked(resolveInbound).mockRejectedValue(Object.assign(new Error('Estiva ID did not answer. Try again.'), { name: 'SignerNoAnswer' }))
    goTo('/o/naddr1silent')
    render(<App />)
    await waitFor(() => expect(screen.getByText('Could not load. Try again in a moment.')).toBeInTheDocument())
    act(() => goTo('/issues'))
    expect(screen.queryByText('Could not load. Try again in a moment.')).toBeNull()
  })

  it('says to wait over a team page still loading while the signer is asked again, with the workspace drawn (PEEKS-26)', () => {
    signer.silent = true
    try {
      goTo('/folder/f1')
      render(<App />)
      expect(screen.getByText('Wait a moment…')).toBeInTheDocument()
    } finally {
      signer.silent = false
    }
  })

  it('asks the relay once for a new link opened while an earlier one waited on a busy relay', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      vi.mocked(resolveInbound).mockImplementation(async (naddr) => {
        if (naddr === 'naddr1first') throw new RelayBusyError(503)
        return { addr: `30851:x:${D('13')}`, kind: 'issue' }
      })
      goTo('/o/naddr1first')
      render(<App />)
      await waitFor(() => expect(screen.getByText('Server busy. Try again in a moment.')).toBeInTheDocument())
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })

      act(() => goTo('/o/naddr1second'))
      await waitFor(() => expect(location.pathname).toBe(`/issue/${D('13')}`))
      expect(vi.mocked(resolveInbound).mock.calls.filter(([naddr]) => naddr === 'naddr1second')).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('lands an inbound reference to a topic on its page here, which reads it itself (SHIPS-4)', async () => {
    goTo(`/o/${addrToNaddr(`30840:${'a'.repeat(64)}:${D('12')}`)}`)
    render(<App />)
    await waitFor(() => expect(location.pathname).toBe(`/topic/${D('12')}`))
    expect(resolveInbound).not.toHaveBeenCalled()
  })

  it('falls back to Topics, with a reason, when the reference cannot be resolved', async () => {
    vi.mocked(resolveInbound).mockResolvedValue(null)
    goTo('/o/naddr1unknown')
    render(<App />)
    await waitFor(() => expect(location.pathname).toBe('/topics'))
    expect(screen.getByText(/Could not resolve that reference/)).toBeInTheDocument()
  })

  /*
    SHI-85: a Journal entry's link opens beside its project's Journal. The first state Ship draws is often the
    device's copy, saved before the issue the entry is about was made; Miky was told "Could not find the project"
    and sent to Topics. Only the relay's own whole read can say the project is not there.
  */
  describe('a Journal entry link', () => {
    const ENTRY = D('91')
    const entryAbout = (about: string) => vi.mocked(resolveInbound).mockResolvedValue({ addr: `30852:x:${ENTRY}`, kind: 'entry', about })
    const workspace = (state: WorkspaceState, fromCopy: boolean) =>
      vi.mocked(useWorkspace).mockReturnValue({ state, partial: false, fromCopy, error: null, clock: null, loading: false, busy: false, refresh, wantThreads: () => {}, live: false })
    const withoutIssue11 = { ...STATE, issues: STATE.issues.filter((issue) => issue.id !== D('11')) }

    it('waits for the relay when the copy on the device does not hold the issue it is about, then opens beside the Journal', async () => {
      entryAbout(D('11'))
      workspace(withoutIssue11, true)
      goTo('/o/naddr1entry')
      const { rerender } = render(<App />)
      await waitFor(() => expect(resolveInbound).toHaveBeenCalledWith('naddr1entry'))
      await act(async () => {})
      expect(location.pathname).toBe('/o/naddr1entry')
      expect(screen.queryByText(/Could not find the project/)).not.toBeInTheDocument()

      // The relay's whole read has the issue, so its project.
      workspace({ ...STATE }, false)
      rerender(<App />)
      await waitFor(() => expect(location.pathname).toBe(`/project/${LIVE}`))
      expect(new URLSearchParams(location.search).get('entry')).toBe(ENTRY)
      expect(new URLSearchParams(location.search).get('tab')).toBe('journal')
      expect(screen.queryByText(/Could not find the project/)).not.toBeInTheDocument()
    })

    it('says it cannot find the project once the relay’s whole read does not have it either', async () => {
      entryAbout(D('11'))
      workspace(withoutIssue11, false)
      goTo('/o/naddr1entry')
      render(<App />)
      await waitFor(() => expect(location.pathname).toBe('/topics'))
      expect(screen.getByText(/Could not find the project that entry is about/)).toBeInTheDocument()
    })

    it('leaves the person where they go next when the workspace changes after it has opened', async () => {
      entryAbout(D('11'))
      goTo('/o/naddr1entry')
      const { rerender } = render(<App />)
      await waitFor(() => expect(location.pathname).toBe(`/project/${LIVE}`))

      goTo('/issues')
      // A live update: a new state, as the fold hands one over.
      workspace({ ...STATE }, false)
      rerender(<App />)
      await act(async () => {})
      expect(location.pathname).toBe('/issues')
    })
  })
})

describe('Projects page — cards from the fold', () => {
  // Every project here is Planned, so Active, the tab a bare link opens, is empty (SHIPS-7).
  it('draws the projects with their progress on their tab, and the archived one behind its own', () => {
    goTo('/projects')
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(main.getByRole('heading', { name: 'Projects' })).toBeInTheDocument()
    expect(main.getByText('No active projects.')).toBeInTheDocument()
    fireEvent.click(main.getByRole('tab', { name: /^Planned/ }))
    expect(main.getByRole('link', { name: /^Live/ }).closest('[role="row"]')).toHaveTextContent('1/2')
    expect(main.queryByRole('link', { name: /Old/ })).not.toBeInTheDocument()
    expect(main.getByRole('button', { name: 'Add project' })).toBeEnabled()
  })

  it('creates a project through the dialog, then re-reads the relay and says so', async () => {
    vi.mocked(createProject).mockResolvedValue({ ok: true, addr: '30850:x:new' })
    goTo('/projects')
    render(<App />)
    await screen.findByText('Ship') // the teams read has landed: the sidebar lists it
    fireEvent.click(screen.getByRole('button', { name: 'Add project' }))
    const dialog = within(screen.getByRole('dialog', { name: 'New project' }))
    fireEvent.change(dialog.getByPlaceholderText('New project title'), { target: { value: 'Mobile app' } })
    await userEvent.click(dialog.getByRole('combobox', { name: 'Team' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Ship' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Create project' }))
    // No creation is waiting to be finished: a new project, not the rest of one (SPEC §6.1).
    await waitFor(() => expect(createProject).toHaveBeenCalledWith({ title: 'Mobile app', summary: '', description: '', key: 'MOB', team: { folder: '3167adea-877f-43c4-96fb-517a2b2d5d24', hasState: true } }, undefined))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(await screen.findByText('Project created')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New project' })).not.toBeInTheDocument())
    // A new project is Planned, so the page moves off Active to where it is (SHIPS-7).
    expect(screen.getByRole('tab', { name: /^Planned/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('keeps the dialog open and says why when the relay refuses', async () => {
    vi.mocked(createProject).mockResolvedValue({ ok: false, reason: 'not a channel member' })
    goTo('/projects')
    render(<App />)
    await screen.findByText('Ship')
    fireEvent.click(screen.getByRole('button', { name: 'Add project' }))
    const dialog = within(screen.getByRole('dialog', { name: 'New project' }))
    fireEvent.change(dialog.getByPlaceholderText('New project title'), { target: { value: 'X' } })
    await userEvent.click(dialog.getByRole('combobox', { name: 'Team' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Ship' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByText(/Project rejected — not a channel member/)).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'New project' })).toBeInTheDocument()
    expect(refresh).not.toHaveBeenCalled()
  })

  // SHIPS-5: the readFolders mock's team "Ship" lists Live; Mine's own Folder is no team, so it is in no team's Projects.
  it("lists only a Folder's projects on its Projects, and Add project there starts on that Folder", async () => {
    vi.mocked(createProject).mockResolvedValue({ ok: true, addr: '30850:x:new' })
    goTo('/app/teams/3167adea-877f-43c4-96fb-517a2b2d5d24/projects?tab=planned')
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(await main.findByRole('heading', { name: 'Ship · Projects' })).toBeInTheDocument()
    expect(main.getByRole('link', { name: /Live/ })).toBeInTheDocument()
    expect(main.queryByRole('link', { name: /Mine/ })).not.toBeInTheDocument()
    fireEvent.click(main.getByRole('button', { name: 'Add project' }))
    const dialog = within(screen.getByRole('dialog', { name: 'New project' }))
    fireEvent.change(dialog.getByPlaceholderText('New project title'), { target: { value: 'Mobile app' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(createProject).toHaveBeenCalledWith(expect.objectContaining({ title: 'Mobile app', team: { folder: '3167adea-877f-43c4-96fb-517a2b2d5d24', hasState: true } }), undefined))
  })

  it("says a team's Projects as “Projects” with the team's chip, which opens the team, and names the team in the browser's tab", async () => {
    goTo('/app/teams/3167adea-877f-43c4-96fb-517a2b2d5d24/projects')
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(await main.findByRole('heading', { name: 'Ship · Projects' })).toBeInTheDocument()
    expect(main.getByText('Projects', { selector: 'span' })).toBeInTheDocument()
    expect(main.getByRole('link', { name: 'Ship' })).toHaveAttribute('href', '/app/teams/3167adea-877f-43c4-96fb-517a2b2d5d24')
    await waitFor(() => expect(document.title).toBe('Ship · Projects – Ship'))
  })

  it('shows the archived list when the route asks for it', () => {
    goTo('/projects?archived')
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(main.getByRole('link', { name: /Old/ })).toBeInTheDocument()
    expect(main.queryByRole('link', { name: /Live/ })).not.toBeInTheDocument()
  })
})

describe('Issues page — rows from the fold', () => {
  it('opens on your open issues, and All groups every issue by status with its counts, done included (SHIPS-5)', () => {
    goTo('/issues')
    render(<App />)
    const main = within(screen.getByRole('main'))
    // Issue 13 is in the archived project, so it is archived with it (FOL-46), and listed under Archived (Miky, 19 Nov).
    expect(main.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['All3', 'Assigned to me1', 'Archived1'])
    expect(main.getByRole('tab', { name: /Assigned to me/ })).toHaveAttribute('aria-selected', 'true')
    expect(main.getByRole('link', { name: /X-4/ })).toBeInTheDocument()
    fireEvent.click(main.getByRole('tab', { name: /^All/ }))
    // Issue links only: a row's project chip is a link of its own (S26), and so is its comment count, to the same page (ONE-6, step 4d).
    const counts = main.queryAllByRole('link', { name: /open the conversation/ })
    const issueLinks = () => main.getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/issue/') && !counts.includes(a))
    expect(issueLinks()).toHaveLength(3)
    expect(issueLinks().some((a) => a.getAttribute('href')?.includes(D('13')))).toBe(false)
    // The row says the count as the kit's count, a small icon and a number, opening the issue's conversations (S26; widget review 52).
    expect(main.getByRole('link', { name: /conversation — open the conversation/ }).textContent).toContain('1')
    expect(main.getByRole('button', { name: 'Add issue' })).toBeEnabled()

    fireEvent.click(main.getByRole('tab', { name: /Assigned to me/ }))
    expect(issueLinks()).toHaveLength(1)
    expect(main.getByRole('link', { name: /X-4/ })).toHaveAttribute('href', `/issue/issue-14-${D('14')}`)
  })

  // SHIPS-5: team "Ship" lists Live, so its Issues are Live's two; X-4 is in no project, so in no team's Issues.
  it("lists only the issues of a Folder's projects on its Issues, and Add issue there offers only those projects", async () => {
    goTo('/app/teams/3167adea-877f-43c4-96fb-517a2b2d5d24/issues')
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(await main.findByRole('heading', { name: 'Ship · Issues' })).toBeInTheDocument()
    // “Issues” with the team's chip after it, opening the team, and the team in the browser's tab (Katerina, 2 December: B).
    expect(main.getByRole('link', { name: 'Ship' })).toHaveAttribute('href', '/app/teams/3167adea-877f-43c4-96fb-517a2b2d5d24')
    await waitFor(() => expect(document.title).toBe('Ship · Issues – Ship'))
    expect(main.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['All2', 'Assigned to me0', 'Archived0'])
    fireEvent.click(main.getByRole('tab', { name: /^All/ }))
    const hrefs = main.getAllByRole('link').map((a) => a.getAttribute('href') ?? '').filter((h) => h.startsWith('/issue/') && !h.includes('thread'))
    expect(new Set(hrefs.map((h) => h.slice(-36)))).toEqual(new Set([D('11'), D('12')]))
    fireEvent.click(main.getByRole('button', { name: 'Add issue' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Project' }))
    expect(await screen.findByRole('option', { name: 'Live' })).toBeInTheDocument()
    expect(screen.getAllByRole('option')).toHaveLength(1)
  })
})

/*
  APP-4 (Miky, 28 Oct): an opened project or issue draws from its own read,
  and the sidebar's counts and the other lists wait for the whole workspace,
  as placeholders.
*/
describe('opened on a project, before the whole read lands', () => {
  const OWN: WorkspaceState = { ...STATE, projects: [STATE.projects[0]], issues: STATE.issues.slice(0, 2) }

  it('draws the project from its own read while the sidebar still waits', async () => {
    goTo(`/project/live-${LIVE}`)
    vi.mocked(useWorkspace).mockReturnValue({ state: OWN, partial: true, error: null, clock: null, loading: false, busy: false, refresh, wantThreads: () => {}, live: false })
    const { container } = render(<App />)
    const main = within(screen.getByRole('main'))
    expect(await main.findByRole('textbox', { name: 'Title' })).toHaveTextContent('Live')
    // The sidebar lists no project and counts nothing: one Folder's issues are not the workspace's.
    const nav = within(container.querySelector('nav, aside') as HTMLElement)
    expect(nav.queryByRole('link', { name: /^Live/ })).toBeNull()
    expect(nav.getAllByRole('link', { name: /^Issues/ }).find((a) => a.getAttribute('href') === '/issues')).toHaveTextContent(/^Issues$/)
  })

  it("reads an issue opened from Peek's link first, before the link resolves", () => {
    vi.mocked(resolveInbound).mockReturnValue(new Promise(() => {}))
    goTo(`/o/${addrToNaddr(`30851:${'a'.repeat(64)}:${D('11')}`)}`)
    render(<App />)
    expect(useWorkspace).toHaveBeenCalledWith({ kind: 'issue', d: D('11') })
  })

  it('shows another page as still loading rather than as the one Folder read', () => {
    goTo('/issues')
    vi.mocked(useWorkspace).mockReturnValue({ state: OWN, partial: true, error: null, clock: null, loading: false, busy: false, refresh, wantThreads: () => {}, live: false })
    const { container } = render(<App />)
    expect(container.querySelector('[data-loading="workspace"]')).not.toBeNull()
    expect(within(screen.getByRole('main')).queryByText('issue 11')).toBeNull()
  })
})

/** Opens the page's ⋯ in its header, where the details column's buttons went (ONE-6, step 4b), and answers its row named. */
async function pageMenuRow(main: ReturnType<typeof within>, name: string) {
  await userEvent.click(main.getByRole('button', { name: 'More actions' }))
  return screen.findByRole('menuitem', { name })
}
const shut = (row: HTMLElement) => row.getAttribute('aria-disabled') === 'true'

describe('Project page — one project from the fold', () => {
  it('draws the table with Updated from the last change, the Folder threads, its fields — and offers Delete to a non-author', async () => {
    goTo(`/project/live-${LIVE}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    // Overview (Katerina, 29 September): the title is always editable, with no box.
    expect(await main.findByRole('textbox', { name: 'Title' })).toHaveTextContent('Live')
    // The header says when it last changed (ONE-6, step 4a).
    expect(main.getByText(/^(Edited|Created) /)).toBeInTheDocument()
    // Its fields under the summary, on Overview (ONE-6, step 4b): the status, and the progress as the kit's ring.
    expect(main.getByRole('combobox', { name: 'Status' })).toBeEnabled()
    expect(main.getByText('1/2')).toBeInTheDocument()
    // The tabs are in the URL: Issues shows the table. Changed on purpose (ONE-6, step 4d): no Activity tab; its
    // comments are the column beside both tabs. The Journal is the third (THE-28).
    expect(main.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Overview', 'Issues', 'Insights', 'Journal', 'Risks & questions'])
    fireEvent.click(main.getByRole('tab', { name: 'Issues' }))
    await waitFor(() => expect(location.search).toBe('?tab=issues'))
    expect(main.getByRole('table')).toBeInTheDocument()
    expect(main.getAllByRole('row')).toHaveLength(3) // header + 2 issues
    // The record channel's chat waits for the teams read, which tells it from a team's (FOL-2).
    expect(await main.findByText('about the project')).toBeInTheDocument()
    // Replies fold behind the replies button, and it opens them.
    fireEvent.click(main.getByRole('button', { name: /1 reply/ }))
    expect(main.getByText('reply')).toBeInTheDocument()
    // Changed on purpose twice: no Folder line (Katerina, 1 November); now its team is the one chip after the trail,
    // opening the team's page (Katerina, 18 November, D7: "OK" to the team chip on Ship's own file pages). Once only.
    expect(main.getAllByRole('link', { name: 'Ship' })).toHaveLength(1)
    expect(shut(await pageMenuRow(main, 'Archive project'))).toBe(false)
    // No pairing is left (FOL-3).
    expect(screen.queryByRole('menuitem', { name: /Folder link|Pair/ })).not.toBeInTheDocument()
    /*
      Offered even though this viewer did not author the project (SHI-14). The
      relay accepts a deletion from the author *or* from the owner of an
      authoring agent, and ownership lives in `users.agent_owner_pubkey` —
      which no event carries and no route returns, so the page cannot evaluate
      it. Hiding the control guessed the narrower half of the rule and hid it
      from the person most likely to be entitled to it. Archive already works
      this way: offer, and report what the relay says.
    */
    expect(shut(screen.getByRole('menuitem', { name: 'Delete project' }))).toBe(false)
    expect(main.getByRole('button', { name: 'Add issue' })).toBeEnabled()
  })

  it('asks before deleting, and requests the deletion', async () => {
    vi.mocked(deleteProject).mockResolvedValue({ ok: true })
    goTo(`/project/mine-${MINE}?view=board`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(main.queryByRole('table')).not.toBeInTheDocument()
    await userEvent.click(await pageMenuRow(main, 'Delete project'))
    const dialog = within(screen.getByRole('alertdialog', { name: /Delete .Mine./ }))
    expect(deleteProject).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: 'Delete project' }))
    // The second argument is the Folder read the unlist takes hasState from (FOL-48); writes.test.ts covers it.
    await waitFor(() => expect(vi.mocked(deleteProject).mock.calls[0]?.[0]).toMatchObject({ addr: `30850:x:${MINE}` }))
    expect(await screen.findByText('Project deleted')).toBeInTheDocument()
    await waitFor(() => expect(location.pathname).toBe('/projects'))
  })

  it('asks before archiving, counts the issues it hides, and sends the resolution (FOL-46)', async () => {
    vi.mocked(archiveProject).mockResolvedValue({ ok: true })
    goTo(`/project/live-${LIVE}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    await userEvent.click(await pageMenuRow(main, 'Archive project'))
    const dialog = within(screen.getByRole('dialog', { name: /Archive .Live./ }))
    // Ship's words: the two apps it goes out of, and that nothing is deleted.
    expect(dialog.getByText('This hides the project and its 2 issues from every list, in Ship and in Peek.')).toBeInTheDocument()
    expect(dialog.getByText('Nothing is deleted: a link still opens it, and Unarchive brings everything back as it was.')).toBeInTheDocument()
    expect(archiveProject).not.toHaveBeenCalled()
    fireEvent.change(dialog.getByRole('textbox', { name: /Resolution/ }), { target: { value: 'Shipped in 0.37.' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Archive project' }))
    await waitFor(() => expect(vi.mocked(archiveProject).mock.calls[0]?.slice(1)).toEqual([true, 'Shipped in 0.37.']))
    expect(await screen.findByText('Project archived')).toBeInTheDocument()
  })

  it('an archived project shows who archived it and the resolution first, and restores without asking', async () => {
    vi.mocked(archiveProject).mockResolvedValue({ ok: true })
    const archivedAt = STATE.projects.find((p) => p.id === OLD)!
    vi.mocked(useWorkspace).mockReturnValue({
      state: { ...STATE, activity: [...STATE.activity, { id: 'c'.repeat(64), author: OTHER, createdAt: 1, target: archivedAt.addr, field: 'archived', value: 'true', format: 'marker', note: 'Replaced by Live.' }] },
      partial: false, error: null, clock: null, loading: false, busy: false, refresh, wantThreads: () => {}, live: false,
    })
    goTo(`/project/old-${OLD}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(main.getByText(/^Archived by Someone/)).toBeInTheDocument()
    expect(main.getByText('Replaced by Live.')).toBeInTheDocument()
    fireEvent.click(main.getByRole('button', { name: 'Unarchive' }))
    await waitFor(() => expect(vi.mocked(archiveProject).mock.calls[0]?.slice(1)).toEqual([false]))
  })

  it('an archived project’s Unarchive waits while it is written, so a second press writes nothing more', async () => {
    let answer: (result: { ok: true }) => void = () => {}
    vi.mocked(archiveProject).mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const archivedAt = STATE.projects.find((p) => p.id === OLD)!
    vi.mocked(useWorkspace).mockReturnValue({
      state: { ...STATE, activity: [...STATE.activity, { id: 'c'.repeat(64), author: OTHER, createdAt: 1, target: archivedAt.addr, field: 'archived', value: 'true', format: 'marker', note: 'Replaced by Live.' }] },
      partial: false, error: null, clock: null, loading: false, busy: false, refresh, wantThreads: () => {}, live: false,
    })
    goTo(`/project/old-${OLD}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    const unarchive = main.getByRole('button', { name: 'Unarchive' })
    fireEvent.click(unarchive)
    // Whatever settles at once has settled: a press that did not hand its write back would have opened again.
    await act(async () => {})
    expect(unarchive).toBeDisabled()
    fireEvent.click(unarchive)
    expect(archiveProject).toHaveBeenCalledTimes(1)
    answer({ ok: true })
    await waitFor(() => expect(unarchive).toBeEnabled())
  })

  it('an issue in an archived project says it is archived with it, and opens the project', async () => {
    goTo(`/issue/issue-13-${D('13')}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(main.getByText(/^Archived with its project “Old”/)).toBeInTheDocument()
    // Its own Archive stays offered under its project's (SPEC §6.5), in the ⋯ now.
    expect(shut(await pageMenuRow(main, 'Archive issue'))).toBe(false)
    await userEvent.keyboard('{Escape}')
    fireEvent.click(main.getByRole('button', { name: 'Open project' }))
    await waitFor(() => expect(location.pathname).toMatch(new RegExp(`^/project/old-${OLD}`)))
  })

  it('posts a project conversation into its content Folder and re-reads', async () => {
    vi.mocked(startConversation).mockResolvedValue({ ok: true })
    goTo(`/project/live-${LIVE}?tab=activity`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    // The writing box is an editor now (it loads on first use); what it posts is the same marker text.
    const box = (await main.findByRole('textbox', { name: 'Start a conversation…' })) as HTMLElement & { editor: { commands: { insertContent: (s: string) => void } } }
    act(() => box.editor.commands.insertContent('hello'))
    fireEvent.click(main.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(startConversation).toHaveBeenCalledWith({ folder: 'f', about: `30850:x:${LIVE}`, body: 'hello', files: [], embeds: [] }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  // Not there and in a Folder you cannot read look the same, so the link says neither and gives no title (ALO-5).
  it('says "You can\'t open this project", with no title, when the project is not one you can read', () => {
    goTo(`/project/launch-plan-${D('99')}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(main.getByText("You can't open this project")).toBeInTheDocument()
    expect(main.queryByText(/launch plan/i)).toBeNull()
  })
})

describe('Issue page — one issue from the fold', () => {
  it('draws the trail, the conversation about it, the history in words newest first, and its fields', async () => {
    goTo(`/issue/${D('14')}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(await main.findByRole('textbox', { name: 'Title' })).toHaveTextContent('issue 14')
    expect(main.getByText('X-4')).toBeInTheDocument()
    expect(main.queryByRole('link', { name: 'Live' })).not.toBeInTheDocument()
    // Its fields under the summary, on Overview (ONE-6, step 4b).
    expect(main.getByRole('combobox', { name: 'Assignee' })).toBeEnabled()
    // Changed on purpose (ONE-6, step 4d): no tabs. The conversation is the column beside the page; History is the
    // Overview's, which the header's side-panel button shows in its place.
    expect(main.queryByRole('tab')).toBeNull()
    expect(await main.findByText('hi')).toBeInTheDocument()
    fireEvent.click(main.getByRole('button', { name: 'Show side panel' }))
    const feed = main.getAllByText(/set status to|assigned/)
    expect(feed.map((node) => node.textContent)).toEqual(['Me Myself set status to In Progress', 'Someone assigned Me Myself'])
    // A URL is how a person addresses an issue (Miky, 2026-10-14): no "Copy reference", and the ⋯ copies the page's link (Katerina, 1 November).
    expect(main.queryByRole('button', { name: /Copy reference/ })).toBeNull()
    expect(await pageMenuRow(main, 'Copy link')).toBeInTheDocument()
    // Changed on purpose (Katerina, 1 November): no "Opened by" on the page; the Members dialog's Author and the table keep it.
    expect(main.queryByText(/Opened by/)).toBeNull()
  })

  it('a status change is one change event to the issue, then a re-read; a refusal is said and changes nothing', async () => {
    vi.mocked(setIssueField).mockResolvedValue({ ok: true })
    goTo(`/issue/${D('14')}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    fireEvent.click(main.getByRole('combobox', { name: 'Status' }))
    await userEvent.click(screen.getByRole('option', { name: 'Done' }))
    // The trailing `undefined` is the content format, which only a description
    // carries (RIC-14) — a status is a scalar and says so by passing none.
    await waitFor(() => expect(setIssueField).toHaveBeenCalledWith(expect.objectContaining({ addr: `30851:x:${D('14')}` }), 'status', 'done', 'Status → done', undefined))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))

    vi.mocked(setIssueField).mockResolvedValue({ ok: false, reason: 'relay said no' })
    fireEvent.click(main.getByRole('combobox', { name: 'Status' }))
    await userEvent.click(screen.getByRole('option', { name: 'Cancelled' }))
    // Said as the field, not its stored value (EST-7).
    expect(await screen.findByText(/Status not saved: relay said no/)).toBeInTheDocument()
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(main.getByRole('combobox', { name: 'Status' })).toHaveTextContent('In Progress')
  })

  it('a status Ship does not list is the picker’s current value, by its id and not pickable, above the four (EAC-3)', async () => {
    const blocked = { ...STATE, issues: STATE.issues.map((i) => (i.id === D('14') ? { ...i, status: 'blocked', stage: 'started' as const } : i)) }
    vi.mocked(useWorkspace).mockReturnValue({ state: blocked, partial: false, error: null, clock: null, loading: false, busy: false, refresh, wantThreads: () => {}, live: false })
    goTo(`/issue/${D('14')}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(main.getByRole('combobox', { name: 'Status' })).toHaveTextContent('blocked')
    fireEvent.click(main.getByRole('combobox', { name: 'Status' }))
    const options = await screen.findAllByRole('option')
    // The current one carries the kit's tick after its name.
    expect(options.map((option) => option.textContent)).toEqual([expect.stringMatching(/^blocked/), 'Todo', 'In Progress', 'Done', 'Cancelled'])
    expect(options[0]).toHaveAttribute('aria-disabled', 'true')
    expect(options[1]).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('asks before deleting an issue, says the conversations survive, and requests the deletion', async () => {
    vi.mocked(deleteIssue).mockResolvedValue({ ok: true })
    goTo(`/issue/${D('14')}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    await userEvent.click(await pageMenuRow(main, 'Delete issue'))
    const dialog = within(screen.getByRole('alertdialog', { name: /Delete/ }))
    expect(deleteIssue).not.toHaveBeenCalled()
    // SHI-3 is explicit that this must not read as deleting the discussion.
    expect(dialog.getByText(/not deleted/)).toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: 'Delete issue' }))
    await waitFor(() => expect(deleteIssue).toHaveBeenCalledWith(expect.objectContaining({ addr: `30851:x:${D('14')}` })))
    expect(await screen.findByText('Issue deleted')).toBeInTheDocument()
  })

  it('reports a refused deletion and stays on the issue', async () => {
    vi.mocked(deleteIssue).mockResolvedValue({ ok: false, reason: 'must be event author' })
    goTo(`/issue/${D('14')}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    await userEvent.click(await pageMenuRow(main, 'Delete issue'))
    const dialog = within(screen.getByRole('alertdialog', { name: /Delete/ }))
    fireEvent.click(dialog.getByRole('button', { name: 'Delete issue' }))
    expect(await screen.findByText(/Delete rejected — must be event author/)).toBeInTheDocument()
    expect(location.pathname).toBe(`/issue/${D('14')}`)
  })

  // Changed on purpose (ONE-11): the words go as written, with no line linking the issue; its tags say which issue.
  it('starts a thread about the issue with its words as written', async () => {
    vi.mocked(startConversation).mockResolvedValue({ ok: true })
    goTo(`/issue/${D('14')}?tab=activity`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    const box = (await main.findByRole('textbox', { name: 'Start a conversation…' })) as HTMLElement & { editor: { commands: { insertContent: (s: string) => void } } }
    act(() => box.editor.commands.insertContent('seen this?'))
    fireEvent.click(main.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(startConversation).toHaveBeenCalledWith({ folder: 'f', about: `30851:x:${D('14')}`, body: 'seen this?', files: [], embeds: [] }))
  })

  // A comment started from one paragraph's menu goes out on that paragraph, so it shows beside it, not in the issue's general conversation.
  it('starts a thread on the description block it was started from', async () => {
    vi.mocked(startConversation).mockResolvedValue({ ok: true })
    const description = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'paragraph', id: 'b1', content: [{ type: 'text', text: 'first part' }] },
        { type: 'paragraph', id: 'b2', content: [{ type: 'text', text: 'second part' }] },
      ],
    })
    const blocks = { ...STATE, issues: STATE.issues.map((i) => (i.id === D('14') ? { ...i, description, descriptionFormat: 'blocks' as const } : i)) }
    vi.mocked(useWorkspace).mockReturnValue({ state: blocks, partial: false, error: null, clock: null, loading: false, busy: false, refresh, wantThreads: () => {}, live: false })
    goTo(`/issue/${D('14')}`)
    render(<App />)
    const user = userEvent.setup()
    const main = within(screen.getByRole('main'))
    // The description is the shared editor once it has arrived; jsdom lays nothing out, so every top is 0 and the pointer is on the last block.
    const editor = await main.findByRole('textbox', { name: 'Description' }, { timeout: 5000 })
    await user.hover(within(editor).getByText('second part'))
    // The handle's menu opens on the click, as Notion's does (a pointer travelling to it in jsdom loses the block).
    fireEvent.click(main.getByRole('button', { name: 'Block menu' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Comment' }))
    const box = (await main.findByRole('textbox', { name: 'Start a conversation…' })) as HTMLElement & { editor: { commands: { insertContent: (s: string) => void } } }
    act(() => box.editor.commands.insertContent('why this part?'))
    fireEvent.click(main.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(startConversation).toHaveBeenCalledWith(expect.objectContaining({ about: `30851:x:${D('14')}`, body: 'why this part?', blockId: 'b2' })))
  })

  it('links the project in the trail when the issue has one', () => {
    goTo(`/issue/${D('11')}`)
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(main.getByRole('link', { name: 'Live' })).toHaveAttribute('href', `/project/live-${LIVE}`)
  })

  it('says so when the issue is not in this workspace', async () => {
    goTo(`/issue/${D('98')}`)
    render(<App />)
    // Once its link has been looked up (a deleted issue still opens by it, SPEC §6.5).
    expect(await screen.findByText(/not in this workspace/)).toBeInTheDocument()
  })
})

/**
 * The cold start — reported as "Ship sometimes feels very slow and not loading
 * the projects and issues".
 *
 * `state` is null both while the first read is in flight and when it was
 * refused on quota, and the page rendered nothing for either. A full read takes
 * ~1.1 s against production, so that blank was reachable on every load; when the
 * relay was over budget it stayed.
 */
describe('before the first read lands', () => {
  it('shows a skeleton rather than an empty page', () => {
    vi.mocked(useWorkspace).mockReturnValue({ state: null, partial: false, error: null, clock: null, loading: true, busy: false, refresh , wantThreads: () => {}, live: false })
    const { container } = render(<App />)
    expect(container.querySelector('[data-loading="workspace"]')).not.toBeNull()
  })

  /*
    An issue and a project wait in the shape their page arrives in since ONE-6 (step 4e): the kit's header bar, and the
    comments column beside the page under its "Comments", where the rail was. The project's tabs come with it; an issue
    has none.
  */
  it.each([
    ['an issue', `/issue/${D('11')}`, 'issue', 2],
    ['a project', `/project/${D('20')}`, 'project', 3],
  ])('waits for %s in its page’s shape, with the comments column beside it', (_, path, shape, rows) => {
    goTo(path)
    vi.mocked(useWorkspace).mockReturnValue({ state: null, partial: false, error: null, clock: null, loading: true, busy: false, refresh, wantThreads: () => {}, live: false })
    const { container } = render(<App />)
    const loading = container.querySelector(`[data-loading="workspace"][data-shape="${shape}"]`)
    expect(loading).not.toBeNull()
    // The page's column (header, tabs on a project, the reading column), then the comments column.
    expect(loading!.children).toHaveLength(2)
    expect(loading!.firstElementChild!.children).toHaveLength(rows)
    expect(within(loading!.lastElementChild as HTMLElement).getByText('Comments')).toBeInTheDocument()
  })

  /*
    A list page waits as it will draw (Katerina, 2 December: one loading picture for every list page): its bar with its
    title, the kit's tab row with its real tabs and the one that opens, then rows, or cards only where this device
    chose them. Initiatives drew rows alone; Projects drew cards and opened as a table.
  */
  it.each([
    ['Explore initiatives', '/topics', 'list', ['All', 'Your initiatives', 'Other initiatives', 'Archived'], 'All'],
    ['Projects', '/projects', 'list', ['All', 'Planned', 'Active', 'Completed', 'Archived'], 'Active'],
    ['Issues', '/issues', 'list', ['All', 'Assigned to me', 'Archived'], 'Assigned to me'],
  ])('waits for %s as it will draw: its title, its tabs and the one that opens', (title, path, shape, tabs, open) => {
    goTo(path)
    vi.mocked(useWorkspace).mockReturnValue({ state: null, partial: false, error: null, clock: null, loading: true, busy: false, refresh, wantThreads: () => {}, live: false })
    const { container } = render(<App />)
    const loading = container.querySelector(`[data-loading="workspace"][data-shape="${shape}"]`) as HTMLElement | null
    expect(loading).not.toBeNull()
    expect(within(loading!).getByText(title)).toBeInTheDocument()
    expect(within(loading!).getAllByRole('tab', { hidden: true }).map((tab) => tab.textContent)).toEqual(tabs)
    expect(within(loading!).getByRole('tab', { hidden: true, selected: true }).textContent).toBe(open)
  })

  /*
    SHI-12 says a quota refusal must not be reported as a broken relay — true
    while a workspace is on screen, and the opposite before one is: the silence
    leaves nothing to distinguish "busy" from "stopped".
  */
  it('says only Wait a moment while it waits with nothing on screen yet', () => {
    vi.mocked(useWorkspace).mockReturnValue({ state: null, partial: false, error: null, clock: null, loading: false, busy: true, refresh , wantThreads: () => {}, live: false })
    render(<App />)
    expect(screen.getByText('Wait a moment…')).toBeInTheDocument()
    // Not the error banner: nothing is broken.
    expect(screen.queryByText('Could not load. Try again in a moment.')).toBeNull()
  })

  it('says nothing about quota once the workspace is on screen', () => {
    vi.mocked(useWorkspace).mockReturnValue({ state: STATE, partial: false, error: null, clock: null, loading: false, busy: false, refresh , wantThreads: () => {}, live: false })
    render(<App />)
    expect(screen.queryByText('Wait a moment…')).toBeNull()
  })

  /*
    A Folder page does not wait for the workspace (UIG-14 C8): its files are
    read through the projection layer, on their own. So on its route the
    workspace's skeleton is not drawn, and the page is — with its own loading
    rows while its files come — whether the workspace is still loading or the
    relay is busy.
  */
  it('draws a Folder page without waiting for the workspace', () => {
    goTo(`/app/teams/${D('90')}`)
    vi.mocked(useWorkspace).mockReturnValue({ state: null, partial: false, error: null, clock: null, loading: true, busy: false, refresh, wantThreads: () => {}, live: false })
    const { container, unmount } = render(<App />)
    expect(container.querySelector('[data-loading="workspace"]')).toBeNull()
    expect(container.querySelector('[data-loading="folder"]')).not.toBeNull()
    unmount()

    vi.mocked(useWorkspace).mockReturnValue({ state: null, partial: false, error: null, clock: null, loading: false, busy: true, refresh, wantThreads: () => {}, live: false })
    const busy = render(<App />).container
    expect(busy.querySelector('[data-loading="folder"]')).not.toBeNull()
  })
})

describe('App — the first ⌘K keeps what is typed straight after it (d12485a5)', () => {
  it('draws the box’s field at once on the first Ctrl+K, once the app has been idle', async () => {
    vi.useFakeTimers()
    try {
      render(<App />)
      act(() => vi.advanceTimersByTime(3000))
      await act(() => vi.dynamicImportSettled())
      act(() => void fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true }))
      // No time passes: a key typed now has a field to land in.
      expect(within(screen.getByRole('dialog', { name: 'Launcher' })).getByRole('combobox', { name: 'Search Ship' })).toBeDefined()
    } finally {
      vi.useRealTimers()
    }
  })
})
