/**
 * A project's Journal, and an issue's own entries (THE-28), from the approved stories on `concept/insights-journal-risks`
 * (ProjectJournal, ProjectJournalEmpty, Issue): one unbroken line, newest first, a square at each entry, each entry as
 * a conversation message — the writer's face and name, its word, when and why — with its title below and the blue dot
 * while it is new to you. No action in the log (Miky, 17 Nov); Accept and ✕ come with THE-27.
 *
 * Changed from the stories: an entry from a Claude session says where it was said (its why) where a marked source
 * would be; no Insights or Risks; the To decide filter is back (the project's Done-when, 28 Nov).
 */
import { useState, type ReactNode } from 'react'
import { IconNotebook, IconX } from '@tabler/icons-react'
import { Avatar, Button, Card, EmptyState, IconButton, MetaText, SectionHeader, SkeletonList, StatusMark, Tabs } from '@estiva-app/ui'
import type { JournalEntry, JournalRead } from '@/api/useJournal'
import { ago } from '@/lib/time'

export type JournalFilter = 'all' | 'decided' | 'updates' | 'to-decide'

const WORD_LABEL: Record<JournalEntry['word'], string> = { decision: 'Decision', update: 'Update' }

/** A Journal entry's status as people read it; a live one (accepted) shows none, as the stories draw it. */
const STATUS_LABEL: Record<string, { label: string; colour: 'neutral' | 'muted' }> = {
  proposed: { label: 'Proposed', colour: 'neutral' },
  superseded: { label: 'Superseded', colour: 'muted' },
  rejected: { label: 'Rejected', colour: 'muted' },
}
const ENDED = new Set(['superseded', 'rejected', 'outdated'])

/** What each filter keeps: Decided the accepted and superseded Decisions, Updates every Update not turned down, To decide what waits for a yes. */
export function filterJournal(entries: readonly JournalEntry[], filter: JournalFilter): JournalEntry[] {
  if (filter === 'decided') return entries.filter((e) => e.word === 'decision' && (e.status === 'accepted' || e.status === 'superseded'))
  if (filter === 'updates') return entries.filter((e) => e.word === 'update' && e.status !== 'rejected')
  if (filter === 'to-decide') return entries.filter((e) => e.status === 'proposed')
  return [...entries]
}

export interface JournalPeople {
  nameOf: (pubkey: string) => string
  pictureOf?: (pubkey: string) => string | undefined
}

/**
 * Accept (primary) and a secondary ✕ on an entry that waits, signed as you (Miky, 16 Nov, in place of Yes / No; the
 * story's AcceptReject). Anyone who may write in the team answers, the named decider included but not only them.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-journal-entry-shows-who-decided-and-who-wrote-it-and-the-decider-is-told-once.md
 */
export function AcceptReject({ onAnswer, busy = false }: { onAnswer: (accept: boolean) => void; busy?: boolean }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      <Button size="small" variant="primary" disabled={busy} onClick={() => onAnswer(true)}>
        Accept
      </Button>
      <IconButton variant="muted" tooltip="Turn down" aria-label="Turn down" disabled={busy} onClick={() => onAnswer(false)}>
        <IconX size={16} stroke={1.5} />
      </IconButton>
    </span>
  )
}

/** "Accepted by Miky · 2 days ago": who set the current status and when, shown as it is; nothing while it was never set. */
export function statusLine(entry: JournalEntry, nameOf: (pubkey: string) => string): string | undefined {
  if (!entry.statusBy || !entry.statusAt || entry.status === 'proposed') return undefined
  // Nobody answered an Update, or a call its own writer settled as it wrote it: the "written by" line says all there is.
  if (entry.word === 'update' || (entry.status === 'accepted' && entry.statusBy === entry.author)) return undefined
  // Osnova's own status names, as the badge says them ("Posted" for an Update is still open: the project's Later list).
  const label = { accepted: 'Accepted', rejected: 'Rejected', superseded: 'Superseded' }[entry.status] ?? entry.status
  return `${label} by ${nameOf(entry.statusBy)} · ${ago(entry.statusAt)}`
}

/** What a person can do to an entry from its list: answer one that waits. Absent where nobody may write. */
export interface JournalAnswer {
  onAnswer?: (entry: JournalEntry, accept: boolean) => void
  /** The entries whose answer is on its way: their buttons wait. */
  answering?: ReadonlySet<string>
}

interface EntryProps extends JournalPeople, JournalAnswer {
  entry: JournalEntry
  isNew: boolean
  selected: boolean
  onOpen: () => void
}

/** One entry: who wrote it, its word, when and where it was said; its title, and the dot while new. */
function JournalEntryRow({ entry, isNew, selected, onOpen, nameOf, pictureOf, onAnswer, answering }: EntryProps) {
  const name = nameOf(entry.author)
  const status = STATUS_LABEL[entry.status]
  const ended = ENDED.has(entry.status)
  return (
    <Card fill="none" hover="fill" quietUntilHover onPress={onOpen} selected={selected}>
      <div className="flex flex-col gap-1 p-2">
        <div className="flex h-6 min-w-0 items-center gap-2">
          <Avatar name={name} src={pictureOf?.(entry.author)} size={20} />
          <span className="shrink-0 text-body-2 font-medium text-text-primary">{name}</span>
          <span className="flex shrink-0 items-center gap-1 text-caption text-info-default">
            <IconNotebook size={14} stroke={1.5} />
            {WORD_LABEL[entry.word]}
          </span>
          <span className="min-w-0 truncate">
            <MetaText tone="muted">
              {ago(entry.createdAt)}
              {entry.why ? ` · ${entry.why}` : ''}
            </MetaText>
          </span>
          {entry.status === 'proposed' && onAnswer ? (
            <span className="ml-auto">
              <AcceptReject busy={answering?.has(entry.address)} onAnswer={(accept) => onAnswer(entry, accept)} />
            </span>
          ) : (
            status && (
              <span className="ml-auto flex shrink-0 items-center">
                <StatusMark status={status} />
              </span>
            )
          )}
        </div>
        <div className={ended ? 'flex flex-col gap-0.5 pl-7 opacity-60' : 'flex flex-col gap-0.5 pl-7'}>
          <span className={entry.status === 'superseded' ? 'text-body-2 font-medium text-text-primary line-through' : 'text-body-2 font-medium text-text-primary'}>
            {entry.title || 'Untitled entry'}
            {isNew && <span aria-label="New" className="ml-1.5 inline-block size-1.5 shrink-0 rounded-full bg-accent-primary align-middle" />}
          </span>
        </div>
      </div>
    </Card>
  )
}

const markerClass = (entry: JournalEntry) =>
  entry.status === 'proposed' ? 'border-info-default bg-bg-surface' : ENDED.has(entry.status) ? 'border-border-strong bg-border-strong' : 'border-info-default bg-info-default'

export interface JournalTimelineProps extends JournalPeople, JournalAnswer {
  entries: readonly JournalEntry[]
  label: string
  isNew: (entry: JournalEntry) => boolean
  openAddress?: string
  onOpen: (entry: JournalEntry) => void
}

/** The entries as one timeline, newest first, a square on the line at each: hollow while Proposed, grey once ended. */
export function JournalTimeline({ entries, label, isNew, openAddress, onOpen, ...people }: JournalTimelineProps) {
  return (
    <ol className="ml-2 flex flex-col border-l-2 border-border-strong pl-5" aria-label={label}>
      {entries.map((entry) => (
        <li key={entry.address} className="relative">
          <span aria-hidden className={`absolute -left-[25px] top-4 size-2 rounded-sm border-2 ${markerClass(entry)}`} />
          <JournalEntryRow entry={entry} isNew={isNew(entry)} selected={entry.address === openAddress} onOpen={() => onOpen(entry)} {...people} />
        </li>
      ))}
    </ol>
  )
}

export interface ProjectJournalProps extends Omit<JournalTimelineProps, 'entries' | 'label'> {
  read: JournalRead
  /** Read it again, the error state's Try again. */
  onRetry?: () => void
  /** The box to write an update or a decision in, at the top; absent where nobody may write. */
  box?: ReactNode
}

/** The project's Journal tab: the box, the filters, then the timeline, at the reading width. */
export function ProjectJournal({ read, onRetry, box, ...timeline }: ProjectJournalProps) {
  const [filter, setFilter] = useState<JournalFilter>('all')
  if (read.state === 'loading') return <SkeletonList rows={4} />
  if (read.state === 'error') return <EmptyState scope="section" message="Couldn’t load the Journal." {...(onRetry ? { action: { label: 'Try again', onClick: onRetry } } : {})} />
  const { entries } = read
  if (!entries.length)
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        {box}
        <EmptyState
          scope="section"
          icon={<IconNotebook size={24} stroke={1.5} />}
          message="Nothing in the Journal yet. Decisions and updates recorded on this project show here."
        />
      </div>
    )
  const tabs = (['all', 'decided', 'updates', 'to-decide'] as const).map((id) => ({
    id,
    label: { all: 'All', decided: 'Decided', updates: 'Updates', 'to-decide': 'To decide' }[id],
    count: filterJournal(entries, id).length,
  }))
  const shown = filterJournal(entries, filter)
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      {box}
      <Tabs tabs={tabs} active={filter} onChange={(id) => setFilter(id as JournalFilter)} size="small" />
      {shown.length ? (
        <JournalTimeline entries={shown} label="Journal" {...timeline} />
      ) : (
        <EmptyState scope="section" message="Nothing here." />
      )}
    </div>
  )
}

/**
 * An issue's own entries, under its description: drawn only when it has some, and nothing while they load, so the
 * issue's text, status and comment box never move (Miky, THE-28 kickoff).
 */
export function IssueJournal({ read, box: _box, ...timeline }: ProjectJournalProps) {
  if (read.state !== 'ready' || !read.entries.length) return null
  return (
    <section className="flex flex-col gap-2" aria-label="About this issue">
      <SectionHeader title="About this issue" count={read.entries.length} />
      <JournalTimeline entries={read.entries} label="About this issue" {...timeline} />
    </section>
  )
}
