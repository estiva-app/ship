import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { IconArrowsDiagonal, IconArrowsDiagonalMinimize2, IconHeading, IconPilcrow, IconTrash } from '@tabler/icons-react'
import { BlockHandle, Card, EditableText, MenuItem, MetaText, blockAtY, type BlockHandleEditing, type HandleBlock } from '@estiva-app/ui'
import { JournalWordChip as WordChip } from '@/components/JournalWordChip'
import { cn } from '@/lib/cn'
import { h, p, s, type Block, type Signal } from './model'

/**
 * Concept: the page itself, as a document editor would draw it. Text and headings, and signals dropped in as live
 * cards: a link, small as one line or big with its words. Each block's handle moves it and holds its actions. The real
 * page is the shared editor; this stands in for it until the editor takes a signal block.
 */
function SmallSignal({ signal, selected, onOpen }: { signal: Signal; selected: boolean; onOpen: () => void }) {
  return (
    <Card fill="surface" hover="hairline" selected={selected} onPress={onOpen} className="inline-flex max-w-full items-center gap-2 px-2.5 py-1.5" aria-label={signal.title}>
      <WordChip word={signal.word} />
      <span className="min-w-0 truncate text-body-2 text-text-primary">{signal.title}</span>
      <span className="shrink-0">
        <MetaText tone="muted">{signal.by}</MetaText>
      </span>
    </Card>
  )
}

function BigSignal({ signal, selected, onOpen }: { signal: Signal; selected: boolean; onOpen: () => void }) {
  return (
    <Card fill="surface" hover="hairline" selected={selected} onPress={onOpen} className="flex flex-col gap-2 p-4" aria-label={signal.title}>
      <span className="self-start">
        <WordChip word={signal.word} />
      </span>
      <span className="text-h4 text-text-primary">{signal.title}</span>
      {signal.quote && <span className="border-l-2 border-border-strong pl-3 text-body-2 text-text-secondary">{`“${signal.quote}”`}</span>}
      <MetaText tone="muted">{`${signal.by} · ${signal.where}`}</MetaText>
    </Card>
  )
}

export interface PaperProps {
  blocks: Block[]
  onBlocks: (f: (blocks: Block[]) => Block[]) => void
  signals: Signal[]
  /** A signal being dragged in from the sidebar. */
  incoming: string | null
  onDropped: () => void
  openSignal?: string
  onOpenSignal: (id: string) => void
}

export function Paper({ blocks, onBlocks, signals, incoming, onDropped, openSignal, onOpenSignal }: PaperProps) {
  const [moving, setMoving] = useState<string | null>(null)
  const [line, setLine] = useState<number | null>(null)
  const paper = useRef<HTMLDivElement>(null)
  const listeners = useRef(new Set<() => void>())

  const domBlocks = (): HandleBlock[] =>
    Array.from(paper.current?.querySelectorAll<HTMLElement>(':scope > [data-block-id]') ?? []).map((element) => ({ id: element.dataset.blockId, element }))
  const slotAt = (y: number) => {
    const list = domBlocks()
    const at = list.findIndex((b) => {
      const r = b.element.getBoundingClientRect()
      return y < r.top + r.height / 2
    })
    return at === -1 ? list.length : at
  }
  const insertAt = (at: number, b: Block) => onBlocks((bs) => [...bs.slice(0, at), b, ...bs.slice(at)])
  const moveTo = (id: string, at: number) =>
    onBlocks((bs) => {
      const from = bs.findIndex((b) => b.id === id)
      if (from === -1) return bs
      const rest = bs.filter((b) => b.id !== id)
      const to = from < at ? at - 1 : at
      return [...rest.slice(0, to), bs[from]!, ...rest.slice(to)]
    })
  const change = (id: string, f: (b: Block) => Block) => onBlocks((bs) => bs.map((b) => (b.id === id ? f(b) : b)))
  const after = (id: string, b: Block) => onBlocks((bs) => bs.flatMap((x) => (x.id === id ? [x, b] : [x])))

  const editing: BlockHandleEditing = {
    find: (y) => blockAtY(domBlocks(), y),
    rows: () => null,
    startDrag: (block, e) => {
      if (!block.id) return
      e.dataTransfer?.setData('text/plain', block.id)
      setMoving(block.id)
    },
    drop: (target, below) => {
      if (!moving || !target.id) return
      const at = blocks.findIndex((b) => b.id === target.id)
      moveTo(moving, below ? at + 1 : at)
      setMoving(null)
      listeners.current.forEach((f) => f())
    },
    endDrag: () => {
      setMoving(null)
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
    const icon = (i: ReactNode) => <span className="text-text-secondary">{i}</span>
    return (
      <>
        <MenuItem label="Add text below" leading={icon(<IconPilcrow size={16} stroke={1.5} />)} onClick={() => after(b.id, p(''))} />
        <MenuItem label="Add a heading below" leading={icon(<IconHeading size={16} stroke={1.5} />)} onClick={() => after(b.id, h(''))} />
        {b.kind === 'signal' &&
          (b.size === 'small' ? (
            <MenuItem label="Show its words" leading={icon(<IconArrowsDiagonal size={16} stroke={1.5} />)} onClick={() => change(b.id, (x) => ({ ...x, size: 'big' }) as Block)} />
          ) : (
            <MenuItem label="Show one line" leading={icon(<IconArrowsDiagonalMinimize2 size={16} stroke={1.5} />)} onClick={() => change(b.id, (x) => ({ ...x, size: 'small' }) as Block)} />
          ))}
        <MenuItem label={b.kind === 'signal' ? 'Take off the page' : 'Delete'} leading={icon(<IconTrash size={16} stroke={1.5} />)} onClick={() => onBlocks((bs) => bs.filter((x) => x.id !== b.id))} />
      </>
    )
  }

  const over = (e: DragEvent) => {
    if (!incoming) return
    e.preventDefault()
    setLine(slotAt(e.clientY))
  }
  const drop = (e: DragEvent) => {
    if (!incoming) return
    e.preventDefault()
    insertAt(slotAt(e.clientY), s(incoming))
    onDropped()
    setLine(null)
  }

  const drawn = (b: Block): ReactNode => {
    if (b.kind !== 'signal')
      return (
        <div className={cn('text-text-primary', b.kind === 'heading' ? 'text-h3' : 'text-body-1')}>
          <EditableText multiline={b.kind === 'text'} value={b.text} placeholder={b.kind === 'heading' ? 'Heading' : 'Write something'} label={b.kind === 'heading' ? 'Heading' : 'Text'} defaultEditing={!b.text} onCommit={(text) => (change(b.id, (x) => ({ ...x, text }) as Block), true)} />
        </div>
      )
    const signal = signals.find((x) => x.id === b.signal)
    if (!signal) return null
    const props = { signal, selected: openSignal === signal.id, onOpen: () => onOpenSignal(signal.id) }
    return b.size === 'big' ? <BigSignal {...props} /> : <SmallSignal {...props} />
  }

  return (
    <BlockHandle editing={editing} actions={rows}>
      <div ref={paper} onDragOver={over} onDragLeave={(e) => e.currentTarget === e.target && setLine(null)} onDrop={drop} className="flex min-h-96 flex-col gap-2 pb-24">
        {blocks.map((b, i) => (
          <div key={b.id} data-block-id={b.id} className={cn('relative', b.kind === 'heading' && i > 0 && 'mt-6')}>
            {line === i && <span aria-hidden className="absolute -top-1.5 left-0 right-0 h-0.5 rounded-full bg-info-default" />}
            {drawn(b)}
          </div>
        ))}
        {line === blocks.length && <span aria-hidden className="h-0.5 rounded-full bg-info-default" />}
        <div className="text-body-1 text-text-muted">
          <EditableText value="" placeholder={blocks.length ? 'Write something' : 'Start writing, or drag a signal in from the right'} label="New text" manner="inline" multiline onCommit={(text) => (text.trim() && onBlocks((bs) => [...bs, p(text)]), true)} />
        </div>
      </div>
    </BlockHandle>
  )
}
