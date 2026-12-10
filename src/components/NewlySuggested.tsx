import { IconX } from '@tabler/icons-react'
import { Button, Card, Chip, IconButton, MetaText, SectionHeader } from '@estiva-app/ui'
import type { SuggestedSignal } from '@/api/useSuggestedSignals'
import { ago } from '@/lib/time'

/** A signal's word as a person reads it on its chip. */
const WORD_LABEL: Record<string, string> = {
  insight: 'Insight',
  question: 'Question',
  concern: 'Concern',
  blocker: 'Blocker',
  decision: 'Decision',
  update: 'Update',
  todo: 'To-do',
}

/** The words that ask for more thinking or record what happened, and those that are a risk to handle now. */
const WORD_TONE: Record<string, 'warning' | 'info' | 'error' | 'success'> = {
  insight: 'warning',
  question: 'warning',
  concern: 'error',
  blocker: 'error',
  decision: 'info',
  update: 'info',
  todo: 'success',
}

/**
 * Newly suggested (HIGH-6): the signals Claude suggested to this project, on the tab of their word, each with Add and
 * ✕ "Not for this project", as the approved story draws them (concept/highlights-in-leaf, `RisksTabHoldsTheConcern`).
 * Nothing draws when nothing waits.
 */
export function NewlySuggested({
  signals,
  nameOf,
  busy,
  onAdd,
  onDecline,
}: {
  signals: readonly SuggestedSignal[]
  /** Who marked a signal, as a person reads it. */
  nameOf: (pubkey: string) => string
  busy: ReadonlySet<string>
  onAdd: (signal: SuggestedSignal) => void
  onDecline: (signal: SuggestedSignal) => void
}) {
  if (!signals.length) return null
  return (
    <section className="flex flex-col gap-3" aria-label="Newly suggested">
      <SectionHeader title="Newly suggested" count={signals.length} hover="none" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {signals.map((signal) => (
          <Card key={signal.suggestion.id} fill="surface" hover="hairline">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <Chip type={WORD_TONE[signal.word] ?? 'info'} size="small" label={WORD_LABEL[signal.word] ?? signal.word} className="shrink-0" />
                <MetaText tone="muted">{ago(signal.at / 1000)}</MetaText>
                <span className="ml-auto flex items-center gap-1">
                  <Button size="small" variant="primary" disabled={busy.has(signal.suggestion.id)} onClick={() => onAdd(signal)}>
                    Add
                  </Button>
                  <IconButton
                    variant="muted"
                    tooltip="Not for this project"
                    aria-label="Not for this project"
                    disabled={busy.has(signal.suggestion.id)}
                    onClick={() => onDecline(signal)}
                  >
                    <IconX size={16} stroke={1.5} />
                  </IconButton>
                </span>
              </div>
              <span className="text-text-primary">{signal.title}</span>
              <MetaText tone="secondary">{`Marked by ${nameOf(signal.markedBy)} · suggested by ${nameOf(signal.by)}`}</MetaText>
            </div>
          </Card>
        ))}
      </div>
    </section>
  )
}
