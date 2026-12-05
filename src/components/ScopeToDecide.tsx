import type { ReactNode } from 'react'
import { IconSquareCheck } from '@tabler/icons-react'
import { CollapsibleSection, Link, ListSection, ListTable, ListTableRow, MetaText, SectionHeader, WithTooltip, type ListTableColumn } from '@estiva-app/ui'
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
 * This draws and reads: Accept, Accept all and the other answers come with the issues after it.
 */

/** The issue a To-do came up in, when it is about one of this project's issues; none when it is about the project. */
export type FoundIn = { ref: string; title: string; href?: string } | undefined

export interface ScopeToDecideProps {
  read: ScopeRead & { retry: () => void }
  /** The To-do opened beside the list, by its id: a folded list holding it opens. */
  openId?: string
  /** Where a line opens: this project's Issues tab with the To-do beside it. */
  hrefOf: (d: string) => string
  /** The issue of this project a To-do is about, by that issue's id. */
  foundIn: (about: string) => FoundIn
  /** A project's title by its address, for "Add to <project>"; undefined when this reader does not hold it. */
  projectTitle: (address: string) => string | undefined
}

/** A suggestion in words, for the opened line (the story's panel): what it would do, as a sentence. */
export function placeSentence(place: TodoPlace, project: string, projectTitle: (address: string) => string | undefined): string {
  switch (place.to) {
    case 'issue':
      return `Make it an issue in ${place.project === project ? 'this project' : (projectTitle(place.project) ?? 'another project')}.`
    case 'new-project':
      return `Start a follow-up project, ${place.title}, with this as its first issue.`
    case 'keep':
      return 'Keep it for Later.'
    case 'turn-down':
      return 'Mark it Not doing.'
  }
}

/** A group's heading: the move, or that nobody has suggested one (Miky, SCO-5 kickoff: its own last group). */
function groupTitle(group: ScopeGroup, projectTitle: (address: string) => string | undefined): string {
  const { key } = group
  switch (key.to) {
    case 'here':
      return 'Add to this project'
    case 'project':
      return `Add to ${projectTitle(key.project) ?? 'another project'}`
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

/** One To-do as a list row: its title, Claude's reason under it while it waits, where it came up, and when. */
function TodoRow({ line, href, foundIn }: { line: ScopeLine; href: string; foundIn: ScopeToDecideProps['foundIn'] }) {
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
      data-todo={line.todo.d}
    />
  )
}

function Rows({ label, lines, headings, hrefOf, foundIn }: { label: string; lines: ScopeLine[]; headings: boolean; hrefOf: ScopeToDecideProps['hrefOf']; foundIn: ScopeToDecideProps['foundIn'] }) {
  return (
    <ListTable aria-label={label} nameLabel="To-do" columns={COLUMNS} headings={headings}>
      {lines.map((line) => (
        <TodoRow key={line.todo.address} line={line} href={hrefOf(line.todo.d)} foundIn={foundIn} />
      ))}
    </ListTable>
  )
}

function Section({ children }: { children: ReactNode }) {
  return <ListSection title="Scope to decide">{children}</ListSection>
}

/** A project's To-dos under its issues: Scope to decide grouped by Claude's suggestion, then Later and Not doing folded. */
export function ScopeToDecide({ read, openId, hrefOf, foundIn, projectTitle }: ScopeToDecideProps) {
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
  if (!waiting && !later.length && !not.length) return null
  const holds = (lines: ScopeLine[]) => (openId && lines.some((l) => l.todo.d === openId) ? { openFor: openId } : {})
  return (
    <div className="flex flex-col gap-6 pt-4" data-scope>
      <ListSection title="Scope to decide" count={waiting}>
        {waiting ? (
          // Grouped by Claude's suggestion (Miky, 4 Dec: "B, grouped list"); a line nobody suggested a place for sits last.
          <div className="flex flex-col gap-4">
            {decide.map((group, i) => (
              <div key={group.id} className="flex flex-col gap-1" data-group={group.id}>
                <SectionHeader title={groupTitle(group, projectTitle)} count={group.lines.length} look="quiet" hover="none" />
                <Rows label={groupTitle(group, projectTitle)} lines={group.lines} headings={i === 0} hrefOf={hrefOf} foundIn={foundIn} />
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
          <Rows label="Later" lines={later} headings={false} hrefOf={hrefOf} foundIn={foundIn} />
        </CollapsibleSection>
      )}
      {not.length > 0 && (
        <CollapsibleSection title="Not doing" count={not.length} defaultOpen={false} storageKey="ship-scope-not" {...holds(not)}>
          <Rows label="Not doing" lines={not} headings={false} hrefOf={hrefOf} foundIn={foundIn} />
        </CollapsibleSection>
      )}
    </div>
  )
}

/**
 * Where an opened To-do stands, for its column (the story's "A line opened", "Later", "Not doing"): waiting with the
 * suggestion and its reason, or kept or turned down by whom and when; its Details say where it was found and, once
 * answered, what was suggested. No answers here yet: they come with the issues after this one.
 */
export function todoStanding(
  line: ScopeLine,
  {
    project,
    projectTitle,
    foundIn,
    nameOf,
    pending = false,
  }: {
    project: string
    projectTitle: (address: string) => string | undefined
    foundIn: ScopeToDecideProps['foundIn']
    nameOf: (pubkey: string) => string
    /** The suggestions are still being read: say nothing about them yet. */
    pending?: boolean
  },
): TodoStanding {
  const { todo, suggestion } = line
  const said = (s: ScopeSuggestion) => `${placeSentence(s.place, project, projectTitle)}${s.reason ? ` ${s.reason}` : ''}`
  const by = todo.statusBy && todo.statusAt ? `By ${nameOf(todo.statusBy)} · ${agoOrDate(todo.statusAt)}` : undefined
  const body =
    line.place !== 'decide' ? (
      by && <span className="text-caption text-text-muted">{by}</span>
    ) : suggestion?.waiting ? (
      <span className="text-caption text-text-secondary">
        {nameOf(suggestion.by)} suggests: <span className="text-text-primary">{placeSentence(suggestion.place, project, projectTitle)}</span>
        {suggestion.reason ? ` ${suggestion.reason}` : ''}
      </span>
    ) : pending ? undefined : (
      // A declined or lapsed suggestion is not shown again (SCO-8's Decision), so this says none waits, not that none was made.
      <span className="text-caption text-text-secondary">No suggestion waits on it.</span>
    )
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
  return { place: line.place === 'later' || line.place === 'not' ? line.place : 'decide', body, ...(details.length ? { details } : {}) }
}
