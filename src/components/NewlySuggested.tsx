import { IconX } from '@tabler/icons-react'
import { Avatar, Button, Card, IconButton, Link, MetaText, SectionHeader } from '@estiva-app/ui'
import type { SuggestedSignal } from '@/api/useSuggestedSignals'
import { fileUrlOf } from '@estiva-app/interop'
import { JournalWordChip } from '@/components/JournalWordChip'
import { heldLinkWords } from '@/api/fileLinks'
import { isInside } from '@/lib/insideLinks'
import { ago } from '@/lib/time'

export interface SuggestedProps {
  /** Who marked a signal, as a person reads it, and their picture. */
  nameOf: (pubkey: string) => string
  pictureOf: (pubkey: string) => string | undefined
  isBot: (pubkey: string) => boolean
  busy: ReadonlySet<string>
  /** Why this person cannot answer here (they may not write to the project); Add and ✕ say it and do nothing. */
  readOnlyReason?: string
  onAdd: (signal: SuggestedSignal) => void
  onDecline: (signal: SuggestedSignal) => void
}

/**
 * The page's link as Copy link hands it out (SPEC §7.7), from the manifests' words: `/o/<naddr>` before they are read,
 * no title inside a private team, and nothing for an id no file can have (review: never build a link by hand).
 */
export const pageHref = (address: string, title: string) =>
  fileUrlOf(address, heldLinkWords() ?? { byKind: {} }, window.location.origin, title, { inside: isInside(address) }) ?? undefined

/** Add and ✕ "Not for this project". */
function Answer({ signal, busy, readOnlyReason, onAdd, onDecline }: SuggestedProps & { signal: SuggestedSignal }) {
  const held = busy.has(signal.suggestion.id)
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1">
      <Button size="small" variant="primary" disabled={held || !!readOnlyReason} {...(readOnlyReason ? { disabledReason: readOnlyReason } : {})} onClick={() => onAdd(signal)}>
        Add
      </Button>
      <IconButton
        variant="muted"
        tooltip={readOnlyReason ?? 'Not for this project'}
        aria-label="Not for this project"
        disabled={held || !!readOnlyReason}
        onClick={() => onDecline(signal)}
      >
        <IconX size={16} stroke={1.5} />
      </IconButton>
    </span>
  )
}

/** Who marked it, and on which page: the face, then `Leaf · <page>`, the page opening in Leaf. */
function Source({ signal, nameOf, pictureOf, isBot }: SuggestedProps & { signal: SuggestedSignal }) {
  const name = nameOf(signal.markedBy)
  const pageTitle = signal.page ? signal.page.title || 'Untitled page' : ''
  const href = signal.page && pageHref(signal.page.address, signal.page.title)
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Avatar name={name} size={16} {...(isBot(signal.markedBy) ? { bot: true } : { src: pictureOf(signal.markedBy) })} />
      <MetaText tone="secondary">
        {name}
        {signal.page ? (
          <>
            {' · Leaf · '}
            {href ? (
              <Link href={href} target="_blank" rel="noreferrer">
                {pageTitle}
              </Link>
            ) : (
              pageTitle
            )}
          </>
        ) : null}
      </MetaText>
    </span>
  )
}

/** One suggestion's words: its title, and why it bears on this project in the finder's words. */
function Words({ signal }: { signal: SuggestedSignal }) {
  return (
    <>
      <span className="text-text-primary">{signal.title}</span>
      {signal.why && <MetaText tone="muted">{signal.why}</MetaText>}
    </>
  )
}

/**
 * A suggestion in place in a list (HIGH-6; Miky 10 Dec): a Decision or an Update in the Journal at its date, a To-do in
 * Scope to decide, with Add and ✕ on it.
 */
export function SuggestedRow({ onOpen, selected, ...props }: SuggestedProps & { signal: SuggestedSignal; onOpen?: () => void; selected?: boolean }) {
  const { signal } = props
  return (
    // In the Journal it opens beside the list, as an entry does (HIGH-7).
    <Card fill="surface" aria-label={`Suggested: ${signal.title}`} {...(onOpen ? { onPress: onOpen, selected: !!selected } : {})}>
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <JournalWordChip word={signal.word} />
          <MetaText tone="muted">{`Suggested ${ago(signal.at / 1000)}`}</MetaText>
          <Answer {...props} />
        </div>
        <Words signal={signal} />
        <Source {...props} />
      </div>
    </Card>
  )
}

/**
 * Newly suggested (HIGH-6): the insights, questions, concerns and blockers Claude suggested to this project, above their
 * tab's list, each with Add and ✕ "Not for this project", as the approved story draws them (concept/highlights-in-leaf,
 * `RisksTabHoldsTheConcern`). Nothing draws when nothing waits.
 */
export function NewlySuggested({ signals, onOpen, openId, ...props }: SuggestedProps & { signals: readonly SuggestedSignal[]; onOpen?: (signal: SuggestedSignal) => void; openId?: string | undefined }) {
  if (!signals.length) return null
  return (
    <section className="flex flex-col gap-3" aria-label="Newly suggested">
      <SectionHeader title="Newly suggested" count={signals.length} hover="none" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {signals.map((signal) => (
          // Clicking it opens it beside the list (decided 10 Dec at HIGH-6's /land, built with HIGH-7).
          <Card key={signal.suggestion.id} fill="surface" {...(onOpen ? { onPress: () => onOpen(signal), selected: signal.d === openId } : {})}>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <JournalWordChip word={signal.word} />
                <MetaText tone="muted">{ago(signal.at / 1000)}</MetaText>
                <Answer {...props} signal={signal} />
              </div>
              <Words signal={signal} />
              <Source {...props} signal={signal} />
            </div>
          </Card>
        ))}
      </div>
    </section>
  )
}
