import { useState, type ReactNode } from 'react'
import { IconDotsVertical, IconSquareCheck } from '@tabler/icons-react'
import { Button, CollapsibleSection, IconButton, Link, ListSection, ListTable, ListTableRow, Menu, MenuItem, MenuSeparator, MenuSub, MetaText, SectionHeader, WithTooltip, type ListTableColumn } from '@estiva-app/ui'
import { Select } from '@/components/ui/Select'
import { EmptyState } from '@/components/ui/EmptyState'
import { SkeletonList } from '@/components/ui/Skeleton'
import type { TodoStanding } from '@/components/JournalEntryColumn'
import { agoOrDate, day } from '@/lib/time'
import { linkTo } from '@/router'
import type { ScopeGroup, ScopeLine, ScopeRead, ScopeSuggestion } from '@/api/useScope'
import type { TodoPlace } from '@estiva-app/interop'

/**
 * Scope to decide (SCO-5; the approved story Prototype/Scope to decide, "B, grouped list", Miky 4 Dec): under a
 * project's issues, the To-dos nobody has answered, grouped by the move Claude suggests, newest first in each group;
 * then Later and Not doing, folded with their counts. Nothing at all while the project has no To-dos. A line opens
 * beside the list, as a Journal entry does.
 *
 * Later, Not doing, Done and Put back are answered here (SCO-6), Make it an issue (SCO-7), and Accept on a waiting line
 * and Accept all on a group of two or more (SCO-8).
 */

/** The issue a To-do came up in, when it is about one of this project's issues; none when it is about the project. */
export type FoundIn = { ref: string; title: string; href?: string } | undefined

export interface ScopeToDecideProps {
  read: ScopeRead & { retry: () => void }
  /** To-dos suggested from a page (HIGH-6), waiting first with Add and ✕, and how many. */
  suggested?: ReactNode
  suggestedCount?: number
  /** The To-do opened beside the list, by its id: a folded list holding it opens. */
  openId?: string
  /** Where a line opens: this project's Issues tab with the To-do beside it. */
  hrefOf: (d: string) => string
  /** The issue of this project a To-do is about, by that issue's id. */
  foundIn: (about: string) => FoundIn
  /** A project's title by its address, for "Add to <project>"; undefined when this reader does not hold it. */
  projectTitle: (address: string) => string | undefined
  /** A milestone of a project by its id, as the plan numbers it ("3. Ship reads it"); undefined when it lists none such. */
  milestoneLabel?: MilestoneLabel
  /** The answers you may give (SCO-6); absent where nobody may write. */
  answers?: TodoAnswers
}

/** A project's milestone by its id, numbered as its plan numbers it, for "Into 3. …" (ISSU-6). */
export type MilestoneLabel = (project: string, id: string) => string | undefined

/** A person's answer to a To-do from Ship (SCO-6): keep it for Later, mark it Not doing or Done, or put it back. */
export type TodoMove = 'later' | 'not' | 'done' | 'back'

/** What a person may do to the To-dos here; absent where nobody may write (a deleted or archived project). */
export interface TodoAnswers {
  answer: (line: ScopeLine, move: TodoMove) => void
  /** Accept (SCO-8): each line put where the suggestion waiting on it says, signed as you; Accept all gives a group. */
  accept: (lines: ScopeLine[]) => void
  /**
   * Make it an issue (SCO-7): in this project, another of the team's (`projects`, the issue page's Project picker
   * limited to the team, since a convert never changes a file's team), or a new one from Ship's New project dialog.
   */
  issue?: {
    here: { addr: string; title: string }
    projects: { value: string; label: string }[]
    /**
     * A project's milestones as its plan numbers them, `value` their id (ISSU-6): the Milestone picker beside the
     * Project one, No milestone last; empty for a project with none, which shows no picker.
     */
    milestones: (project: string) => { value: string; label: string }[]
    /** In `project`, and in its milestone `milestone` when one is named (`''` or absent: in none). */
    make: (line: ScopeLine, project: string, milestone?: string) => void
    /** New project… opens the dialog, with the name Claude suggested for a follow-up project when there is one. */
    makeInNew: (line: ScopeLine, title?: string) => void
  }
  /** A move is out for this To-do (by its address): its buttons wait until the read that shows it. */
  busy: (address: string) => boolean
}

/**
 * The status a move writes (record a-to-do-stays-a-simple-to-do…: Later is Open, Not doing Rejected, Done Resolved, put
 * back Proposed), and how it answers the suggestion waiting on the To-do: the very move it proposes accepts it (keeping
 * one Claude suggested keeping is that suggestion's yes), and any other answer names it as passed over, so the no is
 * signed and kept rather than read as unseen (record a-suggestion-is-a-signed-statement…).
 */
export function moveOf(line: ScopeLine, move: TodoMove): { status: string; answers?: { suggestion: string; marker: 'accepts' | 'declines' } } {
  const status = { later: 'open', not: 'rejected', done: 'resolved', back: 'proposed' }[move]
  const waiting = line.place === 'decide' && line.suggestion?.waiting ? line.suggestion : undefined
  if (!waiting) return { status }
  const same = (move === 'later' && waiting.place.to === 'keep') || (move === 'not' && waiting.place.to === 'turn-down')
  return { status, answers: { suggestion: waiting.id, marker: same ? 'accepts' : 'declines' } }
}

/** A suggestion in words, for the opened line (the story's panel): what it would do, as a sentence. */
export function placeSentence(place: TodoPlace, project: string, projectTitle: (address: string) => string | undefined, milestoneLabel?: MilestoneLabel): string {
  switch (place.to) {
    case 'issue': {
      const other = place.project === project ? undefined : (projectTitle(place.project) ?? 'another project')
      if (place.milestone) {
        // Whose milestone it is, when it is another project's (product pre-review, ISSU-6 kickoff).
        const milestone = milestoneLabel?.(place.project, place.milestone) ?? 'a milestone removed since'
        return `Make it an issue in ${other ? `${other}, ` : ''}${milestone}.`
      }
      return `Make it an issue in ${other ?? 'this project'}.`
    }
    case 'new-project':
      return `Start a follow-up project, ${place.title}, with this as its first issue.`
    case 'keep':
      return 'Keep it for Later.'
    case 'turn-down':
      return 'Mark it Not doing.'
  }
}

/** A group's heading: the move, or that nobody has suggested one (Miky, SCO-5 kickoff: its own last group). */
function groupTitle(group: ScopeGroup, projectTitle: (address: string) => string | undefined, milestoneLabel?: MilestoneLabel): string {
  const { key } = group
  // Into a milestone (story 1): "Into 3. …" for this project's, "Into <project> · 3. …" for another's.
  const into = (project: string, id: string) => milestoneLabel?.(project, id) ?? 'a milestone removed since'
  switch (key.to) {
    case 'here':
      return key.milestone ? `Into ${into(key.project, key.milestone)}` : 'Add to this project'
    case 'project':
      return key.milestone ? `Into ${projectTitle(key.project) ?? 'another project'} · ${into(key.project, key.milestone)}` : `Add to ${projectTitle(key.project) ?? 'another project'}`
    case 'removed':
      return 'Into a milestone removed since'
    case 'new-project':
      return `Add to a new project: ${key.title}`
    case 'keep':
      return 'Keep for Later'
    case 'turn-down':
      return 'Mark Not doing'
    case 'none':
      return 'No suggestion'
  }
}

const COLUMNS: ListTableColumn[] = [
  { label: 'Found in', width: 'small' },
  { label: 'Raised', width: 'medium' },
]

/** Where it came up, short, as an issue's ref reads in a list; hover says the rest (Miky, 18 Nov: "concise and clear"). */
function FoundCell({ line, foundIn }: { line: ScopeLine; foundIn: ScopeToDecideProps['foundIn'] }) {
  const found = foundIn(line.todo.about)
  if (!found) return <span />
  return (
    <WithTooltip label={`Found in ${found.ref}${found.title ? `: ${found.title}` : ''} · ${day(line.todo.createdAt)}`}>
      <span>
        <MetaText tone="muted">{found.ref}</MetaText>
      </span>
    </WithTooltip>
  )
}

/**
 * Make it an issue in this project, from an answered line's ⋮: one row while the project has no milestones, else a
 * submenu asking which, No milestone last (story 1's LineMenu; ISSU-6).
 */
function MakeIssueItem({ line, issue }: { line: ScopeLine; issue: NonNullable<TodoAnswers['issue']> }) {
  const { here } = issue
  const milestones = issue.milestones(here.addr)
  if (!milestones.length) return <MenuItem label="Make it an issue" description={`In ${here.title}`} onClick={() => issue.make(line, here.addr)} />
  return (
    <MenuSub label="Make it an issue in">
      {milestones.map((m) => (
        <MenuItem key={m.value} label={m.label} onClick={() => issue.make(line, here.addr, m.value)} />
      ))}
      <MenuSeparator />
      <MenuItem label={NO_MILESTONE} onClick={() => issue.make(line, here.addr, '')} />
    </MenuSub>
  )
}

const NO_MILESTONE = 'No milestone'

/**
 * An answered line's ⋮ (the story's LineMenu, stories 3 and 4): Make it an issue in this project (SCO-7; another
 * project is picked in the opened line), Done for a kept one, and Put back, for a person who already knows.
 */
function LineMenu({ line, answers }: { line: ScopeLine; answers: TodoAnswers }) {
  const title = line.todo.title || 'Untitled To-do'
  return (
    <Menu
      align="right"
      trigger={
        <IconButton variant="muted" tooltip="Answer" aria-label={`Answer “${title}”`} disabled={answers.busy(line.todo.address)}>
          <IconDotsVertical size={16} stroke={1.5} />
        </IconButton>
      }
    >
      {answers.issue && <MakeIssueItem line={line} issue={answers.issue} />}
      {line.place === 'later' && <MenuItem label="Done" onClick={() => answers.answer(line, 'done')} />}
      {(answers.issue || line.place === 'later') && <MenuSeparator />}
      <MenuItem label="Put back" description="To Scope to decide" onClick={() => answers.answer(line, 'back')} />
    </Menu>
  )
}

/** Accept, or Accept all: puts each line where its suggestion says, signed as you; it waits while any of them is out. */
function AcceptButton({ lines, answers, label, variant }: { lines: ScopeLine[]; answers: TodoAnswers; label: string; variant: 'primary' | 'outlined' }) {
  return (
    <Button size="small" variant={variant} disabled={lines.some((l) => answers.busy(l.todo.address))} onClick={() => answers.accept(lines)}>
      {label}
    </Button>
  )
}

/** One To-do as a list row: its title, Claude's reason under it while it waits, where it came up, and when. */
function TodoRow({ line, href, foundIn, answers }: { line: ScopeLine; href: string; foundIn: ScopeToDecideProps['foundIn']; answers?: TodoAnswers }) {
  const reason: ScopeSuggestion | undefined = line.place === 'decide' && line.suggestion?.waiting ? line.suggestion : undefined
  return (
    <ListTableRow
      {...linkTo(href)}
      label={line.todo.title || 'Untitled To-do'}
      // Its kind before its name, as every list row has it: the To-do's own icon, which Katerina judges.
      icon={<IconSquareCheck size={16} stroke={1.5} className="text-text-muted" aria-hidden />}
      {...(reason?.reason ? { description: reason.reason } : {})}
      cells={[
        <FoundCell key="found" line={line} foundIn={foundIn} />,
        <MetaText key="at" tone="muted">
          {agoOrDate(line.todo.createdAt)}
        </MetaText>,
      ]}
      // Answered: its ⋮. Waiting with a suggestion: Accept, the line's one primary button (story 1); another answer is a
      // click on the line away.
      {...(answers && line.place !== 'decide' ? { end: <LineMenu line={line} answers={answers} /> } : {})}
      {...(answers && reason ? { end: <AcceptButton lines={[line]} answers={answers} label="Accept" variant="primary" /> } : {})}
      data-todo={line.todo.d}
    />
  )
}

function Rows({
  label,
  lines,
  headings,
  hrefOf,
  foundIn,
  answers,
}: {
  label: string
  lines: ScopeLine[]
  headings: boolean
  hrefOf: ScopeToDecideProps['hrefOf']
  foundIn: ScopeToDecideProps['foundIn']
  /** Given where you may answer: an answered row ends in its ⋮, a waiting one with a suggestion in Accept. */
  answers?: TodoAnswers
}) {
  return (
    <ListTable aria-label={label} nameLabel="To-do" columns={COLUMNS} headings={headings} {...(answers ? { end: true } : {})}>
      {lines.map((line) => (
        <TodoRow key={line.todo.address} line={line} href={hrefOf(line.todo.d)} foundIn={foundIn} {...(answers ? { answers } : {})} />
      ))}
    </ListTable>
  )
}

function Section({ children }: { children: ReactNode }) {
  return <ListSection title="Scope to decide">{children}</ListSection>
}

/** A group whose lines are offered for accept: one a suggestion still waits on. */
const offered = (group: ScopeGroup) => group.key.to !== 'none' && group.key.to !== 'removed'

/** A project's To-dos under its issues: Scope to decide grouped by Claude's suggestion, then Later and Not doing folded. */
export function ScopeToDecide({ read, openId, hrefOf, foundIn, projectTitle, milestoneLabel, answers, suggested, suggestedCount = 0 }: ScopeToDecideProps) {
  if (read.state === 'idle') return null
  if (read.state === 'loading')
    return (
      <div className="flex flex-col gap-6 pt-4" data-scope>
        <Section>
          <SkeletonList rows={3} />
        </Section>
      </div>
    )
  if (read.state === 'error')
    return (
      <div className="flex flex-col gap-6 pt-4" data-scope>
        <Section>
          <div className="px-2">
            <EmptyState scope="section" message="The To-dos didn’t load." action={{ label: 'Try again', onClick: read.retry }} />
          </div>
        </Section>
      </div>
    )
  const { decide, later, not } = read.lists
  const waiting = decide.reduce((n, group) => n + group.lines.length, 0)
  if (!waiting && !suggestedCount && !later.length && !not.length) return null
  const holds = (lines: ScopeLine[]) => (openId && lines.some((l) => l.todo.d === openId) ? { openFor: openId } : {})
  return (
    <div className="flex flex-col gap-6 pt-4" data-scope>
      <ListSection title="Scope to decide" count={waiting + suggestedCount}>
        {waiting || suggestedCount ? (
          // Grouped by Claude's suggestion (Miky, 4 Dec: "B, grouped list"); a line nobody suggested a place for sits last.
          // A To-do suggested from a page waits first, in place (HIGH-6; Miky 10 Dec).
          <div className="flex flex-col gap-4">
            {suggested}
            {decide.map((group, i) => (
              <div key={group.id} className="flex flex-col gap-1" data-group={group.id}>
                <SectionHeader
                  title={groupTitle(group, projectTitle, milestoneLabel)}
                  count={group.lines.length}
                  look="quiet"
                  hover="none"
                  // Accept all on a group of two or more (story 1): one answer per To-do, each signed as you. None where
                  // nothing waits: no suggestion, or one into a milestone removed since (story 9).
                  {...(answers && offered(group) && group.lines.length > 1
                    ? { trailing: <AcceptButton lines={group.lines} answers={answers} label="Accept all" variant="outlined" /> }
                    : {})}
                />
                <Rows
                  label={groupTitle(group, projectTitle, milestoneLabel)}
                  lines={group.lines}
                  headings={i === 0}
                  hrefOf={hrefOf}
                  foundIn={foundIn}
                  {...(answers && offered(group) ? { answers } : {})}
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="px-2">
            <EmptyState scope="section" message="Nothing to decide." />
          </div>
        )}
      </ListSection>
      {later.length > 0 && (
        <CollapsibleSection title="Later" count={later.length} defaultOpen={false} storageKey="ship-scope-later" {...holds(later)}>
          <Rows label="Later" lines={later} headings={false} hrefOf={hrefOf} foundIn={foundIn} {...(answers ? { answers } : {})} />
        </CollapsibleSection>
      )}
      {not.length > 0 && (
        <CollapsibleSection title="Not doing" count={not.length} defaultOpen={false} storageKey="ship-scope-not" {...holds(not)}>
          <Rows label="Not doing" lines={not} headings={false} hrefOf={hrefOf} foundIn={foundIn} {...(answers ? { answers } : {})} />
        </CollapsibleSection>
      )}
    </div>
  )
}

/**
 * Where an opened To-do stands, for its column (the story's "A line opened", "Later", "Not doing"): waiting with the
 * suggestion and its reason, or kept or turned down by whom and when; its Details say where it was found and, once
 * answered, what was suggested; and, given `answers`, the buttons under its notice (SCO-6).
 */
export function todoStanding(
  line: ScopeLine,
  {
    project,
    projectTitle,
    milestoneLabel,
    foundIn,
    nameOf,
    pending = false,
    answers,
  }: {
    project: string
    projectTitle: (address: string) => string | undefined
    milestoneLabel?: MilestoneLabel
    foundIn: ScopeToDecideProps['foundIn']
    nameOf: (pubkey: string) => string
    /** The suggestions are still being read: say nothing about them yet. */
    pending?: boolean
    /** The answers you may give (SCO-6); absent where nobody may write. */
    answers?: TodoAnswers
  },
): TodoStanding {
  const { todo, suggestion } = line
  const said = (s: ScopeSuggestion) => `${placeSentence(s.place, project, projectTitle, milestoneLabel)}${s.reason ? ` ${s.reason}` : ''}`
  const by = todo.statusBy && todo.statusAt ? `By ${nameOf(todo.statusBy)} · ${agoOrDate(todo.statusAt)}` : undefined
  // Put back, it says who did, as every answer does (story 6). Only a change sets statusBy: a new To-do has none.
  const putBack = line.place === 'decide' && todo.status === 'proposed' && by ? <span className="text-caption text-text-muted">{by.replace(/^By/, 'Put back by')}</span> : undefined
  const waiting =
    suggestion?.waiting ? (
      <span className="text-caption text-text-secondary">
        {nameOf(suggestion.by)} suggests: <span className="text-text-primary">{placeSentence(suggestion.place, project, projectTitle, milestoneLabel)}</span>
        {suggestion.reason ? ` ${suggestion.reason}` : ''}
      </span>
    ) : pending ? undefined : suggestion?.milestoneRemoved ? (
      // Paused, not over (ISSU-6, story 9): it says why there is no Accept, and comes back if the milestone is put back.
      <span className="text-caption text-text-secondary">
        {nameOf(suggestion.by)} suggested a milestone that has been removed since.{suggestion.reason ? ` ${suggestion.reason}` : ''}
      </span>
    ) : (
      // A declined or lapsed suggestion is not shown again (SCO-8's Decision), so this says none waits, not that none was made.
      <span className="text-caption text-text-secondary">No suggestion waits on it.</span>
    )
  const body =
    line.place !== 'decide' ? (
      by && <span className="text-caption text-text-muted">{by}</span>
    ) : waiting || putBack ? (
      <>
        {waiting}
        {putBack}
      </>
    ) : undefined
  const found = foundIn(todo.about)
  const details = [
    // Found in links to the issue, with where it came up (the To-do's why) under it, as story 2 draws it.
    ...(found || todo.why
      ? [
          {
            label: 'Found in',
            value: (
              <span className="flex flex-col">
                {found &&
                  (found.href ? (
                    <Link variant="underlined" {...linkTo(found.href)}>{`${found.ref}${found.title ? ` · ${found.title}` : ''}`}</Link>
                  ) : (
                    `${found.ref}${found.title ? ` · ${found.title}` : ''}`
                  ))}
                {todo.why && <span className="text-text-muted">{todo.why}</span>}
              </span>
            ),
          },
        ]
      : []),
    // Answered: what was suggested stays on record (record a-suggestion-is-a-signed-statement…).
    ...(line.place !== 'decide' && suggestion ? [{ label: `${nameOf(suggestion.by)} suggested`, value: said(suggestion) }] : []),
  ]
  const actions = answers ? <TodoButtons line={line} answers={answers} /> : undefined
  return { place: line.place, body, ...(actions ? { actions } : {}), ...(details.length ? { details } : {}) }
}

/**
 * The answers under an opened To-do's notice (stories 2–5): Later and Not doing while it waits; Done and Put back once
 * kept; Put back once turned down; Undo once done, which keeps it again. While a suggestion waits, Accept comes first
 * and Later or Not doing hides when it is the move suggested, since Accept is that answer (SCO-8).
 */
function TodoButtons({ line, answers }: { line: ScopeLine; answers: TodoAnswers }) {
  const busy = answers.busy(line.todo.address)
  const button = (move: TodoMove, label: string, variant: 'outlined' | 'muted') => (
    <Button key={move} size="small" variant={variant} disabled={busy} onClick={() => answers.answer(line, move)}>
      {label}
    </Button>
  )
  // Make it an issue first, on its own line: the picker starts where Claude would put it, else in this project (story 2).
  const make = answers.issue && line.place !== 'done' ? <MakeIssue key={`issue-${line.todo.address}`} line={line} issue={answers.issue} busy={busy} /> : undefined
  switch (line.place) {
    case 'decide': {
      // Accept first, then the other answers (story 2); Later or Not doing hides when it is the very move suggested.
      const waiting = line.suggestion?.waiting ? line.suggestion.place.to : undefined
      const accept = waiting
        ? [
            <AcceptButton key="accept" lines={[line]} answers={answers} label="Accept" variant="primary" />,
            <span key="or" className="w-full pt-1">
              <MetaText tone="muted">Or</MetaText>
            </span>,
          ]
        : []
      return [...accept, make, waiting !== 'keep' && button('later', 'Later', 'outlined'), waiting !== 'turn-down' && button('not', 'Not doing', 'outlined')]
    }
    case 'later':
      return [make, button('done', 'Done', 'outlined'), button('back', 'Put back', 'muted')]
    case 'not':
      return [make, button('back', 'Put back', 'muted')]
    case 'done':
      return button('later', 'Undo', 'muted')
  }
}

const NEW_PROJECT = '__new'
const SUGGESTED_PROJECT = '__new-suggested'

/**
 * Make it an issue, in [project] (SCO-7; the approved story's MakeIssue): the issue page's Project picker, limited to
 * the team, with New project… last, which opens Ship's own New project dialog. It starts on the project Claude
 * suggested when that suggestion waits, else on this project; a follow-up project Claude suggested is listed by its
 * name, and making it an issue there opens the dialog with that name (story 7b).
 */
function MakeIssue({ line, issue, busy }: { line: ScopeLine; issue: NonNullable<TodoAnswers['issue']>; busy: boolean }) {
  const waiting = line.place === 'decide' && line.suggestion?.waiting ? line.suggestion.place : undefined
  const suggested = waiting?.to === 'issue' && issue.projects.some((p) => p.value === waiting.project) ? waiting.project : undefined
  const followUp = waiting?.to === 'new-project' ? waiting.title : undefined
  const [project, setProject] = useState(suggested ?? (followUp ? SUGGESTED_PROJECT : issue.here.addr))
  // Which milestone of that project (ISSU-6): the one Claude suggested while its project is picked, else No milestone;
  // changing the project starts it again there, so a milestone of the project left behind is never written.
  const startOn = (on: string) => {
    const offered = issue.milestones(on)
    return waiting?.to === 'issue' && waiting.project === on && waiting.milestone && offered.some((m) => m.value === waiting.milestone) ? waiting.milestone : NONE
  }
  const [milestone, setMilestone] = useState(() => startOn(project))
  // A suggestion read after the line opened sets where both pickers start, until the person picks: their pick is
  // never replaced under them (ISSU-6 production check, 8 Dec: one read late reset a pick made before it).
  // The start is computed from what is read now (the suggestion, the projects and their milestones, any of which can
  // land late); a pick no longer offered (an answer took the suggestion away, a project left the list) starts again.
  const [touched, setTouched] = useState(false)
  const startProject = suggested ?? (followUp ? SUGGESTED_PROJECT : issue.here.addr)
  const startMilestone = startOn(startProject)
  const offered = project === SUGGESTED_PROJECT ? !!followUp : project === issue.here.addr || issue.projects.some((p) => p.value === project)
  if ((!touched && (project !== startProject || milestone !== startMilestone)) || (touched && !offered)) {
    setTouched(false)
    setProject(startProject)
    setMilestone(startMilestone)
  }
  const milestones = project === SUGGESTED_PROJECT ? [] : issue.milestones(project)
  const pickProject = (value: string) => {
    if (value === NEW_PROJECT) return issue.makeInNew(line)
    setTouched(true)
    setProject(value)
    setMilestone(startOn(value))
  }
  const pickMilestone = (value: string) => {
    setTouched(true)
    setMilestone(value)
  }
  const make = () => (project === SUGGESTED_PROJECT ? issue.makeInNew(line, followUp) : issue.make(line, project, milestones.some((m) => m.value === milestone) ? milestone : ''))
  return (
    <span className="flex w-full min-w-0 items-center gap-2">
      <span className="flex shrink-0">
        <Button size="small" variant="outlined" disabled={busy} onClick={make}>
          Make it an issue
        </Button>
      </span>
      <MetaText tone="muted">in</MetaText>
      <span className="min-w-0 flex-1">
        <Select
          size="small"
          fill="wash"
          value={project}
          onChange={pickProject}
          ariaLabel="Project"
          disabled={busy}
          options={[
            ...issue.projects,
            ...(followUp ? [{ value: SUGGESTED_PROJECT, label: `New project: ${followUp}` }] : []),
            { value: NEW_PROJECT, label: 'New project…' },
          ]}
        />
      </span>
      {/* The issue page's Milestone picker (ISSU-5): the project's milestones in plan order, No milestone last. */}
      {milestones.length > 0 && (
        <span className="min-w-0 flex-1">
          <Select
            size="small"
            fill="wash"
            value={milestone}
            onChange={pickMilestone}
            ariaLabel="Milestone"
            disabled={busy}
            options={[...milestones, { value: NONE, label: NO_MILESTONE }]}
          />
        </span>
      )}
    </span>
  )
}

/** The Milestone picker's No milestone: a value no milestone id takes. */
const NONE = '__none'

/**
 * How making it an issue in `project` answers the suggestion waiting on it (SCO-7), as Later and Not doing do (SCO-6):
 * its yes when it proposed this very project, else a different answer that passes it over.
 */
export function issueAnswerOf(
  line: ScopeLine,
  project: { addr: string; title: string },
  milestone = '',
): { suggestion: string; marker: 'accepts' | 'declines' } | undefined {
  const waiting = line.place === 'decide' && line.suggestion?.waiting ? line.suggestion : undefined
  if (!waiting) return undefined
  // Its yes when the change does everything it named (ISSU-6, as interop's accept reads it): its project, and the very
  // milestone when it named one. A milestone picked where it named none fills it in; another milestone, or none, is no.
  // A follow-up project made with the name Claude suggested is that suggestion's yes too (story 7b).
  const same =
    (waiting.place.to === 'issue' && waiting.place.project === project.addr && (!waiting.place.milestone || waiting.place.milestone === milestone)) ||
    (waiting.place.to === 'new-project' && waiting.place.title.trim() === project.title.trim())
  return { suggestion: waiting.id, marker: same ? 'accepts' : 'declines' }
}
