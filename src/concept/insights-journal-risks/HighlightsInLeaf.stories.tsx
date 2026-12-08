import type { Meta, StoryObj } from '@storybook/react-vite'
import { Shell } from './ConceptShell'
import { ItemPage, ProjectPage } from './Pages'
import { LEAF_CUT, LEAF_HIDDEN, LEAF_REWORDED } from './fixtures'

/**
 * CONCEPT — Highlights marked in a Leaf document, the Ship side (Ship issue cccd9607). Drawn on the 29 November concept
 * of a project's lists (concept/insights-journal-risks), which Miky judges here for the first time. The project
 * "Teams and Topics navigation" holds three highlights Claude marked in the Leaf page "Call about navigation, 3 Dec":
 * a Decision Miky added to the Journal, and a Concern and a To-do suggested here, answered with Add and ✕ ("not for
 * this project", which leaves the highlight in Leaf for anyone else). Each opens back to the words as they read when marked. Never merged.
 */
const meta = {
  title: 'Concept/Highlights in Leaf (Ship)',
  parameters: { layout: 'fullscreen' },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

/*
 * An added highlight goes to the tab of its word (Miky, 8 Dec): a Decision or an Update to the Journal, an Insight to
 * Insights, a Concern, Blocker or Question to Risks & questions, and a To-do to Issues, under Scope to decide.
 */

/** The Journal: the Decision from the call, added by Miky, beside the project's own entries. */
export const JournalHoldsTheDecision: Story = { render: () => <Shell><ProjectPage start="journal" /></Shell> }

/** Risks & questions: the Concern from the call, suggested, under "Newly suggested" with Add and ✕. */
export const RisksTabHoldsTheConcern: Story = { render: () => <Shell><ProjectPage start="risks" /></Shell> }

/** The suggested Concern opened beside Risks: who marked it and why, Add and ✕ ("not for this project"), and Katerina's words as marked in Leaf. */
export const WaitingConcernOpen: Story = { render: () => <Shell><ProjectPage start="risks" open="L2" /></Shell> }

/** Issues: a suggested To-do waits under Scope to decide, as Ship draws To-dos today. */
export const IssuesTabHoldsTheToDo: Story = { render: () => <Shell><ProjectPage start="issues" /></Shell> }

/** The Decision's page, added by Miky: its source, the passage in the Leaf page, opens back to the words. */
export const HighlightPage: Story = { render: () => <Shell><ProjectPage start="journal" open="L1" /></Shell> }

/** The passage was reworded in Leaf after Miky added it: the words as marked, "edited since marked", and See it now. */
export const HighlightEditedSinceMarked: Story = { render: () => <Shell><ItemPage item={LEAF_REWORDED} /></Shell> }

/** The passage was cut from the page: a highlight a person added stays, keeps its words, and says its passage is gone. */
export const HighlightPassageCut: Story = { render: () => <Shell><ItemPage item={LEAF_CUT} /></Shell> }

/** Someone who can no longer read the page: the highlight's title and the words it keeps, and the page "not available to you". */
export const HighlightPageNotAvailable: Story = { render: () => <Shell><ItemPage item={LEAF_HIDDEN} /></Shell> }
