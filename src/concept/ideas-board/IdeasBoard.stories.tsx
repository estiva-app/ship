import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { Tabs } from '@estiva-app/ui'
import { AppShell } from '@/components/AppShell'
import { IdentityMenu } from '@/components/IdentityMenu'
import { ShipSidebar } from '@/components/ShipSidebar'
import { ThreadListView } from '@/components/conversations/ThreadList'
import { ACTIVITY, PEOPLE, PROJECT_STATUSES, PROJECT_TABS, SIDEBAR_PROJECTS } from '@/fixtures/projects'
import { ACTIVITY_ITEMS, ANA, ISSUES, ISSUE_STATUSES, THREADS, hrefFor } from '@/fixtures/issues'
import { useSideColumn } from '@/pages/sideColumn'
import type { ProjectTab } from '@/router'
import type { SidebarTopic } from '@/lib/topics'
import { ProjectView } from '@/views/ProjectView'
import { TopicView, type TopicPageView } from '@/views/TopicView'
import { AddedSignals } from '@/components/AddedSignals'
import { ProjectJournal } from '@/components/JournalList'
import { JournalEntryPanel } from '@/components/JournalEntryColumn'
import { JOURNAL_ENTRIES, JOURNAL_HISTORY, JOURNAL_PEOPLE, JOURNAL_TEXT } from '@/fixtures/journal'
import type { AddedSignal } from '@/api/useAddedSignals'
import type { JournalEntry } from '@/api/useJournal'
import { ByProject, IdeasBoard, IdeasColumn, SignalPanel, useIdeas } from './IdeasBoard'
import { ADDED } from './added'
import { IdeasCanvas } from './IdeasCanvas'
import { IdeasDocument } from './IdeasDocument'
import { INITIATIVE_BOARD, INITIATIVE_PROJECTS, PROJECT_BOARD, PROJECT_UNSORTED, type Board } from './model'

const TOPICS: SidebarTopic[] = [{ id: `30840:${'a'.repeat(64)}:signals`, title: 'Signals', href: '#/topic/signals', work: [] }]

function Shell({ topic, children }: { topic?: boolean; children: React.ReactNode }) {
  return (
    <div className="h-screen">
      <AppShell
        logo="Estiva Ship"
        identity={<IdentityMenu me={ANA} signedIn idBase="https://id.estiva.app" relayUrl="http://localhost:3000" onCopyKey={fn()} onSignOut={fn()} />}
        nav={<ShipSidebar openIssues={18} activeProjects={SIDEBAR_PROJECTS.length} hrefFor={(entry) => `#/${entry}`} {...(topic ? { openTopic: TOPICS[0]!.id } : { current: { entry: 'projects' as const } })} topics={TOPICS} />}
      >
        {children}
      </AppShell>
    </div>
  )
}

/** A project page on today's Ship, opening on its new Ideas tab. */
function ProjectStory({ board, startOpen, startTab = 'ideas', direction = 'grid' }: { board: Board; startOpen?: string; startTab?: ProjectTab; direction?: 'grid' | 'document' | 'canvas' }) {
  const [tab, setTab] = useState<ProjectTab>(startTab)
  const [view, setView] = useState<'table' | 'board'>('table')
  const side = useSideColumn('comments')
  const ideas = useIdeas(board, startOpen ? { kind: 'stack', id: startOpen } : undefined)
  // An Insight, a Risk or a Journal entry opened on its tab, in the same right column the board's signals open in.
  const [signal, setSignal] = useState<AddedSignal | undefined>()
  const [entry, setEntry] = useState<JournalEntry | undefined>()
  const [history, setHistory] = useState(false)
  const column =
    tab === 'ideas' && ideas.open ? (
      <IdeasColumn ideas={ideas} place="project" />
    ) : (tab === 'insights' || tab === 'risks') && signal ? (
      <SignalPanel item={{ id: signal.d, word: signal.word, title: signal.title, by: signal.markedBy, where: `Leaf · ${signal.page?.title ?? ''}`, ...(signal.quotes[0] ? { quote: signal.quotes[0].start } : {}) }} onClose={() => setSignal(undefined)} />
    ) : tab === 'journal' && entry ? (
      <JournalEntryPanel
        entry={entry}
        entries={JOURNAL_ENTRIES}
        nameOf={JOURNAL_PEOPLE.nameOf}
        text={JOURNAL_TEXT[entry.d] ? { value: JOURNAL_TEXT[entry.d]!, format: 'marker' } : null}
        history={{ open: history, onOpenChange: setHistory, pending: false, entries: JOURNAL_HISTORY }}
        commentCount={0}
        conversation={(frame) => <ThreadListView threads={[]} onStart={fn()} onReply={fn()} frame={frame} className="min-h-0 flex-1" />}
        onClose={() => setEntry(undefined)}
      />
    ) : undefined
  const signals = (t: 'insights' | 'risks') => (
    <AddedSignals tab={t} signals={ADDED.filter((s) => s.tab === t)} {...(signal ? { openId: signal.d } : {})} onOpen={setSignal} nameOf={(k) => k} pictureOf={() => undefined} isBot={(k) => k === 'Claude'} />
  )
  return (
    <Shell>
      <ProjectView
        crumbs={{ projectsHref: '#/projects', title: 'Ideas in Ship' }}
        team={{ id: '7b32200c-e4c0-4216-b79a-8490fc05e0bd', name: 'Estiva HQ' }}
        header={{ title: 'Ideas in Ship', summary: 'A place to shape ideas before they are issues.', description: 'Ideas, open questions and to-dos, grouped and ordered before anything is built.', descriptionFormat: 'marker', archived: false, onRename: () => true, onSummarize: async () => true, onDescribe: () => true }}
        tab={tab}
        onTab={setTab}
        view={view}
        onView={setView}
        issues={ISSUES}
        issueStatuses={ISSUE_STATUSES}
        hrefFor={hrefFor}
        threads={THREADS}
        onStartConversation={fn()}
        onReply={fn()}
        activity={ACTIVITY_ITEMS}
        history={ACTIVITY}
        fields={{ status: 'in_progress', statuses: PROJECT_STATUSES, onStatusChange: fn(), lead: 'ravi', people: PEOPLE, onLeadChange: fn(), done: 1, total: ISSUES.length }}
        menu={{ archive: 'none', onMove: fn(), onCopyLink: fn(), onArchive: fn(), onDelete: fn() }}
        comments={{ ...side.comments, shown: false }}
        overview={side.overview}
        ideas={direction === 'document' ? <IdeasDocument ideas={ideas} /> : direction === 'canvas' ? <IdeasCanvas ideas={ideas} /> : <IdeasBoard ideas={ideas} />}
        entryColumn={column}
        suggested={(t) => (t === 'insights' || t === 'risks' ? signals(t) : null)}
        journal={<ProjectJournal read={{ state: 'ready', entries: JOURNAL_ENTRIES }} onRetry={fn()} nameOf={JOURNAL_PEOPLE.nameOf} pictureOf={JOURNAL_PEOPLE.pictureOf} isNew={() => false} onOpen={setEntry} onAnswer={fn()} />}
      />
    </Shell>
  )
}

const SIGNALS: TopicPageView = {
  title: 'Signals',
  summary: 'What a company learns, decides and worries about, in every app.',
  team: 'Product',
  teamId: '0212db6d-bcbf-40d0-890e-f4f056db2f5d',
  archived: false,
  projects: PROJECT_TABS.all.slice(0, 2),
  issues: [],
  archivedWork: [],
}

/** An Initiative page on today's Ship, with tabs: its Overview as it is today, and Ideas. */
function InitiativeStory({ startBy = false }: { startBy?: boolean }) {
  const [by, setBy] = useState<'own' | 'projects'>(startBy ? 'projects' : 'own')
  const [shown, setShown] = useState(false)
  const ideas = useIdeas(INITIATIVE_BOARD)
  return (
    <Shell topic>
      <TopicView
        topic={SIGNALS}
        documents={[]}
        onRetry={fn()}
        onRetryDocuments={fn()}
        topicsHref="#/topics"
        comments={{ shown, onShownChange: setShown }}
        conversation={<ThreadListView threads={THREADS} onStart={fn()} onReply={fn()} />}
        onCopyLink={fn()}
        ideas={{
          startOn: 'ideas',
          end: (
            <Tabs
              aria-label="Show"
              size="small"
              tabs={[
                { id: 'own', label: 'Initiative' },
                { id: 'projects', label: 'By project' },
              ]}
              active={by}
              onChange={setBy}
            />
          ),
          board: by === 'own' ? <IdeasBoard ideas={ideas} /> : <ByProject projects={INITIATIVE_PROJECTS} />,
          ...(by === 'own' && ideas.open ? { column: <IdeasColumn ideas={ideas} place="initiative" /> } : {}),
        }}
      />
    </Shell>
  )
}

const meta = {
  title: 'Concept/Ideas board',
  parameters: { layout: 'fullscreen' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/**
 * A project's Ideas tab: Triage at the top, with On hold and Not doing folding beside it; the board below (its order is
 * the order to tackle things). Drag a box onto another to stack them; onto its edge to move it.
 */
/**
 * Direction 1: a document. Write around the signals and drag them onto the paper from the right; each block's handle
 * moves it, makes a signal bigger or smaller, or sends it back to Triage, On hold or Not doing.
 */
export const DirectionDocument: Story = { name: 'A · Direction: a document', render: () => <ProjectStory board={PROJECT_BOARD} direction="document" /> }

/** Direction 2: a canvas. Signals, notes and areas anywhere; an area carries what is inside it; drag the background to pan. */
export const DirectionCanvas: Story = { name: 'B · Direction: a canvas', render: () => <ProjectStory board={PROJECT_BOARD} direction="canvas" /> }

export const ProjectIdeas: Story = { name: '1 · A project’s ideas', render: () => <ProjectStory board={PROJECT_BOARD} /> }

/** Nothing sorted yet: everything marked waits in Triage. Drag two onto the board and onto each other. */
export const ProjectUnsorted: Story = { name: '2 · Start from Triage', render: () => <ProjectStory board={PROJECT_UNSORTED} /> }

/** A question stack open: choose an answer and Decide; the Question becomes the Decision, on the Journal. */
export const QuestionOpen: Story = { name: '3 · Decide a question', render: () => <ProjectStory board={PROJECT_BOARD} startOpen="S3" /> }

/** A scope stack open: its ideas and to-dos become one issue with Make issue. */
export const ScopeOpen: Story = { name: '4 · Make a scope an issue', render: () => <ProjectStory board={PROJECT_BOARD} startOpen="S2" /> }

/** An Initiative's own ideas, where a scope can become a project. */
export const Initiative: Story = { name: '5 · An Initiative’s ideas', render: () => <InitiativeStory /> }

/** The same Initiative, By project: each project's board under its name. */
export const InitiativeByProject: Story = { name: '6 · By project', render: () => <InitiativeStory startBy /> }

/** Insights as they are today; open one and it shows in the right column. */
export const Insights: Story = { name: '7 · Insights', render: () => <ProjectStory board={PROJECT_BOARD} startTab="insights" /> }

/** The Journal as it is today: Decisions, the ones the board decided among them, and Updates. */
export const Journal: Story = { name: '8 · Journal', render: () => <ProjectStory board={PROJECT_BOARD} startTab="journal" /> }

/** Risks without questions: a Blocker on top, then Concerns. */
export const Risks: Story = { name: '9 · Risks', render: () => <ProjectStory board={PROJECT_BOARD} startTab="risks" /> }
