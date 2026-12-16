import { Avatar, Card, MetaText, SectionHeader } from '@estiva-app/ui'
import type { AddedSignal } from '@/api/useAddedSignals'
import { SourceName } from '@/components/SourceName'
import { ago } from '@/lib/time'

/**
 * The words of Risks & questions, in the approved story's order and layout: Blockers in one box with the warning
 * hairline (Miky, 16 Nov: addressed at once), Open questions as a grid of boxes, Concerns as one list.
 */
const RISKS: { word: string; title: string; layout: 'urgent' | 'grid' | 'list' }[] = [
  { word: 'blocker', title: 'Blockers', layout: 'urgent' },
  { word: 'question', title: 'Open questions', layout: 'grid' },
  { word: 'concern', title: 'Concerns', layout: 'list' },
]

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
function AddedRow({ signal, selected, onOpen, nameOf, pictureOf, isBot, box }: Omit<AddedSignalsProps, 'tab' | 'signals' | 'openId' | 'onOpen'> & { signal: AddedSignal; selected: boolean; onOpen: () => void; box: boolean }) {
  const name = nameOf(signal.markedBy)
  const quote = signal.quotes[0]
  // A box in a grid (an insight, an open question), or a row of one list (a blocker, a concern), as the story draws them.
  const look = box ? ({ fill: 'surface', hover: 'hairline' } as const) : ({ fill: 'none', hover: 'fill', quietUntilHover: true } as const)
  return (
    <Card {...look} onPress={onOpen} selected={selected} className="flex flex-col gap-1 p-3" aria-label={signal.title}>
      <span className="text-body-2-strong text-text-primary">{signal.title}</span>
      {/* One line each, cut at the card's edge as the Journal's are, never running past it (Miky, 15 Dec). */}
      {quote && quote.start !== signal.title && (
        <span className="min-w-0 truncate">
          <MetaText tone="muted">{`“${quote.start}${quote.end ? ` … ${quote.end}` : ''}”`}</MetaText>
        </span>
      )}
      <span className="flex min-w-0 items-center gap-1.5">
        <Avatar name={name} size={16} {...(isBot(signal.markedBy) ? { bot: true } : { src: pictureOf(signal.markedBy) })} />
        <span className="min-w-0 truncate">
          <MetaText tone="secondary">
            {name}
            {signal.page && (
              <>
                {' · Leaf · '}
                <SourceName page={signal.page} />
              </>
            )}
            {` · added ${ago(signal.addedAt / 1000)}`}
          </MetaText>
        </span>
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
  const row = (signal: AddedSignal, box: boolean) => <AddedRow key={signal.d} signal={signal} box={box} selected={signal.d === openId} onOpen={() => onOpen(signal)} {...props} />
  const grid = (rows: readonly AddedSignal[], min: string, label: string) => (
    <div className={min === '260' ? 'grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3' : 'grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-3'} aria-label={label}>
      {rows.map((s) => row(s, true))}
    </div>
  )
  // The tab names the word, so Insights is its grid alone, as the story draws it.
  if (tab === 'insights') return signals.length ? grid(signals, '260', 'Insights') : null
  return (
    <>
      {RISKS.map(({ word, title, layout }) => {
        const rows = signals.filter((s) => s.word === word)
        if (!rows.length) return null
        return (
          <section key={word} className="flex flex-col gap-3" aria-label={title}>
            <SectionHeader title={title} count={rows.length} hover="none" />
            {layout === 'grid' ? (
              grid(rows, '320', title)
            ) : (
              <Card fill="none" clip {...(layout === 'urgent' ? { attention: 'warning' as const } : {})}>
                <div className="flex flex-col">{rows.map((s) => row(s, false))}</div>
              </Card>
            )}
          </section>
        )
      })}
    </>
  )
}
