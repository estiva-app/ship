import { useState } from 'react'
import { IconArrowLeft, IconCircleDot, IconFileText, IconGavel, IconLayoutSidebarRight, IconSparkles, IconTransform } from '@tabler/icons-react'
import { Banner, Button, Chip, EditableText, EmptyState, IconButton, ListTable, ListTableRow, Menu, MenuItem, MetaText } from '@estiva-app/ui'
import { ScrollArea } from '@/components/ui/ScrollArea'
import { Paper } from './Paper'
import { SignalColumn } from './SignalColumn'
import { SignalsSidebar } from './SignalsSidebar'
import { THIS, type Block, type Doc } from './model'
import type { Concept } from './state'

/**
 * Concept (Miky, 15 Dec): the Documents tab, where shaping happens. A project's pages, written by hand or made by
 * Claude, each listing the signals it links to and what it became.
 */
export function DocumentsList({ concept }: { concept: Concept }) {
  const { docs, setOpenDoc } = concept
  if (!docs.length) return <EmptyState scope="section" message="No documents yet." />
  const signalCount = (d: Doc) => d.blocks.filter((b) => b.kind === 'signal').length
  return (
    <ListTable aria-label="Documents" nameLabel="Document" columns={[{ label: 'Signals', width: 'small' }, { label: 'By', width: 'medium' }, { label: 'Edited', width: 'medium', keep: 'low' }]}>
      {docs.map((d) => (
        <ListTableRow
          key={d.id}
          href={`#document-${d.id}`}
          onClick={(e) => (e.preventDefault(), setOpenDoc(d.id))}
          label={d.title || 'Untitled'}
          icon={d.madeBy ? <IconSparkles size={16} stroke={1.5} /> : <IconFileText size={16} stroke={1.5} />}
          {...(d.madeBy ? { description: `Made by ${d.madeBy}` } : {})}
          after={d.became?.length ? <Chip type="neutral" size="small" label={d.became.length === 1 ? `Became ${d.became[0]!.kind === 'issue' ? 'an issue' : 'a decision'}` : `Became ${d.became.length} things`} /> : undefined}
          cells={[signalCount(d) || '—', d.by, d.edited]}
        />
      ))}
    </ListTable>
  )
}

/** An open document: the page in the middle, the Signals sidebar beside it, and Turn into at its top. */
export function DocumentPage({ concept, startSignals = true }: { concept: Concept; startSignals?: boolean }) {
  const { docs, openDoc, setOpenDoc, signals, places, editDoc, addTo } = concept
  const doc = docs.find((d) => d.id === openDoc)
  const [side, setSide] = useState<'signals' | { signal: string } | null>(startSignals ? 'signals' : null)
  const [place, setPlace] = useState(THIS)
  const [incoming, setIncoming] = useState<string | null>(null)
  if (!doc) return null
  const blocks = (f: (b: Block[]) => Block[]) => editDoc(doc.id, (d) => ({ ...d, blocks: f(d.blocks), edited: 'just now' }))
  const onPage = (id: string) => doc.blocks.some((b) => b.kind === 'signal' && b.signal === id)
  const turnInto = (kind: 'issue' | 'decision') =>
    editDoc(doc.id, (d) => ({ ...d, became: [...(d.became ?? []), { kind, ref: kind === 'issue' ? 'SHA-2' : 'Decision', title: d.title || 'Untitled' }] }))
  const opened = typeof side === 'object' && side ? signals.find((x) => x.id === side.signal) : undefined

  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-2 px-6 py-2">
          <Button variant="muted" size="small" leadingIcon={<IconArrowLeft size={16} stroke={1.5} />} onClick={() => setOpenDoc(null)}>
            Documents
          </Button>
          <div className="flex items-center gap-2">
            <MetaText tone="muted">{`${doc.madeBy ? `Made by ${doc.madeBy} for ${doc.by}` : doc.by} · edited ${doc.edited}`}</MetaText>
            <Menu
              align="right"
              trigger={
                <Button variant="outlined" size="small" leadingIcon={<IconTransform size={16} stroke={1.5} />}>
                  Turn into
                </Button>
              }
            >
              <MenuItem label="An issue" description="It lists this document as where it came from" leading={<IconCircleDot size={16} stroke={1.5} />} onClick={() => turnInto('issue')} />
              <MenuItem label="A decision" description="On the Journal, linking this document" leading={<IconGavel size={16} stroke={1.5} />} onClick={() => turnInto('decision')} />
            </Menu>
            <IconButton variant="muted" pressed={side === 'signals'} tooltip="Signals" aria-label="Signals" onClick={() => setSide(side === 'signals' ? null : 'signals')}>
              <IconLayoutSidebarRight size={16} stroke={1.5} />
            </IconButton>
          </div>
        </div>
        <ScrollArea className="min-h-0 flex-1" contentClassName="px-6 pb-5">
          <div className="mx-auto flex max-w-[44rem] flex-col gap-4 pt-4">
            {doc.became?.map((b, i) => (
              <Banner key={i} tone="info" icon={b.kind === 'issue' ? <IconCircleDot size={16} stroke={1.5} /> : <IconGavel size={16} stroke={1.5} />} action={{ label: 'Open' }}>
                {b.kind === 'issue' ? `Became an issue: ${b.ref} ${b.title}` : `Became a decision on the Journal: ${b.title}`}
              </Banner>
            ))}
            <div className="text-h1 text-text-primary">
              <EditableText value={doc.title} placeholder="Untitled" label="Title" defaultEditing={!doc.title} onCommit={(title) => (editDoc(doc.id, (d) => ({ ...d, title })), true)} />
            </div>
            <Paper blocks={doc.blocks} onBlocks={blocks} signals={signals} incoming={incoming} onDropped={() => setIncoming(null)} {...(opened ? { openSignal: opened.id } : {})} onOpenSignal={(id) => setSide({ signal: id })} />
          </div>
        </ScrollArea>
      </div>
      {side === 'signals' && (
        <SignalsSidebar
          signals={signals}
          places={places}
          place={place}
          onPlace={setPlace}
          onAdd={(id) => addTo(id, place)}
          onPage={onPage}
          onPick={(id) => blocks((bs) => [...bs, { id: `b${Date.now()}`, kind: 'signal', signal: id, size: 'small' }])}
          onDrag={setIncoming}
          onClose={() => setSide(null)}
        />
      )}
      {opened && <SignalColumn signal={opened} docs={docs} onClose={() => setSide('signals')} onOpenDoc={(id) => (setOpenDoc(id), setSide('signals'))} />}
    </>
  )
}
