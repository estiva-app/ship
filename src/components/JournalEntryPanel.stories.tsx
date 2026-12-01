import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { fn } from 'storybook/test'
import { JOURNAL_ENTRIES, JOURNAL_HISTORY, JOURNAL_PEOPLE, JOURNAL_TEXT, LONG_JOURNAL_ENTRY } from '@/fixtures/journal'
import { THREADS } from '@/fixtures/issues'
import type { ThreadData } from '@/components/ConversationThread'
import { ThreadListView } from '@/components/conversations/ThreadList'
import { JournalEntryPanel, type JournalEntryPanelProps } from './JournalEntryColumn'

/** The panel as the page holds it: the column's full height, beside the page. */
function Column({ reading = false, threads = [], ...props }: Omit<JournalEntryPanelProps, 'history' | 'conversation' | 'onClose' | 'nameOf' | 'text' | 'commentCount'> & { reading?: boolean; threads?: ThreadData[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex h-screen justify-end bg-bg-base">
      <JournalEntryPanel
        {...props}
        nameOf={JOURNAL_PEOPLE.nameOf}
        text={reading ? undefined : JOURNAL_TEXT[props.entry.d] ? { value: JOURNAL_TEXT[props.entry.d]!, format: 'marker' } : null}
        history={{ open, onOpenChange: setOpen, pending: false, entries: JOURNAL_HISTORY }}
        commentCount={threads.length}
        conversation={(frame) => <ThreadListView threads={threads} onStart={fn()} onReply={fn()} frame={frame} className="min-h-0 flex-1" />}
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

/** A decision that waits: the notice asks for your answer. */
export const Waiting: Story = { render: () => <Column entry={WAITING} entries={JOURNAL_ENTRIES} actions={actions} people={people} /> }

/** A hand-written update with no text and no why: the title, its byline, its status. */
export const Update: Story = { render: () => <Column entry={UPDATE} entries={JOURNAL_ENTRIES} actions={actions} /> }

/** Its text still reading. */
export const TextReading: Story = { render: () => <Column entry={DECIDED} entries={JOURNAL_ENTRIES} reading /> }

/** With its conversations: the entry and the comments scroll as one under the bar, and the box stays at the foot. */
export const WithComments: Story = { render: () => <Column entry={DECIDED} entries={JOURNAL_ENTRIES} actions={actions} people={people} threads={THREADS} /> }

/** Long names and a link in its why: the byline and the why wrap, and the column never scrolls sideways. */
export const LongWords: Story = { render: () => <Column entry={LONG_JOURNAL_ENTRY} entries={[LONG_JOURNAL_ENTRY, ...JOURNAL_ENTRIES]} actions={actions} people={people} /> }

/** A decision replaced by a newer one: its text, then the notice naming what replaced it, with Undo, then its pickers. */
export const Replaced: Story = { render: () => <Column entry={REPLACED} entries={JOURNAL_ENTRIES} actions={actions} people={people} /> }
