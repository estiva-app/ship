import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { fn } from 'storybook/test'
import { TooltipProvider, type AgentOf } from '@estiva-app/ui'
import { JOURNAL_ENTRIES, JOURNAL_HISTORY, JOURNAL_PEOPLE, JOURNAL_TEXT } from '@/fixtures/journal'
import { ANA, ISSUES, ISSUE_STATUSES, RAVI, THREADS, hrefFor } from '@/fixtures/issues'
import type { ThreadData } from '@/components/ConversationThread'
import { ThreadListView } from '@/components/conversations/ThreadList'
import { History, type HistoryEntry } from '@/components/History'
import { IssuesTable } from '@/components/IssuesTable'
import { ProjectJournal } from '@/components/JournalList'
import { JournalEntryPanel } from '@/components/JournalEntryColumn'

/*
  Prototype: concept/agent-as-its-person (issue 7d1eccd7, 9 December). In Ship, what a person's Claude wrote or
  changed is drawn as that person: their face with the agent mark, their name with a ✦. Pointing at the ✦ on a history
  line names the agent and shows its why. Ship's own components, given the agent; the fixtures are Ship's stories' own.
*/

const portrait = (ground: string, hair: string, shirt: string) =>
  `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="%23${ground}"/><circle cx="20" cy="16" r="7" fill="%23f1d3bd"/><path d="M6 40c2-9 8-13 14-13s12 4 14 13z" fill="%23${shirt}"/><path d="M12 15c0-6 4-9 8-9s8 3 8 9c-2-3-5-4-8-4s-6 1-8 4z" fill="%23${hair}"/></svg>`
const MIKY = { name: 'Miky', picture: portrait('ffc94d', '2b2118', '1f3a5f') }
const MIKYS_CLAUDE: AgentOf = { name: 'Claude (steered by Miky)' }
const MIKY_BY_CLAUDE = { ...MIKY, agent: MIKYS_CLAUDE }
const CLAUDE_KEY = 'c'.repeat(64)

/** The fixtures' Claude is Miky's here: its entries are drawn as Miky, with the mark. */
const personOf = (key: string) => (key === CLAUDE_KEY ? MIKY_BY_CLAUDE : undefined)
/** Where only a name is written ("Written by …"), the ✦ alone carries it. */
const nameOf = (key: string) => (key === CLAUDE_KEY ? 'Miky ✦' : JOURNAL_PEOPLE.nameOf(key))

const NOW = Math.floor(Date.now() / 1000)
const HISTORY: HistoryEntry[] = [
  { id: 'h1', by: MIKY_BY_CLAUDE, at: NOW - 600, text: 'set status to In Progress', note: 'Kickoff done; the prototype is being drawn.' },
  { id: 'h2', by: MIKY_BY_CLAUDE, at: NOW - 1800, text: 'changed the description', note: 'Added the clicking and touch states the review asked for.' },
  { id: 'h3', by: MIKY, at: NOW - 3600, text: 'set priority to High' },
  { id: 'h4', by: { ...ANA, agent: { name: 'Claude (steered by Ana Duarte)' } }, at: NOW - 7200, text: 'assigned it to Ravi Mehta', note: 'Ravi owns the board.' },
  { id: 'h5', by: { name: 'Relay', bot: true }, at: NOW - 86400, text: 'moved it to Design' },
]

/** The fixtures' first thread, with a reply and a new comment by Miky's Claude. */
const THREADS_WITH_CLAUDE: ThreadData[] = [
  {
    ...THREADS[0]!,
    replies: [
      ...THREADS[0]!.replies,
      { id: 'mc1', author: MIKY_BY_CLAUDE, at: NOW - 1200, body: 'Reproduced: the archived project comes back last because the board re-reads the team before the vocabulary.' },
    ],
  },
  {
    id: 'tc',
    root: { id: 'mc2', author: MIKY_BY_CLAUDE, at: NOW - 300, body: 'Opened a fix for the column order. It keeps vocabulary order after an archived project comes back.' },
    replies: [{ id: 'mc3', author: RAVI, at: NOW - 120, body: 'Thanks, I’ll check it on the board.' }],
  },
  ...THREADS.slice(1),
]

function Page({ open }: { open: 'issue' | 'journal' | 'entry' | 'issues' }) {
  const [historyOpen, setHistoryOpen] = useState(true)
  if (open === 'issue')
    return (
      <div className="mx-auto flex max-w-[720px] flex-col gap-6 p-6">
        <ThreadListView threads={THREADS_WITH_CLAUDE} onStart={fn()} onReply={fn()} />
        <History entries={HISTORY} />
      </div>
    )
  if (open === 'journal')
    return (
      <div className="p-6">
        <ProjectJournal read={{ state: 'ready', entries: JOURNAL_ENTRIES }} isNew={(e) => e.d === 'e1'} onOpen={fn()} onAnswer={fn()} {...JOURNAL_PEOPLE} personOf={personOf} />
      </div>
    )
  if (open === 'entry') {
    const entry = JOURNAL_ENTRIES[0]!
    return (
      <div className="flex h-screen justify-end bg-bg-base">
        <JournalEntryPanel
          entry={entry}
          entries={JOURNAL_ENTRIES}
          nameOf={nameOf}
          text={JOURNAL_TEXT[entry.d] ? { value: JOURNAL_TEXT[entry.d]!, format: 'marker' } : null}
          history={{ open: historyOpen, onOpenChange: setHistoryOpen, pending: false, entries: HISTORY }}
          commentCount={0}
          conversation={(frame) => <ThreadListView threads={[]} onStart={fn()} onReply={fn()} frame={frame} className="min-h-0 flex-1" />}
          onClose={fn()}
        />
      </div>
    )
  }
  const issues = ISSUES.map((issue, i) => (i === 0 ? { ...issue, openedBy: MIKY_BY_CLAUDE } : i === 1 ? { ...issue, openedBy: MIKY } : issue))
  return (
    <div className="p-6">
      <IssuesTable issues={issues} statuses={ISSUE_STATUSES} hrefFor={hrefFor} />
    </div>
  )
}

const meta = {
  title: 'Prototype/Agent as its person/Ship',
  component: Page,
  parameters: { layout: 'fullscreen' },
  decorators: [(Story) => <TooltipProvider><Story /></TooltipProvider>],
} satisfies Meta<typeof Page>

export default meta
type Story = StoryObj<typeof meta>

/**
 * An issue's comments and history. Miky's Claude's comment and reply read "Miky ✦" with his face; its history lines
 * too. Point at (or tap) the ✦ on a history line: the agent's name and its why. Miky's own line has no mark; Ana's
 * Claude is drawn as Ana; the relay's own change keeps the robot.
 */
export const Issue: Story = { name: 'Issue: comments and history', args: { open: 'issue' } }

/** A project's Journal: the fixtures' Claude entries read "Miky ✦" with his face, beside Ana's and Ravi's own. */
export const Journal: Story = { name: 'Project: the Journal list', args: { open: 'journal' } }

/** One entry open: "Written by Miky ✦", and its history with the ✦ and the why on pointing. */
export const JournalEntry: Story = { name: 'Project: a Journal entry', args: { open: 'entry' } }

/** The issue list: Opened by, the first by Miky's Claude, the second by Miky himself (16 px faces). */
export const OpenedBy: Story = { name: 'Issues: opened by', args: { open: 'issues' } }
