import { useEffect, useState, type ReactNode } from 'react'
import { IconCircleCheck, IconCircleX, IconClock, IconHourglass, IconLink, IconReplace, IconX } from '@tabler/icons-react'
import { EmptyState } from '@/components/ui/EmptyState'
import { fileContext } from '@estiva-app/conversation'
import { openFile } from '@estiva-app/interop'
import { CONTENT_FORMAT_TAG, contentFormatOf, type ContentFormat, type SignedEvent } from '@estiva-app/protocol'
import { AgentStar, Button, Card, CollapsibleSection, Divider, IconButton, Link, LinkPickers, Property, SectionHeader, SkeletonBar, WithTooltip, type PickerOption } from '@estiva-app/ui'
import { authorOf, type AuthorShown } from '@/lib/authorShown'
import { History, type HistoryEntry } from '@/components/History'
import { journalHistory } from '@/components/journalHistory'
import type { WorkspacePerson } from '@/components/PageFields'
import { useHistoryFold } from '@/api/useFileChanges'
import { Select } from '@/components/ui/Select'
import { AcceptReject, statusLine } from '@/components/JournalList'
import { JournalWordChip } from '@/components/JournalWordChip'
import { linkTo } from '@/router'
import { peopleOnly, type WorkspaceState } from '@/api'
import { loadQuery } from '@/api/foreign'
import type { DirectoryView } from '@/api/useDirectory'
import { HIGHLIGHT_KIND, type JournalEntry } from '@/api/useJournal'
import { ThreadList } from '@/components/conversations/ThreadList'
import { SignalAnswerButtons, SignalQuotes, SignalSourceDetails, type SignalAnswer } from '@/components/SignalSourceDetails'
import { ShipRichText } from '@/components/ui/ShipRichText'
import { agoOrDate, day } from '@/lib/time'
import { useMarkRead } from '@/lib/useMarkRead'
import type { Say } from '@/pages/act'
import { useTopicConversation } from '@/pages/topicConversation'

const STATUS: Record<string, { label: string; colour: 'neutral' | 'green' | 'muted' }> = {
  proposed: { label: 'Proposed', colour: 'neutral' },
  accepted: { label: 'Accepted', colour: 'green' },
  superseded: { label: 'Superseded', colour: 'muted' },
  rejected: { label: 'Rejected', colour: 'muted' },
}

export interface JournalEntryActions {
  setStatus: (entry: JournalEntry, status: string, replacement?: string) => unknown
  /** Say who decided a Decision (THE-26): the person named becomes a member of it. */
  setDecider?: (entry: JournalEntry, decider: string) => unknown
  answering?: ReadonlySet<string>
}

/** Who may be named as a Decision's decider: the workspace's people, and whoever it names now, so the picker shows them. */
function deciderOptions(entry: JournalEntry, people: readonly WorkspacePerson[], nameOf: (pubkey: string) => string): PickerOption[] {
  const options: PickerOption[] = people.map((person) => ({ value: person.value, label: person.name, ...(person.picture ? { picture: person.picture } : {}), ...(person.bot ? { bot: true } : {}) }))
  if (entry.decider && !options.some((o) => o.value === entry.decider)) options.unshift({ value: entry.decider, label: nameOf(entry.decider) })
  return options
}

/**
 * A notice at the top of an opened entry, the story's HighlightNotice: what waits on you, or what replaced it. One
 * `action` sits beside it; several `actions` (a To-do's answers, SCO-6) go under it, since three do not fit a 384px line.
 */
function JournalNotice({ icon, title, children, action, actions }: { icon: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode; actions?: ReactNode }) {
  const head = (
    <>
      <span className="mt-0.5 flex shrink-0 text-text-muted">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body-2-strong text-text-primary">{title}</span>
        {children}
      </span>
      {action && <span className="-my-0.5 flex shrink-0 items-center">{action}</span>}
    </>
  )
  if (!actions) return <Card fill="inset" className="flex items-start gap-3 p-3">{head}</Card>
  return (
    <Card fill="inset" className="flex flex-col gap-3 p-3">
      <span className="flex items-start gap-3">{head}</span>
      <span className="flex flex-wrap items-center gap-2 pl-7">{actions}</span>
    </Card>
  )
}

/** Another entry of the same Journal, by its title: a link where it opens, words where it opens nowhere. */
function entryLink(other: JournalEntry, hrefOf?: (entry: JournalEntry) => string) {
  return hrefOf ? (
    <Link key={other.address} {...linkTo(hrefOf(other))}>
      {other.title || 'Untitled entry'}
    </Link>
  ) : (
    <span key={other.address}>{other.title || 'Untitled entry'}</span>
  )
}

/** "Replaces" and each decision it replaces, linked. */
function ReplacesWords({ replaces, hrefOf }: { replaces: readonly JournalEntry[]; hrefOf?: (entry: JournalEntry) => string }) {
  return (
    <>
      {replaces.map((other, i) => (
        <span key={other.address}>
          {i > 0 ? ', ' : ''}
          {entryLink(other, hrefOf)}
        </span>
      ))}
    </>
  )
}

/** Whether an opened entry has a notice: it waits for an answer you may give, a newer decision replaced it, or it was turned down. */
export const hasEntryNotice = (entry: JournalEntry, actions?: JournalEntryActions): boolean => (entry.status === 'proposed' && !!actions) || entry.status === 'superseded' || entry.status === 'rejected'

/**
 * An opened entry's notice, its own section under its pickers: Accept and ✕ while it waits for an answer you may give,
 * what replaced it, or that it was turned down, with who did and when, and Undo. Nothing otherwise.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-replaced-decision-names-the-one-that-replaced-it.md
 */
export function EntryNotice({ entry, entries, hrefOf, actions, nameOf }: { entry: JournalEntry; entries: readonly JournalEntry[]; hrefOf?: (entry: JournalEntry) => string; actions?: JournalEntryActions; nameOf: (pubkey: string) => string }) {
  const busy = actions?.answering?.has(entry.address) ?? false
  if (entry.status === 'proposed' && actions)
    return <JournalNotice icon={<IconHourglass size={16} stroke={1.5} />} title="Waiting for your answer" action={<AcceptReject busy={busy} onAnswer={(accept) => void actions.setStatus(entry, accept ? 'accepted' : 'rejected')} />} />
  // Turned down, it says so in the same notice a replaced one has, who and when under it, and Undo puts it back to
  // waiting for an answer (Katerina, 1 December: one pattern for every ended entry).
  if (entry.status === 'rejected') {
    const by = statusLine(entry, nameOf)
    return (
      <JournalNotice
        icon={<IconCircleX size={16} stroke={1.5} />}
        title="Rejected"
        {...(actions
          ? {
              action: (
                <Button size="small" variant="muted" disabled={busy} onClick={() => void actions.setStatus(entry, 'proposed')}>
                  Undo
                </Button>
              ),
            }
          : {})}
      >
        {by && <span className="text-caption text-text-muted">{by.replace(/^Rejected by/, 'By')}</span>}
      </JournalNotice>
    )
  }
  if (entry.status !== 'superseded') return null
  const replacedBy = entry.replacement ? entries.find((e) => e.d === entry.replacement) : undefined
  const by = statusLine(entry, nameOf)
  return (
    <JournalNotice
      icon={<IconReplace size={16} stroke={1.5} />}
      title={<>Replaced by {replacedBy ? entryLink(replacedBy, hrefOf) : 'a newer decision, on the project’s Journal'}</>}
      {...(actions
        ? {
            action: (
              <Button size="small" variant="muted" disabled={busy} onClick={() => void actions.setStatus(entry, 'accepted')}>
                Undo
              </Button>
            ),
          }
        : {})}
    >
      {by && <span className="text-caption text-text-muted">{by}</span>}
    </JournalNotice>
  )
}

/** Whose Journal an opened entry was read from: its project's, or one issue's. */
export type JournalOf = 'project' | 'issue'

/** The statuses a person sets from the opened entry; Superseded is set by naming what replaced it. */
const SETTABLE = ['proposed', 'accepted', 'rejected']

/**
 * Where the entry stands: its status to correct it with and who decided, the box asking what replaced it once
 * Superseded is picked, or both as words for someone who may not change them. Who set it and what it replaces are
 * under the panel's Details; what waits, replaced it or turned it down is its notice.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-replaced-decision-names-the-one-that-replaced-it.md
 */
export function EntryStanding({
  entry,
  entries,
  hrefOf,
  actions,
  nameOf,
  people,
  journalOf = 'project',
}: {
  entry: JournalEntry
  entries: readonly JournalEntry[]
  hrefOf?: (entry: JournalEntry) => string
  actions?: JournalEntryActions
  nameOf: (pubkey: string) => string
  /** Who may be named as its decider; absent, the decider is read, not picked. */
  people?: readonly WorkspacePerson[]
  /** Whose Journal `entries` is: a project's, or one issue's (the entries about it), named in why it cannot be superseded yet. */
  journalOf?: JournalOf
}) {
  const busy = actions?.answering?.has(entry.address) ?? false
  // Who decided is corrected where it is read, by anyone who may write here, the person it names included (THE-26).
  const setDecider = actions?.setDecider
  const decider =
    entry.word === 'decision' && setDecider && people
      ? {
          owner: {
            value: entry.decider,
            options: deciderOptions(entry, people, nameOf),
            onChange: (value: string) => {
              if (value && value !== entry.decider) void setDecider(entry, value)
            },
          },
          ownerLabel: 'Decided by',
        }
      : {}
  // What may replace a decision: another accepted decision of this Journal, never a call still waiting for a yes.
  const candidates = entries.filter((e) => e.word === 'decision' && e.address !== entry.address && e.status === 'accepted' && e.replacement !== entry.d)
  // Superseded is offered on an accepted decision with something to name; choosing it asks "by which?" (the story).
  const canReplace = Boolean(actions) && entry.word === 'decision' && entry.status === 'accepted' && candidates.length > 0
  // A decision always lists Superseded, shut with why while it cannot be chosen yet: it vanished with no word, and the
  // reader was left wondering where it went (Katerina, 1 December).
  const supersededReason =
    entry.word !== 'decision' || canReplace || entry.status === 'superseded'
      ? undefined
      : entry.status !== 'accepted'
        ? 'Only an accepted decision can be superseded.'
        : `No other accepted decision ${journalOf === 'issue' ? 'about this issue' : 'in this project'} yet.`
  const [choosing, setChoosing] = useState(false)
  return (
    <span className="flex flex-col gap-2" data-journal-standing>
      {/* Its pickers, then who set its status and what it replaces; its notice is a section of its own (EntryNotice). */}
      {actions && (entry.status !== 'proposed' || 'owner' in decider) && (
        <span className="flex flex-wrap items-center gap-2">
          <LinkPickers
            // While it waits, Accept and ✕ in the notice under it answer it; who decided is still corrected here.
            {...(entry.status !== 'proposed'
              ? {
                  status: {
                    value: entry.status,
                    options: [...SETTABLE, ...(entry.word === 'decision' || entry.status === 'superseded' ? ['superseded'] : [])].map((value) => ({
                      value,
                      ...STATUS[value]!,
                      ...(value === 'superseded' && supersededReason ? { disabledReason: supersededReason } : {}),
                    })),
                    onChange: (value: string) => {
                      if (value === entry.status) return
                      if (value === 'superseded') setChoosing(true)
                      else void actions.setStatus(entry, value)
                    },
                  },
                }
              : {})}
            {...decider}
            {...(busy ? { disabledReason: 'Saving…' } : {})}
          />
          {choosing && canReplace && actions && (
            <Select
              size="small"
              fill="wash"
              className="w-auto"
              ariaLabel="Replaced by which decision?"
              placeholder="Replaced by which decision?"
              value=""
              onChange={(value) => {
                setChoosing(false)
                if (value) void actions.setStatus(entry, 'superseded', value)
              }}
              options={candidates.map((e) => ({ value: e.d, label: e.title || 'Untitled entry' }))}
            />
          )}
        </span>
      )}
      {/* Someone who may not change it still reads where it stands: the status and who decided, as words (Katerina,
          1 December). The kit's pickers draw words when they are given no onChange. */}
      {!actions && (
        <LinkPickers
          readOnly
          status={{ value: entry.status, options: [{ value: entry.status, ...(STATUS[entry.status] ?? { label: entry.status }) }] }}
          {...(entry.word === 'decision' && entry.decider ? { owner: { value: entry.decider, options: deciderOptions(entry, people ?? [], nameOf) }, ownerLabel: 'Decided by' } : {})}
        />
      )}
    </span>
  )
}

/**
 * An opened entry's text as it is drawn. `openFile` hands back the change's `content-format` word as the wire has it
 * (`estiva-blocks-1`), and the renderer takes the format `contentFormatOf` names (`blocks`): passing the word through
 * drew a Claude-written entry's block document as JSON (THEJ-3). No word is marker text (§13.4).
 */
export function entryText(description: { value: string; format?: string } | undefined): { value: string; format: ContentFormat } | null {
  if (!description?.value) return null
  const tags = description.format ? [[CONTENT_FORMAT_TAG, description.format]] : []
  return { value: description.value, format: contentFormatOf({ tags } as unknown as SignedEvent) }
}

/** The entry's text, opened with it: its current text only (§6.13), never its history. `undefined` while it reads. */
function useEntryText(entry: JournalEntry): { value: string; format: ContentFormat } | null | undefined {
  const [text, setText] = useState<{ address: string; text: { value: string; format: ContentFormat } | null }>()
  useEffect(() => {
    let live = true
    openFile(loadQuery(), { kind: HIGHLIGHT_KIND, pubkey: entry.author, d: entry.d }, { text: true })
      .then((file) => {
        if (live) setText({ address: entry.address, text: entryText(file?.fields.description) })
      })
      .catch(() => {
        if (live) setText({ address: entry.address, text: null })
      })
    return () => {
      live = false
    }
  }, [entry.address, entry.author, entry.d])
  return text?.address === entry.address ? text.text : undefined
}

export interface JournalEntryPanelProps {
  entry: JournalEntry
  /** Add and ✕ on a suggested signal opened beside its tab (HIGH-7). */
  signalAnswer?: SignalAnswer
  /** Every entry of the Journal it was opened from: what replaced it, what it replaces, what may replace it. */
  entries?: readonly JournalEntry[]
  /** Where another entry of that Journal opens. */
  hrefOf?: (entry: JournalEntry) => string
  /** Its status, changed as you (THE-27); absent where nobody may write. */
  actions?: JournalEntryActions
  /** Who may be named as a Decision's decider. */
  people?: readonly WorkspacePerson[]
  /** Whose Journal `entries` is: its project's (default) or one issue's. */
  journalOf?: JournalOf
  nameOf: (pubkey: string) => string
  /** Who its writer is drawn as: a person's agent as its person, with the sparkles naming the agent (WHA-7). */
  authorOf?: (pubkey: string) => AuthorShown
  /** Its text: `undefined` while it reads, `null` when it has none. */
  text: { value: string; format: ContentFormat } | null | undefined
  /** Its History, folded, read only while open. */
  history: { open: boolean; onOpenChange: (open: boolean) => void; pending: boolean; entries: HistoryEntry[] }
  /** How many conversations it has, for the Comments line. */
  commentCount: number
  /**
   * Its own conversation, the kit's one column, drawn in the frame given: the column's header this entry's (its word,
   * ✕), the entry at the top of its body, scrolling with the comments over the box at the column's foot.
   */
  conversation: (frame: { title: ReactNode; actions: ReactNode; lead: ReactNode; empty: string }) => ReactNode
  onClose: () => void
  /**
   * A To-do opened from Scope to decide (SCO-5): where it stands, in place of a status picker, and its Details lines
   * (where it was found, Claude's suggestion once answered).
   */
  todo?: TodoStanding
  /** CONCEPT (project documents, 17 Dec): sections a caller adds over History, such as a signal's Used in. */
  sections?: ReactNode
}

/** A To-do's place in Scope to decide, as its opened column says it (the approved story's panel). */
export interface TodoStanding {
  place: 'decide' | 'later' | 'not' | 'done'
  /** Under the notice's title: the suggestion while it waits, who answered it once answered. */
  body?: ReactNode
  /** Under the notice: the answers you may give from here (SCO-6); absent where you may not. */
  actions?: ReactNode
  details?: { label: string; value: ReactNode }[]
}

const TODO_NOTICE: Record<TodoStanding['place'], { icon: ReactNode; title: string }> = {
  decide: { icon: <IconHourglass size={16} stroke={1.5} />, title: 'Waiting for your answer' },
  later: { icon: <IconClock size={16} stroke={1.5} />, title: 'Kept for Later' },
  not: { icon: <IconCircleX size={16} stroke={1.5} />, title: 'Not doing' },
  done: { icon: <IconCircleCheck size={16} stroke={1.5} />, title: 'Done' },
}

/**
 * A To-do link Ship cannot open beside this project (SCO-5; ATO-4's /land: it used to open with nothing beside it):
 * one about another project says so and opens it there; one Ship cannot read says why.
 */
export function TodoNotPlaced({
  elsewhere,
  onClose,
  nameOf,
}: {
  /** The To-do, and the project it waits in with where that opens; absent when Ship cannot read it. */
  elsewhere?: { title: string; author: string; createdAt: number; project?: { title: string; href: string } }
  onClose: () => void
  nameOf: (pubkey: string) => string
}) {
  return (
    <div className="flex w-96 min-h-0 shrink-0 flex-col gap-4 border-l border-border-default p-4" data-todo-not-placed>
      <span className="flex items-center justify-between">
        <JournalWordChip word="todo" />
        <IconButton variant="muted" tooltip="Close" aria-label="Close" onClick={onClose}>
          <IconX size={16} stroke={1.5} />
        </IconButton>
      </span>
      {elsewhere?.project ? (
        <>
          <span className="flex flex-col gap-1 break-words">
            <span className="text-h4 text-text-primary">{elsewhere.title || 'Untitled To-do'}</span>
            <span className="text-caption text-text-muted">
              Written by {nameOf(elsewhere.author)}, {agoOrDate(elsewhere.createdAt)}
            </span>
          </span>
          <JournalNotice icon={<IconLink size={16} stroke={1.5} />} title={`It is about ${elsewhere.project.title}`}>
            <span className="text-caption text-text-secondary">It waits in that project’s Scope to decide, so it is answered there.</span>
          </JournalNotice>
          <span className="flex">
            <Button size="small" variant="outlined" {...linkTo(elsewhere.project.href)}>
              Open it in {elsewhere.project.title}
            </Button>
          </span>
        </>
      ) : (
        <EmptyState scope="section" message="Ship can’t open this To-do. It was deleted, or it is in a team you are not in." />
      )}
    </div>
  )
}

/**
 * A To-do made an issue (SCO-7, story 7): the panel stays on it and says where it went, with Open issue and Undo,
 * which turns it back into the To-do with the status it had. Its link, comments and History went with it (§6.15).
 */
export function TodoMadeAnIssue({
  made,
  onClose,
  onUndo,
  busy = false,
}: {
  /** `newProject`: the project was made for it just now (story 7b: "…, a new project"). */
  made: { title: string; ref?: string; project?: string; newProject?: boolean; issueHref: string; by?: string; at?: number }
  onClose: () => void
  /** Absent where you may not change it (a deleted or archived project). */
  onUndo?: () => void
  busy?: boolean
}) {
  const where = [made.ref, made.project ? `in ${made.project}${made.newProject ? ', a new project' : ''}` : undefined].filter(Boolean).join(' ')
  return (
    <div className="flex w-96 min-h-0 shrink-0 flex-col gap-4 border-l border-border-default p-4" data-todo-made-an-issue>
      <span className="flex items-center justify-between">
        <JournalWordChip word="todo" />
        <IconButton variant="muted" tooltip="Close" aria-label="Close" onClick={onClose}>
          <IconX size={16} stroke={1.5} />
        </IconButton>
      </span>
      <span className="text-h4 break-words text-text-primary">{made.title || 'Untitled To-do'}</span>
      <JournalNotice
        icon={<IconLink size={16} stroke={1.5} />}
        title={`Now an issue${where ? `, ${where}` : ''}`}
        actions={
          <>
            <Button size="small" variant="outlined" {...linkTo(made.issueHref)}>
              Open issue
            </Button>
            {onUndo && (
              <Button size="small" variant="muted" disabled={busy} onClick={onUndo}>
                Undo
              </Button>
            )}
          </>
        }
      >
        <span className="text-caption text-text-muted">
          Its link, its comments and its History go with it.{made.by && made.at ? ` By ${made.by} · ${agoOrDate(made.at)}` : ''}
        </span>
      </JournalNotice>
    </div>
  )
}

/**
 * An opened Journal entry, drawn from what was read, as the prototype's panel (29 Nov): one column whose bar holds the
 * word's small chip and ✕; under it, 16px in, the title (14px under the bar's 16px) with who decided and wrote it and
 * when on one line that wraps, where it stands, its text; then 24px apart its Details (the why), its History and
 * "Comments · n" on the kit's labelled divider, 8px over what each holds; the comments, and the box at the foot.
 */
export function JournalEntryPanel({ entry, entries = [], hrefOf, actions, people, journalOf, nameOf, authorOf, text, history, commentCount, conversation, onClose, todo, signalAnswer, sections }: JournalEntryPanelProps) {
  // Facts about the decision sit under Details with its why (Katerina, 1 December): who set its status, when someone
  // other than its writer did ("Accepted · Ravi Mehta · 22h ago"; a replaced or turned-down one says it in its notice),
  // and the decisions it replaces, each a link.
  const replaces = entries.filter((e) => e.replacement === entry.d)
  // A To-do's notice says who kept it, marked it Done or put it back (SCO-6): no second line under Details.
  const setBy = todo || entry.status === 'superseded' || entry.status === 'rejected' ? undefined : statusLine(entry, nameOf)?.match(/^(.+?) by (.+)$/)
  // Who wrote it, and who decided where that is someone else: one person is named once (the prototype's byline).
  // A person's agent wrote it: their name with the sparkles, naming the agent (WHA-7); the decider stays as named.
  const shown = authorOf?.(entry.author)
  const agent = shown?.agent
  const writer = (agent && shown.name) || nameOf(entry.author)
  // A signal from a Leaf page was marked there, not written here (HIGH-7): its Details say who added or suggested it.
  const decided = entry.source
    ? entry.word === 'decision' && entry.decider ? `Decided by ${nameOf(entry.decider)} · marked by` : 'Marked by'
    : entry.word === 'decision' && entry.decider && entry.decider !== entry.author ? `Decided by ${nameOf(entry.decider)} · written by` : 'Written by'
  // The kit stands a lead on the panels' 16px, and the empty line under it (@estiva-app/ui 0.132.0).
  const lead = (
    // Long words (a link in a why) break where they must, so nothing widens the 384px column.
    // 16px under the last line ("Comments") and the kit's 8px gap to the comments: 24px, as above it.
    <div className="flex flex-col gap-6 pt-1 pb-4 break-words">
      <div className="flex flex-col gap-3">
        <span className="flex flex-col gap-1">
          <span className="text-h4 text-text-primary">{entry.title || 'Untitled entry'}</span>
          {/* A sentence, not a figure beside a name: small and quiet as the prototype's, and it wraps (MetaText keeps one line). */}
          <span className="text-caption text-text-muted">
            {decided} {writer}
            {agent && (
              <>
                {' '}
                <AgentStar agent={agent} />
              </>
            )}
            ,{' '}
            <WithTooltip label={day(entry.createdAt)} inline placement="bottom">
              <span>{agoOrDate(entry.createdAt)}</span>
            </WithTooltip>
          </span>
        </span>
        {/* What it says before where it stands: its text under the byline, then its notice and its pickers (the prototype's order). */}
        {text === undefined ? (
          // Its text still coming: lines of it, not list rows.
          <span aria-hidden className="flex flex-col gap-2 animate-skeleton-in">
            <SkeletonBar className="h-3 w-full" />
            <SkeletonBar className="h-3" style={{ width: '82%' }} />
            <SkeletonBar className="h-3" style={{ width: '56%' }} />
          </span>
        ) : text ? (
          <ShipRichText value={text.value} format={text.format} nameOf={nameOf} />
        ) : null}
        {/* A signal from a Leaf page says its quoted words here, where an entry's text sits (HIGH-7). */}
        {entry.source && <SignalQuotes source={entry.source} />}
        {/* 16px over its pickers, whatever stands above them (its text, or the byline when it has none): 4px more than
            the 12px between the rest (Katerina, 1 December). */}
        {/* A To-do says where it stands in its notice, not with a status picker (the Scope to decide story). */}
        {!todo && !entry.source && (
          <div className="pt-1">
            <EntryStanding entry={entry} entries={entries} hrefOf={hrefOf} actions={actions} nameOf={nameOf} {...(people ? { people } : {})} {...(journalOf ? { journalOf } : {})} />
          </div>
        )}
      </div>
      {todo && (
        <section className="flex flex-col gap-6" aria-label="Notice">
          <Divider />
          <JournalNotice icon={TODO_NOTICE[todo.place].icon} title={TODO_NOTICE[todo.place].title} {...(todo.actions ? { actions: todo.actions } : {})}>
            {todo.body}
          </JournalNotice>
          <Divider />
        </section>
      )}
      {entry.source && !todo && signalAnswer && (
        // A suggested signal waits on you: Add and ✕ in the notice, as an entry waiting for your answer has them.
        <section className="flex flex-col gap-6" aria-label="Notice">
          <Divider />
          <JournalNotice icon={<IconHourglass size={16} stroke={1.5} />} title="Waiting for your answer" action={<SignalAnswerButtons answer={signalAnswer} />} />
          <Divider />
        </section>
      )}
      {entry.source && !todo && <SignalSourceDetails source={entry.source} nameOf={nameOf} decision={entry.word === 'decision'} />}
      {!todo && !entry.source && hasEntryNotice(entry, actions) && (
        // Its own section, a line above and below, 24px each side of each line, as between every section here.
        <section className="flex flex-col gap-6" aria-label="Notice">
          <Divider />
          <EntryNotice entry={entry} entries={entries} hrefOf={hrefOf} actions={actions} nameOf={nameOf} />
          <Divider />
        </section>
      )}
      {!entry.source && ((entry.why && !todo) || setBy || replaces.length > 0 || !!todo?.details?.length) && (
        <section className="flex flex-col gap-2" aria-label="Details">
          {/* The heading's own 8px outdented, so its word stands on the text's edge (the prototype's sections). */}
          <SectionHeader title="Details" hover="none" className="-mx-2" />
          {todo?.details?.map(({ label, value }) => (
            <Property key={label} label={label} className="items-start">
              <span className="min-w-0 text-caption text-text-secondary">{value}</span>
            </Property>
          ))}
          {/* A To-do's why says where it came up, drawn under Found in (SCO-5). */}
          {entry.why && !todo && (
            <Property label="Why" className="items-start">
              <span className="min-w-0 text-caption text-text-secondary">{entry.why}</span>
            </Property>
          )}
          {setBy && (
            <Property label={setBy[1]!} className="items-start">
              <span className="min-w-0 text-caption text-text-secondary">{setBy[2]}</span>
            </Property>
          )}
          {replaces.length > 0 && (
            <Property label="Replaces" className="items-start">
              <span className="min-w-0 text-caption text-text-secondary">
                <ReplacesWords replaces={replaces} hrefOf={hrefOf} />
              </span>
            </Property>
          )}
        </section>
      )}
      {sections}
      <CollapsibleSection title="History" chevronAt="after" open={history.open} onOpenChange={history.onOpenChange} pending={history.pending} className="-mx-2" contentClassName="px-2 pt-2">
        <History entries={history.entries} />
      </CollapsibleSection>
      <Divider look="section" label={commentCount ? `Comments · ${commentCount}` : 'Comments'} />
    </div>
  )
  return (
    <div className="flex min-h-0 shrink-0 flex-col border-l border-border-default" data-journal-entry-column>
      {conversation({
        title: <JournalWordChip word={entry.word} />,
        actions: (
          <IconButton variant="muted" tooltip="Close" aria-label="Close" onClick={onClose}>
            <IconX size={16} stroke={1.5} />
          </IconButton>
        ),
        lead,
        // Under its "Comments", the kit's own words (Katerina, 1 December).
        empty: 'No comments yet.',
      })}
    </div>
  )
}

/**
 * A Journal entry opened beside its list (THE-28; the approved story ProjectJournalEntryOpen, as Peek opens a thread
 * beside its topic): the reads behind `JournalEntryPanel`, in the 384px column the Overview and the comments use.
 *
 * Opening it is seeing it: the entry's own file marker is set (its address key), so its dot goes, here and in every app
 * (records a-files-unread-state-is-keyed-file-and-its-id, a-journal-entry-is-new-to-its-teams-readers-from-their-first-look).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-journal-entry-shows-who-decided-and-who-wrote-it-and-the-decider-is-told-once.md
 */
export function JournalEntryColumn({
  entry,
  entries = [],
  hrefOf,
  actions,
  state,
  directory,
  say,
  refresh,
  onClose,
  people,
  journalOf,
  todo,
  signalAnswer,
}: {
  /** A To-do opened from Scope to decide: where it stands (SCO-5). */
  todo?: TodoStanding
  /** Add and ✕ on a suggested signal opened beside its tab (HIGH-7). */
  signalAnswer?: SignalAnswer
  entry: JournalEntry
  /** Every entry of the Journal it was opened from: what replaced it, what it replaces, what may replace it. */
  entries?: readonly JournalEntry[]
  /** Where another entry of that Journal opens. */
  hrefOf?: (entry: JournalEntry) => string
  /** Its status, changed as you (THE-27); absent where nobody may write. */
  actions?: JournalEntryActions
  state: WorkspaceState
  directory: DirectoryView
  say: Say
  refresh: (folders?: string[]) => Promise<void>
  onClose: () => void
  /** Who may be named as a Decision's decider. */
  people?: readonly WorkspacePerson[]
  /** Whose Journal `entries` is: its project's (default) or one issue's. */
  journalOf?: JournalOf
}) {
  const text = useEntryText(entry)
  // Its History, folded and read only while open, as an issue's (THE-26: a corrected decider shows who corrected it).
  const historyFold = useHistoryFold(entry.address)
  const drawn = (pubkey: string) => authorOf(directory, pubkey)
  const history = historyFold.changes ? journalHistory(historyFold.changes, directory.nameOf, drawn, entry.word) : []
  // A change read back (yours or anyone's) re-reads an open History, so the line it adds shows without folding it.
  const { again } = historyFold
  const standing = `${entry.status}|${entry.decider ?? ''}|${entry.word ?? ''}|${entry.title}`
  useEffect(() => again(), [standing, again])
  const conversation = useTopicConversation({ address: entry.address, folder: entry.team, createdAt: entry.createdAt, ...(entry.forms ? { forms: entry.forms } : {}) }, state, directory, say, refresh)
  // A highlight is no base kind, so its file marker is its address key (§11.6; `fileIdFormOf` covers the four base kinds).
  useMarkRead([fileContext(entry.address)])
  return (
    <JournalEntryPanel
      entry={entry}
      entries={entries}
      {...(hrefOf ? { hrefOf } : {})}
      {...(actions ? { actions } : {})}
      // Who may be named its decider: people only, never an agent (NOA-6); the entry's current decider stays drawn.
      {...(people ? { people: peopleOnly(people, directory.standing, entry.word === 'decision' ? entry.decider : undefined) } : {})}
      {...(journalOf ? { journalOf } : {})}
      {...(todo ? { todo } : {})}
      {...(signalAnswer ? { signalAnswer } : {})}
      nameOf={directory.nameOf}
      authorOf={drawn}
      text={text}
      history={{ open: historyFold.open, onOpenChange: historyFold.setOpen, pending: historyFold.open && historyFold.changes === undefined, entries: history }}
      commentCount={conversation.list.threads.length}
      conversation={(frame) => <ThreadList {...conversation.list} frame={frame} className="min-h-0 flex-1" />}
      onClose={onClose}
    />
  )
}
