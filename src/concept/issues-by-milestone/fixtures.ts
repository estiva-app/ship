import type { IssuesTableRow } from '@/components/IssuesTable'

/*
  The project "Scope to decide in Ship" as it stood on 5 December, with its milestones as data in place of its
  description's Milestones section: the four milestones and nine issues are the real ones (SCO-1 to SCO-9, statuses as
  they were that morning), and the To-dos are the real ones parked about it while it was built. Imagined: where Claude
  suggests each line go (milestones cannot be suggested yet), the issue moved in from another project, and the
  project "Issues grouped by milestone in Ship" being offered as another project.
*/

/** A milestone as the project carries it (record a-milestone-is-a-property-of-its-project-…, Proposed in estiva-docs#534). */
export interface Milestone {
  id: string
  name: string
  /** What a person can do when it lands, about 240 characters. */
  note: string
}

/** An issue as the table draws it, with the milestone it is in: `''` for none. */
export interface PlanIssue extends IssuesTableRow {
  milestone: string
  /** Moved in from another project, by that project's title: it arrives with no milestone. */
  movedFrom?: string
}

const NOW = Math.floor(Date.now() / 1000)
const DAY = 86400
const CLAUDE = { name: 'Claude (steered by Miky)', bot: true }
const MIKY = { name: 'Miky' }

export const PROJECT = { addr: '30850:b38f:c0ef7a4d', title: 'Scope to decide in Ship' }
export const OTHER_PROJECTS = [
  { value: '30850:b38f:a4c53b1d', label: 'Issues grouped by milestone in Ship' },
  { value: '30850:b38f:ship-bugs', label: 'Ship: Feedback & Bugs' },
]

export const MILESTONES: Milestone[] = [
  { id: 'm-proto', name: 'Prototype: Scope to decide, Later and Not doing on today’s Issues tab', note: 'Miky judges the three lists on a preview link before anything is built.' },
  { id: 'm-park', name: 'Claude records what it parks as To-dos', note: 'What Claude parks while building waits as a To-do, with where Claude would put it, instead of a Later line.' },
  { id: 'm-read', name: 'A To-do kept for Later, or turned down, reads the same in every app', note: 'A kept or turned-down To-do reads as Open or Rejected in Ship, Peek and the command line.' },
  { id: 'm-ship', name: 'Miky decides a project’s scope in Ship', note: 'The three lists, the side panel and the three answers, with Ship signing the convert as the person.' },
]

const issue = (n: number, title: string, status: string, milestone: string, daysAgo: number, extra: Partial<PlanIssue> = {}): PlanIssue => ({
  addr: `30851:b38f:sco-${n}`,
  id: `sco-${n}`,
  ref: `SCO-${n}`,
  title,
  status,
  assignee: CLAUDE,
  openedBy: CLAUDE,
  at: NOW - daysAgo * DAY,
  milestone,
  ...extra,
})

/** In the order they were put in: open ones are drawn first inside a milestone, done ones after (Decided, 7 Dec). */
export const ISSUES: PlanIssue[] = [
  issue(1, 'Prototype: Scope to decide on today’s Issues tab', 'done', 'm-proto', 6),
  issue(2, 'Claude’s suggestion for a To-do is one any app can show and a person accepts', 'done', 'm-park', 5),
  issue(3, 'Claude records what it parks as a To-do, with where it would put it', 'done', 'm-park', 4),
  issue(4, 'A To-do kept for Later, or turned down, reads the same in every app', 'done', 'm-read', 4),
  issue(5, 'Scope to decide lists a project’s To-dos on the Issues tab, grouped by Claude’s suggestion', 'done', 'm-ship', 2),
  issue(6, 'A person keeps a To-do for Later or marks it Not doing in Ship, and can put it back', 'done', 'm-ship', 1),
  issue(7, 'A person makes a To-do an issue from Ship: in this project, another, or a new follow-up project', 'in_progress', 'm-ship', 0.2),
  issue(8, 'Accept and Accept all put To-dos where Claude suggested', 'todo', 'm-ship', 0.5),
]

/** Filed straight into the project by Miky with no milestone: it waits in Scope to decide (Decided, 7 Dec). */
export const FILED: PlanIssue = issue(9, 'A To-do turned back keeps its issue number, and Ship’s next new issue can take the same number', 'todo', '', 0.1, { openedBy: MIKY, assignee: undefined })

/** Imagined: an issue moved in from the Feedback & Bugs project; it arrives with no milestone. */
export const MOVED: PlanIssue = {
  ...issue(10, 'Accept all on a group of one To-do shows no button, and nothing says why', 'todo', '', 0.3, { openedBy: MIKY, assignee: undefined }),
  ref: 'SHI-74',
  id: 'shi-74',
  addr: '30851:b38f:shi-74',
  movedFrom: 'Ship: Feedback & Bugs',
}

/** Where Claude would put a line: a milestone of this project, another project, Later or Not doing; none when it has not said. */
export type Place = { to: 'milestone'; id: string } | { to: 'project'; title: string } | { to: 'keep' } | { to: 'turn-down' } | { to: 'none' }

/** A line waiting in Scope to decide: a To-do (a rough note), or an issue filed or moved in with no milestone. */
export interface Line {
  id: string
  kind: 'todo' | 'issue'
  title: string
  /** An issue's ref, drawn before its title as an issue row has it. */
  ref?: string
  /** The issue of this project it came up in, for a To-do. */
  foundIn?: string
  /** Who filed it, for an issue. */
  filedBy?: string
  movedFrom?: string
  at: number
  suggestion: Place
  reason?: string
}

const todo = (id: string, title: string, foundIn: string, hoursAgo: number, suggestion: Place, reason?: string): Line => ({ id, kind: 'todo', title, foundIn, at: NOW - hoursAgo * 3600, suggestion, ...(reason ? { reason } : {}) })

export const WAITING: Line[] = [
  { id: FILED.id, kind: 'issue', title: FILED.title, ref: FILED.ref, filedBy: 'Miky', at: FILED.at, suggestion: { to: 'milestone', id: 'm-ship' }, reason: 'Two issues with one number, made by the convert this milestone ships.' },
  todo('t-retry', 'If Ship’s whole read fails after a project opened, Scope to decide keeps its loading list with no Try again', 'SCO-5', 5, { to: 'milestone', id: 'm-ship' }, 'A list that never finishes, on the screen this milestone builds.'),
  todo('t-fail', 'When Claude’s suggestions fail to load, Scope to decide still lists the To-dos under No suggestion instead of an error', 'SCO-5', 6, { to: 'milestone', id: 'm-ship' }, 'The same screen: it says nothing is suggested when the read failed.'),
  todo('t-undo', 'Undo of a To-do made an issue is only in the opened To-do’s panel; once it is closed, turning it back needs Claude', 'SCO-7', 3, { to: 'keep' }, 'Rare, and Claude can turn it back meanwhile.'),
  todo('t-peek', 'Peek shows no suggestion on a To-do, so a person can accept Claude’s pick only in Ship', '', 20, { to: 'project', title: 'Issues grouped by milestone in Ship' }, 'Peek reads the plan there; the suggestion goes with it.'),
  { id: MOVED.id, kind: 'issue', title: MOVED.title, ref: MOVED.ref, filedBy: 'Miky', movedFrom: MOVED.movedFrom, at: MOVED.at, suggestion: { to: 'none' } },
  todo('t-found', 'A To-do about the project itself shows where it came up in the Found in column, not an empty cell', 'SCO-5', 7, { to: 'none' }),
]

export const LATER: Line[] = [todo('t-leaf', 'Leaf still names a To-do “highlight” until it takes interop 0.130.1', 'SCO-4', 50, { to: 'keep' })]
export const NOT_DOING: Line[] = []
