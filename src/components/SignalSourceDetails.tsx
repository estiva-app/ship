import { IconX } from '@tabler/icons-react'
import { Button, Card, IconButton, Link, Property, SectionHeader } from '@estiva-app/ui'
import type { SignalSource } from '@/api/useJournal'
import { pageHref } from '@/components/NewlySuggested'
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
export function SignalQuotes({ source }: { source: SignalSource }) {
  if (!source.quotes.length) return null
  return (
    <Card fill="inset" className="flex flex-col gap-2 p-3" aria-label="Words">
      {source.quotes.map((q, i) => (
        <span key={i} className="text-body-2 text-text-secondary">
          {quoted(q)}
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
  const pageTitle = source.page ? source.page.title || 'Untitled page' : ''
  const href = source.page && pageHref(source.page.address, source.page.title)
  const added = source.added && !decision ? source.added : undefined
  if (!added && !source.suggested && !source.page) return null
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
            {href ? (
              <Link href={href} target="_blank" rel="noreferrer">
                {pageTitle}
              </Link>
            ) : (
              pageTitle
            )}
          </span>
        </Property>
      )}
    </section>
  )
}
