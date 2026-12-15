import { useState } from 'react'
import { IconArrowBackUp, IconX } from '@tabler/icons-react'
import { EmptyState, IconButton, MetaText, SectionHeader, Tabs } from '@estiva-app/ui'
import { SignalCard } from './SignalsSidebar'
import { THIS, usedIn, type Doc, type Signal, type Word } from './model'

/**
 * Concept (Miky, 15 Dec): the Signals tab. Triage is only **Remove**: the project stops listing a signal, which stays
 * where it was made, and Removed brings it back. Everything else is a view. **Not used yet** is the default: what came
 * in and is in no document. Used fills in by itself, from the documents that link to a signal.
 */
type View = 'new' | Word | 'used' | 'removed'

const VIEWS: { id: View; label: string }[] = [
  { id: 'new', label: 'Not used yet' },
  { id: 'idea', label: 'Ideas' },
  { id: 'insight', label: 'Insights' },
  { id: 'concern', label: 'Concerns' },
  { id: 'question', label: 'Questions' },
  { id: 'used', label: 'Used' },
  { id: 'removed', label: 'Removed' },
]

/** A project's Signals tab: its views, each a filter, and Remove on every signal. */
export function SignalsTab({ signals, docs, openId, onOpen, onRemove, onPutBack }: { signals: Signal[]; docs: Doc[]; openId?: string; onOpen: (id: string) => void; onRemove: (id: string) => void; onPutBack: (id: string) => void }) {
  const [view, setView] = useState<View>('new')
  const mine = signals.filter((s) => s.places.includes(THIS))
  const live = mine.filter((s) => !s.removed?.includes(THIS))
  const of = (v: View) =>
    v === 'removed' ? mine.filter((s) => s.removed?.includes(THIS)) : v === 'new' ? live.filter((s) => !usedIn(docs, s.id).length) : v === 'used' ? live.filter((s) => usedIn(docs, s.id).length) : live.filter((s) => s.word === v)
  const shown = of(view)

  return (
    <div className="flex flex-col gap-4">
      <Tabs aria-label="View" size="small" tabs={VIEWS.map((v) => ({ ...v, count: of(v.id).length }))} active={view} onChange={setView} />
      {shown.length === 0 ? (
        <EmptyState scope="section" message={view === 'new' ? 'Every signal is in a document.' : view === 'removed' ? 'Nothing removed.' : 'None here.'} />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
          {shown.map((s) => {
            const used = usedIn(docs, s.id)
            return (
              <div key={s.id} className="flex flex-col gap-1">
                <SignalCard
                  signal={s}
                  selected={openId === s.id}
                  onPress={() => onOpen(s.id)}
                  end={
                    view === 'removed' ? (
                      <IconButton variant="muted" tooltip="Put back" aria-label={`Put back ${s.title}`} onClick={() => onPutBack(s.id)}>
                        <IconArrowBackUp size={16} stroke={1.5} />
                      </IconButton>
                    ) : (
                      <IconButton variant="muted" tooltip="Remove from this project" aria-label={`Remove ${s.title}`} onClick={() => onRemove(s.id)}>
                        <IconX size={16} stroke={1.5} />
                      </IconButton>
                    )
                  }
                />
                {used.length > 0 && <MetaText tone="muted">{`Used in ${used.map((d) => d.title).join(', ')}`}</MetaText>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Overview's Blockers: the one kind of signal that needs you now, above everything else on the project. */
export function Blockers({ signals, onOpen }: { signals: Signal[]; onOpen: (id: string) => void }) {
  const blockers = signals.filter((s) => s.word === 'blocker' && s.places.includes(THIS) && !s.removed?.includes(THIS))
  if (!blockers.length) return null
  return (
    <section className="flex flex-col gap-2">
      <SectionHeader title="Blockers" count={blockers.length} hover="none" />
      {blockers.map((s) => (
        <SignalCard key={s.id} signal={s} onPress={() => onOpen(s.id)} />
      ))}
    </section>
  )
}
