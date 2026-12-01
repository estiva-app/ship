import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { fn, screen, userEvent } from 'storybook/test'
import { JOURNAL_ENTRIES, JOURNAL_HISTORY, JOURNAL_PEOPLE, JOURNAL_TEXT, LONG_JOURNAL_ENTRY } from '@/fixtures/journal'
import { THREADS } from '@/fixtures/issues'
import type { ThreadData } from '@/components/ConversationThread'
import { ThreadListView } from '@/components/conversations/ThreadList'
import { JournalEntryPanel, type JournalEntryPanelProps } from './JournalEntryColumn'

/** The panel as the page holds it: the column's full height, beside the page. */
function Column({ reading = false, threads = [], resolved = [], ...props }: Omit<JournalEntryPanelProps, 'history' | 'conversation' | 'onClose' | 'nameOf' | 'text' | 'commentCount'> & { reading?: boolean; threads?: ThreadData[]; resolved?: string[] }) {
  // Threads resolved in Peek or Leaf, by their id: they wait closed under "Resolved".
  const resolvedBy = Object.fromEntries(resolved.map((id) => [id, { id: `r-${id}`, action: 'resolved' as const, by: 'b'.repeat(64), at: 1_795_970_000, orderMs: 1_795_970_000_000 }]))
  const [open, setOpen] = useState(false)
  return (
    <div className="flex h-screen justify-end bg-bg-base">
      <JournalEntryPanel
        {...props}
        nameOf={JOURNAL_PEOPLE.nameOf}
        text={reading ? undefined : JOURNAL_TEXT[props.entry.d] ? { value: JOURNAL_TEXT[props.entry.d]!, format: 'marker' } : null}
        history={{ open, onOpenChange: setOpen, pending: false, entries: JOURNAL_HISTORY }}
        commentCount={threads.length}
        conversation={(frame) => <ThreadListView threads={threads} resolvedBy={resolvedBy} onStart={fn()} onReply={fn()} frame={frame} className="min-h-0 flex-1" />}
        onClose={fn()}
      />
    </div>
  )
}

const meta: Meta<typeof JournalEntryPanel> = {
  title: 'Projects/JournalEntryPanel',
  component: JournalEntryPanel,
  parameters: { layout: 'fullscreen' },
}

export default meta
type Story = StoryObj<typeof JournalEntryPanel>

const DECIDED = JOURNAL_ENTRIES[4]!
const WAITING = JOURNAL_ENTRIES[6]!
const UPDATE = JOURNAL_ENTRIES[1]!
const REPLACED = JOURNAL_ENTRIES[7]!
const actions = { setStatus: fn(), setDecider: fn() }
const people = [
  { value: 'b'.repeat(64), name: 'Ravi Mehta' },
  { value: 'c'.repeat(64), name: 'Claude', bot: true },
]

/** An accepted decision: who decided and wrote it on one line, its text, its why under Details, its History folded. */
export const Decision: Story = { render: () => <Column entry={DECIDED} entries={JOURNAL_ENTRIES} actions={actions} people={people} /> }

/** An accepted decision with no other accepted decision to name: Superseded stays in the status list, shut, saying why on hover. */
export const DecisionNothingToReplaceIt: Story = {
  name: 'Decision, nothing to replace it',
  render: () => <Column entry={DECIDED} entries={[DECIDED]} actions={actions} people={people} />,
}

/** The same, opened from an issue: there its Journal is the entries about that issue alone, and the reason says so. */
export const DecisionNothingToReplaceItOnAnIssue: Story = {
  name: 'Decision, nothing to replace it, on an issue',
  render: () => <Column entry={DECIDED} entries={[DECIDED]} actions={actions} people={people} journalOf="issue" />,
}

/** A decision that waits: the notice asks for your answer. */
export const Waiting: Story = { render: () => <Column entry={WAITING} entries={JOURNAL_ENTRIES} actions={actions} people={people} /> }

/** A hand-written update with no text and no why: the title, its byline, its status. */
export const Update: Story = { render: () => <Column entry={UPDATE} entries={JOURNAL_ENTRIES} actions={actions} /> }

/** The decision that replaced another: "Replaces" and a link, under its byline. */
export const Replaces: Story = { render: () => <Column entry={JOURNAL_ENTRIES[2]!} entries={JOURNAL_ENTRIES} actions={actions} people={people} hrefOf={(e) => `#/journal/${e.d}`} /> }

/** With a resolved comment: it waits closed under "Resolved", its arrow after the name, the count at the row's end. */
export const WithAResolvedComment: Story = { render: () => <Column entry={DECIDED} entries={JOURNAL_ENTRIES} actions={actions} people={people} threads={THREADS} resolved={[THREADS[1]!.id]} /> }

/** A decision someone else accepted, which replaces another: "Accepted" and "Replaces" as rows under Details, beside Why. */
const BOTH = { ...JOURNAL_ENTRIES[2]!, statusBy: 'b'.repeat(64), statusAt: JOURNAL_ENTRIES[2]!.createdAt + 3600 }
export const AcceptedBySomeoneElse: Story = { render: () => <Column entry={BOTH} entries={[BOTH, ...JOURNAL_ENTRIES.filter((e) => e.d !== 'e3')]} actions={actions} people={people} hrefOf={(e) => `#/journal/${e.d}`} /> }

/** A turned-down decision: "Rejected" in the notice a replaced one has, who and when under it, and Undo; its status list keeps Superseded, shut, saying only an accepted decision can be superseded. */
export const Rejected: Story = { render: () => <Column entry={JOURNAL_ENTRIES[3]!} entries={JOURNAL_ENTRIES} actions={actions} people={people} /> }

/** Someone who may not change it: its status and who decided, as words. */
export const ReadOnly: Story = { render: () => <Column entry={DECIDED} entries={JOURNAL_ENTRIES} /> }

/** Superseded picked in its status: a box beside the pickers asks which decision replaced it. */
export const PickingWhatReplacedIt: Story = {
  render: () => <Column entry={DECIDED} entries={JOURNAL_ENTRIES} actions={actions} people={people} />,
  play: async () => {
    await userEvent.click(screen.getByRole('combobox', { name: 'Status' }))
    await userEvent.click(await screen.findByRole('option', { name: /Superseded/ }))
  },
}

/** Its text still reading. */
export const TextReading: Story = { render: () => <Column entry={DECIDED} entries={JOURNAL_ENTRIES} reading /> }

/** With its conversations: the entry and the comments scroll as one under the bar, and the box stays at the foot. */
export const WithComments: Story = { render: () => <Column entry={DECIDED} entries={JOURNAL_ENTRIES} actions={actions} people={people} threads={THREADS} /> }

/** Long names and a link in its why: the byline and the why wrap, and the column never scrolls sideways. */
export const LongWords: Story = { render: () => <Column entry={LONG_JOURNAL_ENTRY} entries={[LONG_JOURNAL_ENTRY, ...JOURNAL_ENTRIES]} actions={actions} people={people} /> }

/** A decision replaced by a newer one: its text, then the notice naming what replaced it, with Undo, then its pickers. */
export const Replaced: Story = { render: () => <Column entry={REPLACED} entries={JOURNAL_ENTRIES} actions={actions} people={people} /> }
