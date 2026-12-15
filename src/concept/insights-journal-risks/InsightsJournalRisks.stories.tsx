import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { AppProvider, ToastProvider } from '@estiva-app/ui'
import { AppShell } from '@/components/AppShell'
import { IdentityMenu } from '@/components/IdentityMenu'
import { ShipSidebar, type SidebarEntry } from '@/components/ShipSidebar'
import { SIDEBAR_PROJECTS } from '@/fixtures/projects'

import { InitiativePage, ProjectPage } from './Pages'
import { INITIATIVES } from './lens'
import { DeskPage } from './Desk'
import { USED } from './fixtures'
import { PICTURES, TEAMS, TEAM_ID, YOURS } from './ShipParts'

/**
 * CONCEPT — Signals in Ship (prototype issue 009bc509), cut on 15 Dec to the stories that carry the idea (Miky: "it's
 * not about every scenario… it's about communicating the idea"). A signal is made where the words are (Leaf, Peek: the
 * other side, in Leaf's concept/highlights-in-leaf); Ship uses it in a project. Read in order: a project's signals,
 * one signal where it is used, a question decided, then across projects. Drawn on today's shell and pages.
 */
// Topics are Initiatives here (Miky, 18 Nov), each folding to its projects; one project is in both.
const SIDEBAR_INITIATIVES = INITIATIVES.map((n) => ({
  id: n.id,
  title: n.title,
  href: `#/initiative/${n.id}`,
  work: n.projects.map((p) => ({ id: `${n.id}-${p}`, kind: 'project' as const, title: p, href: '#' })),
}))

/**
 * Today's frame: who is signed in, with their face; every face a photo (as in Peek and Leaf); the sidebar's Desk,
 * Initiatives and teams, an Initiative's alone under Initiatives (one lit row, as today's Ship); the kit's toasts.
 */
function Shell({ current = 'projects', initiative, team = false, me = 'Miky', children }: { current?: SidebarEntry; initiative?: string; team?: boolean; me?: 'Miky' | 'Katerina'; children: React.ReactNode }) {
  return (
    <AppProvider pictureFor={(name) => PICTURES[name]}>
      <ToastProvider>
        {/* Pinned to the window, not 100vh (Katerina, 29 Nov: "page scrolling issue"): the frame always fills the window
            exactly, whatever Storybook's panels do around it, and no scroll of the page can slide it up. */}
        <div className="fixed inset-0 overflow-hidden">
          <AppShell
            logo="Estiva Ship"
            identity={<IdentityMenu me={{ name: me, picture: PICTURES[me] }} signedIn idBase="https://id.estiva.app" relayUrl="http://localhost:3000" onCopyKey={fn()} onSignOut={fn()} />}
            nav={<ShipSidebar openIssues={18} activeProjects={SIDEBAR_PROJECTS.length} hrefFor={(entry) => `#/${entry}`} current={team ? { folderId: TEAM_ID } : initiative ? undefined : { entry: current }} topics={SIDEBAR_INITIATIVES} desk openTopic={initiative} folders={TEAMS} yours={YOURS} />}
          >
            {children}
          </AppShell>
        </div>
      </ToastProvider>
    </AppProvider>
  )
}

const meta = {
  title: 'Concept/Signals in Ship',
  parameters: { layout: 'fullscreen' },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

/** A project opens on what needs you: the blocker waiting on you, the question for you to decide. A marked line of its description carries a bulb. */
export const NeedsYou: Story = { name: '1 · A project: what needs you', render: () => <Shell><ProjectPage start="overview" /></Shell> }
/** Signals made in Leaf and Peek reach the project as suggestions: Add puts one on the tab of its type, ✕ says not for this project. */
export const Suggested: Story = { name: '2 · Signals suggested to it', render: () => <Shell><ProjectPage start="insights" /></Shell> }
/** The Journal: the project's Decisions and Updates as a timeline, written here or marked where they were said. */
export const Journal: Story = { name: '3 · Its Journal', render: () => <Shell><ProjectPage start="journal" /></Shell> }
/** Risks and questions: Blockers, open Questions and Concerns, each with its own +. */
export const Risks: Story = { name: '4 · Its risks and questions', render: () => <Shell><ProjectPage start="risks" /></Shell> }
/**
 * One signal opened where it is used (record a-signals-use-is-its-own-object-that-points-at-the-signal): a short head
 * with the claim, its source and its conversation, then this project's use — its own Severity and When, Impact and
 * History. Accept beside the type.
 */
export const OneSignalHere: Story = { name: '5 · One signal, where it is used', render: () => <Shell><ProjectPage start="journal" open="j7" swap={USED} /></Shell> }
/** A Question with its researched options and brief, decided here: it ends as a Decision on the Journal. */
export const Decide: Story = { name: '6 · Deciding a question', render: () => <Shell><ProjectPage start="risks" deciding="r9" /></Shell> }
/** An Initiative is a lens: the signals of every project it lists, in one place. */
export const AcrossAnInitiative: Story = { name: '7 · Across an Initiative', render: () => <Shell initiative="ini1"><InitiativePage id="ini1" start="insights" /></Shell> }
/** Your Desk: what waits on you across everything, then what happened, by Initiative or by project. */
export const YourDesk: Story = { name: '8 · Your Desk', render: () => <Shell current="desk"><DeskPage variant="feed" /></Shell> }
