import type { ReactNode } from 'react'
import { fn } from 'storybook/test'
import { AppProvider, ToastProvider } from '@estiva-app/ui'
import { AppShell } from '@/components/AppShell'
import { IdentityMenu } from '@/components/IdentityMenu'
import { ShipSidebar, type SidebarEntry } from '@/components/ShipSidebar'
import { SIDEBAR_PROJECTS } from '@/fixtures/projects'
import { INITIATIVES } from './lens'
import { PICTURES, TEAMS, TEAM_ID, YOURS } from './ShipParts'

// Topics are Initiatives here (Miky, 18 Nov), each folding to its projects; one project is in both.
const SIDEBAR_INITIATIVES = INITIATIVES.map((n) => ({
  id: n.id,
  title: n.title,
  href: `#/initiative/${n.id}`,
  work: n.projects.map((p) => ({ id: `${n.id}-${p}`, kind: 'project' as const, title: p, href: '#' })),
}))

/**
 * Today's frame for the concept's stories: who is signed in, with their face; the sidebar's Desk, Initiatives and
 * teams, the team's page lit under Teams, an Initiative's alone under Initiatives; the kit's toasts, bottom-left.
 */
export function Shell({ current = 'projects', initiative, team = false, me = 'Miky', children }: { current?: SidebarEntry; initiative?: string; team?: boolean; me?: 'Miky' | 'Katerina'; children: ReactNode }) {
  return (
    <AppProvider pictureFor={(name) => PICTURES[name]}>
      <ToastProvider>
        {/* Pinned to the window, not 100vh (Katerina, 29 Nov: "page scrolling issue"). */}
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
