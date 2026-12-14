import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { AppProvider, ToastProvider } from '@estiva-app/ui'
import { AppShell } from '@/components/AppShell'
import { IdentityMenu } from '@/components/IdentityMenu'
import { ShipSidebar, type SidebarEntry } from '@/components/ShipSidebar'
import { SIDEBAR_PROJECTS } from '@/fixtures/projects'

import { InitiativePage, IssuePage, ItemPage, ProjectPage, TeamPage } from './Pages'
import { INITIATIVES } from './lens'
import { DecisionFollowUps, LoopPage } from './Agents'
import { DeskPage } from './Desk'
import { HAND_TYPED, ITEMS, LIFE, PERSONAL, USED } from './fixtures'
import { PICTURES, TEAMS, TEAM_ID, YOURS } from './ShipParts'

/**
 * CONCEPT — Insights, Journal and Risks in Ship (prototype issue 009bc509). Drawn on today's shell and pages; the
 * Read me lists what changed from today and what is new here.
 */
// Topics are Initiatives here (Miky, 18 Nov), each folding to its projects; one project is in both.
const SIDEBAR_INITIATIVES = INITIATIVES.map((n) => ({
  id: n.id,
  title: n.title,
  href: `#/initiative/${n.id}`,
  work: n.projects.map((p) => ({ id: `${n.id}-${p}`, kind: 'project' as const, title: p, href: '#' })),
}))

/**
 * Today's frame: who is signed in, with their face (Katerina's own stories sign her in); every face a photo (as in Peek
 * and Leaf); the sidebar's Desk, Initiatives and teams, the team's page lit under Teams, an Initiative's alone under Initiatives (one lit row, as today's Ship); the kit's toasts, bottom-left.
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
  title: 'Concept/Insights, Journal and Risks',
  parameters: { layout: 'fullscreen' },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const item = (id: string) => ITEMS.find((i) => i.id === id)!

/** Overview: Needs you above the document (the blocker waiting on you, the question for you to decide, what waits for you to accept), A marked paragraph (amber wash, a bulb at its end, an Insight) opens it beside the page. A block's ⋯ has Mark as… */
export const ProjectOverview: Story = { render: () => <Shell><ProjectPage start="overview" /></Shell> }
/** Overview with the side Overview open beside it (Activity, History, Related) — to compare with What's new. */
export const ProjectOverviewWithSidePanel: Story = { render: () => <Shell><ProjectPage start="overview" side="overview" /></Shell> }
/** Issues as the plan of the build (Miky, 17 Nov): To triage as boxes; one two-line table per milestone, the one being built now raised, each issue's Claude Code session in its row (Open session, or Start session); Later and Not doing as two tabs last. Real data: "Topics: level up the topic experience" as on 9 Nov; the two sessions are imagined. */
export const ProjectIssues: Story = { render: () => <Shell><ProjectPage start="issues" /></Shell> }
/** Insights: the category filter over both sections; Newly suggested with Add / ✕ (the toast says which, with Undo); then the grid of boxes. */
export const ProjectInsights: Story = { render: () => <Shell><ProjectPage start="insights" /></Shell> }
/** An Insight opened beside the list, as Peek opens a thread: the list stays in view. */
export const ProjectInsightOpen: Story = { render: () => <Shell><ProjectPage start="insights" open="i3" /></Shell> }
/** Journal: the timeline, a blue dot after each new title, summaries, an Update read whole; Katerina's Decision waits for her. */
export const ProjectJournal: Story = { render: () => <Shell><ProjectPage start="journal" /></Shell> }
/** A Journal entry opened beside the timeline. */
export const ProjectJournalEntryOpen: Story = { render: () => <Shell><ProjectPage start="journal" open="j1" /></Shell> }
/** Each kind opened beside its list, drawn as its list draws it (Miky, 16 Nov: the details felt out of touch). */
export const ProjectToolInsightOpen: Story = { render: () => <Shell><ProjectPage start="insights" open="i9" /></Shell> }
/** 8 Dec: an insight PostHog wrote, which Katerina found wrong; Miky added it, so he keeps it and hears. Thumbs on the byline. */
export const ProjectInsightFoundWrong: Story = { render: () => <Shell><ProjectPage start="insights" open="i8" /></Shell> }
/** 8 Dec: Petra added it and left the team, so it fell to Miky, whose AI session used it last. Kept by, in Details. */
export const ProjectInsightKeeperLeft: Story = { render: () => <Shell><ProjectPage start="insights" open="i12" /></Shell> }
/** 14 Dec, after Miky chose B: the same Decision opened where it is used. The signal is a short head; the panel is this project's use. */
export const SignalUseInProject: Story = { render: () => <Shell><ProjectPage start="journal" open="j7" swap={USED} /></Shell> }
/** 14 Dec, one Decision's life (1 of 4): fresh. Claude drafted its note when it marked it; "Too early to tell". */
export const SignalLife1Fresh: Story = { render: () => <Shell><ProjectPage start="journal" open="j7" swap={LIFE[0]} /></Shell> }
/** 2 of 4: Katerina says it's wrong. Miky, who keeps it, sees her words; "Questioned". */
export const SignalLife2Questioned: Story = { render: () => <Shell><ProjectPage start="journal" open="j7" swap={LIFE[1]} /></Shell> }
/** 3 of 4: replaced after 7 weeks. Miky says why: the facts changed, or it was wrong (pick the other to see the verdict follow). */
export const SignalLife3Replaced: Story = { render: () => <Shell><ProjectPage start="journal" open="j7" swap={LIFE[2]} /></Shell> }
/** 4 of 4: the project is done. The dreaming loop's reading and what Claude learns, seen by Miky first; Share with the team. */
export const SignalLife4ProjectDone: Story = { render: () => <Shell><ProjectPage start="journal" open="j7" swap={LIFE[3]} /></Shell> }
/** 4 of 4, as Katerina: the outcome waits for Miky to share it. */
export const SignalLife4AsKaterina: Story = { render: () => <Shell me="Katerina"><ProjectPage start="journal" open="j7" me="katerina" swap={LIFE[3]} /></Shell> }
export const ProjectJournalUpdateOpen: Story = { render: () => <Shell><ProjectPage start="journal" open="j0" /></Shell> }
export const ProjectQuestionOpen: Story = { render: () => <Shell><ProjectPage start="risks" open="r3" /></Shell> }
export const ProjectBlockerOpen: Story = { render: () => <Shell><ProjectPage start="risks" open="r6" /></Shell> }
/** Overview: the marked paragraph's label in the right margin opens its Insight beside the page. */
export const ProjectOverviewMarkOpen: Story = { render: () => <Shell><ProjectPage start="overview" open="i1" /></Shell> }
/** Journal, seen by Katerina: the Decision in her name shows Accept / ✕ to her. */
export const ProjectJournalAsKaterina: Story = { render: () => <Shell me="Katerina"><ProjectPage start="journal" me="katerina" /></Shell> }
/** Open & Risks: a dashboard of Blockers, Open questions and Concerns, each with its own +, "None" when empty. */
export const ProjectRisks: Story = { render: () => <Shell><ProjectPage start="risks" /></Shell> }
/** Decide on an open question: pick an option, the one leant towards already picked, and say why if you want. Press Decide to see what follows. */
export const ProjectQuestionDecide: Story = { render: () => <Shell><ProjectPage start="risks" deciding="r9" /></Shell> }
/** After Decide: the Decision at the top of the Journal with what was chosen and not, its question resolved. */
export const ProjectQuestionDecided: Story = { render: () => <Shell><ProjectPage start="journal" decided="r9" open="d-r9" /></Shell> }
/** A list loading. */
export const ProjectInsightsLoading: Story = { render: () => <Shell><ProjectPage start="insights" listState="loading" /></Shell> }
/** A list that failed to load. */
export const ProjectRisksError: Story = { render: () => <Shell><ProjectPage start="risks" listState="error" /></Shell> }
/** An empty Journal: what to do to fill it. */
export const ProjectJournalEmpty: Story = { render: () => <Shell><ProjectPage start="journal" listState="empty" /></Shell> }
/** A project's comments with Mark as… in each comment's ⋯; one already marked as a Concern. */
export const ProjectComments: Story = { render: () => <Shell><ProjectPage start="overview" side="comments" /></Shell> }

/** An issue: the items about it under the description; Katerina's comment marked as a Decision in her name (blue line). Mark as… in each comment's and each block's ⋯. */
export const Issue: Story = { render: () => <Shell current="issues"><IssuePage /></Shell> }
/** Miky, 24 Nov, after Notion's "A new shape for work": an agent claims an issue, works, and writes back where people read. */
export const IssueClaimedWorking: Story = { render: () => <Shell current="issues"><IssuePage claim="working" /></Shell> }
export const IssueClaimedWroteBack: Story = { render: () => <Shell current="issues"><IssuePage claim="wrote" /></Shell> }
/** Once nothing waits on you, the box shrinks to one line of the issue's history; the session stays on AI sessions. */
export const IssueSessionDone: Story = { render: () => <Shell current="issues"><IssuePage claim="done" /></Shell> }
/** Every agent run on the project, a person's Claude session and a loop's alike; a loop's page opens from its row. */
export const ProjectAiSessions: Story = { render: () => <Shell><ProjectPage start="sessions" /></Shell> }
/** An accepted Decision lists what still says otherwise, each with the change the decision loop proposes. */
export const ItemDecisionFollowUps: Story = { render: () => <Shell><ItemPage item={item('j2')} below={<DecisionFollowUps />} /></Shell> }
/** A loop's own page: what it reads, the level a person allows, its instructions with versions, its checks and runs. */
export const DecisionLoopPage: Story = { render: () => <Shell><LoopPage /></Shell> }
/** An issue whose comment's Decision was Rejected: no line on the comment any more. */
export const IssueMarkRejected: Story = { render: () => <Shell current="issues"><IssuePage commentMark={false} itemsState="empty" /></Shell> }
/** An issue's items loading. */
export const IssueItemsLoading: Story = { render: () => <Shell current="issues"><IssuePage itemsState="loading" /></Shell> }

/** An Insight's page, Proposed, from Katerina's message in Peek (Miky marked it for her). */
export const ItemInsightProposed: Story = { render: () => <Shell><ItemPage item={item('i1')} /></Shell> }
/** An Insight, Accepted, whose message changed since it was marked: a notice at the top says so, with See it now. */
export const ItemInsightEditedSinceMarked: Story = { render: () => <Shell><ItemPage item={item('i3')} /></Shell> }
/** An Insight, Outdated. */
export const ItemInsightOutdated: Story = { render: () => <Shell><ItemPage item={item('i5')} /></Shell> }
/** A Decision Miky wrote in Katerina's name: "Decided by Katerina", waiting for her yes. */
export const ItemDecisionWaitingForDecider: Story = { render: () => <Shell><ItemPage item={item('j1')} /></Shell> }
/** The same Decision as Katerina sees it: she can say yes, no, or change who decided. */
export const ItemDecisionAsDecider: Story = { render: () => <Shell me="Katerina"><ItemPage item={item('j1')} me="katerina" /></Shell> }
/** A Decision, Superseded. */
export const ItemDecisionSuperseded: Story = { render: () => <Shell><ItemPage item={item('j6')} /></Shell> }
/** A Risk, Open, whose source block was deleted: the page says so and keeps its own title. */
export const ItemRiskSourceDeleted: Story = { render: () => <Shell><ItemPage item={item('r3')} /></Shell> }
/** A Risk, Resolved. */
export const ItemRiskResolved: Story = { render: () => <Shell><ItemPage item={item('r4')} /></Shell> }
/** A Risk, Rejected. */
export const ItemRiskRejected: Story = { render: () => <Shell><ItemPage item={item('r5')} /></Shell> }
/** A dreaming loop changed an Accepted item (Miky, 19 Nov): it says who, what and why, and whoever added it can undo it. */
export const ItemChangedByLoop: Story = {
  render: () => (
    <Shell>
      <ItemPage item={{ ...item('i4'), changed: { by: 'The dreaming loop', what: 'merged “Search finds only word starts” into it', why: 'Both say how search matches words', ago: '2h ago' } }} />
    </Shell>
  ),
}

/** A Risk typed by hand, with no source. */
export const ItemTypedByHand: Story = { render: () => <Shell><ItemPage item={HAND_TYPED} /></Shell> }
/** Personal memory: only Miky and his own Claude read it (record a-loop-reads-only-shared-memory-…). */
export const ItemPersonal: Story = { render: () => <Shell><ItemPage item={PERSONAL} /></Shell> }
/** The Desk (Miky, 27 Nov, option B): what needs you, the first as a decision card, and every project at a glance. */
export const Desk: Story = { render: () => <Shell current="desk"><DeskPage /></Shell> }
/** The second Desk, as a feed (Miky, 27 Nov: like Linear's Pulse): each project a mini dashboard of its highlights. */
export const DeskFeed: Story = { render: () => <Shell current="desk"><DeskPage variant="feed" /></Shell> }
/** The feed grouped by project instead of by Initiative. */
export const DeskFeedByProject: Story = { render: () => <Shell current="desk"><DeskPage variant="feed" groupBy="project" /></Shell> }
/** The Desk narrowed to one project. */
export const DeskOneProject: Story = { render: () => <Shell current="desk"><DeskPage filter="Teams and Topics navigation" /></Shell> }
/** The Desk with a blocker open beside it, as on its project. */
export const DeskItemOpen: Story = { render: () => <Shell current="desk"><DeskPage open="r6" /></Shell> }
/**
 * PROPOSED, not decided (29 Nov, from the agent-memory research): two insights that disagree, opened from Waiting on
 * you. Both sides with their source and who stands behind each; Keep this, Both hold, or Not a conflict.
 */
export const DeskTwoItemsDisagree: Story = { render: () => <Shell current="desk"><DeskPage open="i4" /></Shell> }
/** PROPOSED: the same pair from the guess's side, on its project: PostHog's insight nobody has accepted yet. */
export const ProjectInsightDisagrees: Story = { render: () => <Shell><ProjectPage start="insights" open="i11" /></Shell> }
/** Two sources, one in a direct message: only the two of them read it, and the line says which source narrowed it. */
export const ProjectInsightTwoSources: Story = { render: () => <Shell><ProjectPage start="insights" open="i1" /></Shell> }
/** Seen from the team: the issue it is about shows as its row, and ⇄ in Used in files it by hand. */
export const TeamInsightAboutAnIssue: Story = { render: () => <Shell team><TeamPage start="insights" open="i1" /></Shell> }
/** A replaced Decision: a notice at the top links the entry that replaced it, with Undo; Details' Replaced by links it too. */
export const ProjectDecisionReplacedOpen: Story = { render: () => <Shell><ProjectPage start="journal" open="j6" /></Shell> }
/** An item's page loading. */
export const ItemLoading: Story = { render: () => <Shell><ItemPage item={item('i1')} state="loading" /></Shell> }
/** An item's page that failed to load. */
export const ItemError: Story = { render: () => <Shell><ItemPage item={item('i1')} state="error" /></Shell> }
/** An item in a team you are not in. */
export const ItemNoAccess: Story = { render: () => <Shell><ItemPage item={item('i1')} state="no-access" /></Shell> }

/** The team page: the team's own Insights, Journal and Risks beside its Projects. */
export const TeamInsights: Story = { render: () => <Shell team><TeamPage start="insights" /></Shell> }
/** The team page's Journal. */
export const TeamJournal: Story = { render: () => <Shell team><TeamPage start="journal" /></Shell> }
/** The team page's Risks & questions: each item says where it lives, the team's own included. */
export const TeamRisks: Story = { render: () => <Shell team><TeamPage start="risks" /></Shell> }

/** An Initiative (today's topic, renamed): its projects. */
export const InitiativeProjects: Story = { render: () => <Shell initiative="ini1"><InitiativePage id="ini1" start="projects" /></Shell> }
/** An Initiative's Insights: every item about its projects and their issues, each saying where it lives. */
export const InitiativeInsights: Story = { render: () => <Shell initiative="ini1"><InitiativePage id="ini1" start="insights" /></Shell> }
/** An Initiative's Journal, with a Decision about the Initiative itself. */
export const InitiativeJournal: Story = { render: () => <Shell initiative="ini1"><InitiativePage id="ini1" start="journal" /></Shell> }
/** An Initiative's Risks & questions. */
export const InitiativeRisks: Story = { render: () => <Shell initiative="ini1"><InitiativePage id="ini1" start="risks" /></Shell> }
/** A second Initiative listing one of the same projects: the same items show here too, since an Initiative is a lens. */
export const SecondInitiativeInsights: Story = { render: () => <Shell initiative="ini2"><InitiativePage id="ini2" start="insights" /></Shell> }
