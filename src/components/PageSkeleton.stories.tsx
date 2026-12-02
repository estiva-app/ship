import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { AppShell } from '@/components/AppShell'
import { IdentityMenu } from '@/components/IdentityMenu'
import { ShipSidebar } from '@/components/ShipSidebar'
import { ANA } from '@/fixtures/issues'
import type { Route } from '@/router'
import { PageSkeleton, skeletonFor } from './PageSkeleton'

/**
 * Before the workspace's first read lands: each route in the shape it arrives
 * in (UIG-14), in the shell, beside the sidebar's own loading rows — the cold
 * start as it looks.
 */
function Loading({ route, current, cards = false }: { route: Route; current: 'issues' | 'projects' | 'topics'; cards?: boolean }) {
  return (
    <div className="h-screen">
      <AppShell
        logo="Estiva Ship"
        identity={<IdentityMenu me={ANA} signedIn idBase="https://id.estiva.app" relayUrl="http://localhost:3000" onCopyKey={fn()} onSignOut={fn()} />}
        nav={<ShipSidebar openIssues={0} activeProjects={0} hrefFor={(entry) => `#/${entry}`} current={{ entry: current }} topics="loading" loading />}
      >
        <PageSkeleton {...skeletonFor(route, cards)} />
      </AppShell>
    </div>
  )
}

const meta = {
  title: 'Pages/Loading',
  component: PageSkeleton,
  parameters: { layout: 'fullscreen' },
  args: { shape: 'cards' },
} satisfies Meta<typeof PageSkeleton>

export default meta
type Story = StoryObj<typeof meta>

const TEAM = '3167adea-877f-43c4-96fb-517a2b2d5d24'

/** The projects page as it will draw: its bar, its tabs with Active open, then rows. */
export const Projects: Story = { render: () => <Loading route={{ name: 'projects' }} current="projects" /> }

/** The projects page where this device chose cards: a grid of project cards under the same tabs. */
export const ProjectsCards: Story = { name: 'Projects, as cards', render: () => <Loading route={{ name: 'projects' }} current="projects" cards /> }

/** A team's projects: "Projects", and the team's chip after it, its name still on its way. */
export const TeamProjects: Story = { name: 'A team’s projects', render: () => <Loading route={{ name: 'projects', folder: TEAM }} current="projects" /> }

/** The issues page: its bar, its tabs with Assigned to me open, then rows. */
export const Issues: Story = { render: () => <Loading route={{ name: 'issues' }} current="issues" /> }

/** Explore initiatives: its bar, its tabs with All open, the search, then rows. */
export const Initiatives: Story = { name: 'Explore initiatives', render: () => <Loading route={{ name: 'topics' }} current="topics" /> }

/** One issue: the header with its trail, the title, the summary, the pills and the description, and the comments column beside it. */
export const Issue: Story = { render: () => <Loading route={{ name: 'issue', d: 'a' }} current="issues" /> }

/** One project: the same, with the kit's tab row under the header. */
export const Project: Story = { render: () => <Loading route={{ name: 'project', d: 'a', view: 'table' }} current="projects" /> }

/** Any other route (an inbound reference): rows. A Folder is not one — it draws its own. */
export const Rows: Story = { render: () => <Loading route={{ name: 'elsewhere', word: 'doc', ref: 'a' }} current="issues" /> }
