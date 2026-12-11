import { IconX } from '@tabler/icons-react'
import { Button, Card, IconButton, Property, QuotedLine, SectionHeader } from '@estiva-app/ui'
import type { SignalSource } from '@/api/useJournal'
import { usePassageStates } from '@/api/usePassageStates'
import { PageLink } from '@/components/PageLink'
import { ago } from '@/lib/time'

/** Add and ✕ on a suggested signal opened beside its tab: the same answers as its card (HIGH-6). */
export interface SignalAnswer {
  busy: boolean
  readOnlyReason?: string
  onAdd: () => void
  onDecline: () => void
}

/** A passage as it was marked: its start, and its end when it runs on. */
const quoted = (q: { start: string; end?: string }) => `“${q.start}${q.end ? ` … ${q.end}` : ''}”`

/**
 * What a signal from a Leaf page says: the words it quotes, under its byline as the item's content (the approved story
 * WaitingConcernOpen; Katerina, 29 Nov: what an item says comes before facts about it).
 */
export function SignalQuotes({ source }: { source: Pick<SignalSource, 'quotes' | 'page'> }) {
  // Where each passage stands on its page now, as Leaf says it (HIGH-8): nothing while it is as marked.
  const states = usePassageStates(source.page?.address, source.quotes)
  if (!source.quotes.length) return null
  return (
    <Card fill="inset" className="flex flex-col gap-2 p-3" aria-label="Words">
      {source.quotes.map((q, i) => (
        // As Leaf's panel draws a passage: in the page's highlight while it is as marked; once edited or cut, on the
        // grey with the words as marked, and a caption saying which.
        <span key={i} className="flex flex-col gap-1">
          {states?.[i] === 'reworded' || states?.[i] === 'gone' ? <QuotedLine label={quoted(q)} /> : <QuotedLine words={quoted(q)} />}
          {states?.[i] === 'reworded' && <span className="text-caption text-text-muted">Edited since marked.</span>}
          {states?.[i] === 'gone' && <span className="text-caption text-text-muted">This passage is no longer on the page.</span>}
        </span>
      ))}
    </Card>
  )
}

/** Add and ✕ "Not for this project", in the notice of a suggested signal that waits on you. */
export function SignalAnswerButtons({ answer }: { answer: SignalAnswer }) {
  return (
    <span className="flex items-center gap-1">
      <Button size="small" variant="primary" disabled={answer.busy || !!answer.readOnlyReason} {...(answer.readOnlyReason ? { disabledReason: answer.readOnlyReason } : {})} onClick={answer.onAdd}>
        Add
      </Button>
      <IconButton variant="muted" tooltip={answer.readOnlyReason ?? 'Not for this project'} aria-label="Not for this project" disabled={answer.busy || !!answer.readOnlyReason} onClick={answer.onDecline}>
        <IconX size={16} stroke={1.5} />
      </IconButton>
    </span>
  )
}

/**
 * Facts about a signal from a Leaf page, opened beside its tab (HIGH-7): who added it, or who suggested it and why, and
 * the page it was marked in. No status, severity or options: each word's own fields are not in this project. An added
 * Decision names its adder once, in its byline as the one who decided it, so no "Added by" here.
 */
export function SignalSourceDetails({ source, nameOf, decision }: { source: SignalSource; nameOf: (key: string) => string; decision?: boolean }) {
  const added = source.added && !decision ? source.added : undefined
  if (!added && !source.suggested && !source.page && !source.pageHidden) return null
  return (
    <section className="flex flex-col gap-2" aria-label="Details">
      <SectionHeader title="Details" hover="none" className="-mx-2" />
      {added && (
        <Property label="Added by" className="items-start">
          <span className="min-w-0 text-caption text-text-secondary">{`${nameOf(added.by)} · ${ago(added.at / 1000)}`}</span>
        </Property>
      )}
      {source.suggested && (
        <>
          <Property label="Suggested by" className="items-start">
            <span className="min-w-0 text-caption text-text-secondary">{`${nameOf(source.suggested.by)} · ${ago(source.suggested.at / 1000)}`}</span>
          </Property>
          {source.suggested.why && (
            <Property label="Why" className="items-start">
              <span className="min-w-0 text-caption text-text-secondary">{source.suggested.why}</span>
            </Property>
          )}
        </>
      )}
      {source.page && (
        <Property label="Marked in" className="items-start">
          <span className="min-w-0 text-caption text-text-secondary">
            {'Leaf · '}
            <PageLink address={source.page.address} title={source.page.title} {...(source.signal ? { hash: `#highlight-${source.signal}` } : {})} />
          </span>
        </Property>
      )}
      {!source.page && source.pageHidden && (
        <Property label="Marked in" className="items-start">
          <span className="min-w-0 text-caption text-text-secondary">Leaf · Page not available</span>
        </Property>
      )}
    </section>
  )
}
