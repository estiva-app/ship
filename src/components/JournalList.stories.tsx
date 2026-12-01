import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { JOURNAL_ENTRIES, JOURNAL_PEOPLE, ONE_JOURNAL_ENTRY } from '@/fixtures/journal'
import { IssueJournal, ProjectJournal } from './JournalList'

const meta = {
  title: 'Projects/ProjectJournal',
  component: ProjectJournal,
  parameters: { layout: 'padded' },
  args: { read: { state: 'ready', entries: JOURNAL_ENTRIES }, isNew: (e) => e.d === 'e1', onOpen: fn(), onAnswer: fn(), ...JOURNAL_PEOPLE },
} satisfies Meta<typeof ProjectJournal>

export default meta
type Story = StoryObj<typeof meta>

/** A busy Journal: under Today, Yesterday, the day, the month; one waits for your answer, one was turned down, one replaced. */
export const Default: Story = {}

/** One entry, just written: its dot alone, no line. */
export const OneEntry: Story = { args: { read: { state: 'ready', entries: ONE_JOURNAL_ENTRY }, isNew: () => true } }

/** Read where nobody may write: what waits says Proposed in words, and offers no answer. */
export const ReadOnly: Story = { args: { onAnswer: undefined } }

/** An entry open beside the list: its row is lit. */
export const EntryOpen: Story = { args: { openAddress: JOURNAL_ENTRIES[4]!.address } }

/** Nothing written yet. */
export const Empty: Story = { args: { read: { state: 'ready', entries: [] } } }

/** Still reading. */
export const Loading: Story = { args: { read: { state: 'loading' } } }

/** The read failed. */
export const Failed: Story = { args: { read: { state: 'error' }, onRetry: fn() } }

/** An issue's own entries, under its description. */
export const AboutThisIssue: Story = {
  render: (args) => <IssueJournal {...args} read={{ state: 'ready', entries: JOURNAL_ENTRIES.slice(2, 5) }} journalHref="#/project/onboarding/journal" />,
}

/** An issue's entries that could not be read: said in words, with Try again, under the heading. */
export const AboutThisIssueFailed: Story = {
  render: (args) => <IssueJournal {...args} read={{ state: 'error' }} onRetry={fn()} journalHref="#/project/onboarding/journal" />,
}
