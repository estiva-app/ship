/**
 * Prototype (concept/scope-to-decide): a project's To-dos under its issues, and one opened beside them.
 *
 * Scope to decide lists the To-dos nobody has answered, newest first; Later and Not doing are the kept and the turned-down
 * ones, folded (record a-to-do-stays-a-simple-to-do…: Later and Not doing are Ship's names for Open and Rejected). A
 * line opens beside the list as a Journal entry does; its answers are there, and in the line's ⋮.
 */
import { useState, type ReactNode } from 'react'
import { IconCircleCheck, IconCircleX, IconClock, IconDotsVertical, IconHourglass, IconLink, IconSquareCheck, IconX } from '@tabler/icons-react'
import {
  Button,
  Card,
  Chip,
  CollapsibleSection,
  Divider,
  IconButton,
  Link,
  ListSection,
  ListTable,
  ListTableRow,
  Menu,
  MenuItem,
  MenuSeparator,
  MetaText,
  Property,
  SectionHeader,
  WithTooltip,
  type ListTableColumn,
} from '@estiva-app/ui'
import { EmptyState } from '@/components/ui/EmptyState'
import { SkeletonList } from '@/components/ui/Skeleton'
import { Select } from '@/components/ui/Select'
import { ShipRichText } from '@/components/ui/ShipRichText'
import { History } from '@/components/History'
import { agoOrDate, day } from '@/lib/time'
import { ATO_ISSUES, THIS_PROJECT, TEAM_PROJECTS, nameOf, projectLabel, type Found, type Pick, type Todo } from './fixtures'

/** What a person does to a To-do: each is one change, signed as them. */
export type Answer = { to: 'issue'; project: string } | { to: 'later' | 'not' | 'done' | 'back' }

const STEP: Record<Found['step'], string> = { kickoff: 'kicking off', build: 'building', landing: 'landing', closing: 'closing the project at' }

/** Claude's pick, as the sentence its note says: read, never pressed (Miky, 3 December: "A sentence, for now"). */
export function pickSentence(pick: Pick): string {
  const where = pick.to === 'issue' ? `make it an issue${pick.project ? ` in ${projectLabel(pick.project)}` : ''}` : pick.to === 'later' ? 'keep it for Later' : 'mark it Not doing'
  return `Claude would ${where}: ${pick.why}`
}

/** Claude's pick as the answer Accept gives (Miky, 3 December, second look: scope is decided on the Issues tab, and the sentence-only pick was temporary). */
export const acceptOf = (pick: Pick): Answer => (pick.to === 'issue' ? { to: 'issue', project: pick.project ?? THIS_PROJECT.value } : { to: pick.to })

/** Accept: puts the line where Claude suggested, signed as you. */
const Accept = ({ todo, onAnswer }: { todo: Todo; onAnswer: (answer: Answer) => void }) => (
  <Button size="small" variant="primary" onClick={() => onAnswer(acceptOf(todo.pick))}>
    Accept
  </Button>
)

/** Where it came up, said whole: for a tooltip and the panel's Details. */
const foundTitle = (found: Found) => ATO_ISSUES.find((i) => i.ref === found.ref)?.title
const foundSaid = (found: Found) => {
  const title = foundTitle(found)
  return `Found while ${STEP[found.step]} ${found.ref}${title ? `: ${title}` : ''}${found.pr ? ` (${found.pr})` : ''}`
}

/** The issue it came up in, short, as an issue's ref reads in the list; hover says the rest (Miky, 18 November: "concise and clear"). */
function FoundIn({ todo }: { todo: Todo }) {
  return (
    <WithTooltip label={`${foundSaid(todo.found)} · ${day(todo.at)}`}>
      <span>
        <MetaText tone="muted">{todo.found.ref}</MetaText>
      </span>
    </WithTooltip>
  )
}

/** The line's ⋮: the same answers its panel gives, for a person who already knows. */
function LineMenu({ todo, onAnswer }: { todo: Todo; onAnswer: (answer: Answer) => void }) {
  const toIssue = () => onAnswer({ to: 'issue', project: THIS_PROJECT.value })
  return (
    <Menu
      align="right"
      trigger={
        <IconButton variant="muted" tooltip="Answer" aria-label={`Answer “${todo.title}”`}>
          <IconDotsVertical size={16} stroke={1.5} />
        </IconButton>
      }
    >
      <MenuItem label="Make it an issue" description={`In ${THIS_PROJECT.label}`} onClick={toIssue} />
      {todo.place === 'decide' && (
        <>
          <MenuItem label="Later" onClick={() => onAnswer({ to: 'later' })} />
          <MenuItem label="Not doing" onClick={() => onAnswer({ to: 'not' })} />
        </>
      )}
      {todo.place === 'later' && <MenuItem label="Done" onClick={() => onAnswer({ to: 'done' })} />}
      {(todo.place === 'later' || todo.place === 'not') && (
        <>
          <MenuSeparator />
          <MenuItem label="Put back" description="To Scope to decide" onClick={() => onAnswer({ to: 'back' })} />
        </>
      )}
    </Menu>
  )
}

const COLUMNS: ListTableColumn[] = [
  { label: 'Found in', width: 'small' },
  { label: 'Raised', width: 'medium' },
]

/** One To-do as a list row: its title, Claude's pick under it while it waits, where it came up, when, and its ⋮. */
function TodoRow({ todo, onOpen, onAnswer }: { todo: Todo; onOpen: () => void; onAnswer: (answer: Answer) => void }) {
  return (
    <ListTableRow
      href={`#/todo/${todo.id}`}
      onClick={(event) => (event.preventDefault(), onOpen())}
      label={todo.title}
      // Its kind before its name, as every list row has it: the To-do's own icon, which Katerina judges.
      icon={<IconSquareCheck size={16} stroke={1.5} className="text-text-muted" aria-hidden />}
      {...(todo.place === 'decide' ? { description: pickSentence(todo.pick) } : {})}
      cells={[<FoundIn key="found" todo={todo} />, <MetaText key="at" tone="muted">{agoOrDate(todo.at)}</MetaText>]}
      // Waiting: Accept takes Claude's pick; another answer is a click on the line away. Answered: its ⋮.
      end={todo.place === 'decide' ? <Accept todo={todo} onAnswer={onAnswer} /> : <LineMenu todo={todo} onAnswer={onAnswer} />}
      data-todo={todo.id}
    />
  )
}

function Rows({ label, todos, onOpen, onAnswer, headings = true }: { label: string; todos: Todo[]; onOpen: (id: string) => void; onAnswer: (id: string, answer: Answer) => void; headings?: boolean }) {
  return (
    <ListTable aria-label={label} nameLabel="To-do" columns={COLUMNS} headings={headings} end>
      {todos.map((todo) => (
        <TodoRow key={todo.id} todo={todo} onOpen={() => onOpen(todo.id)} onAnswer={(answer) => onAnswer(todo.id, answer)} />
      ))}
    </ListTable>
  )
}

export type ScopeRead = 'ready' | 'loading' | 'failed'

/**
 * Under a project's issues: Scope to decide, then Later and Not doing folded with their counts. Nothing at all while the
 * project has no To-dos. A folded list opens by itself when the To-do opened beside it is in it.
 */
export function ScopeLists({ todos, read = 'ready', openId, onOpen, onAnswer, onRetry }: { todos: Todo[]; read?: ScopeRead; openId?: string; onOpen: (id: string) => void; onAnswer: (id: string, answer: Answer) => void; onRetry?: () => void }) {
  const newestFirst = [...todos].sort((a, b) => b.at - a.at)
  const decide = newestFirst.filter((t) => t.place === 'decide')
  const later = newestFirst.filter((t) => t.place === 'later')
  const not = newestFirst.filter((t) => t.place === 'not')
  if (read === 'ready' && !decide.length && !later.length && !not.length) return null
  const holds = (list: Todo[]) => (openId && list.some((t) => t.id === openId) ? { openFor: openId } : {})
  return (
    <div className="flex flex-col gap-6 pt-4" data-scope>
      {read === 'loading' ? (
        <ListSection title="Scope to decide">
          <SkeletonList rows={3} />
        </ListSection>
      ) : read === 'failed' ? (
        <ListSection title="Scope to decide">
          <div className="px-2">
            <EmptyState scope="section" message="The To-dos didn’t load." {...(onRetry ? { action: { label: 'Try again', onClick: onRetry } } : {})} />
          </div>
        </ListSection>
      ) : (
        <ListSection title="Scope to decide" count={decide.length}>
          {decide.length ? (
            <Rows label="Scope to decide" todos={decide} onOpen={onOpen} onAnswer={onAnswer} />
          ) : (
            <div className="px-2">
              <EmptyState scope="section" message="Nothing to decide." />
            </div>
          )}
        </ListSection>
      )}
      {read === 'ready' && later.length > 0 && (
        <CollapsibleSection title="Later" count={later.length} defaultOpen={false} storageKey="concept-scope-later" {...holds(later)}>
          <Rows label="Later" todos={later} onOpen={onOpen} onAnswer={onAnswer} headings={false} />
        </CollapsibleSection>
      )}
      {read === 'ready' && not.length > 0 && (
        <CollapsibleSection title="Not doing" count={not.length} defaultOpen={false} storageKey="concept-scope-not" {...holds(not)}>
          <Rows label="Not doing" todos={not} onOpen={onOpen} onAnswer={onAnswer} headings={false} />
        </CollapsibleSection>
      )}
    </div>
  )
}

/** The Journal's notice (JournalEntryColumn's), its answers under it rather than beside: three do not fit a 384px line. */
function Notice({ icon, title, children, actions }: { icon: ReactNode; title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <Card fill="inset" className="flex flex-col gap-3 p-3">
      <span className="flex items-start gap-3">
        <span className="mt-0.5 flex shrink-0 text-text-muted">{icon}</span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-body-2-strong text-text-primary">{title}</span>
          {children}
        </span>
      </span>
      {actions && <span className="flex flex-wrap items-center gap-2 pl-7">{actions}</span>}
    </Card>
  )
}

/** Make it an issue: in this project unless another of the team is picked (the issue page's Project picker, the team's projects only). */
function MakeIssue({ onAnswer, start = THIS_PROJECT.value }: { onAnswer: (answer: Answer) => void; start?: string }) {
  const [project, setProject] = useState(start)
  return (
    <span className="flex w-full min-w-0 items-center gap-2">
      <span className="flex shrink-0">
        <Button size="small" variant="outlined" onClick={() => onAnswer({ to: 'issue', project })}>
          Make it an issue
        </Button>
      </span>
      <MetaText tone="muted">in</MetaText>
      <Select size="small" fill="wash" className="min-w-0 flex-1" value={project} onChange={setProject} ariaLabel="Project" options={TEAM_PROJECTS} />
    </span>
  )
}

const byLine = (todo: Todo) => (todo.by && todo.byAt ? `By ${nameOf(todo.by)} · ${agoOrDate(todo.byAt)}` : undefined)

/** Where the To-do stands, and what can be done to it from here. */
function Standing({ todo, onAnswer }: { todo: Todo; onAnswer: (answer: Answer) => void }) {
  const by = byLine(todo)
  const said = by && <span className="text-caption text-text-muted">{by}</span>
  const putBack = (
    <Button size="small" variant="muted" onClick={() => onAnswer({ to: 'back' })}>
      Put back
    </Button>
  )
  switch (todo.place) {
    case 'decide':
      return (
        <Notice
          icon={<IconHourglass size={16} stroke={1.5} />}
          title="Waiting for your answer"
          actions={
            <>
              <Accept todo={todo} onAnswer={onAnswer} />
              {/* Or another answer: the picker starts where Claude would put it. */}
              <span className="w-full pt-1">
                <MetaText tone="muted">Or</MetaText>
              </span>
              <MakeIssue onAnswer={onAnswer} start={todo.pick.to === 'issue' ? (todo.pick.project ?? THIS_PROJECT.value) : THIS_PROJECT.value} />
              {todo.pick.to !== 'later' && (
                <Button size="small" variant="outlined" onClick={() => onAnswer({ to: 'later' })}>
                  Later
                </Button>
              )}
              {todo.pick.to !== 'not' && (
                <Button size="small" variant="outlined" onClick={() => onAnswer({ to: 'not' })}>
                  Not doing
                </Button>
              )}
            </>
          }
        >
          <span className="text-caption text-text-secondary">{pickSentence(todo.pick)}</span>
          {/* Put back, it says who did, as every answer does. */}
          {by && <span className="text-caption text-text-muted">{by.replace(/^By/, 'Put back by')}</span>}
        </Notice>
      )
    case 'later':
      return (
        <Notice
          icon={<IconClock size={16} stroke={1.5} />}
          title="Kept for Later"
          actions={
            <>
              <MakeIssue onAnswer={onAnswer} />
              <Button size="small" variant="outlined" onClick={() => onAnswer({ to: 'done' })}>
                Done
              </Button>
              {putBack}
            </>
          }
        >
          {said}
        </Notice>
      )
    case 'not':
      return (
        <Notice
          icon={<IconCircleX size={16} stroke={1.5} />}
          title="Not doing"
          actions={
            <>
              <MakeIssue onAnswer={onAnswer} />
              {putBack}
            </>
          }
        >
          {said}
        </Notice>
      )
    case 'done':
      return (
        <Notice
          icon={<IconCircleCheck size={16} stroke={1.5} />}
          title="Done"
          actions={
            <Button size="small" variant="muted" onClick={() => onAnswer({ to: 'later' })}>
              Undo
            </Button>
          }
        >
          {said}
        </Notice>
      )
    case 'issue':
      return (
        <Notice
          icon={<IconLink size={16} stroke={1.5} />}
          title={
            <>
              Now an issue, {todo.issue?.ref} in {projectLabel(todo.issue?.project ?? THIS_PROJECT.value)}
            </>
          }
          actions={
            <>
              <Button size="small" variant="outlined" onClick={() => undefined}>
                Open issue
              </Button>
              <Button size="small" variant="muted" onClick={() => onAnswer({ to: 'back' })}>
                Undo
              </Button>
            </>
          }
        >
          <span className="text-caption text-text-muted">Its link, its comments and its History go with it. {by}</span>
        </Notice>
      )
  }
}

/** The To-do's word, as the Journal's chip draws it: Katerina judges this icon (a ticked box reads as done). */
export const TodoChip = () => <Chip type="info" size="small" leadingIcon={<IconSquareCheck size={10} stroke={2} />} label="To-do" className="shrink-0" />

const Close = ({ onClose }: { onClose: () => void }) => (
  <IconButton variant="muted" tooltip="Close" aria-label="Close" onClick={onClose}>
    <IconX size={16} stroke={1.5} />
  </IconButton>
)

export type ConversationFrame = (frame: { title: ReactNode; actions: ReactNode; lead: ReactNode; empty: string }) => ReactNode

/**
 * A To-do opened beside the list, in the Journal entry's column (JournalEntryPanel's layout): its title and who wrote
 * it, what was seen, where it stands with its answers, its Details (where it came up), History and its comments.
 */
export function ScopePanel({ todo, onAnswer, onClose, conversation }: { todo: Todo; onAnswer: (answer: Answer) => void; onClose: () => void; conversation: ConversationFrame }) {
  const [historyOpen, setHistoryOpen] = useState(false)
  const lead = (
    <div className="flex flex-col gap-6 pt-1 pb-4 break-words">
      <div className="flex flex-col gap-3">
        <span className="flex flex-col gap-1">
          <span className="text-h4 text-text-primary">{todo.title}</span>
          <span className="text-caption text-text-muted">
            Written by {nameOf('claude')},{' '}
            <WithTooltip label={day(todo.at)} inline placement="bottom">
              <span>{agoOrDate(todo.at)}</span>
            </WithTooltip>
          </span>
        </span>
        {todo.detail && <ShipRichText value={todo.detail} format="marker" nameOf={nameOf} />}
      </div>
      <section className="flex flex-col gap-6" aria-label="Notice">
        <Divider />
        <Standing todo={todo} onAnswer={onAnswer} />
        <Divider />
      </section>
      <section className="flex flex-col gap-2" aria-label="Details">
        <SectionHeader title="Details" hover="none" className="-mx-2" />
        <Property label="Found in" className="items-start">
          <span className="flex min-w-0 flex-col gap-0.5 text-caption text-text-secondary">
            <span>
              <Link href="#" variant="quiet">
                {todo.found.ref}
              </Link>
              {foundTitle(todo.found) && ` · ${foundTitle(todo.found)}`}
            </span>
            <span className="text-text-muted">
              While {STEP[todo.found.step]}
              {todo.found.pr ? `, ${todo.found.pr}` : ''}
            </span>
          </span>
        </Property>
        {todo.place !== 'decide' && (
          <Property label="Claude’s pick" className="items-start">
            <span className="min-w-0 text-caption text-text-secondary">{pickSentence(todo.pick).replace(/^Claude would /, '')}</span>
          </Property>
        )}
      </section>
      <CollapsibleSection title="History" chevronAt="after" open={historyOpen} onOpenChange={setHistoryOpen} className="-mx-2" contentClassName="px-2 pt-2">
        <History entries={[]} />
      </CollapsibleSection>
      <Divider look="section" label="Comments" />
    </div>
  )
  return (
    <div className="flex min-h-0 shrink-0 flex-col border-l border-border-default" data-todo-column>
      {conversation({ title: <TodoChip />, actions: <Close onClose={onClose} />, lead, empty: 'No comments yet.' })}
    </div>
  )
}

/**
 * A To-do link Ship cannot open beside this project: one about another project says where it waits and opens it there;
 * one Ship cannot read at all says so (ATO-4's /land: it used to open the Journal with nothing beside it).
 */
export function NotPlacedPanel({ todo, project, onClose, conversation }: { todo?: Todo; project?: string; onClose: () => void; conversation: ConversationFrame }) {
  const lead = (
    <div className="flex flex-col gap-6 pt-1 pb-4 break-words">
      {todo && (
        <>
          <span className="flex flex-col gap-1">
            <span className="text-h4 text-text-primary">{todo.title}</span>
            <span className="text-caption text-text-muted">Written by {nameOf('claude')}, {agoOrDate(todo.at)}</span>
          </span>
          <Notice
            icon={<IconLink size={16} stroke={1.5} />}
            title={`It is about ${project}`}
            actions={
              <Button size="small" variant="outlined" onClick={() => undefined}>
                Open it in {project}
              </Button>
            }
          >
            <span className="text-caption text-text-secondary">It waits in that project’s Scope to decide, so it is answered there.</span>
          </Notice>
        </>
      )}
    </div>
  )
  if (!todo)
    // Nothing to show and nothing to comment on: the column, its bar, and one line saying why.
    return (
      <div className="flex w-96 min-h-0 shrink-0 flex-col gap-4 border-l border-border-default p-4" data-todo-column>
        <span className="flex items-center justify-between">
          <TodoChip />
          <Close onClose={onClose} />
        </span>
        <EmptyState scope="section" message="Ship can’t open this To-do. It was deleted, or it is in a team you are not in." />
      </div>
    )
  return (
    <div className="flex min-h-0 shrink-0 flex-col border-l border-border-default" data-todo-column>
      {conversation({ title: <TodoChip />, actions: <Close onClose={onClose} />, lead, empty: 'No comments yet.' })}
    </div>
  )
}
