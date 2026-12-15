import { useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { IconFrame, IconMinus, IconNote, IconPlayerPause, IconPlus, IconX } from '@tabler/icons-react'
import { Button, Card, CollapsibleSection, EditableText, IconButton, MetaText } from '@estiva-app/ui'
import { JournalWordChip as WordChip } from '@/components/JournalWordChip'
import { cn } from '@/lib/cn'
import type { Ideas } from './IdeasBoard'

/**
 * Direction 2 (Miky, 15 Dec): the Ideas tab as a canvas, for territory that has no shape yet. Signals, notes and
 * areas sit anywhere; an area carries what is inside it when it moves. Drag the background to pan.
 */

type Node = { id: string; kind: 'signal'; item: string; x: number; y: number } | { id: string; kind: 'note'; text: string; x: number; y: number }
interface Area {
  id: string
  title: string
  x: number
  y: number
  w: number
  h: number
}
type Tray = 'triage' | 'sleep' | 'notDoing'

const CARD_W = 224
let next = 0
const newId = (p: string) => `${p}${++next}`
const sig = (item: string, x: number, y: number): Node => ({ id: newId('cn'), kind: 'signal', item, x, y })
const note = (text: string, x: number, y: number): Node => ({ id: newId('cn'), kind: 'note', text, x, y })

const START_AREAS: Area[] = [
  { id: 'A1', title: 'Where does the board live?', x: 40, y: 40, w: 520, h: 250 },
  { id: 'A2', title: 'Stacks', x: 620, y: 40, w: 520, h: 400 },
  { id: 'A3', title: 'What is the new type called?', x: 40, y: 350, w: 520, h: 330 },
  { id: 'A4', title: 'Questions leave Risks', x: 620, y: 500, w: 520, h: 230 },
]
const START_NODES: Node[] = [
  sig('a1', 64, 96),
  sig('a2', 312, 96),
  note('Both, with a switch to see every project’s signals.', 64, 200),
  sig('b1', 644, 96),
  sig('b4', 892, 96),
  sig('b2', 644, 250),
  sig('b3', 892, 250),
  sig('c1', 64, 406),
  sig('c2', 312, 406),
  sig('c3', 64, 560),
  note('Idea makes sense.', 312, 560),
  sig('r1', 644, 556),
  sig('r2', 892, 556),
  sig('g1', 1200, 96),
  note('Order matters: is it left to right?', 1200, 240),
]
const START_TRAY: Record<Tray, string[]> = { triage: ['t1', 't2', 't3', 't4'], sleep: ['s1', 's2'], notDoing: ['n1', 'n2', 'a3'] }

type Grab = { kind: 'node'; id: string; dx: number; dy: number; moved: boolean } | { kind: 'area'; id: string; dx: number; dy: number; carried: string[]; moved: boolean } | { kind: 'resize'; id: string; x0: number; y0: number; w0: number; h0: number } | { kind: 'pan'; x0: number; y0: number; left: number; top: number }

export function IdeasCanvas({ ideas }: { ideas: Ideas }) {
  const { board, open, setOpen } = ideas
  const [nodes, setNodes] = useState(START_NODES)
  const [areas, setAreas] = useState(START_AREAS)
  const [tray, setTray] = useState(START_TRAY)
  const [zoom, setZoom] = useState(0.8)
  const [traying, setTraying] = useState<{ id: string; from: Tray } | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const grab = useRef<Grab | null>(null)

  /** A pointer's place on the canvas, in canvas units. */
  const at = (e: { clientX: number; clientY: number }) => {
    const r = scroller.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left + scroller.current!.scrollLeft) / zoom, y: (e.clientY - r.top + scroller.current!.scrollTop) / zoom }
  }

  const startNode = (n: Node) => (e: ReactPointerEvent) => {
    e.stopPropagation()
    const p = at(e)
    grab.current = { kind: 'node', id: n.id, dx: p.x - n.x, dy: p.y - n.y, moved: false }
  }
  const startArea = (a: Area) => (e: ReactPointerEvent) => {
    e.stopPropagation()
    const p = at(e)
    // What sits inside the area moves with it, as a frame carries its contents.
    const carried = nodes.filter((n) => n.x >= a.x && n.x < a.x + a.w && n.y >= a.y && n.y < a.y + a.h).map((n) => n.id)
    grab.current = { kind: 'area', id: a.id, dx: p.x - a.x, dy: p.y - a.y, carried, moved: false }
  }
  const startResize = (a: Area) => (e: ReactPointerEvent) => {
    e.stopPropagation()
    grab.current = { kind: 'resize', id: a.id, x0: e.clientX, y0: e.clientY, w0: a.w, h0: a.h }
  }
  const startPan = (e: ReactPointerEvent) => {
    grab.current = { kind: 'pan', x0: e.clientX, y0: e.clientY, left: scroller.current!.scrollLeft, top: scroller.current!.scrollTop }
  }
  const move = (e: ReactPointerEvent) => {
    const g = grab.current
    if (!g) return
    if (g.kind === 'pan') {
      scroller.current!.scrollLeft = g.left - (e.clientX - g.x0)
      scroller.current!.scrollTop = g.top - (e.clientY - g.y0)
      return
    }
    if (g.kind === 'resize') {
      setAreas((as) => as.map((a) => (a.id === g.id ? { ...a, w: Math.max(240, g.w0 + (e.clientX - g.x0) / zoom), h: Math.max(140, g.h0 + (e.clientY - g.y0) / zoom) } : a)))
      return
    }
    const p = at(e)
    g.moved = true
    if (g.kind === 'node') setNodes((ns) => ns.map((n) => (n.id === g.id ? { ...n, x: p.x - g.dx, y: p.y - g.dy } : n)))
    else {
      const area = areas.find((a) => a.id === g.id)!
      const nx = p.x - g.dx
      const ny = p.y - g.dy
      const ddx = nx - area.x
      const ddy = ny - area.y
      setAreas((as) => as.map((a) => (a.id === g.id ? { ...a, x: nx, y: ny } : a)))
      setNodes((ns) => ns.map((n) => (g.carried.includes(n.id) ? { ...n, x: n.x + ddx, y: n.y + ddy } : n)))
    }
  }
  const end = () => {
    // A drag that moved is not a click: the card it ended on must not open.
    const g = grab.current
    if (g && 'moved' in g && g.moved) setTimeout(() => (grab.current = null))
    else grab.current = null
  }
  const wasDrag = () => {
    const g = grab.current
    return !!g && 'moved' in g && g.moved
  }

  const addNote = () => {
    const el = scroller.current!
    setNodes((ns) => [...ns, note('', (el.scrollLeft + 80) / zoom, (el.scrollTop + 80) / zoom)])
  }
  const addArea = () => {
    const el = scroller.current!
    setAreas((as) => [...as, { id: newId('A'), title: '', x: (el.scrollLeft + 60) / zoom, y: (el.scrollTop + 60) / zoom, w: 480, h: 260 }])
  }

  const dropFromTray = (e: DragEvent) => {
    if (!traying) return
    e.preventDefault()
    const p = at(e)
    setTray((t) => ({ ...t, [traying.from]: t[traying.from].filter((x) => x !== traying.id) }))
    setNodes((ns) => [...ns, sig(traying.id, p.x - CARD_W / 2, p.y - 20)])
    setTraying(null)
  }

  const drawn = (n: Node): ReactNode => {
    if (n.kind === 'note')
      return (
        <div className="w-56 rounded-md border border-warning-outline bg-warning-muted p-3 text-body-2 text-text-primary">
          <EditableText multiline value={n.text} placeholder="Write a note" label="Note" defaultEditing={!n.text} onCommit={(text) => (setNodes((ns) => ns.map((x) => (x.id === n.id ? ({ ...x, text } as Node) : x))), true)} />
        </div>
      )
    const item = board.items[n.item]
    if (!item) return null
    return (
      <Card fill="surface" hover="hairline" selected={open?.kind === 'item' && open.id === item.id} onPress={() => !wasDrag() && setOpen({ kind: 'item', id: item.id })} className="flex w-56 flex-col gap-1.5 p-3" aria-label={item.title}>
        <span className="self-start"><WordChip word={item.word} /></span>
        <span className="text-body-2-strong text-text-primary">{item.title}</span>
        <MetaText tone="muted">{`${item.by} · ${item.where}`}</MetaText>
      </Card>
    )
  }

  const trayList = (which: Tray, empty: string) => (
    <div className="flex flex-col gap-1.5 pt-1">
      {tray[which].length ? (
        tray[which].map((id) => {
          const item = board.items[id]
          return item ? (
            <div key={id} draggable onDragStart={() => setTraying({ id, from: which })} onDragEnd={() => setTraying(null)} className="cursor-grab">
              <Card fill="surface" hover="hairline" onPress={() => setOpen({ kind: 'item', id })} className="flex flex-col gap-1 p-2.5" aria-label={item.title}>
                <span className="self-start"><WordChip word={item.word} /></span>
                <span className="text-body-2 text-text-primary">{item.title}</span>
              </Card>
            </div>
          ) : null
        })
      ) : (
        <MetaText tone="muted">{empty}</MetaText>
      )}
    </div>
  )

  const SIZE = 2400
  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-center gap-1 self-start rounded-md border border-border-default bg-bg-surface p-1">
          <Button variant="muted" size="small" leadingIcon={<IconNote size={16} stroke={1.5} />} onClick={addNote}>
            Note
          </Button>
          <Button variant="muted" size="small" leadingIcon={<IconFrame size={16} stroke={1.5} />} onClick={addArea}>
            Area
          </Button>
          <span className="mx-1 h-4 w-px bg-border-default" />
          <IconButton tooltip="Zoom out" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(1)))}>
            <IconMinus size={16} stroke={1.5} />
          </IconButton>
          <span className="w-10 text-center">
            <MetaText tone="secondary">{`${Math.round(zoom * 100)}%`}</MetaText>
          </span>
          <IconButton tooltip="Zoom in" onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(1)))}>
            <IconPlus size={16} stroke={1.5} />
          </IconButton>
        </div>
        {/* @estiva-escape(no-raw-element): concept only; a canvas pans and drags by pointer, and no package part does it yet */}
        <div
          ref={scroller}
          onPointerDown={startPan}
          onPointerMove={move}
          onPointerUp={end}
          onDragOver={(e) => traying && e.preventDefault()}
          onDrop={dropFromTray}
          className="h-[calc(100vh-14rem)] cursor-grab select-none overflow-hidden rounded-md border border-border-default bg-bg-base active:cursor-grabbing"
        >
          <div className="relative origin-top-left" style={{ width: SIZE, height: SIZE, transform: `scale(${zoom})` }}>
            {areas.map((a) => (
              <div key={a.id} className="absolute rounded-lg border border-border-strong bg-bg-inset" style={{ left: a.x, top: a.y, width: a.w, height: a.h }}>
                {/* @estiva-escape(no-raw-element): concept only; an area's title bar drags it */}
                <div onPointerDown={startArea(a)} className="cursor-move px-3 pt-2 text-h4 text-text-primary">
                  <EditableText value={a.title} placeholder="Name this area" label="Area" defaultEditing={!a.title} onCommit={(title) => (setAreas((as) => as.map((x) => (x.id === a.id ? { ...x, title } : x))), true)} />
                </div>
                {/* @estiva-escape(no-raw-element): concept only; the corner resizes the area */}
                <span aria-hidden onPointerDown={startResize(a)} className="absolute bottom-0 right-0 size-4 cursor-se-resize rounded-br-lg border-b-2 border-r-2 border-border-strong" />
              </div>
            ))}
            {nodes.map((n) => (
              // @estiva-escape(no-raw-element): concept only; a card on the canvas drags by pointer
              <div key={n.id} onPointerDown={startNode(n)} className={cn('absolute cursor-move')} style={{ left: n.x, top: n.y }}>
                {drawn(n)}
              </div>
            ))}
          </div>
        </div>
      </div>

      <aside className="flex w-64 shrink-0 flex-col gap-2 self-start">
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
