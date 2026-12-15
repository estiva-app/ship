import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { IconArrowBackUp, IconArrowsDiagonal, IconArrowsDiagonalMinimize2, IconHeading, IconHelp, IconPilcrow, IconPlayerPause, IconSeedling, IconSquareCheck, IconTrash, IconX } from '@tabler/icons-react'
import { BlockHandle, Card, CollapsibleSection, EditableText, MenuItem, MetaText, blockAtY, type BlockHandleEditing, type HandleBlock } from '@estiva-app/ui'
import { JournalWordChip as WordChip } from '@/components/JournalWordChip'
import { cn } from '@/lib/cn'
import type { Ideas } from './IdeasBoard'
import type { Item } from './model'

/**
 * Direction 1 (Miky, 15 Dec): the Ideas tab as a document. You write around the signals and drop them onto the paper,
 * small or big, the way shaping notes are often kept. The paper's order is the order; headings group.
 */

type Block = { id: string; kind: 'heading' | 'text'; text: string } | { id: string; kind: 'signal'; item: string; size: 'small' | 'big' }
type Tray = 'triage' | 'sleep' | 'notDoing'
type Dragged = { from: 'paper'; id: string } | { from: 'tray'; id: string; tray: Tray }

let next = 0
const newId = () => `nb${++next}`
const h = (text: string): Block => ({ id: newId(), kind: 'heading', text })
const p = (text: string): Block => ({ id: newId(), kind: 'text', text })
const s = (item: string, size: 'small' | 'big' = 'small'): Block => ({ id: newId(), kind: 'signal', item, size })

/** This project's own shaping, written up as notes with its signals dropped in. */
export const PROJECT_DOCUMENT: Block[] = [
  p('Notes while we shape the Ideas tab. Drag signals in from the right and write around them.'),
  h('Where does the board live?'),
  p('Decided on 15 Dec: on each project and on the Initiative, with a switch to see every project’s.'),
  s('a1'),
  s('a2'),
  h('Stacks'),
  s('b1', 'big'),
  s('b2'),
  s('b3'),
  h('What is the new type called?'),
  s('c1', 'big'),
  s('c2'),
  s('c3'),
  h('Questions leave Risks'),
  s('r1', 'big'),
  s('r2'),
  s('g1'),
]

const START_TRAY: Record<Tray, string[]> = { triage: ['t1', 't2', 't3', 't4'], sleep: ['s1', 's2'], notDoing: ['n1', 'n2', 'a3'] }

const ICON: Record<string, ReactNode> = {
  idea: <IconSeedling size={16} stroke={1.5} />,
  question: <IconHelp size={16} stroke={1.5} />,
  todo: <IconSquareCheck size={16} stroke={1.5} />,
}

/** A small signal: one line on the paper, its word's icon, its title, who marked it. */
function SmallSignal({ item, selected, onOpen }: { item: Item; selected: boolean; onOpen: () => void }) {
  return (
    <Card fill="surface" hover="hairline" selected={selected} onPress={onOpen} className="inline-flex max-w-full items-center gap-2 px-2.5 py-1.5" aria-label={item.title}>
      <span className="shrink-0 text-text-secondary">{ICON[item.word]}</span>
      <span className="min-w-0 truncate text-body-2 text-text-primary">{item.title}</span>
      <span className="shrink-0">
        <MetaText tone="muted">{item.by}</MetaText>
      </span>
    </Card>
  )
}

/** A big signal: a card across the paper, with the words it quotes and the to-dos dropped onto it. */
function BigSignal({ item, todos, selected, onOpen }: { item: Item; todos: Item[]; selected: boolean; onOpen: () => void }) {
  return (
    <Card fill="surface" hover="hairline" selected={selected} onPress={onOpen} className="flex flex-col gap-2 p-4" aria-label={item.title}>
      <span className="self-start">
        <WordChip word={item.word} />
      </span>
      <span className="text-h4 text-text-primary">{item.title}</span>
      {item.quote && <span className="border-l-2 border-border-strong pl-3 text-body-2 text-text-secondary">{`“${item.quote}”`}</span>}
      {todos.map((t) => (
        <span key={t.id} className="flex items-center gap-1.5 text-body-2 text-text-primary">
          <span className="text-text-muted">{ICON.todo}</span>
          {t.title}
        </span>
      ))}
      <MetaText tone="muted">{`${item.by} · ${item.where}`}</MetaText>
    </Card>
  )
}

export function IdeasDocument({ ideas, start = PROJECT_DOCUMENT }: { ideas: Ideas; start?: Block[] }) {
  const { board, open, setOpen } = ideas
  const [blocks, setBlocks] = useState(start)
  const [tray, setTray] = useState(START_TRAY)
  const [dragged, setDragged] = useState<Dragged | null>(null)
  const [line, setLine] = useState<number | null>(null)
  const paper = useRef<HTMLDivElement>(null)
  const listeners = useRef(new Set<() => void>())

  const domBlocks = (): HandleBlock[] =>
    Array.from(paper.current?.querySelectorAll<HTMLElement>(':scope > [data-block-id]') ?? []).map((element) => ({ id: element.dataset.blockId, element }))
  /** Where a drop at `y` lands: before the first block whose middle is below it. */
  const slotAt = (y: number) => {
    const list = domBlocks()
    const at = list.findIndex((b) => {
      const r = b.element.getBoundingClientRect()
      return y < r.top + r.height / 2
    })
    return at === -1 ? list.length : at
  }

  const place = (d: Dragged, at: number) => {
    if (d.from === 'tray') {
      setTray((t) => ({ ...t, [d.tray]: t[d.tray].filter((x) => x !== d.id) }))
      setBlocks((bs) => [...bs.slice(0, at), s(d.id), ...bs.slice(at)])
    } else {
      setBlocks((bs) => {
        const from = bs.findIndex((b) => b.id === d.id)
        if (from === -1) return bs
        const moved = bs[from]!
        const rest = bs.filter((b) => b.id !== d.id)
        const to = from < at ? at - 1 : at
        return [...rest.slice(0, to), moved, ...rest.slice(to)]
      })
    }
    listeners.current.forEach((f) => f())
  }
  const backToTray = (blockId: string, to: Tray = 'triage') => {
    const b = blocks.find((x) => x.id === blockId)
    if (b?.kind !== 'signal') return
    setBlocks((bs) => bs.filter((x) => x.id !== blockId))
    setTray((t) => ({ ...t, [to]: [b.item, ...t[to]] }))
  }
  const change = (id: string, f: (b: Block) => Block) => setBlocks((bs) => bs.map((b) => (b.id === id ? f(b) : b)))
  const insertAfter = (id: string, b: Block) => setBlocks((bs) => bs.flatMap((x) => (x.id === id ? [x, b] : [x])))

  const editing: BlockHandleEditing = {
    find: (y) => blockAtY(domBlocks(), y),
    rows: () => null,
    startDrag: (block, e) => {
      if (!block.id) return
      e.dataTransfer?.setData('text/plain', block.id)
      setDragged({ from: 'paper', id: block.id })
    },
    drop: (target, after) => {
      if (!dragged || !target.id) return
      const at = blocks.findIndex((b) => b.id === target.id)
      place(dragged, after ? at + 1 : at)
      setDragged(null)
    },
    endDrag: () => {
      setDragged(null)
      setLine(null)
    },
    onChange: (changed) => {
      listeners.current.add(changed)
      return () => listeners.current.delete(changed)
    },
  }

  const rows = (block: HandleBlock) => {
    const b = blocks.find((x) => x.id === block.id)
    if (!b) return null
    const adds = (
      <>
        <MenuItem label="Add text below" leading={<IconPilcrow size={16} stroke={1.5} className="text-text-secondary" />} onClick={() => insertAfter(b.id, p(''))} />
        <MenuItem label="Add a heading below" leading={<IconHeading size={16} stroke={1.5} className="text-text-secondary" />} onClick={() => insertAfter(b.id, h(''))} />
      </>
    )
    if (b.kind === 'signal')
      return (
        <>
          {adds}
          {b.size === 'small' ? (
            <MenuItem label="Make it bigger" leading={<IconArrowsDiagonal size={16} stroke={1.5} className="text-text-secondary" />} onClick={() => change(b.id, (x) => ({ ...x, size: 'big' }) as Block)} />
          ) : (
            <MenuItem label="Make it smaller" leading={<IconArrowsDiagonalMinimize2 size={16} stroke={1.5} className="text-text-secondary" />} onClick={() => change(b.id, (x) => ({ ...x, size: 'small' }) as Block)} />
          )}
          <MenuItem label="Back to Triage" leading={<IconArrowBackUp size={16} stroke={1.5} className="text-text-secondary" />} onClick={() => backToTray(b.id)} />
          <MenuItem label="Put on hold" leading={<IconPlayerPause size={16} stroke={1.5} className="text-text-secondary" />} onClick={() => backToTray(b.id, 'sleep')} />
          <MenuItem label="Not doing" leading={<IconX size={16} stroke={1.5} className="text-text-secondary" />} onClick={() => backToTray(b.id, 'notDoing')} />
        </>
      )
    return (
      <>
        {adds}
        <MenuItem label="Delete" leading={<IconTrash size={16} stroke={1.5} className="text-text-secondary" />} onClick={() => setBlocks((bs) => bs.filter((x) => x.id !== b.id))} />
      </>
    )
  }

  const overPaper = (e: DragEvent) => {
    if (!dragged) return
    e.preventDefault()
    setLine(slotAt(e.clientY))
  }
  const dropOnPaper = (e: DragEvent) => {
    if (!dragged) return
    e.preventDefault()
    place(dragged, slotAt(e.clientY))
    setDragged(null)
    setLine(null)
  }
  const dropOnTray = (to: Tray) => (e: DragEvent) => {
    if (dragged?.from !== 'paper') return
    e.preventDefault()
    backToTray(dragged.id, to)
    setDragged(null)
    setLine(null)
  }

  const drawn = (b: Block): ReactNode => {
    if (b.kind !== 'signal')
      return (
        <div className={cn('text-text-primary', b.kind === 'heading' ? 'text-h3' : 'text-body-1')}>
          <EditableText multiline={b.kind === 'text'} value={b.text} placeholder={b.kind === 'heading' ? 'Heading' : 'Write something'} label={b.kind === 'heading' ? 'Heading' : 'Text'} defaultEditing={!b.text} onCommit={(text) => (change(b.id, (x) => ({ ...x, text }) as Block), true)} />
        </div>
      )
    const item = board.items[b.item]
    if (!item) return null
    const selected = open?.kind === 'item' && open.id === item.id
    const onOpen = () => setOpen({ kind: 'item', id: item.id })
    return b.size === 'big' ? (
      <BigSignal item={item} todos={(board.todos[item.id] ?? []).map((t) => board.items[t]!).filter(Boolean)} selected={selected} onOpen={onOpen} />
    ) : (
      <SmallSignal item={item} selected={selected} onOpen={onOpen} />
    )
  }

  const trayList = (which: Tray, empty: string) => (
    <div onDragOver={(e) => dragged?.from === 'paper' && e.preventDefault()} onDrop={dropOnTray(which)} className="flex min-h-8 flex-col gap-1.5 pt-1">
      {tray[which].length ? (
        tray[which].map((id) => {
          const item = board.items[id]
          return item ? (
            <div key={id} draggable onDragStart={() => setDragged({ from: 'tray', id, tray: which })} onDragEnd={() => (setDragged(null), setLine(null))} className="cursor-grab">
              <SmallSignal item={item} selected={open?.kind === 'item' && open.id === id} onOpen={() => setOpen({ kind: 'item', id })} />
            </div>
          ) : null
        })
      ) : (
        <MetaText tone="muted">{empty}</MetaText>
      )}
    </div>
  )

  return (
    <div className="flex min-h-0 flex-1 gap-8">
      <div className="min-w-0 flex-1">
        <div className="mx-auto max-w-[44rem]">
          <BlockHandle editing={editing} actions={rows}>
            <div ref={paper} onDragOver={overPaper} onDragLeave={(e) => e.currentTarget === e.target && setLine(null)} onDrop={dropOnPaper} className="flex flex-col gap-2 pb-24">
              {blocks.map((b, i) => (
                <div key={b.id} data-block-id={b.id} className={cn('relative', b.kind === 'heading' && i > 0 && 'mt-6')}>
                  {line === i && <span aria-hidden className="absolute -top-1.5 left-0 right-0 h-0.5 rounded-full bg-info-default" />}
                  {drawn(b)}
                </div>
              ))}
              {line === blocks.length && <span aria-hidden className="h-0.5 rounded-full bg-info-default" />}
              <div className="text-body-1 text-text-muted">
                <EditableText value="" placeholder="Write something" label="New text" manner="inline" multiline onCommit={(text) => (text.trim() && setBlocks((bs) => [...bs, p(text)]), true)} />
              </div>
            </div>
          </BlockHandle>
        </div>
      </div>

      {/* What is not on the paper yet: drag it in, or drag something off the paper back here. */}
      <aside className="sticky top-0 flex w-72 shrink-0 flex-col gap-2 self-start">
        <CollapsibleSection title="Triage" count={tray.triage.length} defaultOpen>
          {trayList('triage', 'Nothing new.')}
        </CollapsibleSection>
        <CollapsibleSection title="On hold" icon={<IconPlayerPause size={16} stroke={1.5} />} count={tray.sleep.length} defaultOpen>
          {trayList('sleep', 'Nothing on hold.')}
        </CollapsibleSection>
        <CollapsibleSection title="Not doing" icon={<IconX size={16} stroke={1.5} />} count={tray.notDoing.length} defaultOpen={false}>
          {trayList('notDoing', 'Nothing ruled out.')}
        </CollapsibleSection>
      </aside>
    </div>
  )
}
