/**
 * CONCEPT — the parts Ship's Insights, Journal and Risks tabs draw. One entry and one timeline for all three
 * (Miky, 16 Nov: "simplify our UX elements so we don't have so many different UX concepts"):
 * - an item reads as a conversation message: face, name, its tag (as Peek's mark label), when and where in the
 *   header; its title and summary below (an Update's whole text); Accept and ✕ while Proposed;
 * - the list is one unbroken line with a square at each entry, as a thread's marks in Peek; no date headers;
 * - the conversation's "New" line where what you have seen begins.
 * Reuses: the kit's Card, StatusMark, Button, IconButton, Avatar, MetaText, EmptyState, Tabs.
 */
import { Fragment, createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { IconBox, IconCircleDot, IconExternalLink, IconFileText, IconTarget, IconTrash, IconUsers, IconX } from '@tabler/icons-react'
import { Avatar, Button, Card, Chip, EmptyState, IconButton, MetaText, SectionHeader, SkeletonList, StatusMark, Tabs, WithTooltip, cn, type ChipType } from '@estiva-app/ui'
import { CHIP_TYPE, MarkChip, QUESTION_COLOUR, TYPE_META, statusOption, type ItemType, type Status } from './MarkAs'
import { CATEGORIES, PROJECT, type Item, type Source } from './fixtures'
import { PanelSection, Quiet } from './PanelParts'

/** True on a page that gathers items from many places (a team, an Initiative): each item then says where it lives. */
export const ShowWhere = createContext(false)

/**
 * What an answer does past its own card (third look, 9 and 10): the tab that holds the list moves the item to where it
 * now belongs and says so in the kit's toast, bottom-left, with Undo, as Peek does. Without a tab around it, a card
 * keeps its answer to itself.
 */
export const Answered = createContext<((item: Item, status: Status) => void) | undefined>(undefined)

/** A card's status and how to change it: the tab's, when a tab holds the list; else the card's own. */
export function useAnswer(item: Item): [Status, (status: Status) => void] {
  const answered = useContext(Answered)
  const [own, setOwn] = useState<Status>(item.status)
  return answered ? [item.status, (s) => answered(item, s)] : [own, setOwn]
}

const WHERE_ICON = { issue: IconCircleDot, project: IconBox, initiative: IconTarget }

/**
 * Where an item lives, as a chip after its title (Miky, 18 Nov: on a team's lists "make it clear where it lives"): the
 * issue, the project or the Initiative it is about, by its kind's icon and its name, or the team's own. Hover says the
 * kind, and an issue's project.
 */
export function WhereChip({ item }: { item: Item }) {
  const show = useContext(ShowWhere)
  if (!show) return null
  const a = item.about
  const Icon = a ? WHERE_ICON[a.kind] : IconUsers
  const tip = !a ? `The team’s own: ${item.team}` : a.kind === 'issue' ? `Issue in ${a.project ?? PROJECT}` : a.kind === 'project' ? 'Project' : 'Initiative'
  return (
    <WithTooltip label={tip}>
      <span className="relative ml-2 inline-flex max-w-[240px] align-middle">
        <Chip href="#" onClick={(e) => e.preventDefault()} label={a ? a.title : item.team} leadingIcon={<Icon size={12} stroke={1.5} />} className="max-w-full" />
      </span>
    </WithTooltip>
  )
}

export function StatusOf({ item }: { item: Pick<Item, 'type' | 'status'> }) {
  const o = statusOption(item.type, item.status)
  return <StatusMark status={{ label: o.label, colour: o.colour ?? 'neutral' }} />
}

/** "From Katerina's message in Peek · Universal Navigation" — or "Typed by hand" for an item with no source. */
export function sourceLine(source?: Source) {
  if (!source) return 'Typed by hand'
  return `From ${source.author.name}’s ${source.what} in ${source.app} · ${source.place}`
}

/** Where it came from, by whom, when: the item panel's line. */
export function metaLine(item: Item) {
  const by = item.decidedBy ? `decided by ${item.decidedBy.name}, written by ${item.markedBy.name}` : item.source ? `marked by ${item.markedBy.name}` : `by ${item.markedBy.name}`
  return `${sourceLine(item.source)} · ${by} · ${item.at}`
}

/**
 * Add (primary) and a secondary ✕ on a suggested item, signed as you (Miky, 16 Nov, in place of Yes / No): a suggested
 * highlight is added to this project, not accepted (Miky, 17 Nov and 8 Dec).
 */
export function AcceptReject({ onAnswer, waitingOn, label = 'Add', not = 'Not for this project' }: { onAnswer?: (accept: boolean) => void; waitingOn?: string; label?: string; not?: string }) {
  if (waitingOn) return <MetaText tone="muted">Waiting for {waitingOn}</MetaText>
  return (
    <div className="flex shrink-0 items-center gap-1">
      {/* Ship is a reading app (Miky, 8 Dec): Add takes a suggested highlight into this project, and ✕ says "not for this
          project" only. The highlight itself stays, for any other project or app to use. */}
      <Button size="small" variant="primary" onClick={() => onAnswer?.(true)}>
        {label}
      </Button>
      <IconButton variant="muted" tooltip={not} aria-label={not} onClick={() => onAnswer?.(false)}>
        <IconX size={16} stroke={1.5} />
      </IconButton>
    </div>
  )
}

export const acceptedStatus = (item: Pick<Item, 'type'>): Status => (item.type === 'risk' || item.type === 'todo' ? 'open' : 'accepted')

/**
 * An item's word in its header, as Peek's small chip (Katerina, 29 Nov: "the word as Peek's small chip in the Journal —
 * agree"): its icon and colour; an Insight's chip says its category, as its box always did.
 */
export function ItemTag({ item }: { item: Item }) {
  return <MarkChip word={item.word} {...(item.type === 'insight' ? { label: item.category ?? 'Insight' } : {})} />
}

/** Who the header names: whoever wrote the words, or typed the item when it has no source. */
const authorOf = (item: Item) => item.source?.author ?? item.markedBy

/**
 * One item as a conversation message (Miky, 16 Nov: "more aligned with how conversation is structured"): the header
 * is the face, the name, the tag, when and where from; the body its title and summary, an Update's whole text;
 * Accept and ✕ at the header's end while Proposed. The same entry in all three tabs and on the issue page.
 */
export function ItemEntry({ item, me = 'miky', onOpen, selected }: { item: Item; me?: string; onOpen?: () => void; selected?: boolean }) {
  const [status, setStatus] = useAnswer(item)
  const proposed = status === 'proposed'
  // A Decision naming someone else waits for them (Decided, 16 Nov).
  const waitingOn = proposed && item.decidedBy && item.decidedBy.key !== me ? item.decidedBy.name : undefined
  const ended = ENDED.includes(status)
  // In a list, two lines at most (review, 17 Nov: a long Update read as a whole page); the rest opens with the entry.
  const body = item.summary ?? item.details
  const where = item.source ? `${item.source.app} · ${item.source.place}` : item.decision ? 'From an open question' : 'Typed by hand'
  return (
    <Card fill="none" hover="fill" quietUntilHover onPress={onOpen} selected={selected}>
      <div className="flex flex-col gap-1 p-2">
        <div className="flex h-6 min-w-0 items-center gap-2">
          <Avatar name={authorOf(item).name} size={20} {...(authorOf(item).bot ? { bot: true } : {})} />
          <span className="shrink-0 text-body-2 font-medium text-text-primary">{authorOf(item).name}</span>
          <ItemTag item={item} />
          <span className="min-w-0 truncate">
            <MetaText tone="muted">
              {item.at} · {where}
            </MetaText>
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-2">
            {/* The Journal is a log with no action in it (Miky, 17 Nov), but for whoever it names as its decider: they answer it
                where they read it (the story "Journal, as Katerina"; Jan's build plan of 28 Nov). Jan's words (Q3). */}
            {proposed && (item.type !== 'journal' || item.decidedBy?.key === me) ? (
              <AcceptReject waitingOn={item.type === 'journal' ? undefined : waitingOn}onAnswer={(yes) => setStatus(yes ? acceptedStatus(item) : 'rejected')} />
            ) : LIVE.includes(status) ? null : (
              <StatusOf item={{ type: item.type, status }} />
            )}
          </span>
        </div>
        <div className={`flex flex-col gap-0.5 pl-7 ${ended ? 'opacity-60' : ''}`}>
          <span className={`text-body-2 font-medium text-text-primary ${status === 'superseded' ? 'line-through' : ''}`}>
            <TitleDot title={item.title} on={item.isNew} />
            <WhereChip item={item} />
          </span>
          {body && <span className="line-clamp-2 text-body-2 text-text-secondary">{body}</span>}
          {/* A Decision's Chosen and Not chosen stay; an Update's measures and open lines open with the entry. */}
          {item.word !== 'Update' && <JournalExtras item={item} />}
        </div>
      </div>
    </Card>
  )
}

/** What a Journal entry carries past its words, the same in the Journal and in its detail: an Update's measures and what it leaves open, a Decision's brief. */
export function JournalExtras({ item }: { item: Item }) {
  return (
    <>
      {item.decision && <Chosen decision={item.decision} />}
      {item.measures && <Measures measures={item.measures} />}
      {/* An Update's two parts as the panel's sections, one heading look (Katerina, 29 Nov, second look, 3). */}
      {item.stillOpen && (
        <PanelSection title="Still open">
          <ul className="flex list-disc flex-col gap-1 pl-5 text-body-2 text-text-secondary">
            {item.stillOpen.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </PanelSection>
      )}
      {item.artifact && <Artifact artifact={item.artifact} />}
    </>
  )
}

/** A Decision that answered a Question: the option chosen, the ones not, and the question it closed. */
function Chosen({ decision }: { decision: NonNullable<Item['decision']> }) {
  return (
    <div className="grid w-fit grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-0.5 pt-1 text-body-2">
      <span className="text-text-muted">Chosen</span>
      <span className="font-medium text-success-default">{decision.chosen}</span>
      {decision.notChosen.length > 0 && (
        <>
          <span className="text-text-muted">Not chosen</span>
          <span className="text-text-secondary">{decision.notChosen.join(' · ')}</span>
        </>
      )}
      <span className="text-text-muted">Question</span>
      <span className="text-text-secondary">{decision.question}</span>
    </div>
  )
}

/**
 * An Update's numbers as before → after, the after in green (finding 21: "design it so it won't break"): the measure in a
 * column that wraps, the numbers in one that never does, each row's numbers on its first line. The column of numbers is
 * as wide as its widest row, so the arrows line up; in the wide list it stops at 560px so the eye does not cross a gap.
 */
function Measures({ measures }: { measures: NonNullable<Item['measures']> }) {
  return (
    <PanelSection title="Measured">
      <div className="flex max-w-[560px] flex-col gap-1.5">
      <Quiet>{measures.caption}</Quiet>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-baseline gap-x-2 gap-y-1 text-body-2 tabular-nums">
        {measures.rows.map(([label, before, after]) => (
          <Fragment key={label}>
            <span className="min-w-0 text-text-secondary">{label}</span>
            <span className="whitespace-nowrap text-right text-text-muted">{before}</span>
            <span className="text-text-muted">→</span>
            <span className="whitespace-nowrap font-medium text-success-default">{after}</span>
          </Fragment>
        ))}
      </div>
      </div>
    </PanelSection>
  )
}

/** The brief or diagram a Decision was made on, as an attachment: the picture, then its page's title. */
function Artifact({ artifact }: { artifact: NonNullable<Item['artifact']> }) {
  return (
    <Card fill="inset" clip className="mt-1 flex max-w-[560px] flex-col">
      <img src={artifact.image} alt={artifact.caption} className="max-h-48 w-full object-cover object-left-top" />
      <div className="flex items-center gap-2 px-3 py-2">
        <IconFileText size={16} stroke={1.5} className="shrink-0 text-text-secondary" />
        <span className="shrink-0 text-body-2 font-medium text-text-primary">{artifact.title}</span>
        <span className="min-w-0 truncate">
          <MetaText tone="muted">{artifact.caption}</MetaText>
        </span>
      </div>
    </Card>
  )
}

/**
 * A title with its new dot kept to its last word (Katerina, 29 Nov, second look, 8): a wrapped title never leaves the dot
 * alone on a line of its own.
 */
export function TitleDot({ title, on }: { title: string; on?: boolean }) {
  if (!on) return <>{title}</>
  const cut = title.lastIndexOf(' ') + 1
  return (
    <>
      {title.slice(0, cut)}
      <span className="whitespace-nowrap">
        {title.slice(cut)}
        <NewDot on />
      </span>
    </>
  )
}

/** What is new since your last visit: one blue dot right after the title, the same in every list and the Journal (Miky, 16 Nov). */
export function NewDot({ on }: { on?: boolean }) {
  return on ? <span aria-label="New" className="ml-1.5 inline-block size-1.5 shrink-0 rounded-full bg-accent-primary align-middle" /> : null
}

/** The square on the line: the type's colour, hollow while Proposed, grey once ended. */
const MARKER: Record<ItemType, { border: string; fill: string }> = {
  insight: { border: 'border-warning-default', fill: 'bg-warning-default' },
  journal: { border: 'border-info-default', fill: 'bg-info-default' },
  risk: { border: 'border-error-default', fill: 'bg-error-default' },
  todo: { border: 'border-success-default', fill: 'bg-success-default' },
  highlight: { border: 'border-border-strong', fill: 'bg-border-strong' },
}
/** A Question's square is orange, not its type's red (Miky, 18 Nov), until it ends and goes grey. */
const markerOrange = (item: Item) =>
  item.word !== 'Question' || ENDED.includes(item.status) ? undefined : { borderColor: QUESTION_COLOUR, ...(item.status === 'proposed' ? {} : { backgroundColor: QUESTION_COLOUR }) }
const markerClass = (item: Item) =>
  item.status === 'proposed' ? `${MARKER[item.type].border} bg-bg-surface` : ENDED.includes(item.status) ? 'border-border-strong bg-border-strong' : `${MARKER[item.type].border} ${MARKER[item.type].fill}`

/**
 * Insights, Journal and Risks as one timeline, newest first: one unbroken line, a square at each entry level with its
 * name, as a thread's marks in Peek. No date headers: each entry says its date. What is new has the blue dot after
 * its title, as in every other list: no New line (Miky, 16 Nov: one marker).
 */
export function ItemTimeline({ items, onOpen, openId, me = 'miky', label }: { items: Item[]; onOpen?: (item: Item) => void; openId?: string; me?: string; label: string }) {
  const sorted = [...items].sort((a, b) => b.day.localeCompare(a.day))
  return (
    // 8px between entries (Katerina, 29 Nov): a hovered entry's fill no longer touches the next one's; the line runs on.
    <ol className="ml-2 flex flex-col gap-2 border-l-2 border-border-strong pl-5" aria-label={label}>
      {sorted.map((item) => (
        <li key={item.id} className="relative">
          <span aria-hidden className={`absolute -left-[25px] top-4 size-2 rounded-sm border-2 ${markerClass(item)}`} style={markerOrange(item)} />
          <ItemEntry item={item} me={me} selected={item.id === openId} onOpen={() => onOpen?.(item)} />
        </li>
      ))}
    </ol>
  )
}

// ——— The Journal's timeline, as the redesign draws it (Katerina, 29 Nov: "how the journal timeline looks") ———

/** "November", "October": the month an entry's day is in, for the timeline's quiet dividers. */
const monthOf = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })

/** A dot's fill by its word's colour (Jan's colours, as the chips): filled once added, a ring while it waits, grey once ended. */
const DOT_CLASSES: Record<ChipType, { fill: string; ring: string }> = {
  neutral: { fill: 'bg-text-secondary', ring: 'border-text-secondary' },
  brand: { fill: 'bg-accent-primary', ring: 'border-accent-primary' },
  info: { fill: 'bg-info-default', ring: 'border-info-default' },
  warning: { fill: 'bg-warning-default', ring: 'border-warning-default' },
  success: { fill: 'bg-success-default', ring: 'border-success-default' },
  error: { fill: 'bg-error-default', ring: 'border-error-default' },
}

/**
 * An entry's dot on the line, centred on its first row (the card's 1px edge, 14px in, a 24px row: 27px down), ringed in
 * the page's colour so the line stops around it.
 */
function TimelineDot({ item, status }: { item: Item; status: Status }) {
  const tone = DOT_CLASSES[CHIP_TYPE[item.word]]
  const look = ENDED.includes(status) ? 'bg-border-strong' : status === 'proposed' ? cn('border-2 bg-bg-base', tone.ring) : tone.fill
  return <span aria-hidden data-dot className={cn('absolute -left-6 top-6 -mt-px size-2 rounded-full ring-4 ring-bg-base', look)} />
}

/**
 * One entry of the Journal, read like a changelog: who, when and where on its first row with its word's chip at the row's
 * end; the title at body-1 under it, then its words; what it waits for, in a line of its own; a Decision's choice; its
 * brief. Whoever it names as its decider answers it where they read it (Jan's build plan, 28 Nov); the Journal has no
 * other action in it (Miky, 17 Nov).
 */
function JournalEntry({ item, me, onOpen, selected }: { item: Item; me: string; onOpen?: () => void; selected?: boolean }) {
  const [status, setStatus] = useAnswer(item)
  const proposed = status === 'proposed'
  const ended = ENDED.includes(status)
  const author = item.decidedBy ?? authorOf(item)
  const decider = proposed ? item.decidedBy : undefined
  const where = item.source ? `${item.source.app} · ${item.source.place}` : item.decision ? 'From an open question' : 'Typed by hand'
  const body = item.summary ?? item.details
  return (
    <div className={cn('relative', ended && 'opacity-70')}>
      <TimelineDot item={item} status={status} />
      <Card fill="none" hover="fill" quietUntilHover selected={selected} onPress={onOpen} className="flex flex-col gap-2 px-4 py-3.5">
        <span className="flex h-6 min-w-0 items-center gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-caption">
            <Avatar name={author.name} size={20} {...(author.bot ? { bot: true } : {})} />
            <span className="shrink-0 text-text-secondary">{author.name}</span>
            <span className="min-w-0 truncate text-text-muted">{`· ${item.at} · ${where}`}</span>
          </span>
          <span className="flex-1" />
          <NewDot on={item.isNew} />
          {ended && <StatusOf item={{ type: item.type, status }} />}
          <ItemTag item={item} />
        </span>
        <span className={cn('text-body-1 font-medium text-text-primary', status === 'superseded' && 'line-through decoration-text-muted')}>
          {item.title}
          <WhereChip item={item} />
        </span>
        {/* Two lines at most in the list (review, 17 Nov); the rest opens with the entry. */}
        {body && <span className="line-clamp-2 text-body-2 text-text-secondary">{body}</span>}
        {decider && (
          <span className="flex items-center justify-between gap-3 py-1">
            <MetaText tone="secondary">{decider.key === me ? `${item.markedBy.name} wrote this as your decision` : `Waiting for ${decider.name} to add it`}</MetaText>
            {decider.key === me && <AcceptReject label="Accept" not="Turn down" onAnswer={(yes) => setStatus(yes ? acceptedStatus(item) : 'rejected')} />}
          </span>
        )}
        {proposed && !decider && <MetaText tone="secondary">Suggested by {item.markedBy.name}</MetaText>}
        {item.decision && (
          <span className="flex flex-wrap gap-x-4 gap-y-1 text-caption">
            <span className="text-text-secondary">
              Chosen: <span className="text-text-primary">{item.decision.chosen}</span>
            </span>
            {item.decision.notChosen.length > 0 && <span className="text-text-muted">Not chosen: {item.decision.notChosen.join(' · ')}</span>}
          </span>
        )}
        {item.artifact && <Artifact artifact={item.artifact} />}
        {item.supersededBy && <MetaText tone="muted">Replaced by “{item.supersededBy}”</MetaText>}
      </Card>
    </div>
  )
}

/**
 * The Journal as one timeline, newest first, under quiet month dividers: one unbroken line (one element: anything
 * continuous is one element), from the first entry's dot to the last one's, measured as the entries grow and change;
 * the entries 8px apart beside it.
 */
export function JournalTimeline({ items, onOpen, openId, me = 'miky' }: { items: Item[]; onOpen?: (item: Item) => void; openId?: string; me?: string }) {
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
      const top = centre(dots[0])
      setLine({ top, height: centre(dots[dots.length - 1]) - top })
    }
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(ol)
    const changes = new MutationObserver(measure)
    changes.observe(ol, { childList: true, subtree: true })
    return () => (sizes.disconnect(), changes.disconnect())
  }, [])
  const sorted = [...items].sort((a, b) => b.day.localeCompare(a.day))
  let month = ''
  return (
    <ol ref={list} className="relative flex flex-col gap-2 pl-7" aria-label="Journal">
      {line && <span aria-hidden className="absolute left-2 w-0.5 -translate-x-1/2 rounded-full bg-border-default" style={{ top: line.top, height: line.height }} />}
      {sorted.map((item) => {
        const m = monthOf(item.day)
        const heading = m !== month ? ((month = m), m) : undefined
        return (
          <li key={item.id} className="flex flex-col gap-1">
            {heading && <SectionHeader title={heading} hover="none" look="quiet" className="mt-2" />}
            <JournalEntry item={item} me={me} selected={item.id === openId} onOpen={() => onOpen?.(item)} />
          </li>
        )
      })}
    </ol>
  )
}

/** The filter row above a list. Insights: by category; Journal: Decided, Updates, To decide; Risks: by status (Miky, 16 Nov). */
export function FilterRow({ type, value, onChange, items }: { type: ItemType; value: string; onChange: (v: string) => void; items: Item[] }) {
  if (type === 'insight') {
    const tabs = [{ id: 'all', label: 'All', count: items.length }, ...CATEGORIES.map((c) => ({ id: c, label: c, count: items.filter((i) => i.category === c).length }))]
    return <Tabs tabs={tabs} active={value} onChange={onChange} size="small" />
  }
  if (type === 'journal') {
    // Journal: what was decided, what was reported, what waits for a yes (Miky, 16 Nov); All keeps the rejected ones.
    const tabs = [{ id: 'all', label: 'All', count: items.length }, ...JOURNAL_FILTERS.map((f) => ({ id: f.id, label: f.label, count: filterItems(items, f.id).length }))]
    return <Tabs tabs={tabs} active={value} onChange={onChange} size="small" />
  }
  const end = { insight: 'Outdated', journal: 'Superseded', risk: 'Resolved', todo: 'Done, dropped', highlight: 'Sorted' }[type]
  const live = type === 'risk' || type === 'todo' ? 'Open' : 'Accepted'
  const tabs = [
    { id: 'all', label: 'All', count: items.length },
    { id: 'live', label: live, count: filterItems(items, 'live').length },
    { id: 'proposed', label: 'Proposed', count: filterItems(items, 'proposed').length },
    { id: 'ended', label: `${end} and rejected`, count: filterItems(items, 'ended').length },
  ]
  return <Tabs tabs={tabs} active={value} onChange={onChange} size="small" />
}

export const LIVE: Status[] = ['accepted', 'open']
export const ENDED: Status[] = ['outdated', 'superseded', 'resolved', 'rejected', 'done', 'dropped']
const JOURNAL_FILTERS = [
  { id: 'decided', label: 'Decided' },
  { id: 'updates', label: 'Updates' },
]
export function filterItems(items: Item[], filter: string) {
  if (filter === 'decided') return items.filter((i) => i.word === 'Decision' && (i.status === 'accepted' || i.status === 'superseded'))
  if (filter === 'updates') return items.filter((i) => i.word === 'Update' && i.status !== 'rejected')
  if (filter === 'to-decide') return items.filter((i) => i.status === 'proposed')
  if (filter === 'live') return items.filter((i) => LIVE.includes(i.status))
  if (filter === 'proposed') return items.filter((i) => i.status === 'proposed')
  if (filter === 'ended') return items.filter((i) => ENDED.includes(i.status))
  if ((CATEGORIES as string[]).includes(filter)) return items.filter((i) => i.category === filter)
  return items
}

/** A list's state: what to draw while it loads, when it failed, when it is empty. */
export type ListState = 'ready' | 'loading' | 'error' | 'empty'
export function ListStateView({ state, type, children }: { state: ListState; type: ItemType; children: ReactNode }) {
  if (state === 'loading') return <SkeletonList rows={4} />
  // The way out it names, as the kit's button at the line's end (third look, 19).
  if (state === 'error') return <EmptyState scope="section" message={`Couldn’t load the ${TYPE_META[type].plural.toLowerCase()}.`} action={{ label: 'Try again', onClick: () => undefined }} />
  if (state === 'empty')
    return (
      <EmptyState
        scope="section"
        icon={TYPE_META[type].icon(24)}
        message={
          {
            insight: 'No insights yet. Mark a message, a comment or a block as an Insight and it shows here.',
            journal: 'Nothing in the journal yet. Write the first update or decision above, or mark a message, a comment or a block as one.',
            risk: 'No risks yet. Mark a message, a comment or a block as a Concern or a Question.',
            todo: 'No to-dos yet. Mark a message, a comment or a block as a To-do.',
            highlight: 'Nothing to sort.',
          }[type]
        }
      />
    )
  return <>{children}</>
}
