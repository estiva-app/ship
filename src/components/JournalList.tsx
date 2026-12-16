/**
 * A project's Journal, and an issue's own entries (THE-28), as the prototype's timeline draws them (the stories on
 * `concept/insights-journal-risks`, 29 Nov): newest first under day headings, one line from the first entry's dot to
 * the last one's, each entry read like a changelog — who and when small above, its word as the small chip, its title
 * leading, and the blue dot while it is new to you. No action in the log (Miky, 17 Nov) but Accept and ✕ on what waits.
 *
 * Changed from the stories: an entry's why (a Claude session's note, often a long one) is read in the entry, not in
 * its row; no Insights or Risks; the To decide filter is back (the project's Done-when, 28 Nov).
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { IconNotebook, IconX } from '@tabler/icons-react'
import { AgentStar, Avatar, Button, Card, EmptyState, IconButton, Link, MetaText, SectionHeader, SkeletonBar, Tabs, cn } from '@estiva-app/ui'
import type { JournalEntry, JournalRead } from '@/api/useJournal'
import type { AuthorShown } from '@/lib/authorShown'
import { JournalWordChip } from '@/components/JournalWordChip'
import { SourceName } from '@/components/SourceName'
import { ago, agoOrDate, day } from '@/lib/time'
import { linkTo, openedInPlace } from '@/router'

export type JournalFilter = 'all' | 'decided' | 'updates' | 'to-decide'

/** A status said in words after the time: an ended entry's, and Proposed where nobody here may answer it. */
const STATUS_WORD: Record<string, string> = { proposed: 'Proposed', superseded: 'Superseded', rejected: 'Rejected', outdated: 'Outdated' }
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
  /** An agent's key: its face is the kit's robot, as everywhere else it writes. */
  isBot?: (pubkey: string) => boolean
  /**
   * Who a writer is drawn as (`authorOf`): a person's agent as its person, with the agent on the mark (WHA-7). Absent,
   * or for anyone else, the row reads `nameOf`, `pictureOf` and `isBot`.
   */
  authorOf?: (pubkey: string) => AuthorShown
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
  /** The list it is in: what replaced it. */
  entries: readonly JournalEntry[]
  isNew: boolean
  selected: boolean
  onOpen: () => void
}

/** The title, and the blue dot while it is new, kept with the title's last word so it never wraps onto a line alone. */
function TitleWithDot({ title, isNew }: { title: string; isNew: boolean }) {
  if (!isNew) return <>{title}</>
  const cut = title.lastIndexOf(' ') + 1
  return (
    <>
      {title.slice(0, cut)}
      <span className="whitespace-nowrap">
        {title.slice(cut)}
        <span aria-label="New" className="ml-1.5 inline-block size-1.5 shrink-0 rounded-full bg-accent-primary align-middle" />
      </span>
    </>
  )
}

/**
 * One entry, read like a changelog: who and when on a quiet first row with its word, what happened as its title, then
 * what waits on you or what replaced it. Its why is read where it opens.
 */
function JournalEntryRow({ entry, entries, isNew, selected, onOpen, nameOf, pictureOf, isBot, authorOf, onAnswer, answering }: EntryProps) {
  // A person's agent wrote it: their face with the mark and their name with the sparkles, naming the agent (WHA-7).
  const shown = authorOf?.(entry.author)
  const agent = shown?.agent
  const name = (agent && shown.name) || nameOf(entry.author)
  const ended = ENDED.has(entry.status)
  const asks = entry.status === 'proposed' && onAnswer
  const said = ended || (entry.status === 'proposed' && !onAnswer) ? STATUS_WORD[entry.status] : undefined
  const replacedBy = entry.status === 'superseded' && entry.replacement ? entries.find((e) => e.d === entry.replacement) : undefined
  return (
    <Card fill="none" hover="fill" quietUntilHover onPress={onOpen} selected={selected} className="flex flex-col gap-1 p-3">
      <span className="flex h-6 min-w-0 items-center gap-2">
        {agent ? (
          <Avatar name={name} src={shown.picture} agent={agent} size={20} />
        ) : (
          <Avatar name={name} size={20} {...(isBot?.(entry.author) ? { bot: true } : { src: pictureOf?.(entry.author) })} />
        )}
        <span className="min-w-0 truncate text-caption text-text-secondary">{name}</span>
        {agent && (
          <span className="-ml-1 flex shrink-0">
            <AgentStar agent={agent} />
          </span>
        )}
        <span className="shrink-0">
          <MetaText tone="muted">· {agoOrDate(entry.createdAt)}</MetaText>
        </span>
        {/* Marked in a Leaf page and added here (HIGH-7; the story JournalHoldsTheDecision): where it was said. */}
        {entry.source?.page && (
          <span className="min-w-0 truncate">
            <MetaText tone="muted">
              · Leaf · <SourceName page={entry.source.page} />
            </MetaText>
          </span>
        )}
        {said && (
          <span className="shrink-0">
            <MetaText tone="muted">
              · <span>{said}</span>
            </MetaText>
          </span>
        )}
        <JournalWordChip word={entry.word} />
      </span>
      <span className={cn('flex flex-col gap-1', ended && 'opacity-60')}>
        <span className={cn('text-body-2-strong text-text-primary', entry.status === 'superseded' && 'line-through decoration-text-muted')}>
          <TitleWithDot title={entry.title || 'Untitled entry'} isNew={isNew} />
        </span>
        {replacedBy && <MetaText tone="muted">Replaced by “{replacedBy.title || 'Untitled entry'}”</MetaText>}
      </span>
      {asks && (
        <span className="flex items-center justify-between gap-3 pt-1">
          <MetaText tone="secondary">Waiting for your answer</MetaText>
          <AcceptReject busy={answering?.has(entry.address)} onAnswer={(accept) => onAnswer(entry, accept)} />
        </span>
      )}
    </Card>
  )
}

type Stage = 'live' | 'waiting' | 'ended'
const stageOf = (entry: JournalEntry): Stage => (entry.status === 'proposed' ? 'waiting' : ENDED.has(entry.status) ? 'ended' : 'live')
/** The dot: filled once it holds, a ring while it waits, grey once ended; ringed in the page's colour so the line stops around it. */
const DOT_CLASSES: Record<Stage, string> = {
  live: 'bg-info-default',
  waiting: 'border-2 border-info-default bg-bg-base',
  ended: 'bg-border-strong',
}

/** The heading an entry falls under: Today, Yesterday, a day this week (Ship's own `day`), then its month. */
export function dayHeading(seconds: number, now: number = Date.now()): string {
  const at = new Date(seconds * 1000)
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((start(new Date(now)) - start(at)) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return day(seconds, now)
  return at.toLocaleString('en-US', { month: 'long', ...(at.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) })
}

export interface JournalTimelineProps extends JournalPeople, JournalAnswer {
  entries: readonly JournalEntry[]
  label: string
  isNew: (entry: JournalEntry) => boolean
  openAddress?: string
  onOpen: (entry: JournalEntry) => void
  /** Suggested entries waiting for Add or ✕, in place at their date (HIGH-6; Miky 10 Dec: the Journal stays a log). */
  waiting?: readonly WaitingRow[]
}

/** One empty list for every timeline with nothing waiting: a fresh `[]` each render would re-run the line's measure for ever. */
const NONE_WAITING: readonly WaitingRow[] = []

/** A suggestion drawn in place in a list: when it was suggested (seconds), and its row. */
export interface WaitingRow {
  key: string
  at: number
  row: ReactNode
}

/**
 * The entries as one timeline, newest first, under day headings: one line from the first entry's dot to the last
 * one's (one element, measured as entries come and change; none for a single entry), the entries 8px apart so a
 * hovered one's fill never touches the next. A suggestion waiting on the project sits at its date, its dot hollow.
 */
export function JournalTimeline({ entries, label, isNew, openAddress, onOpen, waiting = NONE_WAITING, ...people }: JournalTimelineProps) {
  const list = useRef<HTMLOListElement>(null)
  const [line, setLine] = useState<{ top: number; height: number }>()
  useLayoutEffect(() => {
    const ol = list.current
    if (!ol) return
    const measure = () => {
      const dots = ol.querySelectorAll<HTMLElement>('[data-dot]')
      if (dots.length < 2) return setLine(undefined)
      const base = ol.getBoundingClientRect().top
      const centre = (el: HTMLElement) => {
        const r = el.getBoundingClientRect()
        return r.top + r.height / 2 - base
      }
      const top = centre(dots[0]!)
      const height = centre(dots[dots.length - 1]!) - top
      setLine((was) => (was && was.top === top && was.height === height ? was : { top, height }))
    }
    measure()
    // Every browser has it; a test's document has none, and there the first measure stands.
    if (typeof ResizeObserver === 'undefined') return
    const sizes = new ResizeObserver(measure)
    sizes.observe(ol)
    return () => sizes.disconnect()
  }, [entries, waiting])
  let heading = ''
  const items = [...entries.map((entry) => ({ at: entry.createdAt, entry })), ...waiting.map((w) => ({ at: w.at, w }))].sort((a, b) => b.at - a.at)
  return (
    <ol ref={list} className="relative flex flex-col gap-2 pl-7" aria-label={label}>
      {line && <span aria-hidden className="absolute left-2 w-0.5 -translate-x-1/2 rounded-full bg-border-default" style={{ top: line.top, height: line.height }} />}
      {items.map((item) => {
        const at = dayHeading(item.at)
        const shown = at !== heading ? (heading = at) : undefined
        if ('w' in item)
          return (
            <li key={item.w.key} className="flex flex-col gap-1">
              {shown && <SectionHeader title={shown} hover="none" look="quiet" className="mt-2 ml-px pl-3" />}
              <div className="relative">
                <span aria-hidden data-dot className="absolute -left-6 top-5 mt-px size-2 rounded-full border border-border-strong bg-bg-base ring-4 ring-bg-base" />
                {item.w.row}
              </div>
            </li>
          )
        const { entry } = item
        return (
          <li key={entry.address} className="flex flex-col gap-1">
            {/* On the entries' text edge: past the card's 1px edge and its 12px. */}
            {shown && <SectionHeader title={shown} hover="none" look="quiet" className="mt-2 ml-px pl-3" />}
            <div className="relative">
              {/* Centred on the entry's first row: its 1px edge, 12px, half of a 24px row. */}
              <span aria-hidden data-dot className={cn('absolute -left-6 top-5 mt-px size-2 rounded-full ring-4 ring-bg-base', DOT_CLASSES[stageOf(entry)])} />
              <JournalEntryRow entry={entry} entries={entries} isNew={isNew(entry)} selected={entry.address === openAddress} onOpen={() => onOpen(entry)} {...people} />
            </div>
          </li>
        )
      })}
    </ol>
  )
}

export interface ProjectJournalProps extends Omit<JournalTimelineProps, 'entries' | 'label'> {
  read: JournalRead
  /** Read it again, the error state's Try again. */
  onRetry?: () => void
  /** The box to write an update or a decision in, at the top; absent where nobody may write. */
  box?: ReactNode
  /** A line under the box, over the entries: what could not be read beside them (HIGH-7: the signals added from Leaf). */
  notice?: ReactNode
}

/** Entries still coming, shaped as they draw: the filters' row, then each entry's who-and-when row over its title. */
function JournalSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-6 animate-skeleton-in">
      <SkeletonBar shape="control" className="h-7 w-72" />
      <div className="flex flex-col gap-2 pl-7">
        {TITLE_WIDTHS.map((width, i) => (
          // On the entries' text edge: a card's 1px edge and its 12px.
          <div key={i} className="ml-px flex flex-col gap-1 p-3">
            <span className="flex h-6 items-center gap-2">
              <SkeletonBar shape="round" className="size-5" />
              <SkeletonBar className="h-3 w-20" />
              <SkeletonBar className="h-3 w-12" />
            </span>
            <SkeletonBar className="h-3.5" style={{ width }} />
          </div>
        ))}
      </div>
    </div>
  )
}
const TITLE_WIDTHS = ['62%', '48%', '70%', '40%']

/** The project's Journal tab: the box, the filters, then the timeline, at the reading width. */
export function ProjectJournal({ read, onRetry, box: writeBox, notice, ...timeline }: ProjectJournalProps) {
  const box = (
    <>
      {writeBox}
      {read.state === 'ready' && notice}
    </>
  )
  const [filter, setFilter] = useState<JournalFilter>('all')
  // Loading and a failed read keep the box where it will stay: writing waits on no read, and nothing jumps when the
  // entries land (Katerina, 1 December).
  if (read.state === 'loading' || read.state === 'error')
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        {box}
        {read.state === 'loading' ? <JournalSkeleton /> : <EmptyState scope="section" message="Couldn’t load the Journal." {...(onRetry ? { action: { label: 'Try again', onClick: onRetry } } : {})} />}
      </div>
    )
  const { entries } = read
  if (!entries.length && !timeline.waiting?.length)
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
    // A suggestion waiting for an answer is counted where it shows: under All and To decide.
    count: filterJournal(entries, id).length + (id === 'all' || id === 'to-decide' ? (timeline.waiting?.length ?? 0) : 0),
  }))
  const shown = filterJournal(entries, filter)
  // A suggestion waits for a person's answer: it shows under All and To decide, never under Decided or Updates.
  const waiting = filter === 'all' || filter === 'to-decide' ? (timeline.waiting ?? NONE_WAITING) : NONE_WAITING
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      {box}
      <Tabs
        tabs={tabs}
        active={filter}
        onChange={(id) => {
          if (id !== filter) openedInPlace()
          setFilter(id as JournalFilter)
        }}
        size="small"
      />
      {shown.length || waiting.length ? (
        <JournalTimeline entries={shown} label="Journal" {...timeline} waiting={waiting} />
      ) : (
        <EmptyState scope="section" message="Nothing here." />
      )}
    </div>
  )
}

/**
 * An issue's own entries, under its description: drawn only when it has some, and nothing while they load, so the
 * issue's text, status and comment box never move (Miky, THE-28 kickoff); a read that failed says so, with Try again.
 */
export function IssueJournal({ read, onRetry, box: _box, journalHref, ...timeline }: ProjectJournalProps & { journalHref?: string }) {
  if (read.state === 'loading' || (read.state === 'ready' && !read.entries.length)) return null
  // Where the entries are kept and written: the project's Journal tab (Katerina, 1 December).
  const open = journalHref ? (
    // The kit's "open it elsewhere" beside a note: the note's grey, underlined.
    <span className="text-caption text-text-secondary">
      <Link variant="underlined" {...linkTo(journalHref)}>
        Open Journal
      </Link>
    </span>
  ) : undefined
  return (
    <section className="flex flex-col gap-2" aria-label="About this issue">
      {/* The heading's own 8px outdented, so its words stand on the description's edge (Katerina, 1 December). */}
      <SectionHeader title="About this issue" hover="none" className="-mx-2" {...(read.state === 'ready' ? { count: read.entries.length } : {})} {...(open ? { trailing: open } : {})} />
      {read.state === 'error' ? (
        // A read that failed says so in words, never as no entries (Katerina, 1 December).
        <EmptyState scope="section" message="Couldn’t load this issue’s Journal entries." {...(onRetry ? { action: { label: 'Try again', onClick: onRetry } } : {})} />
      ) : (
        <JournalTimeline entries={read.entries} label="About this issue" {...timeline} />
      )}
    </section>
  )
}
