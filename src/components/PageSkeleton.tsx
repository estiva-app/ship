import { Card, exploreWords, PageHeader, Panel, SearchInput, SkeletonConversation, TabRow, type TabDef } from '@estiva-app/ui'
import { cn } from '@/lib/cn'
import { Centred } from '@/components/layout/ReadingColumn'
import { SkeletonBar, SkeletonList } from '@/components/ui/Skeleton'
import { tabsOf } from '@/views/ProjectView'
import { projectsTabs } from '@/views/ProjectsView'
import { issuesTabs } from '@/views/IssuesView'
import type { Route } from '@/router'

/**
 * A page before the workspace's first read lands, in the shape it will arrive
 * in (UIG-14). It was six list rows on every route, and the projects route
 * arrives as a grid of cards: the placeholder and the thing it becomes were
 * two different shapes. The package's Skeleton page: "data is on its way and
 * the shape of what arrives is known, show that shape".
 *
 * Built from the package's bar and list, as the package asks of a placeholder
 * that knows what it stands for (Peek's conversation card is one): the bars
 * sit in boxes one text line tall, so each shape is as tall as its page.
 *
 * - `cards` and `list` — a list page (Projects, Issues, Explore initiatives, and a team's): the page as it will draw,
 *   its bar with its real title, the kit's tab row with its real tabs (no counts yet), then cards or rows, as the
 *   page will be (Katerina, 2 December: one loading picture for every list page; it was rows alone on Initiatives,
 *   cards on Projects shown as a table, and a heading, tabs and rows of its own on Issues).
 * - `issue` — one issue, as its page draws it since ONE-6 (step 4e): the
 *   kit's PageHeader with the trail, then the title, the summary, the
 *   fields' pills and the description, and the comments column beside it,
 *   the kit's own placeholder under "Comments". It was the trail, the title,
 *   rows and the rail.
 * - `project` — one project: the same, with the kit's tab row under the header.
 * - `rows` — rows alone, for any other route (an inbound reference while
 *   the workspace loads). A Folder is not here: it does not wait for the
 *   workspace, and draws its own rows while its files load.
 *
 * Revealed after 150ms, as the list is, so a fast read never flashes it.
 */
export type PageSkeletonShape = 'cards' | 'list' | 'issue' | 'project' | 'rows'

/** What a list page will say, known before its lists are: its title, its tabs and which is open, what its bar holds. */
export interface ListPageSkeleton {
  title: string
  /** A team's: the team's chip after the title, its name not read yet. */
  team?: boolean
  tabs: TabDef<string>[]
  active: string
  /** Its bar has a button with words (Add project, Add issue). */
  button?: boolean
  /** Its tab row has a search, with these words. */
  search?: string
}

/** A page in the shape it will arrive in, while the workspace's first read is in flight. */
export function PageSkeleton({ shape, page }: { shape: PageSkeletonShape; page?: ListPageSkeleton }) {
  // `data-loading` is what a test waits on; the shape rides beside it. `inert`: the real tabs and search drawn here
  // take no focus and no click while it stands in.
  const marks = { 'data-loading': 'workspace', 'data-shape': shape, 'aria-hidden': true, inert: true } as const

  if (shape === 'issue' || shape === 'project') {
    return (
      <div {...marks} className="flex min-h-0 flex-1 animate-skeleton-in">
        {/* The page's column as IssueView and ProjectView lay it out: the header, the tabs on a project, then the
            reading column 16px apart. */}
        <div className={cn('flex min-w-0 flex-1 flex-col', shape === 'issue' && 'gap-4')}>
          <PageHeader title={<SkeletonBar className="h-3.5 w-40" />} />
          {shape === 'project' && <TabRow aria-label="Project" tabs={tabsOf(false)} active="overview" onChange={() => {}} />}
          <div className="px-6">
            <Centred underTabRow={shape === 'project'}>
              {/* The title, and the summary 4px under it: each bar on a line of the text's own size, so each is as
                  tall as what replaces it. */}
              <div className="flex flex-col gap-1">
                <div className="py-1 text-h1">
                  <span className="inline-block w-2/3 align-middle">
                    <SkeletonBar className="h-6" />
                  </span>
                </div>
                <div className="py-1 text-body-1">
                  <span className="inline-block w-1/2 align-middle">
                    <SkeletonBar className="h-4" />
                  </span>
                </div>
              </div>
              {/* The fields' pills: status, who, and the project on an issue. */}
              <div className="flex h-6 items-center gap-2">
                {(shape === 'issue' ? ['w-28', 'w-28', 'w-36'] : ['w-28', 'w-28']).map((width, i) => (
                  <SkeletonBar key={i} shape="round" className={cn('h-6', width)} />
                ))}
              </div>
              <div className="flex flex-col py-1">
                <Line className="w-full" />
                <Line className="w-11/12" />
                <Line className="w-2/3" />
              </div>
            </Centred>
          </div>
        </div>
        {/* The comments column the page opens with, 384px beside it under the kit's header, which lines up with the
            page's: the kit's own placeholder for comments, as the column draws it while they are read. */}
        <div className="flex shrink-0 flex-col border-l border-border-default">
          <Panel title="Comments" className="min-h-0 w-96 flex-1" bodyClassName="p-3">
            <SkeletonConversation />
          </Panel>
        </div>
      </div>
    )
  }

  if (shape === 'rows') {
    return (
      <div {...marks} className="flex flex-col gap-3 p-6">
        <SkeletonList rows={6} />
      </div>
    )
  }

  // A list page, as ProjectsView, IssuesView and the kit's ExploreList draw it: the same bar, the same tab row, the
  // list 24px under it, so nothing moves when it lands.
  const title = page?.title ?? ''
  return (
    <div {...marks} className="flex min-h-0 flex-1 animate-skeleton-in">
      <Panel
        title={title}
        header={
          <PageHeader
            title={page ? title : <SkeletonBar className="h-3.5 w-24" />}
            {...(page?.team ? { after: <SkeletonBar shape="round" className="h-5 w-28" /> } : {})}
            {...(page?.button ? { button: <SkeletonBar className="h-6 w-24" /> } : {})}
          />
        }
        above={
          page && (
            <TabRow
              aria-label={title}
              tabs={page.tabs}
              active={page.active}
              onChange={() => {}}
              {...(page.search ? { end: <div className="w-64"><SearchInput placeholder={page.search} aria-label={page.search} /></div> } : {})}
            />
          )
        }
        bodyClassName={cn('flex flex-col gap-6 px-6 pb-5', !page && 'pt-5')}
      >
        {shape === 'cards' ? (
          // ProjectsView's grid: as many to a line as fit at 320px and more, 12px apart.
          <div className="grid grid-cols-[repeat(auto-fill,minmax(20rem,1fr))] gap-3">
            {Array.from({ length: 6 }, (_, i) => (
              <ProjectCardSkeleton key={i} />
            ))}
          </div>
        ) : (
          <SkeletonList rows={8} />
        )}
      </Panel>
    </div>
  )
}

/** One text line's box, 20px, with a bar in it the height of the letters. */
function Line({ className }: { className?: string }) {
  return (
    <div className="flex h-5 items-center">
      <SkeletonBar className={cn('h-3.5', className)} />
    </div>
  )
}

/**
 * A project card's placeholder, line for line: the title, two lines of
 * description, the status line and the by-line with its face — the same
 * surface, padding and gaps as the card, so it is as tall as one (144px to
 * its 143: a line box here is 20px, a body line 19.6px).
 */
function ProjectCardSkeleton() {
  return (
    <Card fill="surface" className="flex flex-col gap-2 p-3">
      <Line className="w-1/2" />
      <div className="mb-1 flex flex-col">
        <Line className="w-full" />
        <Line className="w-3/4" />
      </div>
      <div className="flex h-3.5 items-center">
        <SkeletonBar className="h-3 w-1/3" />
      </div>
      <div className="flex h-4 items-center gap-1.5">
        <SkeletonBar className="size-4 shrink-0" />
        <SkeletonBar className="h-3 w-20" />
      </div>
    </Card>
  )
}

/** The shape each route arrives in; rows for anything else. A Folder has none here: it does not wait for the workspace. */
const SKELETON: Partial<Record<Route['name'], PageSkeletonShape>> = {
  project: 'project',
  issue: 'issue',
}

/** Explore initiatives' words, the kit's, as its page draws them. */
const EXPLORE = exploreWords({ one: 'initiative', many: 'initiatives', a: 'an' })

/**
 * A route's loading picture. A list page's is the page as it will draw: its title, its tabs and which one opens, and
 * on Projects `cards` or rows, as this device last chose (Katerina, 2 December: one loading picture for every list page).
 */
export function skeletonFor(route: Route, cards: boolean): { shape: PageSkeletonShape; page?: ListPageSkeleton } {
  const team = 'folder' in route && !!route.folder
  if (route.name === 'projects') {
    return { shape: cards ? 'cards' : 'list', page: { title: 'Projects', team, tabs: projectsTabs(), active: route.tab ?? 'active', button: true } }
  }
  if (route.name === 'issues') return { shape: 'list', page: { title: 'Issues', team, tabs: issuesTabs(), active: 'mine', button: true } }
  if (route.name === 'topics') {
    return { shape: 'list', page: { title: team ? 'Initiatives' : 'Explore initiatives', team, tabs: (['all', 'yours', 'others', 'archived'] as const).map((id) => ({ id, label: EXPLORE.tabs[id] })), active: 'all', search: EXPLORE.find } }
  }
  return { shape: SKELETON[route.name] ?? 'rows' }
}
