/**
 * A team's page (D6, Katerina 18 November: "a team's page as Peek's"; RFC 0.4 §4–5, narrowed by RFC 0.5 §10.7).
 *
 * What it claims: the kit's header — the team's name, who is in it, its ⋮ for owners and admins (Rename, Archive…); then its **initiatives** as Explore lists them (never a space, never another team's), its **projects** and
 * **issues** with the facts Ship's own lists show, read from the workspace Ship already holds; and what Ship does not
 * list, counted — a kind nobody here has heard of is "not mine" with no list of kinds in the rule, and a team of only
 * such files never reads as empty. Who is in it, and the rename at the wire, are FolderPage.team.wire.test.
 */
import type { FolderSummary } from '@/api/foreign'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FolderPage } from './FolderPage'

const ME = 'a'.repeat(64)
const ANA = 'b'.repeat(64)

// The rename's and the archive's writes, and the sidebar's listing: what is under test is which team and which name they get.
const renameFolder = vi.fn()
const reloadFolders = vi.fn(async () => {})
vi.mock('@/api', () => ({ renameFolder: (...args: unknown[]) => renameFolder(...args), archiveFolder: vi.fn(), me: 'a'.repeat(64) }))
vi.mock('@/api/useFolders', () => ({ reloadFolders: () => reloadFolders() }))
const say = vi.fn()

/** The team's own read and its roster; the rest of `@/api/foreign` is the real one (`topicAsDrawn`, which the rows use). */
const readFolder = vi.fn()
const readTeamMembers = vi.fn(async (_team: string) => [] as { pubkey: string; since: number }[])
vi.mock('@/api/foreign', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/foreign')>()),
  readFolder: (id: string) => readFolder(id),
  readTeamMembers: (id: string) => readTeamMembers(id),
  loadQuery: () => async () => [],
  // Nothing else goes with the team: the dialog's words are what is under test.
  folderArchiveImpact: async () => ({ hides: [], staysVisible: [] }),
}))

/** The topics read every Ship page shares: what the team's initiatives come from. `failed`, or the read. */
const topicsNow = vi.hoisted(() => ({ value: undefined as unknown }))
const reloadTopics = vi.fn(async () => {})
vi.mock('@/api/topics', () => ({
  useTopics: () => topicsNow.value,
  useMuted: () => ({ muted: new Set(), settled: true }),
  useTopicActivity: () => ({ values: undefined }),
  useTopicMembers: () => ({ values: undefined }),
  reloadTopics: () => reloadTopics(),
}))

const file = (over: Partial<Record<string, unknown>> = {}) => ({
  ref: 'r',
  address: `30850:${ANA}:p`,
  eventId: 'e',
  kind: 30850,
  widget: 'card',
  appName: 'Estiva Ship',
  slots: { title: { value: 'A project' } },
  meta: [],
  comments: [],
  actions: [],
  viaRecommendation: true,
  ...over,
})

const folder = (over: Partial<Record<string, unknown>> = {}) => ({
  id: 'f1',
  name: 'Onboarding',
  hasState: true,
  // The viewer administers it, so it is offered Rename and Archive… (MAN-17).
  admins: [ME],
  source: 'state',
  files: [file()],
  ...over,
})

/** A topic as the shared read gives it: filed in a team, maybe one of its spaces. */
const topic = (d: string, title: string, team = 'f1', space = false) => ({
  address: `30840:${ANA}:${d}`,
  folder: team,
  createdAt: 1,
  listed: [],
  yours: false,
  ...(space ? { space: true } : {}),
  object: { slots: { title: { value: title } } },
})
const topics = (...list: ReturnType<typeof topic>[]) => ({ me: ME, topics: list })
/** The team lists read, naming no topic: a page still waiting for them says loading. */
const NO_LISTS: FolderSummary[] = []
/** The sidebar's teams, each with the topics its list names. */
const teams = (lists: Record<string, string[]>) =>
  Object.entries(lists).map(([id, ds]) => ({ id, name: id, hasState: true, addresses: ds.map((d) => `30840:${ANA}:${d}`), ids: [] as string[] })) as unknown as (FolderSummary & { ids: string[] })[]

/** A kind's rows: the kit's `ItemList` under its heading, named "<team>’s <kind>s", its rows past the hidden headings. */
const LIST_OF: Record<string, RegExp> = { topic: /’s initiatives$/, project: /’s projects$/, issue: /’s issues$/ }
const work = (kind: string) => [...document.querySelectorAll<HTMLElement>('[role="table"]')].filter((list) => LIST_OF[kind]!.test(list.getAttribute('aria-label') ?? '')).flatMap((list) => [...list.querySelectorAll<HTMLElement>('[role="rowgroup"] [role="row"]')])
const titles = (kind: string) => work(kind).map((row) => within(row).getAllByText(/./)[0]!.textContent)

beforeEach(() => {
  readFolder.mockReset()
  readTeamMembers.mockReset()
  readTeamMembers.mockResolvedValue([])
  renameFolder.mockReset()
  reloadFolders.mockClear()
  reloadTopics.mockClear()
  say.mockReset()
  topicsNow.value = topics()
})

describe('FolderPage', () => {
  it('a team that cannot be read says so', async () => {
    // Rejects on a later tick: an already-rejected promise settles before React runs the effect that awaits it.
    readFolder.mockImplementation(() => new Promise((_resolve, reject) => setTimeout(() => reject(new Error('nope')), 0)))
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    await waitFor(() => expect(screen.getByText('This team could not be read.')).toBeInTheDocument())
  })

  it('names the team in the browser tab from its own read, so a rename made elsewhere shows (SFX-2)', async () => {
    readFolder.mockResolvedValue(folder({ name: 'Renamed in Peek' }))
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    await waitFor(() => expect(document.title).toBe('Renamed in Peek – Ship'))
  })

  it('lists its projects and issues with the facts Ship’s own lists show, and counts another app’s file', async () => {
    const project = `30850:${ANA}:p1`
    const issue = `30851:${ANA}:i1`
    readFolder.mockResolvedValue(
      folder({
        files: [
          file({ ref: 'p', address: project, kind: 30850, slots: { title: { value: 'Onboarding work' } } }),
          file({ ref: 'x', address: `30911:${ANA}:x`, kind: 30911, appName: 'Tide table', widget: ['tideboard', 'card'], slots: { title: { value: 'Spring tides' } } }),
          file({ ref: 'i', address: issue, kind: 30851, slots: { title: { value: 'Broken link' } } }),
        ],
      }),
    )
    const state = {
      projects: [{ addr: project, id: 'p1', title: 'Onboarding work', status: 'in_progress', stage: 'started', lead: ANA, author: ANA, createdAt: 100, fields: {} }],
      issues: [
        { addr: issue, id: 'i1', title: 'Broken link', status: 'todo', stage: 'open', projectAddr: project, assignee: ANA, author: ANA, createdAt: 100, fields: {} },
        { addr: `30851:${ANA}:i2`, id: 'i2', title: 'Fixed link', status: 'done', stage: 'done', projectAddr: project, author: ANA, createdAt: 100, fields: {} },
      ],
    }
    const archives = { ofProject: () => undefined, ofIssue: () => undefined }
    const directory = { nameOf: () => 'Ana Duarte', personOf: () => ({ name: 'Ana Duarte' }), profileOf: () => undefined }
    render(<FolderPage id="f1" say={say} state={state as never} archives={archives} directory={directory} />)
    await waitFor(() => expect(titles('project')).toEqual(['Onboarding work']))
    expect(titles('issue')).toEqual(['Broken link'])
    const projectRow = work('project')[0]!
    // A project's status, its lead and its progress, as the Projects list draws them (progress as the kit's small ring).
    expect(within(projectRow).getByText('In Progress')).toBeInTheDocument()
    expect(within(projectRow).getByText('1/2')).toBeInTheDocument()
    expect(projectRow.querySelector('[aria-label="Ana Duarte"]')).not.toBeNull()
    // An issue's status and its assignee, as the Issues list draws them.
    const issueRow = work('issue')[0]!
    expect(within(issueRow).getByText('Todo')).toBeInTheDocument()
    expect(issueRow.querySelector('[aria-label="Ana Duarte"]')).not.toBeNull()
    // When: who changed each last, by first name, and when — Ship's words on an initiative's rows (Katerina, 23 November).
    expect(within(issueRow).getByText(/^Ana, /)).toBeInTheDocument()
    expect(within(projectRow).getByText(/^Ana, /)).toBeInTheDocument()
    // Navigation is by kind (§10.7): a kind nobody here has heard of is counted, and the count says where it is listed.
    expect(screen.queryByText('Spring tides')).not.toBeInTheDocument()
    expect(screen.getByText('1 other file, listed in Peek')).toBeInTheDocument()
  })

  it('before the workspace lands, a project’s and an issue’s facts are the kit’s “not read yet” dash, not empty cells', async () => {
    readFolder.mockResolvedValue(
      folder({
        files: [
          file({ ref: 'p', address: `30850:${ANA}:p1`, kind: 30850, slots: { title: { value: 'Onboarding work' } } }),
          file({ ref: 'i', address: `30851:${ANA}:i1`, kind: 30851, slots: { title: { value: 'Broken link' } } }),
        ],
      }),
    )
    // No `state` yet: the page draws from the team's own read while Ship's workspace is still read.
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    await waitFor(() => expect(titles('project')).toEqual(['Onboarding work']))
    // A project has a status, a lead, progress and a last change: four dashes. An issue has no progress: three, and an empty cell.
    expect(within(work('project')[0]!).getAllByText('–')).toHaveLength(4)
    expect(within(work('issue')[0]!).getAllByText('–')).toHaveLength(3)
  })

  it('lists the initiatives filed in this team as Explore does: never a space, never another team’s', async () => {
    readFolder.mockResolvedValue(folder({ files: [] }))
    topicsNow.value = topics(topic('t1', 'Onboarding guide'), topic('t2', 'Elsewhere', 'f2'), topic('t3', 'A room', 'f1', true))
    render(<FolderPage id="f1" folders={teams({ f1: ['t1', 't3'], f2: ['t2'] })} say={say} />)
    await waitFor(() => expect(titles('topic')).toEqual(['Onboarding guide']))
    expect(screen.getByText('Initiatives')).toBeInTheDocument()
  })

  it('an initiative moved to another team is under the team that lists it now, and gone from the one it was made in', async () => {
    readFolder.mockResolvedValue(folder({ files: [] }))
    topicsNow.value = topics(topic('t1', 'Moved in', 'f2'), topic('t2', 'Moved out', 'f1'), topic('t4', 'Moved in, by its id', 'f2'))
    const lists = teams({ f1: ['t1'], f2: ['t2'] })
    lists[0].ids = ['t4']
    render(<FolderPage id="f1" folders={lists} say={say} />)
    await waitFor(() => expect(titles('topic')).toEqual(['Moved in', 'Moved in, by its id']))
  })

  it('does not say a team has no initiatives, nor list a moved one, before the team lists are read', async () => {
    readFolder.mockResolvedValue(folder({ files: [] }))
    topicsNow.value = topics(topic('t2', 'Moved out', 'f1'), topic('t1', 'Stays', 'f1'))
    const view = render(<FolderPage id="f1" say={say} />)
    await screen.findAllByText('Onboarding')
    expect(screen.queryByText('Moved out')).toBeNull()
    expect(screen.queryByText('Nothing in this team yet.')).toBeNull()
    view.rerender(<FolderPage id="f1" folders={teams({ f1: ['t1'], f2: ['t2'] })} say={say} />)
    await waitFor(() => expect(titles('topic')).toEqual(['Stays']))
  })

  it('initiatives that cannot be read say so, with Try again', async () => {
    readFolder.mockResolvedValue(folder())
    topicsNow.value = 'failed'
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(await screen.findByText('Its initiatives didn’t load.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(reloadTopics).toHaveBeenCalledTimes(1)
  })

  it('a team holding only other apps’ files says how many, and never reads as empty', async () => {
    // Four topics that are none of its initiatives (Peek's rooms, another's): counted, not listed. A blank list here would be a lie.
    readFolder.mockResolvedValue(folder({ files: [1, 2, 3, 4].map((n) => file({ ref: `t${n}`, address: `30840:${ANA}:t${n}`, kind: 30840, appName: 'Peek', slots: { title: { value: `Topic ${n}` } } })) }))
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(await screen.findByText('4 other files, listed in Peek')).toBeInTheDocument()
    expect(screen.queryByText('Nothing in this team yet.')).not.toBeInTheDocument()
  })

  it('says so when the list came from channel containment rather than its own list', async () => {
    // The visible symptom of the approximation is a short list; without this line nothing on screen would say why.
    readFolder.mockResolvedValue(folder({ hasState: false, source: 'channel', files: [] }))
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(await screen.findByText(/has no list of its own yet/)).toBeInTheDocument()
  })

  it('an empty team says so rather than rendering nothing', async () => {
    readFolder.mockResolvedValue(folder({ files: [] }))
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(await screen.findByText('Nothing in this team yet.')).toBeInTheDocument()
  })

  it('an archived team shows the kit’s archived notice first, with Unarchive for its owners and admins', async () => {
    readFolder.mockResolvedValue(folder({ channel: `39000:${'f'.repeat(64)}:f1`, archived: { by: ANA, at: 1_700_000_000 } }))
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(await screen.findByRole('button', { name: 'Unarchive' })).toBeInTheDocument()
    // Archived: nothing more to archive from its ⋮.
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.queryByRole('menuitem', { name: 'Archive…' })).not.toBeInTheDocument()
  })

  // A private team's archive is read company-wide once it has a public side (SPEC §3); before that it stays inside.
  const anyone = /Anyone can see it's archived, and the resolution\./
  const archiveDialog = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Archive…' }))
    return screen.findByRole('dialog')
  }

  it('archiving a private team with a public side says anyone sees it archived, with the resolution', async () => {
    readFolder.mockResolvedValue(folder({ channel: `39000:${'f'.repeat(64)}:f1`, private: true, front: 'front-of-f1' }))
    // Its owner is inside it: only someone inside a private team gets its ⋮.
    readTeamMembers.mockResolvedValue([{ pubkey: ME, since: 1 }])
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(within(await archiveDialog()).getByText(anyone)).toBeInTheDocument()
  })

  it('archiving a private team with no public side yet, or an open team, says nothing of the kind', async () => {
    readFolder.mockResolvedValue(folder({ channel: `39000:${'f'.repeat(64)}:f1`, private: true }))
    readTeamMembers.mockResolvedValue([{ pubkey: ME, since: 1 }])
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(within(await archiveDialog()).queryByText(anyone)).not.toBeInTheDocument()
  })
})

describe('FolderPage renames its team from its ⋮ (FOL-8, D6)', () => {
  const rename = async (to: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }))
    const dialog = await screen.findByRole('dialog', { name: 'Rename team' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Team name' }), { target: { value: to } })
    return dialog
  }

  it('writes the new name, then shows what the relay holds', async () => {
    readFolder.mockResolvedValueOnce(folder()).mockResolvedValueOnce(folder({ name: 'Onboarding 2' }))
    renameFolder.mockResolvedValue({ ok: true })
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(await screen.findByRole('heading', { name: 'Onboarding' })).toBeInTheDocument()
    const dialog = await rename('Onboarding 2')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Onboarding 2' })).toBeInTheDocument())
    // The channel's name is the title's only home (SPEC §3.2, MAN-17): nothing to read before the write.
    expect(renameFolder).toHaveBeenCalledWith({ id: 'f1' }, 'Onboarding 2')
    // Read again after it, for the name, and the sidebar's listing.
    expect(readFolder).toHaveBeenCalledTimes(2)
    expect(reloadFolders).toHaveBeenCalledTimes(1)
  })

  it('an accepted rename that cannot be read back says so rather than showing the old name as though nothing happened', async () => {
    readFolder.mockResolvedValueOnce(folder()).mockImplementationOnce(() => new Promise((_resolve, reject) => setTimeout(() => reject(new Error('rate-limited')), 0)))
    renameFolder.mockResolvedValue({ ok: true })
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    const dialog = await rename('Onboarding 2')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(say).toHaveBeenCalledWith('Renamed to Onboarding 2, but the team could not be read back — reload to see it.', 'error', 'not-loaded'))
  })

  it('a refusal is said with its reason, the dialog stays open, and nothing is re-read', async () => {
    readFolder.mockResolvedValue(folder())
    renameFolder.mockResolvedValue({ ok: false, reason: 'restricted: not an admin' })
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    const dialog = await rename('Nope')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(say).toHaveBeenCalledWith('Rename rejected — restricted: not an admin', 'error', 'not-renamed'))
    expect(screen.getByRole('dialog', { name: 'Rename team' })).toBeInTheDocument()
    expect(reloadFolders).not.toHaveBeenCalled()
  })

  it('an empty name, or the name it has, is nothing to send', async () => {
    readFolder.mockResolvedValue(folder())
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    const dialog = await rename('   ')
    expect(within(dialog).getByRole('button', { name: 'Rename' })).toBeDisabled()
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Team name' }), { target: { value: 'Onboarding' } })
    expect(within(dialog).getByRole('button', { name: 'Rename' })).toBeDisabled()
    expect(renameFolder).not.toHaveBeenCalled()
  })
})

// SPEC §3.2: the relay refuses a rename, and every reader ignores an archive, from anybody but the team's owners and admins (MAN-17).
describe('FolderPage offers its ⋮ only to the team’s owners and admins', () => {
  const channel = `39000:${'f'.repeat(64)}:f1`

  it('not to a member', async () => {
    readFolder.mockResolvedValue(folder({ channel, admins: [ANA] }))
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(await screen.findByRole('heading', { name: 'Onboarding' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument()
  })

  it('to an admin: Rename and Archive…, Peek’s words (review of 23 November, B4)', async () => {
    readFolder.mockResolvedValue(folder({ channel, admins: [ME] }))
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }))
    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Archive…' })).toBeInTheDocument()
  })

  it('on a private team, not to a workspace admin outside it, though interop names them on a team nobody owns (PRI-5)', async () => {
    readFolder.mockResolvedValue(folder({ channel, admins: [ME], private: true }))
    readTeamMembers.mockResolvedValue([{ pubkey: ANA, since: 1 }])
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    // Its roster read, so whether you are in it is known: the members pill opens for someone outside.
    await screen.findByRole('button', { name: /member/i })
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument()
  })

  it('on a private team, to its member who owns it', async () => {
    readFolder.mockResolvedValue(folder({ channel, admins: [ME], private: true }))
    readTeamMembers.mockResolvedValue([{ pubkey: ME, since: 1 }])
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }))
    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toBeInTheDocument()
  })
})

// PRI-1's stories, approved 7 December: a private team you are not in shows its lock, whom to ask, and nothing inside.
describe('FolderPage, a private team from outside (PRI-5)', () => {
  it('heads the page with the lock, which says what it means', async () => {
    readFolder.mockResolvedValue(folder({ private: true, files: [] }))
    readTeamMembers.mockResolvedValue([{ pubkey: ANA, since: 1 }])
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(await screen.findByLabelText('Private team')).toBeInTheDocument()
  })

  it('its members open as a list with whom to ask, and no Join or Add', async () => {
    readFolder.mockResolvedValue(folder({ private: true, admins: [ANA], files: [] }))
    readTeamMembers.mockResolvedValue([{ pubkey: ANA, since: 1 }])
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    fireEvent.click(await screen.findByRole('button', { name: /member/i }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Ask a member to add you.')).toBeInTheDocument()
    expect(within(dialog).getByText('Owner')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /^(Join|Add)/ })).not.toBeInTheDocument()
  })

  it('a front that shares nothing reads “Nothing shared yet.”', async () => {
    readFolder.mockResolvedValue(folder({ private: true, files: [] }))
    readTeamMembers.mockResolvedValue([{ pubkey: ANA, since: 1 }])
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(await screen.findByText('Nothing shared yet.')).toBeInTheDocument()
  })

  it('a private front reads “Nothing shared yet.” when its members could not be read, never “Nothing in this team yet.”', async () => {
    readFolder.mockResolvedValue(folder({ private: true, files: [] }))
    readTeamMembers.mockRejectedValue(new Error('busy'))
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(await screen.findByText(/^Nothing (shared|in this team) yet\.$/)).toHaveTextContent('Nothing shared yet.')
  })

  it('a member’s pill stays nothing to press, and an open team keeps its people icon', async () => {
    readFolder.mockResolvedValue(folder({ files: [] }))
    readTeamMembers.mockResolvedValue([{ pubkey: ME, since: 1 }])
    render(<FolderPage id="f1" folders={NO_LISTS} say={say} />)
    expect(await screen.findByText('Nothing in this team yet.')).toBeInTheDocument()
    await waitFor(() => expect(readTeamMembers).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: /member/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Private team')).not.toBeInTheDocument()
  })
})
