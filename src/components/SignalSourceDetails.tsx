import { IconX } from '@tabler/icons-react'
import { Button, IconButton, Link, Property, SectionHeader } from '@estiva-app/ui'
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
 * Where a signal from a Leaf page stands on this project, opened beside its tab (HIGH-7; the approved story
 * WaitingConcernOpen): who added it, or who suggested it and why with Add and ✕, the words it quotes and its page.
 * No status, severity or options: each word's own fields are not in this project.
 */
export function SignalSourceDetails({ source, nameOf, answer }: { source: SignalSource; nameOf: (key: string) => string; answer?: SignalAnswer }) {
  const pageTitle = source.page ? source.page.title || 'Untitled page' : ''
  const href = source.page && pageHref(source.page.address, source.page.title)
  return (
    <section className="flex flex-col gap-2" aria-label="Details">
      <SectionHeader title="Details" hover="none" className="-mx-2" />
      {source.added && (
        <Property label="Added by" className="items-start">
          <span className="min-w-0 text-caption text-text-secondary">{`${nameOf(source.added.by)} · ${ago(source.added.at / 1000)}`}</span>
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
      {source.quotes.length > 0 && (
        <Property label="Words" className="items-start">
          <span className="flex min-w-0 flex-col gap-1 text-caption text-text-secondary">
            {source.quotes.map((q, i) => (
              <span key={i}>{quoted(q)}</span>
            ))}
          </span>
        </Property>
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
      {answer && (
        <span className="flex items-center gap-1 pt-2">
          <Button size="small" variant="primary" disabled={answer.busy || !!answer.readOnlyReason} {...(answer.readOnlyReason ? { disabledReason: answer.readOnlyReason } : {})} onClick={answer.onAdd}>
            Add
          </Button>
          <IconButton variant="muted" tooltip={answer.readOnlyReason ?? 'Not for this project'} aria-label="Not for this project" disabled={answer.busy || !!answer.readOnlyReason} onClick={answer.onDecline}>
            <IconX size={16} stroke={1.5} />
          </IconButton>
        </span>
      )}
    </section>
  )
}
