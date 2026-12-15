import { useState } from 'react'
import { JournalEntryPanel } from '@/components/JournalEntryColumn'
import { ThreadListView } from '@/components/conversations/ThreadList'
import type { JournalEntry } from '@/api/useJournal'
import { usedIn, type Doc, type Signal } from './model'

/** A signal opened in the right column, as an Insight or a Journal entry opens today: its words, then its conversation. */
export function SignalColumn({ signal, docs, onClose }: { signal: Signal; docs: Doc[]; onClose: () => void }) {
  const [history, setHistory] = useState(false)
  const entry = { address: `30852:${'c'.repeat(64)}:${signal.id}`, d: signal.id, author: signal.by, team: 'estiva-hq', word: signal.word, title: signal.title, status: 'open', about: 'shaping-in-ship', why: signal.where, createdAt: 1_797_300_000 } as unknown as JournalEntry
  const used = usedIn(docs, signal.id)
  const text = [signal.quote && `“${signal.quote}”`, used.length ? `Used in ${used.map((d) => d.title).join(', ')}.` : 'Not used in a document yet.'].filter(Boolean).join('\n\n')
  return (
    <JournalEntryPanel
      key={signal.id}
      entry={entry}
      nameOf={(key) => key}
      text={{ value: text, format: 'marker' }}
      history={{ open: history, onOpenChange: setHistory, pending: false, entries: [] }}
      commentCount={0}
      conversation={(frame) => <ThreadListView threads={[]} onStart={() => new Promise(() => {})} onReply={() => new Promise(() => {})} frame={frame} className="min-h-0 flex-1" />}
      onClose={onClose}
    />
  )
}
