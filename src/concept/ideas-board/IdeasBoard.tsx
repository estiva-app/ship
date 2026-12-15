import { useState, type DragEvent, type ReactNode } from 'react'
import { IconArrowBackUp, IconCheck, IconHelp, IconPlayerPause, IconSeedling, IconSquareCheck, IconStack2, IconX } from '@tabler/icons-react'
import { Avatar, Button, Card, Chip, CollapsibleSection, EditableText, EmptyState, IconButton, KindIcon, MetaText, Panel, SectionHeader, Tabs } from '@estiva-app/ui'
import { cn } from '@/lib/cn'
import { JournalWordChip as WordChip } from '@/components/JournalWordChip'
import { JournalEntryPanel } from '@/components/JournalEntryColumn'
import { ThreadListView } from '@/components/conversations/ThreadList'
import type { JournalEntry } from '@/api/useJournal'
import type { Board, Cell, Item, Stack, Zone } from './model'

type Where = 'before' | 'after' | 'onto'
type Open = { kind: 'stack' | 'item'; id: string } | null

const same = (a: Cell, b: Cell) => a.kind === b.kind && a.id === b.id

/** The board without the cell: out of every zone, out of any stack it was in, off any idea it was attached to. */
function take(b: Board, c: Cell): Board {
  const zones = Object.fromEntries(Object.entries(b.zones).map(([z, list]) => [z, list.filter((x) => !same(x, c))])) as Board['zones']
  if (c.kind !== 'item') return { ...b, zones }
  const stacks = Object.fromEntries(
    Object.entries(b.stacks).map(([k, s]) => [k, s.items.includes(c.id) ? { ...s, items: s.items.filter((i) => i !== c.id), chosen: s.chosen.filter((i) => i !== c.id) } : s]),
  )
  const todos = Object.fromEntries(Object.entries(b.todos).map(([k, t]) => [k, t.filter((i) => i !== c.id)]))
  return { ...b, zones, stacks, todos }
}

function put(b: Board, zone: Zone, at: number, c: Cell): Board {
  const list = [...b.zones[zone]]
  list.splice(Math.max(0, Math.min(at, list.length)), 0, c)
  return { ...b, zones: { ...b.zones, [zone]: list } }
}

const swap = (b: Board, target: Cell, c: Cell): Board => ({ ...b, zones: { ...b.zones, grid: b.zones.grid.map((x) => (same(x, target) ? c : x)) } })

/**
 * One box dropped onto another in the grid. A To-do onto an idea becomes that idea's work; anything else makes a stack,
 * titled by the Question when one of the two is a Question. Returns the stack to open, when one was just made.
 */
function stackOnto(b: Board, target: Cell, dragged: Cell): { board: Board; opened?: string } {
  if (same(target, dragged) || target.kind === 'made' || dragged.kind === 'made') return { board: b }
  if (target.kind === 'item' && dragged.kind === 'item') {
    const t = b.items[target.id]!
    const d = b.items[dragged.id]!
    if (d.word === 'todo' && t.word === 'idea') {
      const nb = take(b, dragged)
      return { board: { ...nb, todos: { ...nb.todos, [t.id]: [...(nb.todos[t.id] ?? []), d.id] } } }
    }
    const q = t.word === 'question' ? t : d.word === 'question' ? d : undefined
    const id = `new-${Object.keys(b.stacks).length + 1}-${t.id}`
    const stack: Stack = { id, kind: q ? 'question' : 'scope', title: q?.title ?? '', ...(q ? { question: q.id } : {}), items: [t, d].filter((x) => x !== q).map((x) => x.id), chosen: [] }
    const nb = take(b, dragged)
    return { board: swap({ ...nb, stacks: { ...nb.stacks, [id]: stack } }, target, { kind: 'stack', id }), opened: id }
  }
  if (target.kind === 'stack' && dragged.kind === 'item') {
    const s = b.stacks[target.id]!
    const d = b.items[dragged.id]!
    const nb = take(b, dragged)
    const next: Stack = d.word === 'question' && !s.question ? { ...s, kind: 'question', question: d.id, title: s.title || d.title } : { ...s, items: [...s.items, d.id] }
    return { board: { ...nb, stacks: { ...nb.stacks, [s.id]: next } } }
  }
  if (target.kind === 'stack' && dragged.kind === 'stack') {
    const into = b.stacks[target.id]!
    const from = b.stacks[dragged.id]!
    const nb = take(b, dragged)
    return { board: { ...nb, stacks: { ...nb.stacks, [into.id]: { ...into, items: [...into.items, ...from.items] } } } }
  }
  // A stack dropped onto a box: the box joins the stack, in the box's place.
  const s = b.stacks[dragged.id]!
  const t = b.items[target.id]!
  const nb = take(b, dragged)
  const next: Stack = t.word === 'question' && !s.question ? { ...s, kind: 'question', question: t.id, title: s.title || t.title } : { ...s, items: [...s.items, t.id] }
  return { board: swap({ ...nb, stacks: { ...nb.stacks, [s.id]: next } }, target, dragged) }
}

/** Who marked it, where, as one muted line. */
function Byline({ item }: { item: Item }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Avatar name={item.by} size={16} {...(item.by === 'Claude' ? { bot: true } : {})} />
      <span className="min-w-0 truncate">
        <MetaText tone="secondary">{`${item.by} · ${item.where}`}</MetaText>
      </span>
    </span>
  )
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** What a stack holds, counted by word: "3 ideas · 1 to-do". */
function countsOf(b: Board, ids: string[]) {
  const ideas = ids.filter((id) => b.items[id]?.word === 'idea').length
  const todos = ids.filter((id) => b.items[id]?.word === 'todo').length + ids.reduce((n, id) => n + (b.todos[id]?.length ?? 0), 0)
  return [ideas && plural(ideas, 'idea'), todos && plural(todos, 'to-do')].filter(Boolean).join(' · ')
}

/** One signal as a box: its word, its title, the words it quotes, who marked it where. */
function ItemBox({ item, todos, quiet, selected, onOpen }: { item: Item; todos: number; quiet?: boolean; selected: boolean; onOpen: () => void }) {
  return (
    <Card fill={quiet ? 'none' : 'surface'} hover="hairline" selected={selected} onPress={onOpen} className="flex h-full flex-col gap-1.5 p-3" aria-label={item.title}>
      <span className="flex items-center gap-1.5">
        <WordChip word={item.word} />
        {todos > 0 && <MetaText tone="muted">{plural(todos, 'to-do')}</MetaText>}
      </span>
      <span className={cn('text-body-2-strong', quiet ? 'text-text-secondary' : 'text-text-primary')}>{item.title}</span>
      {item.quote && (
        <span className="min-w-0 truncate">
          <MetaText tone="muted">{`“${item.quote}”`}</MetaText>
        </span>
      )}
      {item.cameBack && <Chip type="info" size="small" label={item.cameBack} className="self-start" />}
      <Byline item={item} />
    </Card>
  )
}

/** A stack: two edges behind the box say there is more than one thing in it. */
function StackBox({ board, stack, selected, onOpen }: { board: Board; stack: Stack; selected: boolean; onOpen: () => void }) {
  const chosen = stack.chosen.map((id) => board.items[id]?.title).filter(Boolean)
  return (
    <div className="relative h-full pb-2 pr-2">
      <div aria-hidden className="absolute inset-0 left-2 top-2 rounded-md border border-border-default bg-bg-surface" />
      <div aria-hidden className="absolute inset-0 bottom-1 left-1 right-1 top-1 rounded-md border border-border-default bg-bg-surface" />
      <Card fill="surface" hover="hairline" selected={selected} onPress={onOpen} className="relative flex h-full flex-col gap-1.5 p-3" aria-label={stack.title || 'Untitled stack'}>
        <span className="flex items-center gap-1.5 text-text-secondary">
          {stack.kind === 'question' ? <IconHelp size={16} stroke={1.5} /> : <IconStack2 size={16} stroke={1.5} />}
          <MetaText tone="secondary">{countsOf(board, stack.items) || 'Empty'}</MetaText>
          {stack.decided && <Chip type="success" size="small" leadingIcon={<IconCheck size={10} stroke={2} />} label="Decided" />}
        </span>
        <span className={cn('text-body-2-strong', stack.title ? 'text-text-primary' : 'text-text-muted')}>{stack.title || 'Name this stack'}</span>
        {/* Everything in it, one line each with its word's icon, so you can tell what belongs here before dropping
            more on it (Miky, 15 Dec). A decided stack ticks its answer and quiets the rest. */}
        <ul className="mt-1 flex flex-col gap-1 border-t border-border-default pt-2">
          {stack.items.map((id) => {
            const item = board.items[id]
            if (!item) return null
            const picked = stack.decided && chosen.includes(item.title)
            return (
              <li key={id} className="flex flex-col gap-1">
                <StackLine word={picked ? 'chosen' : item.word} title={item.title} quiet={!!stack.decided && !picked} />
                {(board.todos[id] ?? []).map((t) => (
                  <span key={t} className="pl-5">
                    <StackLine word="todo" title={board.items[t]?.title ?? ''} quiet={!!stack.decided} />
                  </span>
                ))}
              </li>
            )
          })}
        </ul>
      </Card>
    </div>
  )
}

const LINE_ICON: Record<string, ReactNode> = {
  idea: <IconSeedling size={14} stroke={1.5} />,
  question: <IconHelp size={14} stroke={1.5} />,
  todo: <IconSquareCheck size={14} stroke={1.5} />,
  chosen: <IconCheck size={14} stroke={2} />,
}

/** One thing inside a stack: its word as an icon, its title on up to two lines. */
function StackLine({ word, title, quiet }: { word: string; title: string; quiet: boolean }) {
  return (
    <span className={cn('flex min-w-0 items-start gap-1.5', word === 'chosen' ? 'text-success-default' : 'text-text-muted')}>
      <span className="mt-0.5 shrink-0">{LINE_ICON[word]}</span>
      <span className={cn('line-clamp-2 min-w-0 text-body-2', quiet ? 'text-text-muted' : 'text-text-primary')}>{title}</span>
    </span>
  )
}

/** What a scope stack became: quiet, in its place, so the board still reads in order. */
function MadeBox({ made }: { made: Board['made'][string] }) {
  return (
    <Card fill="none" hover="hairline" onPress={() => {}} className="flex h-full flex-col gap-1.5 p-3" aria-label={made.title}>
      <span className="flex items-center gap-1.5 text-text-secondary">
        <KindIcon kind={made.what} tone="inherit" />
        <MetaText tone="secondary">{made.ref ?? 'Project'}</MetaText>
      </span>
      <span className="text-body-2-strong text-text-secondary">{made.title}</span>
      <MetaText tone="muted">{`From ${plural(made.from, 'signal')}`}</MetaText>
    </Card>
  )
}

/** The board and what is open, shared by the board and the page's right column, where an opened signal shows. */
export function useIdeas(start: Board, startOpen?: Open) {
  const [board, setBoard] = useState(start)
  const [open, setOpen] = useState<Open>(startOpen ?? null)
  return { board, setBoard, open, setOpen }
}
export type Ideas = ReturnType<typeof useIdeas>

export interface IdeasBoardProps {
  ideas: Ideas
}

/**
 * The Ideas tab: Triage above, with On hold and Not doing folding beside it; the grid of ideas and stacks below (its
 * reading order is the order to tackle them). Drag a box onto another to stack them; onto an edge to move it.
 */
export function IdeasBoard({ ideas }: IdeasBoardProps) {
  const { board, setBoard, open, setOpen } = ideas
  const [dragged, setDragged] = useState<Cell | null>(null)
  const [over, setOver] = useState<{ zone: Zone; at: number; where: Where } | null>(null)

  const begin = (c: Cell) => (e: DragEvent) => {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', c.id)
    setDragged(c)
  }
  const end = () => {
    setDragged(null)
    setOver(null)
  }

  /** Where over a box the pointer is: its outer quarters move the dragged box beside it, the middle stacks onto it. */
  const hover = (zone: Zone, at: number) => (e: DragEvent<HTMLDivElement>) => {
    if (!dragged) return
    e.preventDefault()
    e.stopPropagation()
    const r = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    const where: Where = zone !== 'grid' ? (x < 0.5 ? 'before' : 'after') : x < 0.25 ? 'before' : x > 0.75 ? 'after' : 'onto'
    if (over?.zone !== zone || over.at !== at || over.where !== where) setOver({ zone, at, where })
  }

  const dropOn = (zone: Zone, at: number) => (e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!dragged || !over) return end()
    const target = board.zones[zone][at]
    if (target && over.where === 'onto') {
      const { board: next, opened } = stackOnto(board, target, dragged)
      setBoard(next)
      if (opened) setOpen({ kind: 'stack', id: opened })
    } else if (target && !same(target, dragged)) {
      const nb = take(board, dragged)
      const i = nb.zones[zone].findIndex((x) => same(x, target))
      setBoard(put(nb, zone, over.where === 'after' ? i + 1 : i, dragged))
    }
    end()
  }

  /** Dropped on a zone's empty room: to its end. */
  const dropInto = (zone: Zone) => (e: DragEvent) => {
    e.preventDefault()
    if (!dragged) return
    const nb = take(board, dragged)
    setBoard(put(nb, zone, nb.zones[zone].length, dragged))
    end()
  }
  const allowInto = (zone: Zone) => (e: DragEvent) => {
    if (!dragged) return
    e.preventDefault()
    if (over?.zone !== zone || over.at !== -1) setOver({ zone, at: -1, where: 'after' })
  }

  const isOpen = (c: Cell) => !!open && open.kind === (c.kind === 'stack' ? 'stack' : 'item') && open.id === c.id

  const cellBox = (c: Cell, quiet: boolean) =>
    c.kind === 'stack' ? (
      <StackBox board={board} stack={board.stacks[c.id]!} selected={isOpen(c)} onOpen={() => setOpen({ kind: 'stack', id: c.id })} />
    ) : c.kind === 'made' ? (
      <MadeBox made={board.made[c.id]!} />
    ) : (
      <ItemBox item={board.items[c.id]!} todos={board.todos[c.id]?.length ?? 0} quiet={quiet} selected={isOpen(c)} onOpen={() => setOpen({ kind: 'item', id: c.id })} />
    )

  /** A zone's boxes, each draggable and each a drop target, with a line where a box would land. */
  const boxes = (zone: Zone, layout: string, quiet = false) => (
    <div className={cn('grid gap-3', layout)}>
      {board.zones[zone].map((c, at) => {
        const here = over?.zone === zone && over.at === at
        return (
          <div
            key={`${c.kind}:${c.id}`}
            draggable
            onDragStart={begin(c)}
            onDragEnd={end}
            onDragOver={hover(zone, at)}
            onDrop={dropOn(zone, at)}
            className={cn(
              'relative min-w-0 rounded-md',
              dragged && same(dragged, c) && 'opacity-40',
              here && over.where === 'onto' && 'outline outline-2 outline-offset-2 outline-info-default',
            )}
          >
            {/* Where the box lands: a line in the gap before or after this one. */}
            {here && over.where !== 'onto' && <span aria-hidden className={cn('absolute bottom-0 top-0 w-0.5 rounded-full bg-info-default', over.where === 'before' ? '-left-2' : '-right-2')} />}
            {cellBox(c, quiet)}
          </div>
        )
      })}
    </div>
  )

  /** A zone that takes a drop on its empty room, outlined while something is dragged over it. */
  const zoneBox = (zone: Zone, children: ReactNode, className?: string) => (
    <div
      onDragOver={allowInto(zone)}
      onDragLeave={() => over?.zone === zone && over.at === -1 && setOver(null)}
      onDrop={dropInto(zone)}
      className={cn('rounded-md p-2', dragged && 'outline-dashed outline-1 outline-border-strong', over?.zone === zone && over.at === -1 && 'bg-bg-hover', className)}
    >
      {children}
    </div>
  )

  return (
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {/* What was marked and not placed yet; beside it, as Basecamp's Triage has Not now, what is on hold and what was
            ruled out, each folding. Not doing starts folded: nobody needs it at first sight (Miky, 15 Dec). */}
        <div className="flex gap-4">
          <section className="flex min-w-0 flex-1 flex-col gap-1">
            <SectionHeader title="Triage" count={board.zones.triage.length} hover="none" />
            {zoneBox('triage', board.zones.triage.length ? boxes('triage', 'grid-cols-[repeat(auto-fill,minmax(200px,1fr))]') : <EmptyState scope="rows" message="Nothing new." />)}
          </section>
          <div className="flex w-72 shrink-0 flex-col gap-2">
            {zoneBox(
              'sleep',
              <CollapsibleSection title="On hold" icon={<IconPlayerPause size={16} stroke={1.5} />} count={board.zones.sleep.length} defaultOpen contentClassName="pt-1">
                {board.zones.sleep.length ? boxes('sleep', 'grid-cols-1', true) : <EmptyState scope="rows" message="Nothing on hold." />}
              </CollapsibleSection>,
              'border border-dashed border-border-default',
            )}
            {zoneBox(
              'notDoing',
              <CollapsibleSection title="Not doing" icon={<IconX size={16} stroke={1.5} />} count={board.zones.notDoing.length} defaultOpen={false} contentClassName="pt-1">
                {board.zones.notDoing.length ? boxes('notDoing', 'grid-cols-1', true) : <EmptyState scope="rows" message="Nothing ruled out." />}
              </CollapsibleSection>,
              'border border-dashed border-border-default',
            )}
          </div>
        </div>

        {/* The board: its reading order is the order to tackle things in. */}
        {zoneBox('grid', board.zones.grid.length ? boxes('grid', 'grid-cols-[repeat(auto-fill,minmax(240px,1fr))]') : <EmptyState scope="section" message="Drag ideas here from Triage." />, 'min-h-40 border border-border-default')}
      </div>
  )
}

/**
 * What is open on the board, in the page's right column, where Insights, Risks and the Journal open theirs: a stack,
 * or one signal in Ship's own signal panel. Nothing when nothing is open.
 */
export function IdeasColumn({ ideas, place }: { ideas: Ideas; place: 'project' | 'initiative' }) {
  const { board, setBoard, open, setOpen } = ideas
  const openStack = open?.kind === 'stack' ? board.stacks[open.id] : undefined
  const openItem = open?.kind === 'item' ? board.items[open.id] : undefined
  const setStack = (s: Stack) => setBoard((b) => ({ ...b, stacks: { ...b.stacks, [s.id]: s } }))
  const make = (s: Stack, what: 'issue' | 'project') => {
    const id = `made-${s.id}`
    const ref = what === 'issue' ? `IDE-${Object.keys(board.made).length + 1}` : undefined
    setBoard((b) => ({
      ...b,
      made: { ...b.made, [id]: { id, what, ...(ref ? { ref } : {}), title: s.title || 'Untitled', from: s.items.length + s.items.reduce((n, i) => n + (b.todos[i]?.length ?? 0), 0) } },
      zones: { ...b.zones, grid: b.zones.grid.map((x) => (x.kind === 'stack' && x.id === s.id ? { kind: 'made', id } : x)) },
    }))
    setOpen(null)
  }
  const takeOut = (s: Stack, id: string) => {
    const nb = take(board, { kind: 'item', id })
    const at = nb.zones.grid.findIndex((x) => x.kind === 'stack' && x.id === s.id)
    setBoard(put(nb, 'grid', at + 1, { kind: 'item', id }))
  }
  if (openStack)
    return (
      <StackPanel board={board} stack={openStack} place={place} onClose={() => setOpen(null)} onChange={setStack} onMake={(what) => make(openStack, what)} onTakeOut={(id) => takeOut(openStack, id)} />
    )
  if (openItem) return <ItemPanel board={board} item={openItem} onClose={() => setOpen(null)} />
  return null
}

/** The page's right column, as a Journal entry's or the comments': its full height, 384px, a hairline on its left. */
const SIDE = 'flex w-96 shrink-0 flex-col border-l border-border-default'

/** An open stack beside the board: name it, say what kind it is, choose and decide, or make it an issue. */
function StackPanel({ board, stack, place, onClose, onChange, onMake, onTakeOut }: { board: Board; stack: Stack; place: 'project' | 'initiative'; onClose: () => void; onChange: (s: Stack) => void; onMake: (what: 'issue' | 'project') => void; onTakeOut: (id: string) => void }) {
  const question = stack.kind === 'question'
  const toggle = (id: string) => onChange({ ...stack, chosen: stack.chosen.includes(id) ? stack.chosen.filter((x) => x !== id) : [...stack.chosen, id] })
  const decide = () => onChange({ ...stack, decided: { by: 'Miky' } })
  const footer = (
    <div className="flex flex-col gap-2 p-3">
      {question && stack.decided && <MetaText tone="secondary">{`Decided by ${stack.decided.by} · on the Journal`}</MetaText>}
      <div className="flex justify-end gap-2">
        {question && !stack.decided && (
          <Button variant="primary" onClick={decide} disabledReason={stack.chosen.length ? undefined : 'Choose an answer first'}>
            Decide
          </Button>
        )}
        {place === 'initiative' && (!question || stack.decided) && (
          <Button variant={question ? 'outlined' : 'primary'} onClick={() => onMake('project')}>
            Make project
          </Button>
        )}
        {(!question || stack.decided) && (
          <Button variant={question || place === 'initiative' ? 'outlined' : 'primary'} onClick={() => onMake('issue')}>
            Make issue
          </Button>
        )}
      </div>
    </div>
  )
  return (
    <div className={SIDE}>
      <Panel
        title={question ? 'Question' : 'Scope'}
        actions={
          <IconButton tooltip="Close" onClick={onClose}>
            <IconX size={16} stroke={1.5} />
          </IconButton>
        }
        footer={footer}
        className="min-h-0 flex-1"
      >
        <div className="flex flex-col gap-3 p-3">
          <span className="text-body-1">
            <EditableText key={stack.id} value={stack.title} placeholder="Name this stack" label="Name" defaultEditing={!stack.title} onCommit={(title) => (onChange({ ...stack, title }), true)} />
          </span>
          {!stack.decided && (
            <Tabs
              aria-label="Kind"
              size="small"
              tabs={[
                { id: 'question', label: 'Question', icon: <IconHelp size={14} stroke={1.5} /> },
                { id: 'scope', label: 'Scope', icon: <IconStack2 size={14} stroke={1.5} /> },
              ]}
              active={stack.kind}
              onChange={(kind) => onChange({ ...stack, kind })}
            />
          )}
          <div className="flex flex-col gap-2">
            {stack.items.map((id) => {
              const item = board.items[id]!
              const chosen = stack.chosen.includes(id)
              const dim = !!stack.decided && !chosen
              return (
                <div key={id} className={cn('flex items-start gap-2', dim && 'opacity-50')}>
                  <div className="min-w-0 flex-1">
                    <ItemBox item={item} todos={board.todos[id]?.length ?? 0} selected={chosen && question} onOpen={() => question && !stack.decided && toggle(id)} />
                  </div>
                  <div className="flex flex-col gap-1">
                    {question && !stack.decided && (
                      <IconButton tooltip={chosen ? 'Chosen' : 'Choose'} pressed={chosen} onClick={() => toggle(id)}>
                        <IconCheck size={16} stroke={1.5} />
                      </IconButton>
                    )}
                    {!stack.decided && (
                      <IconButton tooltip="Take out" onClick={() => onTakeOut(id)}>
                        <IconArrowBackUp size={16} stroke={1.5} />
                      </IconButton>
                    )}
                  </div>
                </div>
              )
            })}
            {!stack.items.length && <EmptyState scope="rows" message="Drop ideas on this stack." />}
          </div>
        </div>
      </Panel>
    </div>
  )
}

/**
 * One signal opened from the board, in Ship's own signal panel, as an Insight or a Risk opens today: its word and title,
 * who marked it, its text (here the words it quotes and the to-dos dropped onto it), its History and its comments.
 */
function ItemPanel({ board, item, onClose }: { board: Board; item: Item; onClose: () => void }) {
  return <SignalPanel item={item} todos={(board.todos[item.id] ?? []).map((id) => board.items[id]!).filter(Boolean)} onClose={onClose} />
}

/** Any signal in Ship's own signal panel: the board's, and an Insight's or a Risk's on their tabs. */
export function SignalPanel({ item, todos = [], onClose }: { item: Omit<Item, 'word'> & { word: string }; todos?: Item[]; onClose: () => void }) {
  const [history, setHistory] = useState(false)
  const entry = { address: `30852:${'c'.repeat(64)}:${item.id}`, d: item.id, author: item.by, team: 'estiva-hq', word: item.word, title: item.title, status: 'open', about: 'ideas-in-ship', why: item.where, createdAt: 1_797_300_000 } as unknown as JournalEntry
  const text = [item.quote && `“${item.quote}”`, item.cameBack, ...todos.map((t) => `- [ ] ${t.title}`)].filter(Boolean).join('\n\n')
  return (
    <JournalEntryPanel
      key={item.id}
      entry={entry}
      nameOf={(key) => key}
      text={text ? { value: text, format: 'marker' } : null}
      history={{ open: history, onOpenChange: setHistory, pending: false, entries: [] }}
      commentCount={0}
      conversation={(frame) => <ThreadListView threads={[]} onStart={() => new Promise(() => {})} onReply={() => new Promise(() => {})} frame={frame} className="min-h-0 flex-1" />}
      onClose={onClose}
    />
  )
}

/** The By project view of an Initiative's board: each project's grid under its name, as that project's tab has it. */
export function ByProject({ projects }: { projects: { title: string; board: Board }[] }) {
  return (
    <div className="flex flex-col gap-6">
      {projects.map(({ title, board }) => (
        <section key={title} className="flex flex-col gap-2">
          <SectionHeader title={title} icon={<KindIcon kind="project" tone="inherit" />} count={board.zones.grid.length + board.zones.triage.length} hover="none" />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
            {[...board.zones.grid, ...board.zones.triage].map((c) =>
              c.kind === 'stack' ? (
                <StackBox key={c.id} board={board} stack={board.stacks[c.id]!} selected={false} onOpen={() => {}} />
              ) : c.kind === 'made' ? (
                <MadeBox key={c.id} made={board.made[c.id]!} />
              ) : (
                <ItemBox key={c.id} item={board.items[c.id]!} todos={board.todos[c.id]?.length ?? 0} selected={false} onOpen={() => {}} />
              ),
            )}
          </div>
        </section>
      ))}
    </div>
  )
}
