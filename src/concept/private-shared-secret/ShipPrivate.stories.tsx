import { useState, type ReactNode } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { ToastProvider, useToast } from '@estiva-app/ui'
import { IconDoorEnter } from '@tabler/icons-react'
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
import { AudienceChip, PublishDialog, type Audience } from './privacy'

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
const LEADERSHIP: SidebarFolder = { id: 'leadership', name: 'Leadership', access: 'secret' }
const HR: SidebarFolder = { id: 'hr', name: 'HR', access: 'private' }
const ENGINEERING: SidebarFolder = { id: 'engineering', name: 'Engineering' }

const NOW = Date.now()
const SECONDS = Math.floor(NOW / 1000)
const FACES = { a: ANA, r: RAVI, m: MARA }
const faceOf = (key: string) => FACES[key as keyof typeof FACES] ?? { name: '—' }

/** Ship's frame: its sidebar with the Mine section, and the page. */
function Shell({ team, inside = false, children }: { team?: string; inside?: boolean; children: ReactNode }) {
  // Leadership, a secret team, shows only in its own story (not now, 7 December); HR is yours when you are inside it.
  const secret = team === LEADERSHIP.id
  const inHr = team === HR.id && inside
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
            folders={[PRODUCT, ...(secret ? [LEADERSHIP] : []), HR, ENGINEERING]}
            yours={new Set([PRODUCT.id, ...(secret ? [LEADERSHIP.id] : []), ...(inHr ? [HR.id] : [])])}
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
            { id: LEADERSHIP.id, name: 'Leadership' },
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

/** HR's front: the one project the whole company reads. */
const HR_GUIDELINES = { address: '30850:a:hiring', title: 'HR guidelines', href: '#', status: { value: 'in_progress', label: 'In Progress' }, person: MARA, progress: { done: 3, total: 5 }, at: SECONDS - 26 * 3600, edited: editedLabel('Mara Sato', SECONDS - 26 * 3600, NOW) }

/** A team's page with its access: a lock or an eye before the name, and Ask to join from outside. */
function Team({ team, outside = false, children }: { team: SidebarFolder; outside?: boolean; children?: ReactNode }) {
  const [asked, setAsked] = useState(false)
  return (
    <Shell team={team.id} inside={!outside}>
      <div className="flex min-h-0 flex-1 flex-col">
        <TeamView
          icon={<AccessIcon access={team.access} />}
          name={team.name}
          members={{ faces: [ANA, RAVI, MARA], count: outside ? 4 : 5 }}
          {...(outside
            ? {
                conceptActions: (
                  <Button variant={asked ? 'muted' : 'outlined'} size="small" leadingIcon={<IconDoorEnter size={16} stroke={1.5} />} onClick={() => setAsked(true)} disabledReason={asked ? 'Asked: an admin of HR answers' : undefined}>
                    {asked ? 'Asked to join' : 'Ask to join'}
                  </Button>
                ),
              }
            : {})}
          initiatives={[]}
          projects={
            outside
              ? [HR_GUIDELINES]
              : team.id === HR.id
                ? [
                    HR_GUIDELINES,
                    { address: '30850:a:payroll', title: 'Payroll 2027', href: '#', status: { value: 'in_progress', label: 'In Progress' }, person: MARA, progress: { done: 2, total: 6 }, at: SECONDS - 2 * 3600, edited: editedLabel('Mara Sato', SECONDS - 2 * 3600, NOW) },
                    { address: '30850:a:committee', title: 'Hiring committee', href: '#', status: { value: 'planned', label: 'Planned' }, progress: { done: 0, total: 3 }, at: SECONDS - 3 * 86400, edited: editedLabel('Ana Duarte', SECONDS - 3 * 86400, NOW) },
                  ]
                : [
                  { address: '30850:a:changes', title: 'Team changes for 2027', href: '#', status: { value: 'in_progress', label: 'In Progress' }, person: RAVI, progress: { done: 1, total: 6 }, at: SECONDS - 3 * 3600, edited: editedLabel('Ravi Mehta', SECONDS - 3 * 3600, NOW) },
                  { address: '30850:a:budget', title: 'Budget 2027', href: '#', status: { value: 'planned', label: 'Planned' }, progress: { done: 0, total: 4 }, at: SECONDS - 2 * 86400, edited: editedLabel('Ana Duarte', SECONDS - 2 * 86400, NOW) },
                ]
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

/** A private team you are not in: HR. Its name and its front (the HR guidelines, which the whole company reads), and Ask to join. The lock's tooltip says what it means. */
export const PrivateTeamFront: Story = { name: 'Private team: its front, from outside', render: () => <Team team={HR} outside /> }

/** …and from inside, as a member: the guidelines, Payroll 2027 and the hiring committee, which only HR reads. */
export const PrivateTeamInside: Story = { name: 'Private team: from inside', render: () => <Team team={HR} /> }

/** A secret team you are in: Leadership. Nobody outside it sees it in their sidebar, search or mentions. */
export const SecretTeam: Story = { name: 'Secret team: from inside', render: () => <Team team={LEADERSHIP} /> }
