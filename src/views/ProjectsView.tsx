import { useState } from 'react'
import { ItemList, PageHeader, Panel, TabRow, TeamChip, Toolbar, ToolbarButton, type TabDef } from '@estiva-app/ui'
import { IconLayoutGrid, IconList } from '@tabler/icons-react'
import type { DeletedProjectRowProps } from '@/components/DeletedProjectRow'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { SkeletonList } from '@/components/ui/Skeleton'
import { Tabs } from '@/components/ui/Tabs'
import { ProjectCard } from '@/components/ProjectCard'
import { DeletedList } from '@/components/DeletedProjectRow'
import { workItems } from '@/components/workItems'
import type { ProjectRowData } from '@/lib/projects'
import { href, linkTo, openedInPlace, PROJECTS_TABS, type ProjectsTab } from '@/router'

/**
 * Ship's Projects, as the approved story draws it (estiva-ui `concept/cross-app-navigation`, `ShipTopics.tsx`;
 * Miky, 2 Nov): tabs All, Planned, Active, Completed and Archived, each with its count, over a table or cards, which
 * a switch beside "Add project" chooses. A team's Projects is the same view, its bar saying "Projects" with the team's
 * chip after it, as a project's page names its team (Katerina, 2 December: B), and no team column. "Add project" is
 * always there (ruling B9); `addDisabledReason` disables it with that reason.
 */
export interface ProjectsViewProps {
  /** The page's name for assistive technology and its list: "Projects", or a team's ("Estiva HQ · Projects", SHIPS-5). */
  title?: string
  /** A team's Projects: the team, its chip after "Projects" in the bar, opening its page. */
  team?: { name: string; href: string }
  lists: Record<ProjectsTab, ProjectRowData[]>
  tab: ProjectsTab
  onTab: (tab: ProjectsTab) => void
  layout: ProjectsLayout
  onLayout: (layout: ProjectsLayout) => void
  /** The whole workspace's list names each project's Folder; a Folder's own does not. */
  showFolder: boolean
  onAddProject?: () => void
  /** Why "Add project" cannot be used right now; disables the button. */
  addDisabledReason?: string
  /** Deleted projects, for the Archived tab's Deleted filter (ALO-5); none where delete is a request, which leaves nothing to list. */
  deleted?: DeletedProjectRowProps[]
  /** The deleted ones' titles are still on their way: their rows draw as loading. */
  deletedLoading?: boolean
  /** What "5h ago" counts back from, in ms. Default the first draw. */
  now?: number
}

export type ProjectsLayout = 'table' | 'cards'

const TABS: Record<ProjectsTab, string> = { all: 'All', planned: 'Planned', active: 'Active', completed: 'Completed', archived: 'Archived' }
const EMPTY: Record<ProjectsTab, string> = {
  all: 'No projects here.',
  planned: 'No planned projects.',
  active: 'No active projects.',
  completed: 'No completed projects.',
  archived: 'No archived projects.',
}

/** The page's tabs, each with its count when the lists are read; the deleted ones count on Archived. */
export function projectsTabs(lists?: Record<ProjectsTab, readonly unknown[]>, deleted = 0): TabDef<ProjectsTab>[] {
  return PROJECTS_TABS.map((id) => ({ id, label: TABS[id], ...(lists ? { count: lists[id].length + (id === 'archived' ? deleted : 0) } : {}) }))
}

export function ProjectsView({ title = 'Projects', team, lists, tab, onTab, layout, onLayout, showFolder, onAddProject, addDisabledReason, deleted = [], deletedLoading = false, now: givenNow }: ProjectsViewProps) {
  const [filter, setFilter] = useState<'archived' | 'deleted'>('archived')
  const [opened] = useState(() => Date.now())
  const now = givenNow ?? opened
  // With nothing archived, the Archived tab opens on what is there: the deleted ones.
  const showDeleted = tab === 'archived' && deleted.length > 0 && (lists.archived.length === 0 || filter === 'deleted')
  const list = lists[tab]
  // A tab that is one status says it already; All and Archived mix them. The list keeps the column, empty, so the
  // other facts stay where a team's page has them.
  const showStatus = tab === 'all' || tab === 'archived'
  return (
    // `data-surface` is the smoke test's waypoint — see IssuesView. The list's name in the page's bar, as Peek's and Leaf's
    // Explore (Katerina, 18 November: "the title of the page sits in a header … We should unify that"), a team's chip
    // after it, "Add project" in the bar's button place and the view switch as its actions; then the kit's tab row,
    // which stays while the list scrolls under it (Katerina, 2 December: one tab row on every page). A page that scrolls
    // inside itself, as an issue's: `flex-1 min-h-0 [contain:size]` takes exactly the frame's height, so the panel's
    // body scrolls and its bar stays. `data-view` is a waypoint too.
    <div data-surface="projects" data-view={layout} className="flex min-h-0 flex-1 [contain:size]">
      <div className="flex min-w-0 flex-1 flex-col">
      <Panel
        title={title}
        header={
          <PageHeader
            title={team ? 'Projects' : title}
            {...(team ? { after: <TeamChip name={team.name} {...linkTo(team.href)} /> } : {})}
            button={
              <Button variant="primary" size="small" onClick={onAddProject} disabledReason={addDisabledReason}>
                Add project
              </Button>
            }
            actions={
              <Toolbar aria-label="Show projects as" surface={false}>
                <ToolbarButton aria-label="Table" tooltip="Table" pressed={layout === 'table'} onClick={() => onLayout('table')}>
                  <IconList size={16} stroke={1.5} />
                </ToolbarButton>
                <ToolbarButton aria-label="Cards" tooltip="Cards" pressed={layout === 'cards'} onClick={() => onLayout('cards')}>
                  <IconLayoutGrid size={16} stroke={1.5} />
                </ToolbarButton>
              </Toolbar>
            }
          />
        }
        above={<TabRow<ProjectsTab> aria-label="Projects by status" tabs={projectsTabs(lists, deleted.length)} active={tab} onChange={onTab} />}
        bodyClassName="flex flex-col gap-6 px-6 pb-5"
      >
      {/* The bar's title is words, not a heading: the page's heading, for assistive technology. */}
      <h1 className="sr-only">{title}</h1>
      {/* Archived as before, and Deleted: every deleted project, with who deleted it and Restore (SPEC §6.5). */}
      {tab === 'archived' && deleted.length > 0 && (
        <Tabs
          size="small"
          aria-label="Show"
          tabs={[
            { id: 'archived', label: 'Archived', count: lists.archived.length },
            { id: 'deleted', label: 'Deleted', count: deleted.length },
          ]}
          active={showDeleted ? 'deleted' : 'archived'}
          onChange={(id) => {
            // Timed only when what shows changes: with nothing archived, Deleted stays whichever is clicked.
            if (showDeleted !== (id === 'deleted' || lists.archived.length === 0)) openedInPlace()
            setFilter(id === 'deleted' ? 'deleted' : 'archived')
          }}
        />
      )}
      {showDeleted && deletedLoading ? (
        <SkeletonList rows={deleted.length} />
      ) : showDeleted ? (
        <DeletedList aria-label="Deleted projects" rows={deleted} />
      ) : list.length === 0 ? (
        <EmptyState scope="section" message={EMPTY[tab]} />
      ) : layout === 'table' ? (
        // The kit's list, the row a team's page and an initiative's page draw for the same project: Status, People,
        // Progress and When, in the same columns; its team, on the whole workspace's list, as the chip right after its
        // name that a project's page has after its title, so the row keeps one line.
        <ItemList
          aria-label={title}
          rows={workItems(
            'project',
            list.map((project) => ({
              address: project.addr,
              title: project.title,
              href: project.href,
              ...(showFolder && project.folder && project.folderId ? { after: <TeamChip name={project.folder} {...linkTo(href({ name: 'folder', id: project.folderId }))} /> } : {}),
              ...(showStatus ? { status: project.status } : {}),
              ...(project.lead ? { person: project.lead } : {}),
              progress: project.progress,
              ...(project.at !== undefined ? { at: project.at } : {}),
              ...(project.edited ? { edited: project.edited } : {}),
            })),
            now,
          )}
        />
      ) : (
        // Ship's card, as many to a line as fit at 320px and more, its facts at its foot so they line up across a line.
        <div className="grid grid-cols-[repeat(auto-fill,minmax(20rem,1fr))] gap-3">
          {list.map((project) => (
            <ProjectCard key={project.addr} project={project} showFolder={showFolder} showStatus={showStatus} />
          ))}
        </div>
      )}
      </Panel>
      </div>
    </div>
  )
}
