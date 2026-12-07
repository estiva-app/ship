import { useState, type ReactNode } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { Checkbox, Chip, MembersDialog, NoAccessNotice, ToastProvider, useToast } from '@estiva-app/ui'
import { NewFolderDialog } from '@/components/NewFolderDialog'
import { NewIssueDialog } from '@/components/NewIssueDialog'
import { NewProjectDialog } from '@/components/NewProjectDialog'
import { IssueView } from '@/views/IssueView'
import { AppShell } from '@/components/AppShell'
import { IdentityMenu } from '@/components/IdentityMenu'
import { Button } from '@/components/ui/Button'
import { AccessIcon, ShipSidebar, type SidebarFolder } from '@/components/ShipSidebar'
import { ProjectView } from '@/views/ProjectView'
import { TeamView } from '@/views/TeamView'
import { useSideColumn } from '@/pages/sideColumn'
import { editedLabel } from '@/lib/time'
import { ACTIVITY, PEOPLE, PROJECT_STATUSES } from '@/fixtures/projects'
import { ANA, ISSUES, ISSUE_STATUSES, MARA, RAVI, hrefFor } from '@/fixtures/issues'
import { AudienceChip, PublishDialog, readsLabel, type Audience } from './privacy'

/*
  Private, Shared, Secret in Ship, drawn on Ship as it ships (origin/main 3ee8eb5): the frame is the app's AppShell
  and ShipSidebar, the pages its own ProjectView and TeamView, fed fixtures. What the brainstorm changes:
  - the sidebar's Mine section (your projects, and a group shared with Ravi) above Teams, and each team's lock or eye;
  - a project's chip says who reads it, in the team chip's place;
  - Publish on a private project, the one way it reaches a team;
  - a private team seen from outside: its name and its front, and Ask to join;
  - a secret team, seen from inside only.
*/

// Mine is Only me (Miky, 2 December): its first row is your projects (Ship already has a Projects row), and the word Only me goes.
const ONLY_ME: SidebarFolder = { id: 'only-me', name: 'Your projects', access: 'only-me' }
const WITH_RAVI: SidebarFolder = { id: 'with-ravi', name: 'You, Ravi', access: 'shared' }
const PRODUCT: SidebarFolder = { id: 'product', name: 'Product' }
// Leadership is the first private team (Private teams, 7 December); the secret team keeps its own stories as Board.
const LEADERSHIP: SidebarFolder = { id: 'leadership', name: 'Leadership', access: 'private' }
const BOARD: SidebarFolder = { id: 'board', name: 'Board', access: 'secret' }
const ENGINEERING: SidebarFolder = { id: 'engineering', name: 'Engineering' }

const NOW = Date.now()
const SECONDS = Math.floor(NOW / 1000)
const FACES = { a: ANA, r: RAVI, m: MARA }
const faceOf = (key: string) => FACES[key as keyof typeof FACES] ?? { name: '—' }

/** Ship's frame: its sidebar with the Mine section, and the page. */
function Shell({ team, inside = false, children }: { team?: string; inside?: boolean; children: ReactNode }) {
  // Board, a secret team, shows only in its own story (not now, 7 December); Leadership is yours when you are inside it.
  const secret = team === BOARD.id
  const inLeadership = team === LEADERSHIP.id && inside
  return (
    <div className="h-screen">
      <AppShell
        logo="Estiva Ship"
        identity={<IdentityMenu me={ANA} signedIn idBase="https://id.estiva.app" relayUrl="http://localhost:3000" onCopyKey={fn()} onSignOut={fn()} />}
        nav={
          <ShipSidebar
            openIssues={18}
            activeProjects={5}
            hrefFor={(entry, folder) => (folder ? `#/app/teams/${folder}/${entry}` : `#/${entry}`)}
            topics={[]}
            spaces={[ONLY_ME, WITH_RAVI]}
            folders={[PRODUCT, ...(secret ? [BOARD] : []), LEADERSHIP, ENGINEERING]}
            yours={new Set([PRODUCT.id, ...(secret ? [BOARD.id] : []), ...(inLeadership ? [LEADERSHIP.id] : [])])}
            {...(team ? { current: { folderId: team } } : {})}
          />
        }
      >
        {children}
      </AppShell>
    </div>
  )
}

/** A private project's issues: your own plan, not yet anyone else's. */
const PLAN = ISSUES.slice(0, 4).map((issue, i) => ({
  ...issue,
  ref: undefined,
  project: { title: 'Q1 plan', href: '#/p/q1' },
  title: ['Pick the three bets for Q1', 'Draft the hiring ask', 'Cost of the relay move, rough', 'Talk to Mia about onboarding'][i],
  summary: undefined,
  assignee: ANA,
  openedBy: ANA,
  conversations: 0,
}))

/** A private project, Only me, with Publish; publishing moves it into the team, keeping its link; the team reads its history from there on. */
function PrivateProject({ start }: { start: Audience }) {
  const [audience, setAudience] = useState<Audience>(start)
  const [publishing, setPublishing] = useState(false)
  const [tab, setTab] = useState<'overview' | 'issues' | 'journal'>('issues')
  const [view, setView] = useState<'table' | 'board'>('table')
  const side = useSideColumn('comments')
  const { showToast } = useToast()
  const draft = audience.level === 'only-me' || audience.level === 'shared'
  return (
    <Shell team={audience.level === 'shared' ? WITH_RAVI.id : ONLY_ME.id}>
      {publishing && (
        <PublishDialog
          teams={[
            { id: PRODUCT.id, name: 'Product' },
            { id: ENGINEERING.id, name: 'Engineering' },
          ]}
          notes={0}
          onClose={() => setPublishing(false)}
          onPublish={(team) => {
            setAudience({ level: 'team', name: team.name })
            showToast({ label: `Published to ${team.name}` })
          }}
        />
      )}
      <ProjectView
        crumbs={{ projectsHref: '#/projects', title: 'Q1 plan' }}
        audience={<AudienceChip audience={audience} />}
        {...(draft
          ? {
              publish: (
                <Button variant="outlined" size="small" onClick={() => setPublishing(true)}>
                  Publish
                </Button>
              ),
            }
          : {})}
        edited={{ label: 'Edited 5m ago', exact: 'Edited by you · 5 min ago' }}
        header={{ title: 'Q1 plan', summary: 'My bets for the quarter, before anyone sees them.', description: 'What I want the quarter to be about. Rough until it is published.', descriptionFormat: 'marker', archived: false, onRename: () => true, onDescribe: () => true }}
        onAddIssue={fn()}
        tab={tab}
        onTab={setTab}
        view={view}
        onView={setView}
        issues={PLAN}
        issueStatuses={ISSUE_STATUSES}
        hrefFor={hrefFor}
        threads={[]}
        onStartConversation={fn()}
        onReply={fn()}
        activity={[]}
        history={ACTIVITY}
        fields={{ status: 'planned', statuses: PROJECT_STATUSES, onStatusChange: fn(), lead: 'ana', people: PEOPLE, onLeadChange: fn(), done: 0, total: PLAN.length }}
        menu={{ archive: 'none', onMove: fn(), onCopyLink: fn(), onArchive: fn(), onDelete: fn() }}
        comments={side.comments}
        overview={side.overview}
      />
    </Shell>
  )
}

/** Who reads it, after a row's title: the same words as on the thing itself. */
const reads = (front: boolean) => <Chip type="neutral" label={readsLabel('Leadership', front)} />

/** Leadership's front: the project the whole company reads and files into. */
const ASK_LEADERSHIP = { address: '30850:a:ask', title: 'Ask Leadership', href: '#', status: { value: 'in_progress', label: 'In Progress' }, person: MARA, progress: { done: 3, total: 5 }, at: SECONDS - 26 * 3600, edited: editedLabel('Mara Sato', SECONDS - 26 * 3600, NOW) }
const INSIDE = [
  { address: '30850:a:changes', title: 'Team changes for 2027', href: '#', status: { value: 'in_progress', label: 'In Progress' }, person: RAVI, progress: { done: 1, total: 6 }, at: SECONDS - 3 * 3600, edited: editedLabel('Ravi Mehta', SECONDS - 3 * 3600, NOW) },
  { address: '30850:a:budget', title: 'Budget 2027', href: '#', status: { value: 'planned', label: 'Planned' }, progress: { done: 0, total: 4 }, at: SECONDS - 2 * 86400, edited: editedLabel('Mara Sato', SECONDS - 2 * 86400, NOW) },
]

/** Leadership's members, as anyone in the company sees them: whom to ask. */
const MEMBERS = [
  { id: 'r', name: RAVI.name, picture: RAVI.picture, caption: 'Owner' },
  { id: 'm', name: MARA.name, picture: MARA.picture },
]

/**
 * A team's page with its access: the lock before the name. From outside, its members open as a list (no Join, no Add:
 * only a member adds someone, so you ask one of them), in place of the Ask to join drawn before (Journal, 7 December).
 */
function Team({ team, outside = false, nothingShared = false, membersOpen = false, children }: { team: SidebarFolder; outside?: boolean; nothingShared?: boolean; membersOpen?: boolean; children?: ReactNode }) {
  const [members, setMembers] = useState(membersOpen)
  const privateTeam = team.access === 'private'
  return (
    <Shell team={team.id} inside={!outside}>
      {members && (
        <MembersDialog
          members={MEMBERS}
          note={`Only a member adds someone to ${team.name}. Ask one of them.`}
          onClose={() => setMembers(false)}
        />
      )}
      <div className="flex min-h-0 flex-1 flex-col">
        <TeamView
          icon={<AccessIcon access={team.access} />}
          name={team.name}
          members={{ faces: [RAVI, MARA], count: 2 }}
          {...(outside ? { onMembers: () => setMembers(true) } : {})}
          initiatives={[]}
          projects={
            !privateTeam
              ? INSIDE
              : outside
                ? nothingShared
                  ? []
                  : [{ ...ASK_LEADERSHIP, after: reads(true) }]
                : [{ ...ASK_LEADERSHIP, after: reads(true) }, ...INSIDE.map((p) => ({ ...p, after: reads(false) }))]
          }
          issues={[]}
          others={0}
          faceOf={faceOf}
          now={NOW}
        />
        {children}
      </div>
    </Shell>
  )
}

const meta = {
  title: 'Prototype/Private, Shared, Secret/Ship',
  parameters: { layout: 'fullscreen' },
  decorators: [(Story) => <ToastProvider>{Story()}</ToastProvider>],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** Only me: your private project. The chip says "Only you"; Publish is the one way it reaches a team. */
export const OnlyMeProject: Story = { name: 'Only me: a private project', render: () => <PrivateProject start={{ level: 'only-me' }} /> }

/** Publish: pick the team. The project keeps its link, issues and history; it can't be made private again. */
export const Publish: Story = {
  name: 'Only me: Publish to a team',
  render: () => <PrivateProject start={{ level: 'only-me' }} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Publish' }))
    await expect(await within(canvasElement.ownerDocument.body).findByText('Publish to a team')).toBeVisible()
  },
}

/** Shared with Ravi: the same project, the two of you, no team. The chip names you both. */
export const Shared: Story = { name: 'Shared: with Ravi', render: () => <PrivateProject start={{ level: 'shared', names: ['Ravi'] }} /> }

/** A private team you are not in: Leadership. Its name, its lock, what it shares (Ask Leadership, which the whole company reads), and its members: press them to see whom to ask. The lock's tooltip says what it means. */
export const PrivateTeamFront: Story = { name: 'Private team: from outside', render: () => <Team team={LEADERSHIP} outside /> }

/** From outside, the members open as a list: no Join and no Add. */
export const PrivateTeamMembers: Story = {
  name: 'Private team: its members, from outside',
  render: () => <Team team={LEADERSHIP} outside membersOpen />,
}

/** A private team that shares nothing yet, from outside: its name, lock and members only. */
export const PrivateTeamNothingShared: Story = { name: 'Private team: nothing shared, from outside', render: () => <Team team={LEADERSHIP} outside nothingShared /> }

/** …and from inside, as a member: each project says who reads it, "Whole company reads" or "Leadership only". */
export const PrivateTeamInside: Story = { name: 'Private team: from inside', render: () => <Team team={LEADERSHIP} /> }

/** New team: Private is a checkbox under the name, off by default; the line says what it means. */
function NewTeam({ fails = false }: { fails?: boolean }) {
  const [privateTeam, setPrivate] = useState(true)
  const { showToast } = useToast()
  return (
    <Shell>
      <NewFolderDialog
        onClose={fn()}
        onCreate={async (name) => {
          if (fails) {
            showToast({ label: `Couldn't create ${name}: the server didn't answer. Try again.` })
            return false
          }
          showToast({ label: `Created ${name}` })
          return true
        }}
        conceptFields={
          <>
            <Checkbox label="Private" checked={privateTeam} onChange={setPrivate} />
            <p className="text-body-2 text-text-secondary">{privateTeam ? 'Everyone sees the team, its members and what it shares. Only members read the rest, and only a member adds someone.' : 'Everyone reads everything in it and can join.'}</p>
          </>
        }
      />
    </Shell>
  )
}

export const NewPrivateTeam: Story = { name: 'Creating a private team', render: () => <NewTeam /> }

/** The create did not go through: the dialog stays open with what was typed, and the toast says so. */
export const NewPrivateTeamFails: Story = {
  name: 'Creating a private team: it fails',
  render: () => <NewTeam fails />,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body)
    await userEvent.type(await body.findByPlaceholderText('What is it for?'), 'Leadership')
    await userEvent.click(await body.findByRole('button', { name: 'Create team' }))
    await expect(await body.findByText(/Couldn't create Leadership/)).toBeVisible()
  },
}

/** New project in Leadership: "Whole company reads" shows only when the team chosen is private, off by default. */
export const NewProjectWhoReads: Story = {
  name: 'Choosing who reads a new project',
  render: function Render() {
    const [front, setFront] = useState(false)
    const privateIds = new Set([LEADERSHIP.id])
    return (
      <Shell team={LEADERSHIP.id} inside>
        <NewProjectDialog
          teams={[PRODUCT, LEADERSHIP, ENGINEERING].map((t) => ({ id: t.id, name: t.name ?? '', hasState: true }))}
          team={LEADERSHIP.id}
          suggestKey={(title) => title.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()}
          keyProblem={() => undefined}
          onClose={fn()}
          onCreate={fn()}
          conceptFields={(teamId) =>
            privateIds.has(teamId) ? (
              <>
                <Checkbox label="Whole company reads" checked={front} onChange={setFront} />
                <p className="text-body-2 text-text-secondary">{front ? 'Anyone in the company reads it and files issues; only Leadership changes it.' : 'Leadership only.'}</p>
              </>
            ) : null
          }
        />
      </Shell>
    )
  },
}

/** Ask Leadership from outside: you read it and file issues; its title, description and fields are Leadership's to change. */
function AskLeadership({ filing = false }: { filing?: boolean }) {
  const [tab, setTab] = useState<'overview' | 'issues' | 'journal'>('issues')
  const [view, setView] = useState<'table' | 'board'>('table')
  const side = useSideColumn('comments')
  const [open, setOpen] = useState(filing)
  const mine = { ...ISSUES[1]!, title: 'Can we get a second laptop for new hires?', openedBy: ANA, assignee: undefined, project: { title: 'Ask Leadership', href: '#' } }
  return (
    <Shell team={LEADERSHIP.id}>
      {open && (
        <NewIssueDialog
          projects={[]}
          project={{ addr: '30850:a:ask', title: 'Ask Leadership' }}
          onClose={() => setOpen(false)}
          onCreate={() => (setOpen(false), true)}
          conceptNote={<p className="text-body-2 text-text-secondary">Leadership sorts it: they set its status and who takes it.</p>}
        />
      )}
      <ProjectView
        crumbs={{ projectsHref: '#/projects', title: 'Ask Leadership' }}
        team={{ id: LEADERSHIP.id, name: 'Leadership' }}
        audience={<AudienceChip audience={{ level: 'front', name: 'Leadership' }} />}
        header={{ title: 'Ask Leadership', summary: 'Questions and requests for Leadership, from anyone in the company.', description: 'File a question or a request. Leadership answers here.', descriptionFormat: 'marker', archived: false, onRename: () => false, onDescribe: () => false }}
        conceptOutsideReason="Only Leadership changes this project"
        onAddIssue={() => setOpen(true)}
        tab={tab}
        onTab={setTab}
        view={view}
        onView={setView}
        issues={[mine, ...ISSUES.slice(2, 4)]}
        issueStatuses={ISSUE_STATUSES}
        hrefFor={hrefFor}
        threads={[]}
        onStartConversation={fn()}
        onReply={fn()}
        activity={[]}
        history={ACTIVITY}
        fields={{ status: 'in_progress', statuses: PROJECT_STATUSES, onStatusChange: fn(), lead: 'm', people: PEOPLE, onLeadChange: fn(), done: 3, total: 5 }}
        menu={{ archive: 'none', onCopyLink: fn(), onArchive: fn(), onDelete: fn() }}
        comments={side.comments}
        overview={side.overview}
      />
    </Shell>
  )
}

export const OutsiderOnFront: Story = { name: 'Someone outside: a project the company reads', render: () => <AskLeadership /> }

/** Filing from outside: the title and text only; Leadership sorts it (Journal, 7 December). */
export const OutsiderFilesIssue: Story = { name: 'Someone outside: filing an issue', render: () => <AskLeadership filing /> }

/** The issue you filed, from outside: its title and text are yours to edit; its status and assignee are Leadership's. */
export const OutsiderOwnIssue: Story = {
  name: 'Someone outside: the issue they filed',
  render: function Render() {
    const side = useSideColumn('comments')
    const [title, setTitle] = useState('Can we get a second laptop for new hires?')
    const [description, setDescription] = useState('New hires wait a week for a laptop. Could we keep one spare?')
    return (
      <Shell team={LEADERSHIP.id}>
        <IssueView
          crumbs={{ issuesHref: '#/issues', project: { title: 'Ask Leadership', href: '#' }, ref: 'ASK-4' }}
          team={{ id: LEADERSHIP.id, name: 'Leadership' }}
          title={title}
          description={description}
          descriptionFormat="marker"
          onRename={(v) => (setTitle(v), true)}
          onDescribe={(v) => (setDescription(v), true)}
          threads={[]}
          onStartConversation={fn()}
          onReply={fn()}
          activity={[]}
          history={ACTIVITY}
          conceptFieldsReason="Leadership sets its status and who takes it"
          fields={{ status: 'todo', statuses: ISSUE_STATUSES, onStatusChange: fn(), assignee: '', people: PEOPLE, onAssigneeChange: fn(), project: 'ask', projects: [{ value: 'ask', label: 'Ask Leadership' }], onProjectChange: fn() }}
          menu={{ archive: 'none', onCopyLink: fn(), onArchive: fn(), onDelete: fn() }}
          comments={side.comments}
          overview={side.overview}
        />
      </Shell>
    )
  },
}

/** A link to a project inside Leadership, opened from outside: no title, nothing about it. */
export const OutsiderOpensInsideLink: Story = {
  name: 'Someone outside: a link to something inside',
  render: () => (
    <Shell>
      <NoAccessNotice what="project" />
    </Shell>
  ),
}

/** A secret team you are in: Board. Nobody outside it sees it in their sidebar, search or mentions. */
export const SecretTeam: Story = { name: 'Secret team: from inside', render: () => <Team team={BOARD} /> }
