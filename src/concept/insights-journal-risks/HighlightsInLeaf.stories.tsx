import type { Meta, StoryObj } from '@storybook/react-vite'
import { Shell } from './ConceptShell'
import { ItemPage, ProjectPage } from './Pages'
import { LEAF_CUT, LEAF_HIDDEN, LEAF_REWORDED } from './fixtures'

/**
 * CONCEPT — Highlights marked in a Leaf document, the Ship side (Ship issue cccd9607). Drawn on the 29 November concept
 * of a project's lists (concept/insights-journal-risks), which Miky judges here for the first time. The project
 * "Teams and Topics navigation" holds three highlights Claude marked in the Leaf page "Call about navigation, 3 Dec":
 * a Decision Miky accepted, and a Concern and a To-do still waiting, answered here with Accept and ✕ as a Journal
 * entry is today. Each opens back to the words as they read when marked. Never merged.
 */
const meta = {
  title: 'Concept/Highlights in Leaf (Ship)',
  parameters: { layout: 'fullscreen' },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

/**
 * For Miky's look, option A: the Journal lists the project's highlights of every word — the Decision from the call, the
 * waiting Concern and To-do with Accept and ✕ — beside its own entries, and there are no Insights and Risks tabs.
 */
export const JournalListsEveryWord: Story = { render: () => <Shell><ProjectPage start="journal" every /></Shell> }

/** Option B, the 29 November tabs: the waiting Concern from the call sits under Risks' "Newly suggested". */
export const RisksTabHoldsTheConcern: Story = { render: () => <Shell><ProjectPage start="risks" /></Shell> }

/** The waiting Concern opened beside the list: who marked it and why, Accept and ✕, and Katerina's words as marked in Leaf. */
export const WaitingConcernOpen: Story = { render: () => <Shell><ProjectPage start="journal" every open="L2" /></Shell> }

/** The accepted Decision's page: its source, the passage in the Leaf page, opens back to the words. */
export const HighlightPage: Story = { render: () => <Shell><ProjectPage start="journal" every open="L1" /></Shell> }

/** The passage was reworded in Leaf after Miky accepted it: the words as marked, "edited since marked", and See it now. */
export const HighlightEditedSinceMarked: Story = { render: () => <Shell><ItemPage item={LEAF_REWORDED} /></Shell> }

/** The passage was cut from the page: an accepted highlight stays, keeps its words, and says its passage is gone. */
export const HighlightPassageCut: Story = { render: () => <Shell><ItemPage item={LEAF_CUT} /></Shell> }

/** Someone who can no longer read the page: the highlight's title and the words it keeps, and the page "not available to you". */
export const HighlightPageNotAvailable: Story = { render: () => <Shell><ItemPage item={LEAF_HIDDEN} /></Shell> }
