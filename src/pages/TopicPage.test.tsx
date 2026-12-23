import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { addedApps } from '@/test/addedApps'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FolderState } from '@/api'
import { relayAnswer, timesAnswer } from '@/test/listRead'
/** What each of Ship's statuses means, as the fold puts it beside the status (EAC-3). */
const STAGE: Record<string, string> = { planned: 'open', todo: 'open', in_progress: 'started', completed: 'done', done: 'done', cancelled: 'dropped' }
const issueStage = (status: string) => STAGE[status]
const projectStage = (status: string) => STAGE[status]

/*
  SHIPS-4: a topic's page in Ship, drawn from the real topics read (interop's
  `readTopics`) and the real read of its Leaf documents, over a fake relay that
  answers filters as the relay does; Ship's fold is handed in, as App hands it.
*/
const held: TestEvent[] = []
let down = false
/** The relay refuses a read of a Leaf document's root. */
let refuseDocuments = false
/** Every filter the page sent to the relay. */
const asked: Record<string, unknown>[] = []
const answer = async (filters: Record<string, unknown>[]) => {
  asked.push(...filters)
  if (down) throw new Error('relay unreachable')
  if (refuseDocuments && filters.some((f) => (f.kinds as number[] | undefined)?.includes(30842))) throw new Error('rate limited')
  // The list read (`fields: 'newest'`) answered as the relay does: each file with its fields' current changes.
  return relayAnswer(held, filters, (e, f) => matches(f, e))
}
vi.mock('@/api/store', () => ({
  relay: { query: (filters: Record<string, unknown>[]) => answer(filters), queryAll: (filters: Record<string, unknown>[]) => answer(filters) },
  signer: { pubkey: 'c'.repeat(64) },
  times: async (filters: Record<string, unknown>[]) => timesAnswer(held as never, filters),
}))
vi.mock('@/api/nip44', () => ({ nip44: { decrypt: async () => undefined } }))

import { TopicPage } from './TopicPage'
import { prefetchTopics, resetTopicsForTests } from '@/api/topics'
import { forgetManifestsForTests } from '@/api/foreign'
import { forgetLinkWordsForTests } from '@/api/fileLinks'
import { assumeTeamsOpenForTests, forgetInside } from '@/lib/insideLinks'
import { archivesOf } from '@/lib/archive'
import { buildManifest } from '@/nostr/manifest'

interface TestEvent {
  id: string
  sig: string
  pubkey: string
  created_at: number
  kind: number
  tags: string[][]
  content: string
}

function matches(filter: Record<string, unknown>, e: TestEvent): boolean {
  for (const [key, want] of Object.entries(filter)) {
    if (key === 'limit' || key === 'since' || key === 'until') continue
    const values = want as unknown[]
    if (key === 'kinds' && !values.includes(e.kind)) return false
    if (key === 'authors' && !values.includes(e.pubkey)) return false
    if (key === 'ids' && !values.includes(e.id)) return false
    if (key.startsWith('#') && !e.tags.some((t) => t[0] === key.slice(1) && values.includes(t[1]))) return false
  }
  return true
}

const OWNER = 'a'.repeat(64)
const D = '9c69f247-be6a-4ae7-9703-71cb971f5f93'
let seq = 0
const event = (kind: number, tags: string[][], pubkey = OWNER): TestEvent => ({ id: String(++seq).padStart(64, '0'), sig: '', pubkey, created_at: 1_700_000_000 + ++seq, kind, tags, content: '' })
const address = (d: string) => `30840:${OWNER}:${d}`
const topic = (d: string, title: string, { summary }: { summary?: string } = {}) => event(30840, [['d', d], ['title', title], ['h', 'team'], ...(summary ? [['summary', summary]] : [])])
const lists = (d: string, file: string) => event(1851, [['a', address(d)], ['O', d], ['field', `lists:${file}`], ['value', 'true'], ['h', 'team'], ['ts', String(Date.now())], ['o', file]])
/** A team's list marking a topic one of its spaces (§3.3). */
const spaceMark = (d: string) => event(30890, [['d', 'team'], ['a', address(d), '', 'space']])
/** An app's manifest on `host`, declaring `kinds`, as Ship's is built; Peek's draws every file's conversation, so it opens topics. */
const manifest = (app: string, host: string, kinds: string[]) => {
  const unsigned = buildManifest(OWNER, Date.now())
  const tags = unsigned.tags.filter((t) => t[0] !== 'k' && t[0] !== 'd' && t[0] !== 'web')
  const own = JSON.parse(unsigned.content) as { projections: Record<string, unknown>; records: Record<string, unknown> }
  const content =
    app === 'peek'
      ? JSON.stringify({ ...own, name: 'Peek', aspect: 'conversation' })
      : // Leaf draws a document as Ship draws an issue, which is all its title needs here.
        app === 'leaf'
        ? JSON.stringify({ ...own, name: 'Leaf', projections: { 30842: own.projections['30851'] }, records: { 30842: own.records['30851'] } })
        : unsigned.content
  return { ...event(unsigned.kind, [['d', app], ...kinds.map((k) => ['k', k]), ['web', `https://${host}/o/<bech32>`, 'naddr'], ...tags]), content }
}
const leafDocument = (d: string, title: string) => event(30842, [['d', d], ['title', title], ['h', 'team']])
/** A file of Peek's own (a bare file, §6.7): what neither Ship nor Leaf draws. */
const peekFile = (d: string, title: string) => event(30840, [['d', d], ['title', title], ['h', 'team']])
const projectRoot = (d: string) => event(30850, [['d', d], ['title', d], ['h', 'team']])
const issueRoot = (d: string) => event(30851, [['d', d], ['title', d], ['h', 'team']])
const projectAddr = (d: string) => `30850:${OWNER}:${d}`
const issueAddr = (d: string) => `30851:${OWNER}:${d}`

/** Ship's fold: projects and issues with their status; `archived` ones archived by themselves. */
function ship(projects: { d: string; status: string; archived?: boolean }[], issues: { d: string; status: string; project?: string; archived?: boolean }[]) {
  const fields = (archived?: boolean) => (archived ? { archived: { value: 'true', by: OWNER, at: 1 } } : {})
  const state = {
    projects: projects.map(({ d, status, archived }) => ({ addr: projectAddr(d), id: d, title: `Project ${d}`, status, stage: projectStage(status), fields: fields(archived) })),
    issues: issues.map(({ d, status, project, archived }) => ({ addr: issueAddr(d), id: d, title: `Issue ${d}`, status, stage: issueStage(status), ...(project ? { projectAddr: projectAddr(project) } : {}), fields: fields(archived) })),
    activity: [],
  } as unknown as FolderState
  return { state, archives: archivesOf(state as never) }
}

/** Names by the key's first 8 characters, as the directory draws a key with no profile. */
const nameOf = (pubkey: string | undefined) => (pubkey === OWNER ? 'Ana Duarte' : (pubkey ?? '').slice(0, 8))
const DIRECTORY = { directory: new Map(), nameOf, personOf: (pubkey: string) => ({ name: nameOf(pubkey) }), profileOf: () => undefined } as never
const WORKSPACE = { conversations: [], activity: [], anchors: {}, edits: {}, attachments: {}, urgent: {}, parts: {}, embeds: {} }
/** The page as App draws it: Ship's fold as the workspace hands it, with no conversations unless a test gives some. */
function Page(props: { d: string; state: FolderState; folders: never[] | { id: string; name: string }[]; archives: ReturnType<typeof archivesOf> }) {
  const state = { ...WORKSPACE, ...props.state } as never
  return <TopicPage d={props.d} state={state} folders={props.folders as never} archives={props.archives} directory={DIRECTORY} say={() => {}} refresh={async () => {}} />
}
const page = () => document.querySelector('[data-surface="topic"]') as HTMLElement
/** Each kind's list: the kit's `ItemList` under its heading, named "<initiative>’s <kind>s". */
const LIST_OF: Record<string, RegExp> = { project: /’s projects$/, issue: /’s issues$/, document: /’s documents$/, file: /’s files$/ }
const listsOnPage = () => [...page().querySelectorAll<HTMLElement>('[role="table"]')]
/** A list's rows, past its hidden headings, with the rows folded under a row. */
const rowsIn = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>('[role="rowgroup"] [role="row"]')]
/** A kind's rows, in the page's order. */
const kindRows = (kind: string) => listsOnPage().filter((list) => LIST_OF[kind]!.test(list.getAttribute('aria-label') ?? '')).flatMap(rowsIn)
/** The projects and issues drawn, by name, in the page's order (the kit's `ItemList` rows). */
const workRows = () => listsOnPage().flatMap(rowsIn).map((row) => row.querySelector('a > span')?.textContent)

// A failed test leaves no fake clock or spy behind it.
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

beforeEach(() => {
  // Each test's manifests are its own: the link words are read again from them.
  forgetLinkWordsForTests()
  // The teams' listing read, none of them private: a topic's link keeps its title (PRI-5).
  forgetInside()
  assumeTeamsOpenForTests()
  held.length = 0
  held.push(addedApps(OWNER))
  asked.length = 0
  down = false
  refuseDocuments = false
  resetTopicsForTests()
  // Each test publishes its own manifests; one a test before it read must not answer for them.
  forgetManifestsForTests()
  history.replaceState(null, '', `/topic/${D}`)
})

describe("A topic's page in Ship", () => {
  // SHI-64: a move leaves the topic's `h` in the team it left, and the team it went to lists it by its id.
  it('names the team whose list names the topic by its id, not the team it was started in', async () => {
    held.push(manifest('peek', 'peek.estiva.app', ['30840']), topic(D, 'Widgets'))
    const { state, archives } = ship([], [])
    render(<Page d={D} state={state} folders={[{ id: 'team', name: 'Started here', addresses: [] } as never, { id: 'moved', name: 'Moved here', addresses: [], ids: [D] } as never]} archives={archives} />)

    await waitFor(() => expect(page().querySelector('[data-topic-loaded]')).not.toBeNull())
    expect(within(page()).getByText('Moved here')).toBeTruthy()
    expect(within(page()).queryByText('Started here')).toBeNull()
  })

  /** File ids, as every file has (LIN-1): a project's and an issue's row link to them. */
  const P1 = '0b6e2a51-7c3d-4f8e-9a1b-2c3d4e5f6a71'
  const I1 = '0b6e2a51-7c3d-4f8e-9a1b-2c3d4e5f6a72'
  it('draws its title, team and summary, its projects as the Projects page does, its issues with their status, its Leaf documents opening Leaf; its team as the one chip and Open into Peek after its name, its ⋯ only Copy link (TOPI-8; D4, D5)', async () => {
    held.push(manifest('ship', 'ship.estiva.app', ['30850', '30851']), manifest('peek', 'peek.estiva.app', ['30840']), manifest('leaf', 'leaf.estiva.app', ['30842']))
    held.push(projectRoot(P1), issueRoot(I1), leafDocument('doc1', 'Testing widgets'))
    held.push(topic(D, 'Widgets', { summary: 'Small live cards' }), lists(D, I1), lists(D, P1), lists(D, 'doc1'))
    const { state, archives } = ship(
      [{ d: P1, status: 'in_progress' }],
      [{ d: I1, status: 'todo', project: P1 }, { d: 'i2', status: 'done' }, { d: 'i3', status: 'done', project: P1 }, { d: 'i4', status: 'cancelled', project: P1 }],
    )
    render(<Page d={D} state={state} folders={[{ id: 'team', name: 'HQ' } as never]} archives={archives} />)

    await waitFor(() => expect(page().querySelector('[data-topic-loaded]')).not.toBeNull())
    expect(screen.getByRole('heading', { name: 'Widgets' })).toBeTruthy()
    // Its team: the one chip after its name, opening the team's page; said once, not again under the title (Katerina, 18 November, D4).
    expect(screen.getByRole('link', { name: 'HQ' }).getAttribute('href')).toBe('/app/teams/team')
    expect(within(page()).getAllByText('HQ')).toHaveLength(1)
    expect(within(page()).getByText('Small live cards')).toBeTruthy()
    // No "Conversation in Peek" link: Open after its name opens it in Peek, in a new tab, as Peek's and Leaf's Open into
    // another app (D5); the conversation is in the column beside the page.
    expect(screen.queryByRole('link', { name: /Conversation in Peek/ })).toBeNull()
    const open = screen.getByRole('link', { name: 'Open in Peek' })
    expect(open.getAttribute('href')).toBe(`https://peek.estiva.app/topic/widgets-${D}`)
    expect(open.getAttribute('target')).toBe('_blank')
    expect(open.textContent).toBe('Open')
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    await waitFor(() => expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Copy link']))
    // No tabs: a project's status is a column of its row (Katerina, 18 November, A4: direction A).
    expect(screen.queryByRole('tab')).toBeNull()
    // The project first though the topic listed the issue first, with the Projects list's facts.
    const [project, ...more] = kindRows('project')
    expect(more).toEqual([])
    expect(within(project!).getByRole('link').textContent).toBe(`Project ${P1}`)
    expect(within(project!).getByText('In Progress')).toBeTruthy()
    // Done of all but the cancelled one, so a finished project reads full (Miky, 3 Nov, SHIPS-7).
    // As the kit's small ring and its count (Katerina, 18 November: "the small progress which is a circle").
    expect(within(project!).getByText('1/2')).toBeTruthy()
    // An issue it does not list is not drawn; the one it lists names its project under its name, and its status.
    const [issue, ...rest] = kindRows('issue')
    expect(rest).toEqual([])
    expect(within(issue!).getByText(`Issue ${I1}`)).toBeTruthy()
    expect(within(issue!).getByText(`Project ${P1}`)).toBeTruthy()
    expect(within(issue!).getByText('Todo')).toBeTruthy()
    expect(screen.getByRole('link', { name: `Project ${P1}` }).getAttribute('href')).toBe(`/project/project-${P1}-${P1}`)
    expect(screen.getByRole('link', { name: new RegExp(`^Issue ${I1}`) }).getAttribute('href')).toBe(`/issue/issue-${I1}-${I1}`)
    await waitFor(() => expect(screen.getByRole('link', { name: /Testing widgets/ }).getAttribute('href')).toMatch(/^https:\/\/leaf\.estiva\.app\//))
    // The address bar gets the topic's slug.
    expect(location.pathname).toBe(`/topic/widgets-${D}`)
  })

  it('keeps the topic’s one order within each kind: the projects as placed, then the issues as placed (TOPI-5)', async () => {
    held.push(manifest('ship', 'ship.estiva.app', ['30850', '30851']), manifest('peek', 'peek.estiva.app', ['30840']))
    held.push(projectRoot('p1'), projectRoot('p2'), issueRoot('i1'), issueRoot('i2'))
    held.push(topic(D, 'Widgets'), lists(D, 'p1'), lists(D, 'i1'), lists(D, 'p2'), lists(D, 'i2'))
    // Somebody dragged the second issue to the top, then the second project above the first.
    const place = (file: string, key: string) => event(1851, [['a', address(D)], ['O', D], ['field', `order:${file}`], ['value', key], ['h', 'team'], ['ts', String(Date.now())], ['o', file]])
    held.push(place('i2', 'a'), place('p2', 'b'), place('p1', 'c'), place('i1', 'd'))
    const { state, archives } = ship([{ d: 'p1', status: 'todo' }, { d: 'p2', status: 'todo' }], [{ d: 'i1', status: 'todo' }, { d: 'i2', status: 'todo' }])
    render(<Page d={D} state={state} folders={[{ id: 'team', name: 'HQ' } as never]} archives={archives} />)

    await waitFor(() => expect(page().querySelector('[data-topic-loaded]')).not.toBeNull())
    const titles = workRows()
    expect(titles).toEqual(['Project p2', 'Project p1', 'Issue i2', 'Issue i1'])
  })

  it('says Peek’s own line for a topic listing none, with no Archived link (review of 23 November, B2)', async () => {
    held.push(manifest('peek', 'peek.estiva.app', ['30840']), topic(D, 'Empty'))
    const { state, archives } = ship([], [])
    render(<Page d={D} state={state} folders={[]} archives={archives} />)
    await waitFor(() => expect(within(page()).getByText('None yet. An initiative can be only a conversation.')).toBeTruthy())
    expect(screen.queryByRole('button', { name: /Archived/ })).toBeNull()
  })

  it('lists its projects in the topic’s order, each with its status, and no tabs (TOPI-8; A4)', async () => {
    held.push(manifest('ship', 'ship.estiva.app', ['30850', '30851']), manifest('peek', 'peek.estiva.app', ['30840']))
    held.push(projectRoot('p1'), projectRoot('p2'), projectRoot('p3'))
    held.push(topic(D, 'Widgets'), lists(D, 'p3'), lists(D, 'p1'), lists(D, 'p2'))
    const { state, archives } = ship([{ d: 'p1', status: 'in_progress' }, { d: 'p2', status: 'planned' }, { d: 'p3', status: 'completed' }], [])
    render(<Page d={D} state={state} folders={[]} archives={archives} />)
    await waitFor(() => expect(kindRows('project').length).toBe(3))
    expect(workRows()).toEqual(['Project p3', 'Project p1', 'Project p2'])
    const statuses = kindRows('project').map((row) => ['Completed', 'In Progress', 'Planned'].find((word) => within(row).queryByText(word)))
    expect(statuses).toEqual(['Completed', 'In Progress', 'Planned'])
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('shows an issue’s assignee as a face on its row, and nothing where an issue has no such fact (A4)', async () => {
    held.push(manifest('ship', 'ship.estiva.app', ['30850', '30851']), manifest('peek', 'peek.estiva.app', ['30840']))
    held.push(issueRoot('i1'), topic(D, 'Widgets'), lists(D, 'i1'))
    const { state, archives } = ship([], [{ d: 'i1', status: 'todo' }])
    Object.assign((state as unknown as { issues: Record<string, unknown>[] }).issues[0]!, { assignee: OWNER })
    render(<Page d={D} state={state} folders={[]} archives={archives} />)
    const row = await waitFor(() => {
      const found = (kindRows('issue')[0] ?? null)
      expect(found).not.toBeNull()
      return found!
    })
    expect(within(row).getByLabelText('Ana Duarte')).toBeTruthy()
    // A fact an issue does not have (progress) is an empty cell, not the dash that means "not read yet" (Katerina, 18 November).
    expect(within(row).queryByText('–')).toBeNull()
  })

  it('says who edited an issue and a document last, and when, and folds a document open to its pages (TOPI-8; A4)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date((1_700_000_000 + 3 * 3600) * 1000))
    const KATERINA = 'b'.repeat(64)
    // Leaf's documents list the pages under them, as a project lists its issues.
    const leaf = manifest('leaf', 'leaf.estiva.app', ['30842'])
    const own = JSON.parse(leaf.content) as { projections: Record<string, { slots: Record<string, unknown> }> }
    const projection = own.projections['30842']!
    leaf.content = JSON.stringify({ ...own, projections: { 30842: { ...projection, slots: { ...projection.slots, list: { children: { kind: 30842, via: 'a', limit: 200, movedBy: 'parent', anyParent: true } } } } } })
    held.push(manifest('ship', 'ship.estiva.app', ['30850', '30851']), manifest('peek', 'peek.estiva.app', ['30840']), leaf)
    // Katerina made the document an hour in, and nothing changed it since (interop's child-fold test covers a later
    // change by someone else: `changedBy` is its author). The page under it is the owner's.
    const SPEC = `30842:${KATERINA}:spec`
    held.push({ ...event(30842, [['d', 'spec'], ['title', 'Widgets spec'], ['h', 'team']], KATERINA), created_at: 1_700_000_000 + 3600 })
    held.push(event(30842, [['d', 'row'], ['title', 'Row widget'], ['h', 'team'], ['a', SPEC]]))
    held.push(issueRoot('i1'), topic(D, 'Widgets'), lists(D, 'i1'), lists(D, 'spec'))
    const { state, archives } = ship([], [{ d: 'i1', status: 'todo' }])
    const issue = (state as unknown as { issues: Record<string, unknown>[] }).issues[0]!
    // Katerina set its status 2h in; someone joining it after that is not an edit, so the row still says Katerina.
    Object.assign(issue, {
      author: OWNER,
      createdAt: 1_700_000_000,
      fields: {
        status: { value: 'todo', by: KATERINA, at: 1_700_000_000 + 2 * 3600 },
        [`member:${'d'.repeat(64)}`]: { value: 'true', by: 'd'.repeat(64), at: 1_700_000_000 + 2.5 * 3600 },
      },
    })
    render(<Page d={D} state={state} folders={[]} archives={archives} />)

    await waitFor(() => expect((kindRows('issue')[0] ?? null)).not.toBeNull())
    // The When column says who edited it last and when, in today's words (Katerina, 23 November: "if the who edited last is
    // the current wording keep it"); its assignee is in the People column.
    expect(within(kindRows('issue')[0]!).getByText('bbbbbbbb, 1h ago')).toBeTruthy()
    const row = await waitFor(() => {
      const found = (kindRows('document').find((found) => within(found).queryByRole('link', { name: 'Widgets spec' })) ?? null)
      expect(found).not.toBeNull()
      return found!
    })
    // The shared list's row: who edited it last and when in When, as the issue above it; it opens Leaf in a new tab.
    expect(within(row).getByText('bbbbbbbb, 2h ago')).toBeTruthy()
    expect(within(row).getByRole('link', { name: 'Widgets spec' }).getAttribute('target')).toBe('_blank')
    expect(screen.queryByRole('link', { name: 'Row widget' })).toBeNull()
    fireEvent.click(within(row).getByRole('button', { name: 'Show what is under Widgets spec' }))
    expect(screen.getByRole('link', { name: 'Row widget' })).toBeTruthy()
    vi.useRealTimers()
  })

  it('lists another app’s file under Files, after Documents, its type under its name, opening its app in a new tab (review of 23 November, A10)', async () => {
    held.push(manifest('ship', 'ship.estiva.app', ['30850', '30851']), manifest('peek', 'peek.estiva.app', ['30840']), manifest('leaf', 'leaf.estiva.app', ['30842']))
    held.push(projectRoot('p1'), leafDocument('doc1', 'Testing widgets'), peekFile('f1', 'Launch sketches'))
    held.push(topic(D, 'Widgets'), lists(D, 'f1'), lists(D, 'p1'), lists(D, 'doc1'))
    const { state, archives } = ship([{ d: 'p1', status: 'in_progress' }], [])
    render(<Page d={D} state={state} folders={[]} archives={archives} />)

    const row = await waitFor(() => {
      const found = (kindRows('file')[0] ?? null)
      expect(found).not.toBeNull()
      return found!
    })
    // Each kind under its heading in the page's order; Files last, counted as the others are.
    expect(workRows()).toEqual(['Project p1', 'Testing widgets', 'Launch sketches'])
    expect(within(page()).getByText('Files')).toBeTruthy()
    const link = within(row).getByRole('link', { name: /Launch sketches/ })
    expect(link.getAttribute('href')).toMatch(/^https:\/\/peek\.estiva\.app\//)
    expect(link.getAttribute('target')).toBe('_blank')
    // Its type in its app's word, as Leaf's rows say it: Peek's file is a "topic" until Peek's manifest says otherwise
    // (its `fileNoun`; review of 23 November, A9).
    expect(within(row).getByText('Topic')).toBeTruthy()
  })

  it('still lists a document whose app the workspace removed, opening its plain page here in this tab (fb6e45f8)', async () => {
    held.push(manifest('ship', 'ship.estiva.app', ['30850', '30851']), manifest('peek', 'peek.estiva.app', ['30840']))
    held.push(leafDocument('doc1', 'Testing widgets'), topic(D, 'Widgets'), lists(D, 'doc1'))
    const { state, archives } = ship([], [])
    render(<Page d={D} state={state} folders={[]} archives={archives} />)

    const link = await screen.findByRole('link', { name: /Testing widgets/ })
    expect(link.getAttribute('href')).toMatch(/^\/o\/naddr1/)
    expect(link.getAttribute('target')).toBeNull()
  })

  it('keeps archived work in a shut Archived fold at the end, and when all of it is archived says so and opens it (A4)', async () => {
    held.push(manifest('peek', 'peek.estiva.app', ['30840']), issueRoot('live'), issueRoot('gone'))
    held.push(topic(D, 'Mixed'), lists(D, 'live'), lists(D, 'gone'))
    const { state, archives } = ship([], [{ d: 'live', status: 'todo' }, { d: 'gone', status: 'done', archived: true }])
    const { unmount } = render(<Page d={D} state={state} folders={[]} archives={archives} />)
    await waitFor(() => expect(within(page()).getByText('Issue live')).toBeTruthy())
    const fold = screen.getByRole('button', { name: /^Archived/ })
    expect(fold.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(fold)
    expect(fold.getAttribute('aria-expanded')).toBe('true')
    expect(workRows()).toEqual(['Issue live', 'Issue gone'])
    unmount()

    const all = ship([], [{ d: 'live', status: 'todo', archived: true }, { d: 'gone', status: 'done', archived: true }])
    render(<Page d={D} state={all.state} folders={[]} archives={all.archives} />)
    await waitFor(() => expect(within(page()).getByText('Everything it lists is archived.')).toBeTruthy())
    expect(screen.getByRole('button', { name: /^Archived/ }).getAttribute('aria-expanded')).toBe('true')
    expect(workRows()).toEqual(['Issue live', 'Issue gone'])
  })

  it('reads the topics once more for a topic the held read lacks, then says it is not available', async () => {
    held.push(manifest('peek', 'peek.estiva.app', ['30840']), topic('other', 'Other'))
    await prefetchTopics()
    const before = asked.filter((f) => (f.kinds as number[] | undefined)?.includes(30840)).length
    const { state, archives } = ship([], [])
    render(<Page d={D} state={state} folders={[]} archives={archives} />)
    await waitFor(() => expect(screen.getByText("You can't open this initiative")).toBeTruthy())
    expect(asked.filter((f) => (f.kinds as number[] | undefined)?.includes(30840)).length).toBe(before * 2)
  })

  it('on a cold open, says a topic the reader cannot read is not available after one topics read, not two', async () => {
    held.push(manifest('peek', 'peek.estiva.app', ['30840']), topic('other', 'Other'))
    await prefetchTopics()
    const one = asked.filter((f) => (f.kinds as number[] | undefined)?.includes(30840)).length
    resetTopicsForTests()
    asked.length = 0
    const { state, archives } = ship([], [])
    render(<Page d={D} state={state} folders={[]} archives={archives} />)
    await waitFor(() => expect(screen.getByText("You can't open this initiative")).toBeTruthy())
    expect(asked.filter((f) => (f.kinds as number[] | undefined)?.includes(30840)).length).toBe(one)
  })

  it('offers Try again, not "You can’t open this initiative", when reading the topics again failed', async () => {
    held.push(manifest('peek', 'peek.estiva.app', ['30840']), topic('other', 'Other'))
    await prefetchTopics()
    down = true
    const { state, archives } = ship([], [])
    render(<Page d={D} state={state} folders={[]} archives={archives} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy())
    expect(screen.queryByText("You can't open this initiative")).toBeNull()
    // The topic was started meanwhile, and the relay answers again.
    down = false
    held.push(topic(D, 'New one'))
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'New one' })).toBeTruthy())
  })

  it('says its documents did not load, with Try again, rather than drawing no Documents', async () => {
    held.push(manifest('peek', 'peek.estiva.app', ['30840']), manifest('leaf', 'leaf.estiva.app', ['30842']), leafDocument('doc1', 'Testing widgets'))
    held.push(topic(D, 'Widgets'), lists(D, 'doc1'))
    await prefetchTopics()
    refuseDocuments = true
    const { state, archives } = ship([], [])
    render(<Page d={D} state={state} folders={[]} archives={archives} />)
    await waitFor(() => expect(screen.getByText('What it lists didn’t load.')).toBeTruthy())
    refuseDocuments = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByRole('link', { name: /Testing widgets/ })).toBeTruthy())
  })

  it('opens from a held read with no topics read of its own', async () => {
    held.push(manifest('peek', 'peek.estiva.app', ['30840']), topic(D, 'Held'))
    await prefetchTopics()
    asked.length = 0
    const { state, archives } = ship([], [])
    render(<Page d={D} state={state} folders={[]} archives={archives} />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Held' })).toBeTruthy())
    expect(asked.some((f) => (f.kinds as number[] | undefined)?.includes(30840))).toBe(false)
  })

  it('sends a space on to Peek rather than drawing it', async () => {
    const replace = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace, hostname: 'ship.estiva.app', pathname: `/topic/${D}`, search: '', hash: '' })
    held.push(manifest('peek', 'peek.estiva.app', ['30840']), topic(D, 'Bugs'), spaceMark(D))
    const { state, archives } = ship([], [])
    render(<Page d={D} state={state} folders={[]} archives={archives} />)
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`https://peek.estiva.app/topic/bugs-${D}`))
    expect(screen.queryByRole('heading', { name: 'Bugs' })).toBeNull()
    vi.unstubAllGlobals()
  })


  it('offers Try again when the topics read failed', async () => {
    down = true
    const { state, archives } = ship([], [])
    render(<Page d={D} state={state} folders={[]} archives={archives} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy())
  })
})

