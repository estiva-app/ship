/**
 * CONCEPT — what the prototype's Ship pages share with today's Ship (Katerina, 29 Nov: "fix it as it is in Ship today"):
 * the page header as ProjectView and IssueView draw it (the trail, the team's chip after it, Edited, the people pill,
 * the page's buttons); the two faces; the people the pickers offer; and the Overview panel's activity and history, with
 * the prototype's own people (finding 12: keep Miky and Katerina).
 */
import type { ReactNode } from 'react'
import { MembersPill, PageHeader, TeamChip, type AvatarGroupMember } from '@estiva-app/ui'
import { Breadcrumb, type Crumb } from '@/components/ui/Breadcrumb'
import type { WorkspacePerson } from '@/components/PageFields'
import type { ActivityItem } from '@/components/Activity'
import type { HistoryEntry } from '@/components/History'
import type { SidebarFolder } from '@/components/ShipSidebar'
import katerinaPhoto from './assets/katerina.png'
import mikyPhoto from './assets/miky.png'
import { TEAM } from './fixtures'

/** Photos, not initials (Katerina, 29 Nov, as in Peek and Leaf): Peek's two sample portraits, by name, for every face. */
export const PICTURES: Record<string, string | undefined> = { Miky: mikyPhoto, Katerina: katerinaPhoto }

/** Who the pickers offer: the prototype's people. */
export const CONCEPT_PEOPLE: WorkspacePerson[] = [
  { value: 'miky', name: 'Miky', picture: mikyPhoto },
  { value: 'katerina', name: 'Katerina', picture: katerinaPhoto },
  { value: 'claude', name: 'Claude', bot: true },
]

/** Who is in the project, the issue or the team: the pill's faces and their number. */
export const MEMBERS: AvatarGroupMember[] = [{ name: 'Miky', picture: mikyPhoto }, { name: 'Katerina', picture: katerinaPhoto }, { name: 'Claude', bot: true }]

/** When the page last changed, as the header says it. */
export const EDITED = { label: 'Edited 2h ago', exact: 'Edited by Miky · Nov 16, 2026, 4:12 PM' }

/** Estiva HQ's id, as the sidebar and the chip link it. */
export const TEAM_ID = '05bebd5b-b699-4bd4-af50-f5377df0fd67'

/** The teams the sidebar lists, as production does: yours first, the rest folded under Other teams. */
export const TEAMS: SidebarFolder[] = [
  { id: TEAM_ID, name: TEAM },
  { id: 'gtm', name: 'GTM' },
  { id: 'product-building', name: 'Product Building' },
  { id: 'qa', name: 'QA' },
  { id: 'design', name: 'Design' },
]
export const YOURS: ReadonlySet<string> = new Set([TEAM_ID, 'gtm', 'product-building', 'qa'])

/**
 * The page header as today's Ship draws it (ProjectView, IssueView): the trail, the team's chip after it (one chip
 * after the name: the team), Edited, the people pill, the page's own buttons.
 */
export function ShipHeader({ crumbs, actions, team = true }: { crumbs: Crumb[]; actions?: ReactNode; team?: boolean }) {
  return (
    <PageHeader
      title={<Breadcrumb items={crumbs} />}
      {...(team ? { after: <TeamChip name={TEAM} href="#" onClick={(e) => e.preventDefault()} /> } : {})}
      time={EDITED}
      members={<MembersPill members={MEMBERS} count={MEMBERS.length} onClick={() => undefined} />}
      {...(actions ? { actions } : {})}
    />
  )
}

const NOW = Math.floor(Date.parse('2026-11-16T18:00:00Z') / 1000)
const MIKY = { name: 'Miky', picture: mikyPhoto }
const KATERINA = { name: 'Katerina', picture: katerinaPhoto }
const CLAUDE = { name: 'Claude', bot: true }

/** The Overview panel's Activity: what was said about the project elsewhere, in the prototype's own words. */
export const CONCEPT_ACTIVITY: ActivityItem[] = [
  {
    relation: 'sub-file',
    where: 'TEA-12 · Ship and Leaf sidebar match Peek',
    thread: {
      id: 'a1',
      root: { id: 'am1', author: KATERINA, at: NOW - 3 * 3600, body: 'Let’s go with Teams and Topics at the top and drop Folders from the sidebar completely.' },
      replies: [{ id: 'am2', author: MIKY, at: NOW - 2 * 3600, body: 'Agreed. And a file opened from anywhere should select its team on the left.' }],
    },
  },
  {
    relation: 'mention',
    where: 'Universal Navigation',
    thread: {
      id: 'a2',
      root: { id: 'am3', author: CLAUDE, at: NOW - 86400 * 2, body: 'I can’t add people to the team: my key isn’t a member. It needs your passkey in Peek.' },
      replies: [{ id: 'am4', author: MIKY, at: NOW - 86400 * 2 + 1800, body: 'I’ll do it tonight.' }],
    },
  },
]

/** The Overview panel's History of the project. */
export const CONCEPT_HISTORY: HistoryEntry[] = [
  { id: 'c1', by: MIKY, at: NOW - 86400 * 18, text: 'created the project' },
  { id: 'c2', by: MIKY, at: NOW - 86400 * 14, text: 'set status to In Progress' },
  { id: 'c3', by: KATERINA, at: NOW - 86400 * 3, text: 'renamed it from "Sidebar match" to "Teams and Topics navigation"' },
  { id: 'c4', by: CLAUDE, at: NOW - 2 * 3600, text: 'edited the description' },
]
