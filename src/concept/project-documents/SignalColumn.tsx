import { useState } from 'react'
import { LinkChip, Property, SectionHeader } from '@estiva-app/ui'
import { JournalEntryPanel } from '@/components/JournalEntryColumn'
import { ThreadListView } from '@/components/conversations/ThreadList'
import type { JournalEntry } from '@/api/useJournal'
import { PLACES, usedIn, type Doc, type Signal } from './model'

const NOUN = { project: 'Project', initiative: 'Initiative', topic: 'Topic' } as const

/** One place as the kit's inline chip, its card on hover. A click inside opens the document where the story can. */
function Chip({ id, kind, title, noun, subtitle, onOpen }: { id: string; kind: 'page' | 'project' | 'topic'; title: string; noun: string; subtitle?: string; onOpen?: () => void }) {
  return (
    // Concept only: the chip's own link would leave the story, so a document opens in the Documents tab instead.
    <span className="flex" onClickCapture={onOpen ? (e) => (e.preventDefault(), onOpen()) : undefined}>
      <LinkChip preview link={{ state: 'ready', linked: { id, kind, title, href: '#', noun, ...(subtitle ? { subtitle } : {}) } }} />
    </span>
  )
}

/**
 * CONCEPT (17 Dec, for the demo): where the signal is used, as its own section — the documents that link it, then the
 * projects, Initiatives and topics that list it. Leaf's signal view drew the same as Impact (concept/highlights-in-leaf).
 */
function UsedIn({ signal, docs, onOpenDoc }: { signal: Signal; docs: Doc[]; onOpenDoc?: (id: string) => void }) {
  const documents = usedIn(docs, signal.id)
  const places = PLACES.filter((p) => signal.places.includes(p.id))
  return (
    <section className="flex flex-col gap-2" aria-label="Used in">
      <SectionHeader title="Used in" count={documents.length + places.length} hover="none" className="-mx-2" />
      <Property label="Documents" className="items-start">
        <span className="flex min-w-0 flex-col gap-1 text-caption text-text-secondary">
          {documents.length
            ? documents.map((d) => <Chip key={d.id} id={d.id} kind="page" title={d.title || 'Untitled'} noun="Document" subtitle={`${d.madeBy ?? d.by} · edited ${d.edited}`} {...(onOpenDoc ? { onOpen: () => onOpenDoc(d.id) } : {})} />)
            : 'Not in a document yet'}
        </span>
      </Property>
      <Property label="Listed in" className="items-start">
        <span className="flex min-w-0 flex-col gap-1 text-caption text-text-secondary">
          {places.length ? places.map((p) => <Chip key={p.id} id={p.id} kind={p.kind === 'topic' ? 'topic' : 'project'} title={p.title} noun={NOUN[p.kind]} />) : 'No project lists it'}
        </span>
      </Property>
    </section>
  )
}

/** A signal opened in the right column, as an Insight or a Journal entry opens today: its words, where it is used, then its conversation. */
export function SignalColumn({ signal, docs, onClose, onOpenDoc }: { signal: Signal; docs: Doc[]; onClose: () => void; onOpenDoc?: (id: string) => void }) {
  const [history, setHistory] = useState(false)
  const entry = { address: `30852:${'c'.repeat(64)}:${signal.id}`, d: signal.id, author: signal.by, team: 'estiva-hq', word: signal.word, title: signal.title, status: 'open', about: 'shaping-in-ship', why: signal.where, createdAt: 1_797_300_000 } as unknown as JournalEntry
  const text = signal.quote ? `“${signal.quote}”` : null
  return (
    <JournalEntryPanel
      key={signal.id}
      entry={entry}
      nameOf={(key) => key}
      text={text ? { value: text, format: 'marker' } : null}
      sections={<UsedIn signal={signal} docs={docs} {...(onOpenDoc ? { onOpenDoc } : {})} />}
      history={{ open: history, onOpenChange: setHistory, pending: false, entries: [] }}
      commentCount={0}
      conversation={(frame) => <ThreadListView threads={[]} onStart={() => new Promise(() => {})} onReply={() => new Promise(() => {})} frame={frame} className="min-h-0 flex-1" />}
      onClose={onClose}
    />
  )
}
