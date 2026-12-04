/**
 * Prototype fixtures (concept/scope-to-decide): the project "A To-do becomes an issue" as it stood at its close on
 * 3 December 2026, its real issues and the real lines parked while it was built, each as the To-do it would have been.
 * Claude's picks are the places Miky gave them in that day's triage; which were kept and turned down is from the
 * same triage ("Later — left on purpose").
 */
import type { IssuesTableRow } from '@/components/IssuesTable'

export const SECONDS_NOW = Math.floor(Date.now() / 1000)
const DAY = 86400
const HOUR = 3600

/** Who appears: Claude records, Miky answers. */
export const CLAUDE = { key: 'claude', name: 'Claude (steered by Miky)', bot: true }
export const MIKY = { key: 'miky', name: 'Miky' }
export const nameOf = (key: string) => (key === MIKY.key ? MIKY.name : key === CLAUDE.key ? CLAUDE.name : 'Someone')

export const THIS_PROJECT = { value: 'ato', label: 'A To-do becomes an issue' }
/** The team's other projects a To-do can be made an issue in: not archived, no "No project" (the relay refuses a move across teams). */
export const TEAM_PROJECTS = [
  THIS_PROJECT,
  { value: 'scope', label: 'Scope to decide in Ship' },
  { value: 'transform', label: 'Transforming file types' },
  { value: 'insights', label: 'Insights, Journal and Risks' },
  { value: 'grants', label: 'Grants' },
]
export const projectLabel = (value: string) => TEAM_PROJECTS.find((p) => p.value === value)?.label ?? value

const issue = (n: number, title: string, status: string, daysAgo: number): IssuesTableRow => ({
  addr: `30851:claude:ato-${n}`,
  id: `ato-${n}`,
  ref: `ATO-${n}`,
  project: { title: THIS_PROJECT.label, href: '#/project/ato' },
  title,
  status,
  assignee: { name: CLAUDE.name, bot: true },
  openedBy: { name: CLAUDE.name, bot: true },
  at: SECONDS_NOW - daysAgo * DAY,
})

/** The project's issues, newest first; ATO-6 still being built, as on the morning of 3 December. */
export const ATO_ISSUES: IssuesTableRow[] = [
  issue(6, 'Peek’s Desk shows a To-do’s unread comment, and keeps it when the To-do becomes an issue', 'in_progress', 0.2),
  issue(5, 'Claude records a To-do and turns it into an issue', 'done', 1),
  issue(4, 'Peek, Ship and Leaf open a converted file from an old link', 'done', 1.5),
  issue(3, 'The shared read follows a convert', 'done', 2),
  issue(2, 'The relay accepts a convert and refuses a wrong one', 'done', 2.5),
  issue(1, 'The public SPEC says how a file converts, and To-do is a word', 'done', 3),
]

/** Where a To-do came up: the issue being worked on, and at which step. */
export interface Found {
  ref: string
  step: 'kickoff' | 'build' | 'landing' | 'closing'
  /** The pull request it was found on, if any. */
  pr?: string
}

/** Where a To-do stands, in Ship's words: its status underneath is Proposed, Open, Rejected, Resolved, or converted. */
export type Place = 'decide' | 'later' | 'not' | 'done' | 'issue'

/** Where Claude would put it, said as a sentence in its note: never a button. */
export interface Pick {
  /** `new-project`: a follow-up project Claude would start, this To-do its first issue. */
  to: 'issue' | 'new-project' | 'later' | 'not'
  /** With `issue`: the project, when not this one. With `new-project`: its name. */
  project?: string
  why: string
}

export interface Todo {
  id: string
  title: string
  /** What was seen, a few sentences. */
  detail: string
  found: Found
  pick: Pick
  at: number
  place: Place
  /** Who answered it last, and when (seconds): the signer of its status. */
  by?: string
  byAt?: number
  /** Once made an issue: its ref and project. */
  issue?: { ref: string; project: string }
  /** Once made an issue: where it stood as a To-do, which turning it back restores (SPEC §6.15). */
  was?: Place
}

const todo = (id: string, hoursAgo: number, found: Found, title: string, detail: string, pick: Pick, place: Place = 'decide', answeredHoursAgo?: number): Todo => ({
  id,
  title,
  detail,
  found,
  pick,
  at: SECONDS_NOW - hoursAgo * HOUR,
  place,
  ...(place === 'decide' ? {} : { by: MIKY.key, byAt: SECONDS_NOW - (answeredHoursAgo ?? 1) * HOUR }),
})

export const TODOS: Todo[] = [
  // Waiting for an answer: Scope to decide.
  todo(
    't-icon',
    5,
    { ref: 'ATO-4', step: 'landing', pr: 'ship#480' },
    'The To-do chip’s ticked box can read as done',
    'Ship draws a To-do’s chip with a ticked checkbox. Next to issues that are Done, a person reads it as finished work, not as something still to decide.',
    { to: 'issue', project: 'scope', why: 'Katerina judges the icon with the Issues tab, so it belongs with that project.' },
  ),
  todo(
    't-place',
    5,
    { ref: 'ATO-4', step: 'landing', pr: 'ship#480' },
    'A To-do link Ship cannot place opens the Journal with no word why',
    'A To-do about another project, or one Ship has not read yet, opens the Journal tab with nothing beside it. The person cannot tell a wrong link from a slow one.',
    { to: 'issue', project: 'scope', why: 'Scope to decide in Ship opens To-dos from their links, and its Done when names this.' },
  ),
  todo(
    't-history',
    20,
    { ref: 'ATO-5', step: 'landing', pr: 'ship#481' },
    'A converted issue’s History says “renamed it from X to X”',
    'Each convert sets the title again, so History reads “renamed it from X to X”, and a turn-back reads “set status to proposed”, the To-do’s word in an issue’s list. Seen on production on 2 December.',
    { to: 'issue', project: 'scope', why: 'The first convert made in Ship shows it to everyone; fix it in the project that adds the button.' },
  ),
  todo(
    't-desk',
    3,
    { ref: 'ATO-6', step: 'closing' },
    'Peek’s Desk calls a To-do row “Highlight”',
    'The shared read’s list of highlight words has no To-do, so Peek’s Desk names a To-do’s row “Highlight: …”.',
    { to: 'issue', project: 'scope', why: 'A kept To-do must read as a To-do in every app, which that project promises.' },
  ),
  todo(
    't-card',
    22,
    { ref: 'ATO-4', step: 'landing', pr: 'ship#480' },
    'Leaf’s card for a converted file counts only its newest comments',
    'Leaf’s card says “2 comments” on a file with 4: it counts the comments on the file’s current form and misses the ones written while it was a To-do.',
    { to: 'issue', project: 'transform', why: 'It is about reading a file across its forms, which Transforming file types covers.' },
  ),
  todo(
    't-activity',
    22,
    { ref: 'ATO-4', step: 'landing', pr: 'ship#480' },
    'Ship’s issue Activity misses links made before the convert',
    'A Peek message or Leaf page that linked the To-do before it became an issue is not listed under the issue’s Activity.',
    { to: 'issue', project: 'transform', why: 'Same cause as the comment count: reading by one address.' },
  ),
  todo(
    't-twice',
    21,
    { ref: 'ATO-4', step: 'landing' },
    'Leaf reads a converted file’s comments twice on open',
    'Leaf reads the comments once by address from the team list, then again once the live read gives the file’s forms.',
    { to: 'later', why: 'A second read, not a wrong one; nothing in this project needs it.' },
  ),
  todo(
    't-comment',
    2,
    { ref: 'ATO-6', step: 'closing' },
    'Claude cannot answer on a To-do',
    '`ship comment` refuses a To-do’s address (“No issue matches”), so Claude cannot reply in a To-do’s conversation.',
    { to: 'new-project', project: 'Later carried', why: 'Carrying To-dos between projects needs Claude to answer on one; it starts that follow-up.' },
  ),
  todo(
    't-leafbutton',
    30,
    { ref: 'ATO-3', step: 'kickoff' },
    'A convert button in Leaf',
    'Leaf holds no issues, so it cannot write one. A “Make it an issue” in Leaf would have to open Ship.',
    { to: 'not', why: 'Ship is where issues are made; Leaf opening Ship for it adds a path nobody asked for.' },
  ),

  // Kept: Later.
  todo(
    't-live',
    23,
    { ref: 'ATO-4', step: 'landing' },
    'Peek’s live catch-up reads a converted file by its current address only',
    'A reply written with the To-do’s address by an older app appears only on reopen.',
    { to: 'later', why: 'Only an older app writes that way, and it shows up on reopen.' },
    'later',
    2,
  ),
  todo(
    't-forms',
    22,
    { ref: 'ATO-4', step: 'landing', pr: 'ship#480' },
    'A file with three or more forms could miss an older form’s comments',
    'Ship knows the forms its current changes name, so a third form back could be missed.',
    { to: 'later', why: 'No file has three forms yet.' },
    'later',
    2,
  ),
  todo(
    't-answer',
    20,
    { ref: 'ATO-5', step: 'landing' },
    'Convert on a person’s signed answer in the conversation',
    'Today a convert takes only the owner’s word in a Claude session; `journal` already takes `--answer`.',
    { to: 'later', why: 'Ship’s own button comes first.' },
    'later',
    2,
  ),
  todo(
    't-names',
    26,
    { ref: 'ATO-3', step: 'landing' },
    'Claude’s ship show prints a To-do’s fields under their protocol names',
    'A type with no name prints as a kind number, and a To-do’s word as `word`.',
    { to: 'later', why: 'Only Claude reads it, and it reads it right.' },
    'later',
    2,
  ),

  // Turned down: Not doing.
  todo(
    't-leafunread',
    48,
    { ref: 'ATO-4', step: 'build' },
    'Leaf shows no unread for a file’s comments',
    'Leaf saves no read for a file, only for a topic, so a file’s new comments show as new in Peek and Ship only.',
    { to: 'not', why: 'A file’s unread is Peek’s and Ship’s (Miky, 2 December).' },
    'not',
    26,
  ),
  todo(
    't-notelabel',
    28,
    { ref: 'ATO-5', step: 'landing' },
    'Ship and the agent write the action’s label as a change’s note',
    '“Status → done”, “Rename” and “Move to …” are written as the note; History hides them.',
    { to: 'not', why: 'History already hides them, so nobody sees them.' },
    'not',
    2,
  ),
]

/** A To-do whose link Ship cannot place beside this project. */
export const ELSEWHERE: Todo = todo(
  't-elsewhere',
  6,
  { ref: 'TRA-2', step: 'build' },
  'Team listings name a converted file by its old address',
  '',
  { to: 'later', why: '' },
)
