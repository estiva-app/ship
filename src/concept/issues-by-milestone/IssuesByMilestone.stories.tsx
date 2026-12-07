import { useRef, useState, type ReactNode } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { AppShell } from '@/components/AppShell'
import { IdentityMenu } from '@/components/IdentityMenu'
import { ShipSidebar } from '@/components/ShipSidebar'
import { NewIssueDialog, type NewIssueDraft } from '@/components/NewIssueDialog'
import { ProjectView } from '@/views/ProjectView'
import { IssueView } from '@/views/IssueView'
import { useSideColumn } from '@/pages/sideColumn'
import type { ProjectTab } from '@/router'
import { ACTIVITY, PEOPLE, PROJECT_STATUSES, SIDEBAR_PROJECTS } from '@/fixtures/projects'
import { ACTIVITY_ITEMS, ISSUE_STATUSES, hrefFor } from '@/fixtures/issues'
import { MilestonesSection, Plan, numbered } from './Plan'
import { Scope, type Answer } from './Scope'
import { MilestoneDialog, RemoveMilestoneDialog } from './MilestoneDialogs'
import { FILED, ISSUES, LATER, MILESTONES, NOT_DOING, OTHER_PROJECTS, PLAN_ISSUES, PROJECT, WAITING, type Line, type Milestone, type PlanIssue } from './fixtures'

/*
  Issues grouped by milestone, drawn on Ship's Issues tab as it ships (origin/main): the app's AppShell, ShipSidebar,
  ProjectView with its Overview column, IssuesTable, NewIssueDialog and the issue page's fields, fed the project
  "Scope to decide in Ship" as it stood on 5 December. Changed on main for this, behind optional props: ProjectView
  takes the plan in the table's place (`plan`) and the Milestones section for its Overview (`milestones`), IssuesTable
  lends its frame and its row, the issue page's fields take a milestone. New issue is today's form, unchanged (Miky,
  7 Dec). Everything a person can press works in the story; nothing reaches the relay.
*/

const TEAM = { id: '05bebd5b-b699-4bd4-af50-f5377df0fd67', name: 'Estiva HQ' }

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="h-screen">
      <AppShell
        logo="Estiva Ship"
        identity={<IdentityMenu me={{ name: 'Miky' }} signedIn idBase="https://id.estiva.app" relayUrl="http://localhost:3000" onCopyKey={fn()} onSignOut={fn()} />}
        nav={<ShipSidebar openIssues={12} activeProjects={SIDEBAR_PROJECTS.length} hrefFor={(entry) => `#/${entry}`} current={{ entry: 'projects' }} topics={[]} />}
      >
        {children}
      </AppShell>
    </div>
  )
}

const meta = {
  title: 'Prototype/Issues by milestone',
  parameters: { layout: 'fullscreen' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** The dialog a story opens on, to show it without a press. */
type Opened = { what: 'add' } | { what: 'edit'; id: string } | { what: 'remove'; id: string } | { what: 'new-issue'; milestone: string } | undefined

interface PageCase {
  milestones?: Milestone[]
  issues?: PlanIssue[]
  waiting?: Line[]
  read?: 'ready' | 'loading' | 'error'
  opened?: Opened
  /** Nobody may change it: an archived project, or someone signed out. */
  readOnly?: boolean
}

/** The project's Issues tab, its plan, its Milestones beside it and Scope to decide, every change kept in the story. */
function PlanPage({ milestones: startMilestones = MILESTONES, issues: startIssues = PLAN_ISSUES, waiting: startWaiting = WAITING, read = 'ready', opened: startOpened, readOnly = false }: PageCase) {
  const [tab, setTab] = useState<ProjectTab>('issues')
  const [view, setView] = useState<'table' | 'board'>('table')
  const [milestones, setMilestones] = useState(startMilestones)
  const [issues, setIssues] = useState(startIssues)
  const [waiting, setWaiting] = useState(startWaiting)
  const [later, setLater] = useState(LATER)
  const [not, setNot] = useState(NOT_DOING)
  const [opened, setOpened] = useState<Opened>(startOpened)
  // The Overview beside the page, where the Milestones are managed.
  const side = useSideColumn('overview')
  const hasPlan = milestones.length > 0
  // The next number Ship gives: new issues start at SCO-11, one each.
  const numbers = useRef(11)
  const nextRef = () => `SCO-${numbers.current++}`
  const newIssue = (id: string, title: string, milestone: string, summary?: string): PlanIssue => ({ addr: `30851:b38f:${id}`, id, ref: nextRef(), title, ...(summary ? { summary } : {}), status: 'todo', openedBy: { name: 'Miky' }, at: Math.floor(Date.now() / 1000), milestone })

  const answer = (answers: Answer[]) => {
    for (const { line, to } of answers) {
      setWaiting((all) => all.filter((l) => l.id !== line.id))
      if (to === 'cancel' || to.to === 'project') continue
      if (to.to === 'keep') setLater((all) => [line, ...all])
      else if (to.to === 'turn-down') setNot((all) => [line, ...all])
      // Made an issue: in the milestone named, or under No milestone.
      else if (to.to === 'milestone') {
        const issue = newIssue(line.id, line.title, to.id)
        setIssues((all) => [...all, issue])
      }
    }
  }
  const move = (id: string, to: number) =>
    setMilestones((all) => {
      const from = all.findIndex((m) => m.id === id)
      if (from < 0 || to < 0 || to >= all.length || from === to) return all
      const next = [...all]
      const [m] = next.splice(from, 1)
      next.splice(to, 0, m!)
      return next
    })
  // Its issues go to No milestone; nothing is lost.
  const remove = (id: string) => {
    setMilestones((all) => all.filter((m) => m.id !== id))
    setIssues((all) => all.map((i) => (i.milestone === id ? { ...i, milestone: '' } : i)))
  }
  const create = (draft: NewIssueDraft) => {
    const into = opened?.what === 'new-issue' ? opened.milestone : ''
    setIssues((all) => [...all, newIssue(`new-${all.length}`, draft.title, into, draft.summary)])
  }
  const edited = opened?.what === 'edit' || opened?.what === 'remove' ? milestones.find((m) => m.id === opened.id) : undefined
  const intoTitle = opened?.what === 'new-issue' && opened.milestone ? milestones.find((m) => m.id === opened.milestone) : undefined

  return (
    <Shell>
      <ProjectView
        crumbs={{ projectsHref: '#/projects', title: PROJECT.title }}
        team={TEAM}
        header={{ title: PROJECT.title, description: '', descriptionFormat: 'marker', archived: false, onRename: () => true, onDescribe: () => true }}
        {...(readOnly ? {} : { onAddIssue: () => setOpened({ what: 'new-issue', milestone: '' }) })}
        tab={tab}
        onTab={setTab}
        view={view}
        onView={setView}
        issues={issues}
        issueStatuses={ISSUE_STATUSES}
        hrefFor={hrefFor}
        threads={[]}
        onStartConversation={fn()}
        onReply={fn()}
        activity={ACTIVITY_ITEMS}
        history={ACTIVITY}
        fields={{ status: 'in_progress', statuses: PROJECT_STATUSES, onStatusChange: fn(), lead: 'ana', people: PEOPLE, onLeadChange: fn(), done: issues.filter((i) => i.status === 'done').length, total: issues.length }}
        menu={{ archive: 'none', onMove: fn(), onCopyLink: fn(), onArchive: fn(), onDelete: fn() }}
        comments={side.comments}
        overview={side.overview}
        milestones={
          <MilestonesSection
            milestones={milestones}
            issues={issues}
            {...(readOnly
              ? {}
              : {
                  edits: {
                    onAdd: () => setOpened({ what: 'add' }),
                    onEdit: (m: Milestone) => setOpened({ what: 'edit', id: m.id }),
                    onRemove: (m: Milestone) => setOpened({ what: 'remove', id: m.id }),
                    onMove: move,
                  },
                })}
          />
        }
        // A project with no milestones lists its issues flat, as today (Decided, 7 Dec).
        {...(hasPlan
          ? {
              plan: <Plan milestones={milestones} issues={issues} read={read} onRetry={fn()} statuses={ISSUE_STATUSES} hrefFor={hrefFor} {...(readOnly ? {} : { onNew: (milestone: string) => setOpened({ what: 'new-issue', milestone }) })} />,
            }
          : {})}
        // With no milestones Claude suggests none.
        scope={read === 'ready' && <Scope waiting={hasPlan ? waiting : waiting.map((l) => (l.suggestion.to === 'milestone' ? { ...l, suggestion: { to: 'none' as const } } : l))} later={later} not={not} milestones={milestones} {...(readOnly ? {} : { onAnswer: answer })} />}
      />
      {opened?.what === 'add' && (
        <MilestoneDialog
          onSave={(name, note) => setMilestones((all) => [...all, { id: `m-${all.length + 1}-${name.length}`, name, note }])}
          onClose={() => setOpened(undefined)}
        />
      )}
      {opened?.what === 'edit' && edited && (
        <MilestoneDialog milestone={edited} onSave={(name, note) => setMilestones((all) => all.map((m) => (m.id === edited.id ? { ...m, name, note } : m)))} onClose={() => setOpened(undefined)} />
      )}
      {opened?.what === 'remove' && edited && (
        <RemoveMilestoneDialog title={numbered(edited, milestones)} issues={issues.filter((i) => i.milestone === edited.id).length} onRemove={() => remove(edited.id)} onClose={() => setOpened(undefined)} />
      )}
      {opened?.what === 'new-issue' && (
        // Today's form, unchanged; "+" on a milestone's bar files into it, so only its heading names the milestone.
        <NewIssueDialog projects={[]} project={{ addr: PROJECT.addr, title: intoTitle ? numbered(intoTitle, milestones) : PROJECT.title }} onCreate={create} onClose={() => setOpened(undefined)} />
      )}
    </Shell>
  )
}

/** 1. The plan: the four milestones of "Scope to decide in Ship" on 5 Dec, 4 being built, 1–3 finished and folded, two issues under No milestone; the Milestones section beside it. */
export const ThePlan: Story = { name: '1. The plan', render: () => <PlanPage /> }

/** 2. A project with no milestones yet lists its issues flat, as today; the Milestones section offers "+" for the first one. */
export const NoMilestones: Story = { name: '2. No milestones yet (as today)', render: () => <PlanPage milestones={[]} /> }

/** 3. A milestone added at the end, with no issues yet. */
export const EmptyMilestone: Story = {
  name: '3. A milestone with no issues',
  render: () => <PlanPage milestones={[...MILESTONES, { id: 'm-later', name: 'Peek shows Claude’s suggestion on a To-do', note: 'A person accepts Claude’s pick from Peek as well as Ship.' }]} />,
}

/** 4. Every milestone finished: nothing is being built, every bar folded with its tick, all hidden behind "Show 4 completed" beside it. */
export const AllFinished: Story = { name: '4. All finished', render: () => <PlanPage issues={ISSUES.map((i) => ({ ...i, status: 'done' }))} waiting={[]} /> }

/** 5. The project is read, its issues not yet: the bars, with rows on the way. */
export const Loading: Story = { name: '5. Loading', render: () => <PlanPage read="loading" /> }

/** 6. The issues did not load. */
export const Failed: Story = { name: '6. Could not load', render: () => <PlanPage read="error" /> }

/** 7. "+" on the Milestones section. */
export const AddMilestone: Story = { name: '7. Adding a milestone', render: () => <PlanPage opened={{ what: 'add' }} /> }

/** 8. Edit… from a milestone's ⋯ in the Milestones section: its name and note. */
export const EditMilestone: Story = { name: '8. Renaming a milestone', render: () => <PlanPage opened={{ what: 'edit', id: 'm-ship' }} /> }

/** 9. Remove… on a milestone that still has issues: Ship says they go to No milestone, once. */
export const RemoveMilestone: Story = { name: '9. Removing a milestone with issues', render: () => <PlanPage opened={{ what: 'remove', id: 'm-ship' }} /> }

/** 10. "+" on a milestone's bar: today's New issue form, filed into that milestone. */
export const NewIssueInMilestone: Story = { name: '10. “+” files into a milestone', render: () => <PlanPage opened={{ what: 'new-issue', milestone: 'm-ship' }} /> }

/** 11. Someone who cannot change the project reads the same plan: no "+", ⋯, handle or Accept. */
export const ReadOnly: Story = { name: '11. Read only', render: () => <PlanPage readOnly /> }

/** The issue page, with its milestone after its project. */
function IssuePage({ start }: { start: { issue: PlanIssue } }) {
  const { issue } = start
  const [status, setStatus] = useState(issue.status)
  const [project, setProject] = useState(PROJECT.addr)
  const [milestone, setMilestone] = useState(issue.milestone)
  const side = useSideColumn('none')
  return (
    <Shell>
      <IssueView
        crumbs={{ issuesHref: '#/issues', project: { title: PROJECT.title, href: '#/project/sco' }, ref: issue.ref ?? '' }}
        team={TEAM}
        title={issue.title}
        description=""
        descriptionFormat="marker"
        onRename={() => true}
        onDescribe={() => true}
        threads={[]}
        onStartConversation={fn()}
        onReply={fn()}
        activity={ACTIVITY_ITEMS}
        history={ACTIVITY}
        fields={{
          status,
          statuses: ISSUE_STATUSES,
          onStatusChange: setStatus,
          assignee: '',
          people: PEOPLE,
          onAssigneeChange: fn(),
          project,
          projects: [{ value: PROJECT.addr, label: PROJECT.title }, ...OTHER_PROJECTS],
          // A move to another project leaves this one's milestones behind: it arrives with no milestone.
          onProjectChange: (p) => (setProject(p), setMilestone('')),
          ...(project === PROJECT.addr
            ? { milestone: { value: milestone, options: [...MILESTONES.map((m) => ({ value: m.id, label: numbered(m, MILESTONES) })), { value: '', label: 'No milestone' }], onChange: setMilestone } }
            : {}),
        }}
        menu={{ archive: 'none', onCopyLink: fn(), onArchive: fn(), onDelete: fn() }}
        comments={side.comments}
        overview={side.overview}
      />
    </Shell>
  )
}

/** 12. An issue's own page: its milestone after its project, changed from there. */
export const IssueMilestone: Story = { name: '12. Issue page: its milestone', render: () => <IssuePage start={{ issue: ISSUES[6]! }} /> }

/** 13. An issue in no milestone: "No milestone" on its page; picking one places it. */
export const IssueNoMilestone: Story = { name: '13. Issue page: no milestone', render: () => <IssuePage start={{ issue: FILED }} /> }
