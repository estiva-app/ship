/**
 * What a person's Claude wrote or changed in Ship shows that person (WHA-6): their face with the agent mark and their
 * name with the sparkles, on a comment, a history line and "Opened by". Pointing at the sparkles names the agent and,
 * on a history line, its why. An agent that works for nobody keeps the robot; Miky's own rows carry no mark.
 */
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Change, DirectoryView, FolderState, Profile } from '@/api'
import { ISSUE_STATUSES } from '@/nostr/kinds'

vi.mock('@/api/blobs', () => ({ blobObjectUrl: vi.fn(async () => 'blob:fake'), uploadAttachment: vi.fn() }))
vi.mock(import('@/api/foreign'), async (importOriginal) => ({ ...(await importOriginal()), resolveForeign: vi.fn(async () => null) }))

import { History } from './History'
import { IssuesTable } from './IssuesTable'
import { ThreadListView } from './conversations/ThreadList'
import { historyFor } from '@/pages/history'
import { rowFor } from '@/pages/IssuesPage'
import { threadFor } from '@/pages/ProjectPage'
import { ProjectJournal } from './JournalList'
import { JournalEntryPanel } from './JournalEntryColumn'
import { journalHistory } from './journalHistory'
import { authorOf } from '@/lib/authorShown'
import type { JournalEntry } from '@/api/useJournal'

const MIKY = 'a'.repeat(64)
const CLAUDE = 'b'.repeat(64)
const RELAY_BOT = 'c'.repeat(64)
const STRANGERS_CLAUDE = 'd'.repeat(64)
const NOBODY_READ = 'e'.repeat(64)
const ISSUE = `30851:${MIKY}:the-issue`
const AGENT_NAME = 'Claude (steered by Miky)'

const PROFILES: Record<string, Profile> = {
  [MIKY]: { pubkey: MIKY, name: 'Miky', picture: 'https://example.test/miky.png', createdAt: 1 },
  [CLAUDE]: { pubkey: CLAUDE, name: AGENT_NAME, bot: true, owner: MIKY, createdAt: 1 },
  [RELAY_BOT]: { pubkey: RELAY_BOT, name: 'Relay', bot: true, createdAt: 1 },
  // A person's agent whose person's profile has not been read.
  [STRANGERS_CLAUDE]: { pubkey: STRANGERS_CLAUDE, name: 'Claude (steered by Ana)', bot: true, owner: NOBODY_READ, createdAt: 1 },
}
const directory = {
  directory: new Map(),
  profileOf: (pubkey: string) => PROFILES[pubkey],
  nameOf: (pubkey: string) => PROFILES[pubkey]?.name ?? pubkey.slice(0, 8),
  personOf: (pubkey: string) => {
    const profile = PROFILES[pubkey]
    return { name: profile?.name ?? pubkey.slice(0, 8), picture: profile?.picture, ...(profile ? { bot: profile.bot === true } : {}) }
  },
} as unknown as DirectoryView

/** A face drawn as the robot: no initials, and the robot's glyph. */
const isRobot = (face: Element) => face.textContent === '' && face.querySelector('svg path') !== null

let seq = 0
const change = (author: string, field: string, value: string, note = ''): Change => ({ id: `c-${++seq}`, author, createdAt: 1_700_000_000 + seq, target: ISSUE, field, value, format: 'marker', note })
const historyOf = (activity: Change[]) => historyFor(ISSUE, { activity, projects: [], issues: [] } as unknown as FolderState, directory, ISSUE_STATUSES)

describe("an issue's History, by a person's Claude", () => {
  it("reads as Miky with the sparkles, and pointing at them names his Claude and says why; Miky's own line has no mark", async () => {
    const user = userEvent.setup()
    render(<History entries={historyOf([change(MIKY, 'title', 'Renamed'), change(CLAUDE, 'status', 'in_progress', 'Kickoff done, building it')])} />)
    const [agentLine, ownLine] = screen.getAllByRole('listitem')
    expect(agentLine).toHaveTextContent(/Miky , by Claude \(steered by Miky\): Kickoff done, building it set status to In Progress/)
    expect(within(agentLine).queryByText(AGENT_NAME)).toBeNull()
    expect(isRobot(agentLine.firstElementChild!)).toBe(false)
    expect(ownLine).not.toHaveTextContent(/by Claude/)

    await user.hover(within(agentLine).getByText(/, by Claude/).parentElement!)
    const card = await screen.findByText(AGENT_NAME, { selector: '.text-body-2-strong' })
    expect(card.parentElement).toHaveTextContent('Kickoff done, building it')
  })

  it("reads as the agent's own name with the mark while its person's profile is unread, and an agent of nobody keeps the robot", () => {
    render(<History entries={historyOf([change(STRANGERS_CLAUDE, 'status', 'done', 'Shipped'), change(RELAY_BOT, 'status', 'todo', 'Reopened by a rule')])} />)
    const [relayLine, strangerLine] = screen.getAllByRole('listitem')
    expect(strangerLine).toHaveTextContent(/Claude \(steered by Ana\) , by Claude \(steered by Ana\)/)
    expect(relayLine).toHaveTextContent(/Relay set status/)
    expect(relayLine).not.toHaveTextContent(/, by /)
    expect(isRobot(relayLine.firstElementChild!)).toBe(true)
  })
})

describe('"Opened by" in the issues list', () => {
  it("shows Miky with the sparkles naming his Claude for an issue his Claude opened, and Miky plain for his own", () => {
    const issue = (id: string, author: string) => ({ addr: `30851:${author}:${id}`, id, ref: id.toUpperCase(), title: `Issue ${id}`, status: 'todo', author, createdAt: 1 })
    const state = { projects: [], issues: [], conversations: [] } as unknown as FolderState
    const rows = [issue('one', CLAUDE), issue('two', MIKY)].map((i) => rowFor(i as never, state, directory, false))
    render(<IssuesTable issues={rows as never} statuses={[]} hrefFor={() => '#'} />)
    const [, byClaude, byMiky] = screen.getAllByRole('row')
    expect(byClaude).toHaveTextContent(/Miky\s*, by Claude \(steered by Miky\)/)
    expect(within(byClaude).queryByText(AGENT_NAME)).toBeNull()
    expect(byMiky).toHaveTextContent('Miky')
    expect(byMiky).not.toHaveTextContent(/by Claude/)
  })
})

describe("a Journal entry by a person's Claude (WHA-7)", () => {
  const journalEntry = (d: string, author: string, extra: Partial<JournalEntry> = {}): JournalEntry => ({ address: `30852:${author}:${d}`, d, author, team: 'f1', about: 'p1', status: 'accepted', why: '', createdAt: 1_700_000_000, word: 'update', title: `Entry ${d}`, ...extra })
  const drawn = (pubkey: string) => authorOf(directory, pubkey)
  const people = { nameOf: directory.nameOf, pictureOf: (key: string) => directory.personOf(key).picture, isBot: (key: string) => directory.personOf(key).bot === true, authorOf: drawn }

  it("shows Miky with the mark and the sparkles in the Journal list, Miky's own entry plain, and an agent of nobody as the robot", async () => {
    const user = userEvent.setup()
    const entries = [journalEntry('a', CLAUDE), journalEntry('b', MIKY), journalEntry('c', RELAY_BOT)]
    render(<ProjectJournal read={{ state: 'ready', entries }} isNew={() => false} onOpen={() => {}} {...people} />)
    const rowOf = (title: string) => screen.getByText(title).closest('li')!
    const [byClaude, byMiky, byRelay] = [rowOf('Entry a'), rowOf('Entry b'), rowOf('Entry c')]
    // Miky's face (his initial while the picture loads), his name, and the sparkles naming his Claude.
    expect(byClaude).toHaveTextContent(/MMiky, by Claude \(steered by Miky\)·/)
    expect(within(byClaude).queryByText(AGENT_NAME)).toBeNull()
    expect(byMiky).toHaveTextContent(/MMiky·/)
    expect(byMiky).not.toHaveTextContent(/by Claude/)
    // The robot's face has no initial.
    expect(byRelay).toHaveTextContent(/^Relay·/)
    expect(byRelay).not.toHaveTextContent(/by /)

    await user.hover(within(byClaude).getByText(/, by Claude/).parentElement!)
    expect(await screen.findByText(AGENT_NAME, { selector: '.text-body-2-strong' })).toBeTruthy()
  })

  it("says \"Written by Miky\" with the sparkles on the entry's page, keeps a named decider, and its History reads Miky with the mark", () => {
    const entry = journalEntry('d', CLAUDE, { word: 'decision', decider: MIKY })
    const history = journalHistory([{ id: 'h1', pubkey: CLAUDE, created_at: 1_700_000_100, kind: 1, content: '', sig: '', tags: [['field', 'status'], ['value', 'accepted']] }], directory.nameOf, drawn)
    render(
      <JournalEntryPanel
        entry={entry}
        nameOf={directory.nameOf}
        authorOf={drawn}
        text={null}
        history={{ open: true, onOpenChange: () => {}, pending: false, entries: history }}
        commentCount={0}
        conversation={({ lead }) => <div>{lead}</div>}
        onClose={() => {}}
      />,
    )
    expect(document.body).toHaveTextContent(/Decided by Miky · written by Miky\s*, by Claude \(steered by Miky\), Nov 14, 2023/)
    expect(document.body).not.toHaveTextContent(/written by Claude/)
    const [line] = screen.getAllByRole('listitem')
    expect(line).toHaveTextContent(/^MMiky\s*, by Claude \(steered by Miky\)\s*set status to Accepted/)
  })
})

describe("a comment by a person's Claude", () => {
  it("shows Miky's name and face with the mark, never the agent's name as the author", () => {
    const message = { id: 'm1', author: CLAUDE, createdAt: 1000, body: 'Built and checked on production.', folder: 'f1', about: [] }
    const thread = threadFor({ id: 'm1', root: message, replies: [], about: [], createdAt: 1000, lastAt: 1000 } as never, directory)
    const { container } = render(<ThreadListView threads={[thread]} onStart={async () => true} onReply={async () => true} />)
    // The list draws this one comment: its author line reads Miky with the sparkles naming his Claude.
    expect(container).toHaveTextContent(/Miky\s*, by Claude \(steered by Miky\)/)
    expect(within(container).queryByText(AGENT_NAME)).toBeNull()
  })
})
