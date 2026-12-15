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
import { LIFE, USED } from './fixtures'
import { PICTURES, TEAMS, TEAM_ID, YOURS } from './ShipParts'

/**
 * CONCEPT — Signals in Ship (prototype issue 009bc509), cut on 15 Dec to the stories that carry the idea (Miky: "it's
 * not about every scenario… it's about communicating the idea"). A signal is made where the words are (Leaf, Peek: the
 * other side, in Leaf's concept/highlights-in-leaf); Ship uses it in a project. Read in order: a project's signals,
 * one signal where it is used and its life there, a question decided, then across projects. Drawn on today's shell and pages.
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
/** Risks and questions: Blockers, open Questions and Concerns, each with its own +. A Concern open: its Severity and When under its title, as a project's and an issue's properties sit. */
export const Risks: Story = { name: '4 · Its risks and questions', render: () => <Shell><ProjectPage start="risks" open="r2" /></Shell> }
/**
 * One signal opened where it is used (record a-signals-use-is-its-own-object-that-points-at-the-signal): a short head
 * with the claim, its source and its conversation, then this project's use — its own Severity and When, Impact and
 * History. Accept beside the type.
 */
export const OneSignalHere: Story = { name: '5 · One signal, where it is used', render: () => <Shell><ProjectPage start="journal" open="j7" swap={USED} /></Shell> }
/** A Decision's life where it is used, 1 of 4: just decided. Impact: "No use yet" (Miky, 15 Dec: say it plainly). */
export const Life1Fresh: Story = { name: '6 · Its life: no use yet', render: () => <Shell><ProjectPage start="journal" open="j7" swap={{ ...LIFE[0], helps: undefined }} /></Shell> }
/** 2 of 4: Katerina says it's wrong. Impact: "Questioned"; Miky, who decided it, sees her words. */
export const Life2Questioned: Story = { name: '7 · Questioned', render: () => <Shell><ProjectPage start="journal" open="j7" swap={LIFE[1]} /></Shell> }
/** 3 of 4: replaced after seven weeks. Miky says why — the facts changed, or it was wrong — so a call that met new facts is not counted as a bad one. */
export const Life3Replaced: Story = { name: '8 · Replaced, and why', render: () => <Shell><ProjectPage start="journal" open="j7" swap={LIFE[2]} /></Shell> }
/** 4 of 4: the project is done. The dreaming loop reads how it held up, judged on what was known on the day, and what Claude learns; Miky sees it first and shares it. */
export const Life4HowItHeldUp: Story = { name: '9 · How it held up', render: () => <Shell><ProjectPage start="journal" open="j7" swap={LIFE[3]} /></Shell> }
/** A Question with its researched options and brief, decided here: it ends as a Decision on the Journal. */
export const Decide: Story = { name: '10 · Deciding a question', render: () => <Shell><ProjectPage start="risks" deciding="r9" /></Shell> }
/** An Initiative is a lens: the signals of every project it lists, in one place. */
export const AcrossAnInitiative: Story = { name: '11 · Across an Initiative', render: () => <Shell initiative="ini1"><InitiativePage id="ini1" start="insights" /></Shell> }
/** Your Desk: what waits on you across everything, then what happened, by Initiative or by project. */
export const YourDesk: Story = { name: '12 · Your Desk', render: () => <Shell current="desk"><DeskPage variant="feed" /></Shell> }
