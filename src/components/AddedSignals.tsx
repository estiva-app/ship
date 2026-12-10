import { Avatar, Card, MetaText, SectionHeader } from '@estiva-app/ui'
import type { AddedSignal } from '@/api/useAddedSignals'
import { ago } from '@/lib/time'

/** The words of Risks & questions, in the approved story's order; Insights has one. */
const GROUPS: Record<'insights' | 'risks', { word: string; title: string }[]> = {
  insights: [{ word: 'insight', title: 'Insights' }],
  risks: [
    { word: 'blocker', title: 'Blockers' },
    { word: 'question', title: 'Open questions' },
    { word: 'concern', title: 'Concerns' },
  ],
}

export interface AddedSignalsProps {
  tab: 'insights' | 'risks'
  signals: readonly AddedSignal[]
  openId?: string
  onOpen: (signal: AddedSignal) => void
  nameOf: (pubkey: string) => string
  pictureOf: (pubkey: string) => string | undefined
  isBot: (pubkey: string) => boolean
}

/** One added signal: its title, the words it quotes, who marked it on which page, and when it was added. */
function AddedRow({ signal, selected, onOpen, nameOf, pictureOf, isBot }: Omit<AddedSignalsProps, 'tab' | 'signals' | 'openId' | 'onOpen'> & { signal: AddedSignal; selected: boolean; onOpen: () => void }) {
  const name = nameOf(signal.markedBy)
  const quote = signal.quotes[0]
  return (
    <Card fill="none" hover="fill" quietUntilHover onPress={onOpen} selected={selected} className="flex flex-col gap-1 p-3" aria-label={signal.title}>
      <span className="text-body-2-strong text-text-primary">{signal.title}</span>
      {quote && quote.start !== signal.title && <MetaText tone="muted">{`“${quote.start}${quote.end ? ` … ${quote.end}` : ''}”`}</MetaText>}
      <span className="flex min-w-0 items-center gap-1.5">
        <Avatar name={name} size={16} {...(isBot(signal.markedBy) ? { bot: true } : { src: pictureOf(signal.markedBy) })} />
        <MetaText tone="secondary">
          {name}
          {signal.page ? ` · Leaf · ${signal.page.title || 'Untitled page'}` : ''}
          {` · added ${ago(signal.addedAt / 1000)}`}
        </MetaText>
      </span>
    </Card>
  )
}

/**
 * The signals this project added, on Insights or on Risks & questions (HIGH-7; the approved story
 * RisksTabHoldsTheConcern), under their suggestions: grouped by word, newest added first, each opening beside the list.
 * A word with nothing added draws nothing.
 */
export function AddedSignals({ tab, signals, openId, onOpen, ...props }: AddedSignalsProps) {
  return (
    <>
      {GROUPS[tab].map(({ word, title }) => {
        const rows = signals.filter((s) => s.word === word)
        if (!rows.length) return null
        return (
          <section key={word} className="flex flex-col gap-2" aria-label={title}>
            <SectionHeader title={title} count={rows.length} hover="none" />
            <div className="flex flex-col gap-1">
              {rows.map((signal) => (
                <AddedRow key={signal.d} signal={signal} selected={signal.d === openId} onOpen={() => onOpen(signal)} {...props} />
              ))}
            </div>
          </section>
        )
      })}
    </>
  )
}
