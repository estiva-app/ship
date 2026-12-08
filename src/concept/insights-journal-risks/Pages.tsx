/**
 * CONCEPT — Ship's pages for Insights, Journal and Risks, drawn on today's frame (PageHeader, Breadcrumb, the kit's
 * Tabs under it, ScrollArea, Centred, LiveHeader, the 384px column beside the page), changing only what this adds:
 * - the project's tabs Overview · Issues · Insights · Journal · Risks (Miky's sketch, 16 Nov); Overview gets What's new;
 * - the issue page lists the items about it (record: every app that opens a file shows its items);
 * - an item's own page, shaped like an issue's;
 * - the team page (today's Projects page for one team) gets the team's own lists.
 * Brought up to today's Ship (Katerina, 29 Nov): its header (the team's chip, Edited, the people pill, Add issue), an
 * issue's pickers, today's team page as the team's first tab; and one column beside the page, an opened item on top of
 * the comments, as in Peek and Leaf.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { IconAlertCircle, IconBox, IconLayoutKanban, IconList, IconLock, IconPlus, IconTarget, IconTrash, IconUsers } from '@tabler/icons-react'
import { Board } from '@/components/Board'
import { serializeBlockDocument } from '@estiva-app/protocol'
import { Button, Card, EmptyState, IconButton, ItemList, Link, ListSection, MembersPill, MenuItem, MenuSeparator, MetaText, NoAccessNotice, PageHeader, SectionHeader, SkeletonList, Tabs, useToast } from '@estiva-app/ui'
import { EdgeHeader } from './PanelParts'
import { cn } from '@/lib/cn'
import { Breadcrumb } from '@/components/ui/Breadcrumb'
import { ScrollArea } from '@/components/ui/ScrollArea'
import { Centred } from '@/components/layout/ReadingColumn'
import { LiveHeader } from '@/components/editing/LiveHeader'
import { ConceptBlockRows } from '@/components/editing/blockRows'
import { OverviewPanel } from '@/components/OverviewPanel'
import { PageActions } from '@/components/PageActions'
import { IssueFields, ProjectFields } from '@/components/PageFields'
import { workItems } from '@/components/workItems'
import { useSideColumn } from '@/pages/sideColumn'
import { ISSUE_STATUSES, hrefFor } from '@/fixtures/issues'
import { PROJECT_STATUSES } from '@/fixtures/projects'
import { MarkAsRows, MarkedNotice, TYPE_META, TYPE_OF, blockLineCss, markedBlockAt, useMarkHover, wordIcon, wordTone, type ItemType, type MarkWord, type Status } from './MarkAs'
import { Answered, ENDED, FilterRow, ItemTimeline, JournalTimeline, ListStateView, ShowWhere, filterItems, type ListState } from './ItemParts'
import { ELSEWHERE, INITIATIVES, initiativesOf } from './lens'
import { CONCEPT_ACTIVITY, CONCEPT_HISTORY, CONCEPT_PEOPLE, MEMBERS, ShipHeader } from './ShipParts'
import { ItemFields, ItemPanel, commentsOn } from './ItemPanel'
import { ItemContent } from './ItemDetail'
import { InsightGrid, NewlySuggested, RiskDashboard } from './ShipLists'
import { BuildPlan, ScopeBoxes, ScopePanel, placedSaid, planRows } from './BuildPlan'
import { JournalBox } from './JournalBox'
import { AgentClaim, SESSIONS_WAITING, SessionsTab } from './Agents'
import { DecideDialog, waited } from './ItemKinds'
import { CommentsColumn, type StoryComment } from './CommentsColumn'
import { HAND_TYPED, ITEMS, KATERINA, MIKY, PROJECT, TEAM, decide, type Item } from './fixtures'

const noop = () => {}
export type ConceptTab = 'overview' | 'issues' | 'insights' | 'journal' | 'risks' | 'sessions'
const TAB_TYPE: Record<string, ItemType | undefined> = { insights: 'insight', journal: 'journal', risks: 'risk' }

/** A description as blocks with ids, so a block's menu can mark it and a story can draw its line by id. */
export const blocksDoc = (...paragraphs: [string, string][]) =>
  serializeBlockDocument({ type: 'doc', content: paragraphs.map(([id, words]) => ({ type: 'paragraph', id, content: [{ type: 'text', text: words }] })) })

const PROJECT_DOC = blocksDoc(
  ['p1', 'Ship and Leaf get the same sidebar as Peek: Teams and Topics at the top, Folders gone from the navigation.'],
  ['p2', 'A file opened from anywhere shows where it belongs: its team and topic are selected on the left.'],
  ['p3', 'Who leads a topic and who can read it stays what the team says; nothing about access changes in this project.'],
  ['p4', 'Katerina judges the look on the prototype; the build issues follow from the approved stories.'],
)

/** The block menu's Mark as…, through the concept hook in blockRows; marks at once and says so. */
function MarkableBlocks({ children, team, about, marked: m0 = {}, changed = [], onOpenBlock }: { children: ReactNode; team: string; about?: string; marked?: Record<string, ItemType>; changed?: string[]; onOpenBlock?: (blockId: string) => void }) {
  const [marked, setMarked] = useState(m0)
  const [notice, setNotice] = useState<{ word: MarkWord; title: string }>()
  // The title starts from the block's first sentence (concept: read off the drawn block) and is edited in the notice.
  const titleOf = (id: string) => (document.querySelector(`[data-block-id="${id}"]`)?.textContent ?? '').split(/(?<=[.!?])\s/)[0].slice(0, 80)
  // Mark as, or Open on a marked block; its Delete highlight last, after a line, red with the bin as the menu's own
  // Delete (as Leaf's block menu, Katerina's Q3 there).
  const rows = (id: string) => (
    <>
      <MarkAsRows
        mark={marked[id] ? { type: marked[id], word: TYPE_META[marked[id]].label as MarkWord, title: '', href: '#', status: 'accepted' } : undefined}
        onMark={(word) => (setMarked((m) => ({ ...m, [id]: TYPE_OF[word] })), setNotice({ word, title: titleOf(id) }))}
        onOpen={() => onOpenBlock?.(id)}
      />
      {marked[id] && (
        <>
          <MenuSeparator />
          <MenuItem label="Delete highlight" destructive leading={<IconTrash size={16} stroke={1.5} />} onClick={() => setMarked((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== id)))} />
        </>
      )}
    </>
  )
  const hover = useMarkHover(marked)
  return (
    <ConceptBlockRows.Provider value={rows}>
      <style>{blockLineCss(marked, changed)}</style>
      {hover}
      {/* @estiva-escape(no-raw-interactive): concept only — the margin label is CSS on the editor's own block, so its click is read here. */}
      <div onClickCapture={(e) => { const id = markedBlockAt(e, marked); if (id) onOpenBlock?.(id) }}>{children}</div>
      {notice && <MarkedNotice word={notice.word} team={team} about={about} title={notice.title} onClose={() => setNotice(undefined)} />}
    </ConceptBlockRows.Provider>
  )
}

/**
 * Overview, levelled up (Miky, 16 Nov): it leads with what needs you, the blocker waiting on you, the question ready
 * for you to decide, what waits for you to accept, each one click from acting. Then one quiet line of what is new
 * since your last visit. What "new" counts is still Miky's call.
 */
function NeedsYou({ all, me, onTab, onOpen, onDecide, openId }: { all: Item[]; me: string; onTab: (t: ConceptTab) => void; onOpen: (i: Item) => void; onDecide: (i: Item) => void; openId?: string }) {
  const live = all.filter((i) => !ENDED.includes(i.status))
  const blocking = live.filter((i) => i.word === 'Blocker' && i.status !== 'proposed' && i.waitingOn?.key === me)
  const deciding = live.filter((i) => i.word === 'Question' && i.status !== 'proposed' && i.step === 'decide' && i.decider?.key === me)
  const toAccept = live.filter((i) => i.status === 'proposed' && (!i.decidedBy || i.decidedBy.key === me))
  const tabOf = (t: ItemType): ConceptTab => (t === 'insight' ? 'insights' : t === 'journal' ? 'journal' : 'risks')
  const rows: { item: Item; why: string; action?: string }[] = [
    ...blocking.map((item) => ({ item, why: `Blocks the team · waiting on you ${waited(item.day)}`, action: 'Open' })),
    ...deciding.map((item) => ({ item, why: 'Ready for you to decide', action: 'Decide' })),
  ]
  // Only what waits on you (Miky, 19 Nov): a new item is not a chore to accept or sort. Its tab's dot says it is new,
  // and agents weigh a Proposed one lower than an accepted or discussed one; loops sort and consolidate the rest.
  const n = rows.length
  return (
    // As the redesign has it (Katerina, 29 Nov): the heading 4px over its box, on the title's and the paragraphs' line;
    // 32px between the box and the description, a section's break; each row's title 4px over its line. The box keeps
    // the yellow outline while a blocker waits on you (Katerina, 29 Nov: "just keep the yellow outline").
    <section aria-label="Needs you" className="mb-3 flex flex-col gap-1">
      {/* The count is the rows below it (review, 17 Nov); the tabs' dots already say what is new. */}
      <EdgeHeader title="Needs you" count={n} hover="none" />
      {n === 0 ? (
        <MetaText tone="muted">Nothing waits for you.</MetaText>
      ) : (
        <Card fill="surface" clip attention={blocking.length ? 'warning' : undefined}>
          <ul aria-label="Needs you">
            {rows.map(({ item, why, action }) => (
              // The open row lit with the selected fill, as the open card is on Insights (third look, 13).
              <li key={item.id} className={cn('relative flex items-center gap-3 border-b border-border-subtle px-4 py-2.5 last:border-b-0', item.id === openId && 'bg-bg-selected')}>
                {/* Each row its word's own icon in its colour: the Blocker's, the Question's. */}
                <span className="flex shrink-0" style={wordTone(item.word)}>
                  {wordIcon(item.word, 16)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <Link href="#" variant="quiet" truncate cover onClick={(e) => (e.preventDefault(), onOpen(item))}>
                    <span className="text-text-primary">{item.title}</span>
                  </Link>
                  <span className="truncate text-caption text-text-muted">{why}</span>
                </span>
                <span className="relative shrink-0">
                  <Button variant={action === 'Decide' ? 'primary' : 'outlined'} size="small" onClick={() => (action === 'Decide' ? onDecide(item) : onOpen(item))}>
                    {action}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  )
}

/**
 * Insights, Journal or Risks: the filter row, then each list's own view (Miky, 16 Nov): Insights a grid of boxes,
 * Journal the timeline in the reading column, Risks a table as wide as Issues'.
 */
/** A highlight another app made (a Leaf page, a Peek message): Ship only uses it, and answers for this project alone. */
const madeElsewhere = (i: Item) => !!i.source && i.source.app !== 'Ship'

function ItemsTab({ type, all = ITEMS, state, onOpen, openId, me, onDecide, deciding, every }: { type: ItemType; all?: Item[]; state: ListState; onOpen: (i: Item) => void; openId?: string; me?: string; onDecide?: (item: Item, choice: number, why: string) => void; deciding?: string; every?: boolean }) {
  const [typed, setTyped] = useState<Item[]>([])
  // The answers given on this tab (third look, 9 and 10): Add moves a suggestion into the list below, without its dot;
  // ✕ takes it away; the kit's toast says which, bottom-left, and its Undo puts the item back where it was.
  const [answers, setAnswers] = useState<Record<string, Status>>({})
  const { showToast } = useToast()
  const answer = (item: Item, status: Status) => {
    const before = item.status
    setAnswers((a) => ({ ...a, [item.id]: status }))
    showToast({
      label: status === 'rejected' ? (madeElsewhere(item) ? 'Not for this project' : `${item.word} rejected`) : `Added to ${type === 'journal' ? 'the Journal' : TYPE_META[type].tab}`,
      type: status === 'rejected' ? 'neutral' : 'success',
      actionLabel: 'Undo',
      onAction: () => setAnswers((a) => ({ ...a, [item.id]: before })),
    })
  }
  const answered = (i: Item): Item => (answers[i.id] ? { ...i, status: answers[i.id], isNew: answers[i.id] === 'proposed' && i.isNew } : i)
  // `every` (highlights-in-leaf, for Miky's look): the Journal lists a project's highlights of every word, not only its
  // Decisions, Updates and To-dos, in place of the Insights and Risks tabs.
  const items = [...(type === 'journal' ? typed : []), ...all.filter((i) => i.type === type || (every && i.type !== 'highlight')), ...(type === 'risk' ? [HAND_TYPED] : [])]
    // ✕ on a highlight made in another app is this project's own "not for this project" (record
    // a-highlight-is-made-on-one-side-and-used-on-the-other-…, 8 Dec): it leaves this project's lists and nothing else
    // changes; the highlight stays for any other project or app. Only Ship's own items are rejected.
    .filter((i) => !(madeElsewhere(i) && answers[i.id] === 'rejected'))
    .map(answered)
    // A rejected insight leaves the Insights; Risks count theirs in Resolved and rejected, the Journal keeps its log.
    .filter((i) => type !== 'insight' || i.status !== 'rejected')
  const [filter, setFilter] = useState('all')
  // What is suggested and not yet added sits in one section above Insights' and Risks' own lists. The Journal is a
  // log for looking back, with no action in it (Miky, 17 Nov): a suggested entry sits in its place in the log.
  const log = type === 'journal'
  // Jan's order (Katerina, 29 Nov: "make sure we follow Jan's"): Newly suggested first, then the filter row over the
  // list it filters; the Journal's under its writing box. The row counts only what it filters (third look, 15).
  const suggested = log ? [] : items.filter((i) => i.status === 'proposed')
  const listed = log ? items : items.filter((i) => i.status !== 'proposed')
  const shown = filterItems(listed, filter)
  const filters = type !== 'risk' && (
    <div className="flex items-center justify-between gap-3">
      <FilterRow type={type} value={filter} onChange={setFilter} items={listed} />
      {/* A subtle + to add an insight by hand, beside the filters (Miky, 16 Nov). */}
      {!log && (
        <IconButton variant="muted" tooltip="Add an insight" aria-label="Add an insight" onClick={noop}>
          <IconPlus size={16} stroke={1.5} />
        </IconButton>
      )}
    </div>
  )
  const nothing = type === 'insight' && filter !== 'all' && !shown.length
  return (
    <Answered.Provider value={answer}>
      {/* The Journal reads at the reading width, its box with it (Miky, 17 Nov: the box was "super wide"). 32px between the
          tab's sections (Katerina, 29 Nov, second look, 12); its own list keeps 24px inside. 24px under the tabs, not 16
          (Katerina, 29 Nov: the writing box "should have more spacing" from the tabs). */}
      <div className={cn('flex w-full flex-col gap-8 pt-2', log && 'mx-auto max-w-3xl')}>
        <NewlySuggested items={suggested} onOpen={onOpen} openId={openId} me={me} />
        <div className="flex flex-col gap-6">
          {/* The Journal is written in a box at its top, not behind a + (Miky, 17 Nov); empty, it is how the first entry is
              written, so it stays (finding 24). */}
          {log && (state === 'ready' || state === 'empty') && <JournalBox onAdd={(i) => setTyped((t) => [i, ...t])} />}
          <ListStateView state={typed.length && state === 'empty' ? 'ready' : state} type={type}>
            {/* Risks are a dashboard of three sections, so no filter row (Miky, 16 Nov). */}
            {filters}
            {nothing && <EmptyState scope="section" message={`No ${filter} insights.`} />}
            {type === 'insight' && <InsightGrid items={shown} onOpen={onOpen} openId={openId} me={me} />}
            {type === 'journal' && <JournalTimeline items={state === 'empty' ? typed : shown} onOpen={onOpen} openId={openId} me={me} />}
            {type === 'risk' && <RiskDashboard items={shown} onOpen={onOpen} openId={openId} me={me} onDecide={onDecide} deciding={deciding} />}
          </ListStateView>
        </div>
      </div>
    </Answered.Provider>
  )
}

/**
 * The column beside the page holds one thing at a time, as today's Ship (useSideColumn): an opened item on top, then
 * the Overview or the comments under it — ✕ on the item brings back what was there (Katerina, 29 Nov: "the highlight
 * panel should be shown on top of the comments panel, because that's how we do it in Peek and Leaf now").
 */
function SideColumn({ item, scope, overview, comments }: { item?: ReactNode; scope?: ReactNode; overview?: ReactNode; comments?: ReactNode }) {
  const top = item ?? scope ?? overview ?? comments
  return top ? <>{top}</> : null
}

/**
 * The header's comments and side-panel buttons while an item is open on top of them (third look, 12): each shows as off,
 * since what it names is under the item, and pressing it closes the item and brings that up. One thing at a time beside
 * the page, as in today's Ship.
 */
function besideItem(side: ReturnType<typeof useSideColumn>, itemOpen: boolean, closeItem: () => void) {
  const take = (s: ReturnType<typeof useSideColumn>['comments']) => ({
    shown: s.shown && !itemOpen,
    onShownChange: (on: boolean) => (itemOpen ? (closeItem(), s.onShownChange(true)) : s.onShownChange(on)),
  })
  return { comments: take(side.comments), overview: take(side.overview) }
}

/** The project page: today's header and tab row, three more tabs; an item opens beside its list, on top of the comments. */
export function ProjectPage({ start = 'overview', listState = 'ready', me = 'miky', open: open0, side: side0 = 'none', decided, deciding, every }: { start?: ConceptTab; listState?: ListState; me?: string; open?: string; side?: 'comments' | 'overview' | 'none'; decided?: string; deciding?: string; every?: boolean }) {
  const [tab, setTab] = useState<ConceptTab>(start)
  // A tab's dot says it holds something new for you until you open it (third look, 16): never on the tab you are on or
  // have opened, so an empty or failed tab never wears one.
  const [seen, setSeen] = useState<ConceptTab[]>([start])
  const goTab = (t: ConceptTab) => (setTab(t), setSeen((s) => (s.includes(t) ? s : [...s, t])))
  const unread = (t: ConceptTab, fresh: boolean) => fresh && !seen.includes(t)
  // Issues in two views (Miky, 18 Nov): the List, by milestone, and today's Board. The List replaced the Dashboard
  // and the Table, once the Dashboard became a list.
  const [view, setView] = useState<'list' | 'board'>('list')
  // A line to decide opens beside the List; where each was placed is kept here, so the List and the panel agree.
  const [placed, setPlaced] = useState<Record<string, string>>({})
  const [scopeId, setScopeId] = useState<string>()
  const { showToast } = useToast()
  // Accept, ✕ or another place, from a row, a box or the panel: the line leaves Scope to decide, and its panel closes.
  // The toast says where it went, with Undo, as every answer here does (the redesign, Katerina, 29 Nov).
  const place = (id: string, to: string) => {
    setPlaced((p) => ({ ...p, [id]: to }))
    setScopeId((o) => (o === id ? undefined : o))
    showToast({
      label: to === 'not' ? 'Not doing' : `Put in ${placedSaid(id, to)}`,
      type: to === 'not' ? 'neutral' : 'success',
      actionLabel: 'Undo',
      onAction: () => setPlaced((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== id))),
    })
  }
  // Decide changes the lists in place: the question resolves, its Decision joins the Journal (Miky, 16 Nov).
  const [all, setAll] = useState<Item[]>(() => (decided ? decide(ITEMS, decided, Math.max(0, ITEMS.find((i) => i.id === decided)?.options?.findIndex((o) => o.lean) ?? 0)) : ITEMS))
  const [open, setOpen] = useState<Item | undefined>(all.find((i) => i.id === open0))
  const [decidingId, setDecidingId] = useState(deciding)
  // A question whose Decide was pressed in Needs you: the dialog on its own over the Overview (the redesign).
  const [asking, setAsking] = useState<Item>()
  // Decided: the page stays on its tab (Katerina, 29 Nov: no jump away), the toast says where it went, the Journal one
  // press away (the redesign).
  const sayDecided = () => showToast({ label: 'Decided · in the Journal', type: 'success', actionLabel: 'Open Journal', onAction: () => goTab('journal') })
  const onDecide = (q: Item, choice: number, why: string) => {
    const next = decide(all, q.id, choice, why)
    setAll(next)
    setOpen((o) => (o ? next.find((i) => i.id === o.id) : o))
    sayDecided()
  }
  // From the Overview the new Decision opens beside it.
  const onDecideHere = (q: Item, choice: number, why: string) => {
    const next = decide(all, q.id, choice, why)
    setAll(next)
    setAsking(undefined)
    setOpen(next.find((i) => i.id === `d-${q.id}`))
    sayDecided()
  }
  const onOpenItem = (i: Item) => setOpen((o) => (o?.id === i.id ? undefined : i))
  const side = useSideColumn(side0)
  const counts = useMemo(() => ({ insight: all.filter((i) => i.type === 'insight' && i.isNew).length, journal: all.filter((i) => i.type === 'journal' && i.isNew).length, risk: all.filter((i) => i.type === 'risk' && i.isNew).length }), [all])
  const tabs: { id: ConceptTab; label: string; count?: number; unread?: boolean }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'issues', label: 'Issues' },
    { id: 'insights', label: 'Insights', unread: unread('insights', counts.insight > 0) },
    { id: 'journal', label: 'Journal', unread: unread('journal', counts.journal > 0) },
    { id: 'risks', label: TYPE_META.risk.tab, unread: unread('risks', counts.risk > 0) },
    { id: 'sessions', label: 'AI sessions', unread: unread('sessions', SESSIONS_WAITING) },
  ]
  const [status, setStatus] = useState('in_progress')
  // The lead is one of the prototype's own people (finding 12).
  const [lead, setLead] = useState('miky')
  // A Journal that lists every word (highlights-in-leaf, option A) opens any of them beside it.
  const shownItem = open && (tab === 'overview' || open.type === TAB_TYPE[tab] || (every && tab === 'journal')) ? open : undefined
  const header = besideItem(side, !!shownItem, () => setOpen(undefined))
  return (
    <div data-surface="project" className="flex min-h-0 flex-1 [contain:size]">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <ShipHeader
          crumbs={[{ label: 'Projects', href: '#/projects' }, { label: PROJECT, icon: <IconBox size={16} stroke={1.5} /> }]}
          actions={<PageActions what="project" comments={header.comments} overview={header.overview} archive="none" onArchive={noop} onDelete={noop} onCopyLink={noop} />}
        />
        <div className="flex min-h-8 items-center gap-3 px-6">
          {/* Six tabs (Katerina, 29 Nov: keep all six): with a column open beside the page they no longer fit, so they
              scroll sideways in their own row rather than break a label onto two lines. */}
          <ScrollArea orientation="horizontal" className="min-w-0 flex-1" contentClassName="relative w-max">
            <Tabs tabs={tabs} active={tab} onChange={goTab} />
          </ScrollArea>
          {/* Today's view switch at the right of the tab row: List, then Board. */}
          {tab === 'issues' && (
            <span className="flex shrink-0">
              <Tabs
                tabs={[
                  { id: 'list', label: 'List', icon: <IconList size={16} stroke={1.5} /> },
                  { id: 'board', label: 'Board', icon: <IconLayoutKanban size={16} stroke={1.5} /> },
                ]}
                active={view}
                onChange={setView}
                size="small"
              />
            </span>
          )}
          {/* Add issue at the row's end on the Issues tab only (Katerina, 29 Nov); it keeps its width. */}
          {tab === 'issues' && (
            <span className="flex shrink-0">
              <Button variant="primary" onClick={noop}>
                Add issue
              </Button>
            </span>
          )}
        </div>
        <ScrollArea className="min-h-0 min-w-0 flex-1" contentClassName="relative flex flex-col gap-6 px-6 pb-5">
          {tab === 'overview' && (
            <Centred>
              <MarkableBlocks team={TEAM} about={PROJECT} marked={{ p2: 'insight' }} onOpenBlock={() => setOpen(ITEMS.find((i) => i.id === 'i1'))}>
                <LiveHeader
                  fields={
                    // Needs you under the title, above the document, which can stay long (Miky, 17 Nov).
                    <div className="flex flex-col gap-6">
                      <ProjectFields status={status} statuses={PROJECT_STATUSES} onStatusChange={setStatus} lead={lead} people={CONCEPT_PEOPLE} onLeadChange={setLead} done={2} total={7} />
                      <NeedsYou all={all} me={me} onTab={goTab} onOpen={(i) => setOpen(i)} onDecide={(i) => setAsking(i)} openId={open?.id} />
                    </div>
                  }
                  title={PROJECT}
                  titlePlaceholder="Untitled project"
                  onRename={() => true}
                  summary="Ship and Leaf get Peek's Teams and Topics sidebar."
                  description={PROJECT_DOC}
                  format="blocks"
                  onDescribe={() => true}
                  onCommentOnBlock={noop}
                />
              </MarkableBlocks>
            </Centred>
          )}
          {/* 24px under the tabs, as the other tabs (the redesign, Katerina, 29 Nov). */}
          {tab === 'issues' && (
            <div className="pt-2">
              {view === 'board' ? (
                // On the Board, Scope to decide is boxes under the columns (Miky, 18 Nov); on the List, rows.
                <div className="flex flex-col gap-6">
                  <Board issues={planRows()} statuses={ISSUE_STATUSES} hrefFor={hrefFor} />
                  <ScopeBoxes placed={placed} openId={scopeId} onOpen={(id) => setScopeId((o) => (o === id ? undefined : id))} onPlace={place} />
                </div>
              ) : (
                <BuildPlan placed={placed} openId={scopeId} onOpen={(id) => setScopeId((o) => (o === id ? undefined : id))} onPlace={place} />
              )}
            </div>
          )}
          {tab === 'insights' && <ItemsTab type="insight" all={all} state={listState} onOpen={onOpenItem} openId={open?.id} me={me} />}
          {tab === 'journal' && <ItemsTab type="journal" every={every} all={all} state={listState} onOpen={onOpenItem} openId={open?.id} me={me} />}
          {tab === 'risks' && <ItemsTab type="risk" all={all} state={listState} onOpen={onOpenItem} openId={open?.id} me={me} onDecide={onDecide} deciding={deciding} />}
          {tab === 'sessions' && (
            <div className="pt-2">
              <SessionsTab />
            </div>
          )}
        </ScrollArea>
      </div>
      <SideColumn
        item={shownItem && <ItemPanel item={shownItem} me={me} here={PROJECT} onClose={() => (setOpen(undefined), setDecidingId(undefined))} deciding={shownItem.id === decidingId} onDecide={(c, why) => onDecide(shownItem, c, why)} />}
        scope={tab === 'issues' && scopeId && !placed[scopeId] ? <ScopePanel key={scopeId} id={scopeId} onPlace={(to) => place(scopeId, to)} onClose={() => setScopeId(undefined)} /> : undefined}
        overview={
          side.overview.shown ? (
            <div className="flex shrink-0 flex-col border-l border-border-default">
              <OverviewPanel activity={CONCEPT_ACTIVITY} history={CONCEPT_HISTORY} />
            </div>
          ) : undefined
        }
        comments={
          side.comments.shown ? (
            <div className="flex shrink-0 flex-col border-l border-border-default">
              <CommentsColumn team={TEAM} about={PROJECT} comments={PROJECT_COMMENTS} onOpenItem={(id) => setOpen(all.find((i) => i.id === id))} />
            </div>
          ) : undefined
        }
      />
      {asking && <DecideDialog item={asking} onDecide={(c, why) => onDecideHere(asking, c, why)} onClose={() => setAsking(undefined)} />}
    </div>
  )
}

const PROJECT_COMMENTS: StoryComment[] = [
  { id: 'c1', author: MIKY, time: '2h ago', text: 'What is new in Ship and Leaf needs more thinking before we build it.', item: 'r2', mark: { type: 'risk', word: 'Concern', title: 'Ship and Leaf “what is new” needs more thinking', href: '#', status: 'open' } },
  { id: 'c2', author: KATERINA, time: '1h ago', text: 'I can draw the sidebar first and we look at what is new after.' },
]

/** The projects an issue can be in, as its project picker offers them. */
const PROJECT_OPTIONS = [PROJECT, 'Insights, Journal and Risks', 'Activity indicator'].map((p) => ({ value: p, label: p }))

/**
 * The issue page: today's header and pickers, its description, the items about it under the description (an item opens
 * on top of the comments), its comments beside it.
 */
export function IssuePage({ itemsState = 'ready', commentMark = true, claim }: { itemsState?: ListState; commentMark?: boolean; claim?: 'working' | 'wrote' | 'done' }) {
  const issueTitle = 'Ship and Leaf sidebar match Peek'
  const about = ITEMS.filter((i) => i.about?.kind === 'issue' && i.about.title === issueTitle)
  const comments: StoryComment[] = [
    {
      id: 'k1',
      author: KATERINA,
      time: '3h ago',
      text: 'Let’s go with Teams and Topics at the top and drop Folders from the sidebar completely.',
      ...(commentMark ? { item: 'j1', mark: { type: 'journal' as const, word: 'Decision' as const, title: 'The sidebar shows Teams and Topics, never Folders', href: '#', status: 'proposed' as Status } } : {}),
    },
    { id: 'k2', author: MIKY, time: '2h ago', text: 'Agreed. And a file opened from anywhere should select its team on the left.' },
    { id: 'k3', author: KATERINA, time: '1h ago', text: 'I’ll draw both states, selected and not.' },
  ]
  // Today's issue opens with its comments beside it (ONE-6).
  const side = useSideColumn('comments')
  const [open, setOpen] = useState<Item>()
  const [status, setStatus] = useState('in_progress')
  const [assignee, setAssignee] = useState('claude')
  const [project, setProject] = useState(PROJECT)
  const shown = itemsState === 'ready' && about.length > 0
  const header = besideItem(side, !!open, () => setOpen(undefined))
  return (
    <div data-surface="issue" className="flex min-h-0 flex-1 [contain:size]">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <ShipHeader
          crumbs={[{ label: 'Issues', href: '#/issues' }, { label: PROJECT, icon: <IconBox size={16} stroke={1.5} />, href: '#/project/p' }, { label: 'TEA-12', mono: true }]}
          actions={<PageActions what="issue" comments={header.comments} overview={header.overview} archive="none" onArchive={noop} onDelete={noop} onCopyLink={noop} />}
        />
        <ScrollArea className="min-h-0 min-w-0 flex-1" contentClassName="relative flex flex-col gap-6 px-6 pb-5">
          <Centred>
            <MarkableBlocks team={TEAM} about={issueTitle}>
              <LiveHeader
                // Today's row of pickers under the summary: status, assignee, project (finding 5).
                fields={<IssueFields status={status} statuses={ISSUE_STATUSES} onStatusChange={setStatus} assignee={assignee} people={CONCEPT_PEOPLE} onAssigneeChange={setAssignee} project={project} projects={PROJECT_OPTIONS} onProjectChange={setProject} />}
                title={issueTitle}
                titlePlaceholder="Untitled issue"
                onRename={() => true}
                summary="The same Teams and Topics sidebar in all three apps."
                description={blocksDoc(['d1', 'Ship and Leaf draw Peek’s sidebar: Teams, then Topics, no Folders.'], ['d2', 'An open file selects its team and topic on the left.'])}
                format="blocks"
                onDescribe={() => true}
                onCommentOnBlock={noop}
              />
            </MarkableBlocks>
            {claim && <AgentClaim phase={claim} />}
            {/* The items about this issue: every app that opens a file shows its items (record #450). */}
            <section className="flex flex-col gap-2" aria-label="About this issue">
              {/* The header's own 8px taken back, so its title starts on the text's edge (finding 17); a count only over
                  what is listed (finding 29). */}
              <div className="-mx-2">
                <SectionHeader title="About this issue" {...(shown ? { count: about.length } : {})} hover="none" />
              </div>
              {itemsState === 'loading' ? (
                <SkeletonList rows={2} />
              ) : itemsState === 'error' ? (
                <EmptyState scope="section" message="Couldn’t load what was marked here." action={{ label: 'Try again', onClick: noop }} />
              ) : !shown ? (
                <EmptyState scope="section" message="Nothing marked about this issue yet." />
              ) : (
                <ItemTimeline items={about} label="About this issue" onOpen={(i) => setOpen((o) => (o?.id === i.id ? undefined : i))} openId={open?.id} />
              )}
            </section>
          </Centred>
        </ScrollArea>
      </div>
      <SideColumn
        item={open && <ItemPanel item={open} here={issueTitle} onClose={() => setOpen(undefined)} />}
        overview={
          side.overview.shown ? (
            <div className="flex shrink-0 flex-col border-l border-border-default">
              <OverviewPanel activity={CONCEPT_ACTIVITY} history={CONCEPT_HISTORY} />
            </div>
          ) : undefined
        }
        comments={
          side.comments.shown ? (
            <div className="flex shrink-0 flex-col border-l border-border-default">
              <CommentsColumn team={TEAM} about={issueTitle} comments={comments} onOpenItem={(id) => setOpen(ITEMS.find((i) => i.id === id))} />
            </div>
          ) : undefined
        }
      />
    </div>
  )
}

/** An item's own page, shaped like an issue's: title, summary, its fields, what waits on you, its details, comments. */
export function ItemPage({ item, me = 'miky', state = 'ready', below }: { item: Item; me?: string; state?: 'ready' | 'loading' | 'error' | 'no-access'; below?: ReactNode }) {
  const kind = { label: TYPE_META[item.type].tab, icon: <span className={TYPE_META[item.type].text}>{TYPE_META[item.type].icon(16)}</span> }
  // Personal memory lives in no project: only you and your own agent read it.
  const crumbs = item.layer === 'personal' ? [{ label: 'Personal', icon: <IconLock size={16} stroke={1.5} /> }, kind] : [{ label: 'Projects', href: '#/projects' }, { label: PROJECT, href: '#/project/p' }, kind]
  // Its header as an issue's (third look, 28): the comments button beside ⋮, the comments there when it opens, as an
  // issue's are (ONE-6). A page you can't open has nothing to act on: no buttons.
  const side = useSideColumn('comments')
  const header = <PageHeader title={<Breadcrumb items={crumbs} />} actions={state === 'no-access' ? undefined : <PageActions what="issue" comments={side.comments} archive="none" onArchive={noop} onDelete={noop} onCopyLink={noop} />} />
  if (state !== 'ready')
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        {header}
        <div className="flex flex-col items-center gap-4 px-6">
          {state === 'loading' ? (
            <SkeletonList rows={5} />
          ) : state === 'error' ? (
            // The way out it names, as a button, and a warning's icon, not a speech bubble (third look, 19).
            <EmptyState scope="page" icon={<IconAlertCircle size={16} stroke={1.5} />} message="Couldn’t load this item." action={{ label: 'Try again', onClick: noop }} />
          ) : (
            <>
              <NoAccessNotice what={TYPE_META[item.type].label.toLowerCase()} />
              {/* A way back from the dead end (third look, 20): today's Ship shows the line alone, so this is an addition. */}
              <Button variant="outlined" size="small" onClick={noop}>
                {`Back to ${TYPE_META[item.type].tab}`}
              </Button>
            </>
          )}
        </div>
      </div>
    )
  // The same parts as the panel's, its own header drawing the title and summary: then the byline, pickers and what waits
  // on you; its description; then its content, Details, Used in, History (Katerina, 29 Nov, second look, 5).
  const fields = <ItemFields item={item} me={me} />
  const comments = commentsOn(item)
  return (
    <div data-surface="item" className="flex min-h-0 flex-1 [contain:size]">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {header}
        <ScrollArea className="min-h-0 min-w-0 flex-1" contentClassName="relative flex flex-col gap-6 px-6 pb-5">
          <Centred>
            <LiveHeader
              fields={fields}
              title={item.title}
              titlePlaceholder={`Untitled ${TYPE_META[item.type].label.toLowerCase()}`}
              onRename={() => true}
              summary={item.summary}
              description={item.details ?? ''}
              format="marker"
              onDescribe={() => true}
            />
            <ItemContent item={item} me={me} words={false} />
            {below}
          </Centred>
        </ScrollArea>
      </div>
      {side.comments.shown && (
        <div className="flex shrink-0 flex-col border-l border-border-default">
          <CommentsColumn team={TEAM} about={item.title} comments={comments} />
        </div>
      )}
    </div>
  )
}

/** Estiva HQ's initiatives and projects, as today's team page lists them. */
const NOW_MS = Date.parse('2026-11-16T18:00:00Z')
const TEAM_INITIATIVES = INITIATIVES.map((n, i) => ({ address: `30840:hq:${n.id}`, title: n.title, href: `#/initiative/${n.id}`, members: { faces: MEMBERS.slice(0, 3 - i), count: 3 - i }, at: NOW_MS / 1000 - (i + 1) * 3 * 3600 }))
const TEAM_PROJECTS = [
  { address: '30850:hq:p1', title: PROJECT, href: '#/project/p1', status: { value: 'in_progress', label: 'In Progress' }, person: { name: 'Miky', picture: CONCEPT_PEOPLE[0].picture }, progress: { done: 2, total: 7 }, at: NOW_MS / 1000 - 2 * 3600 },
  { address: '30850:hq:p2', title: 'Insights, Journal and Risks', href: '#/project/p2', status: { value: 'planned', label: 'Planned' }, person: { name: 'Claude', bot: true }, progress: { done: 2, total: 6 }, at: NOW_MS / 1000 - 26 * 3600 },
  { address: '30850:hq:p3', title: 'Activity indicator', href: '#/project/p3', status: { value: 'completed', label: 'Completed' }, person: { name: 'Miky', picture: CONCEPT_PEOPLE[0].picture }, progress: { done: 7, total: 7 }, at: NOW_MS / 1000 - 3 * 86400 },
]

/** Today's team page, the team's first tab (finding 8): its initiatives, then its projects, then what Ship does not list. */
function TeamProjects() {
  return (
    <div className="flex flex-col gap-6">
      <ListSection title="Initiatives" count={TEAM_INITIATIVES.length}>
        <ItemList aria-label={`${TEAM}’s initiatives`} rows={workItems('topic', TEAM_INITIATIVES, NOW_MS)} />
      </ListSection>
      <ListSection title="Projects" count={TEAM_PROJECTS.length}>
        <ItemList aria-label={`${TEAM}’s projects`} rows={workItems('project', TEAM_PROJECTS, NOW_MS)} />
      </ListSection>
      <p className="px-2 text-caption text-text-muted">35 other files, listed in Peek</p>
    </div>
  )
}

/** The team page — today's team page as its first tab — with the team's own lists beside it. */
export function TeamPage({ start = 'insights', open }: { start?: 'projects' | ConceptTab; open?: string }) {
  return (
    <GatheredPage
      // Today's team header: the team's icon and name, its people; no trail (finding 8).
      header={<PageHeader leading={<IconUsers size={16} stroke={1.5} aria-hidden />} title={TEAM} members={<MembersPill readOnly members={MEMBERS} count={MEMBERS.length} />} />}
      items={[...ITEMS, ...ELSEWHERE]}
      start={start}
      openId={open}
      projects={<TeamProjects />}
    />
  )
}

/**
 * An Initiative's page (Miky, 18 Nov: today's topic, renamed): a lens. Projects lists what it holds; Insights, Journal
 * and Risks show every item about those projects or their issues, and about the Initiative itself. Nothing lives here,
 * so the same item shows in every Initiative that lists its project.
 */
export function InitiativePage({ id = 'ini1', start = 'insights' }: { id?: string; start?: 'projects' | ConceptTab }) {
  const ini = INITIATIVES.find((n) => n.id === id) ?? INITIATIVES[0]
  const items = [...ITEMS, ...ELSEWHERE].filter((i) => initiativesOf(i).includes(ini))
  return (
    <GatheredPage
      header={<PageHeader title={<Breadcrumb items={[{ label: 'Initiatives', href: '#/initiatives' }, { label: ini.title, icon: <IconTarget size={16} stroke={1.5} /> }]} />} />}
      items={items}
      start={start}
      projects={
        <Card fill="none" clip>
          <ul aria-label="Projects">
            {ini.projects.map((p) => (
              <li key={p} className="flex items-center gap-2 border-b border-border-subtle px-4 py-2 last:border-b-0">
                <IconBox size={16} stroke={1.5} className="shrink-0 text-text-muted" />
                <Link href="#" variant="quiet" onClick={(e) => e.preventDefault()}>
                  {p}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      }
    />
  )
}

/**
 * A page that gathers items from many places, a team's or an Initiative's: Projects, then its Insights, Journal and
 * Risks, each item with a chip saying where it lives (the issue, the project, the Initiative, or the team's own).
 */
function GatheredPage({ header, items, start, projects, openId }: { header: ReactNode; items: Item[]; start: 'projects' | ConceptTab; projects?: ReactNode; openId?: string }) {
  const [tab, setTab] = useState<string>(start)
  // A dot until the tab is opened (third look, 16), as on the project page.
  const [seen, setSeen] = useState<string[]>([start])
  const goTab = (t: string) => (setTab(t), setSeen((s) => (s.includes(t) ? s : [...s, t])))
  const [open, setOpen] = useState<Item | undefined>(() => items.find((i) => i.id === openId))
  const onOpen = (i: Item) => setOpen((o) => (o?.id === i.id ? undefined : i))
  const fresh = (t: ItemType, id: string) => !seen.includes(id) && items.some((i) => i.type === t && i.isNew)
  return (
    <ShowWhere.Provider value>
      <div className="flex min-h-0 flex-1 [contain:size]">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {header}
          <div className="flex min-h-8 items-center gap-3 px-6">
            <Tabs
              tabs={[
                { id: 'projects', label: 'Projects', unread: false },
                { id: 'insights', label: 'Insights', unread: fresh('insight', 'insights') },
                { id: 'journal', label: 'Journal', unread: fresh('journal', 'journal') },
                { id: 'risks', label: TYPE_META.risk.tab, unread: fresh('risk', 'risks') },
              ]}
              active={tab}
              onChange={goTab}
            />
          </div>
          <ScrollArea className="min-h-0 min-w-0 flex-1" contentClassName="relative flex flex-col gap-6 px-6 pb-5">
            {tab === 'projects' && (projects ?? <EmptyState scope="section" message="Today's Projects list for this team, unchanged." />)}
            {tab === 'insights' && <ItemsTab type="insight" all={items} state="ready" onOpen={onOpen} openId={open?.id} />}
            {tab === 'journal' && <ItemsTab type="journal" all={items} state="ready" onOpen={onOpen} openId={open?.id} />}
            {tab === 'risks' && <ItemsTab type="risk" all={items} state="ready" onOpen={onOpen} openId={open?.id} />}
          </ScrollArea>
        </div>
        {open && open.type === TAB_TYPE[tab] && <ItemPanel item={open} onClose={() => setOpen(undefined)} />}
      </div>
    </ShowWhere.Provider>
  )
}
