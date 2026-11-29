/**
 * CONCEPT — Insights, Journal and Risks (prototype issue 009bc509). The parts a kind of item is drawn with, the same in
 * its list and in its detail (Miky, 16 Nov: the detail must feel like the list it was opened from): a tool's chart or
 * customer quote, a risk's severity, a question's options and phase, a blocker's wait. Copied unchanged into Leaf.
 */
import { useState } from 'react'
import { IconAlertSquareRoundedFilled, IconAntennaBars3, IconExternalLink, IconFileText, IconAntennaBars4, IconAntennaBars5, IconTrendingDown, IconTrendingUp } from '@tabler/icons-react'
import { AvatarGroup, Card, Field, FormDialog, MetaText, Textarea, WithTooltip, cn } from '@estiva-app/ui'
import { Quiet } from './PanelParts'
import type { Item, Severity, Visual } from './fixtures'

/** A chart's range over it, as an analytics tool labels its tiles ("LAST 12 WEEKS"), and the latest value on the right. */
function ChartHead({ range, now }: { range: string; now?: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <span className="text-menu font-medium uppercase tracking-widest text-text-muted">{range}</span>
      {now && <span className="text-body-2 font-medium tabular-nums text-text-primary">{now}</span>}
    </div>
  )
}

/** A chart's two end dates under it. */
function ChartEnds({ labels }: { labels: [string, string] }) {
  return (
    <div className="flex justify-between">
      <Quiet>{labels[0]}</Quiet>
      <Quiet>{labels[1]}</Quiet>
    </div>
  )
}

/**
 * What an insight from another tool shows (Miky, 16 Nov: "make it more live"): PostHog's big number, bars or line,
 * drawn small in the accent colour, with the moment that changed it marked; a support desk's customer, in their words.
 */
export function InsightVisual({ visual }: { visual: Visual }) {
  if (visual.kind === 'number')
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 py-4">
        <ChartHead range={visual.range} />
        <span className="text-h2 font-semibold leading-none tabular-nums text-text-primary">{visual.value}</span>
        <span className={cn('flex items-center gap-1 text-body-2', (visual.good ?? visual.up) ? 'text-success-default' : 'text-error-default')}>
          {visual.up ? <IconTrendingUp size={16} stroke={1.5} /> : <IconTrendingDown size={16} stroke={1.5} />}
          {visual.change}
        </span>
      </div>
    )
  if (visual.kind === 'quote')
    return (
      <figure className="flex flex-1 flex-col justify-center gap-2 py-1">
        {/* A customer's words in italic and the secondary text colour, who said them in the primary (Katerina, 29 Nov). */}
        <blockquote className="text-body-1 font-normal italic leading-snug text-text-secondary">“{visual.quote}”</blockquote>
        <figcaption className="text-caption text-text-primary">
          {visual.customer}, {visual.company}
        </figcaption>
      </figure>
    )
  const max = Math.max(...visual.points) * 1.1
  const n = visual.points.length
  const last = visual.points[n - 1]
  // A line puts each point at its date (third look, 23): 31 Oct is a quarter of the way from 26 Oct to 16 Nov, not half.
  const span = visual.days ? visual.days[n - 1] : n - 1
  const x = (i: number) => (visual.kind === 'bars' ? (i + 0.5) * (300 / n) : ((visual.days?.[i] ?? i) * 300) / span)
  const y = (v: number) => 100 - (v / max) * 100
  // Each value written where it can be read (third look, 23): the first beside its date under the chart, the last in the
  // head as "now", one between them just right of its point, under it at a dip and over it at a peak, clear of the line.
  const unit = visual.unit ?? ''
  const valueAt = (i: number) => {
    const v = visual.points[i]
    const dip = v < visual.points[i - 1] && v < visual.points[i + 1]
    const place = dip ? 'translate-x-1.5 translate-y-1' : 'translate-x-1.5 -translate-y-[calc(100%+4px)]'
    return (
      <span key={i} className={cn('absolute whitespace-nowrap', place)} style={{ left: `${x(i) / 3}%`, top: `${y(v)}%` }}>
        <Quiet className="tabular-nums text-text-secondary">{`${v}${unit}`}</Quiet>
      </span>
    )
  }
  return (
    <div className="flex flex-col gap-1">
      <ChartHead range={visual.range} now={`${last}${visual.unit ?? ''} now`} />
      <div className="relative">
      <svg viewBox="0 0 300 100" preserveAspectRatio="none" className="h-28 w-full text-accent-primary" aria-label={`${visual.range}: ${visual.points.join(', ')}`}>
        {visual.kind === 'bars'
          ? visual.points.map((v, i) => (
              <rect key={i} x={x(i) - 300 / n / 2 + 3} width={300 / n - 6} y={y(v)} height={100 - y(v)} rx={1.5} fill="currentColor" opacity={visual.marker && i < visual.marker.at ? 0.35 : 1} />
            ))
          : (
            <>
              <polygon points={`0,100 ${visual.points.map((v, i) => `${x(i)},${y(v)}`).join(' ')} 300,100`} fill="currentColor" opacity={0.12} />
              <polyline points={visual.points.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            </>
          )}
        {visual.marker && <line x1={x(visual.marker.at) - (visual.kind === 'bars' ? 300 / n / 2 : 0)} x2={x(visual.marker.at) - (visual.kind === 'bars' ? 300 / n / 2 : 0)} y1={0} y2={100} stroke="currentColor" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" className="text-text-muted" />}
      </svg>
      {visual.kind === 'line' && visual.points.slice(1, -1).map((_, i) => valueAt(i + 1))}
      </div>
      <ChartEnds labels={visual.kind === 'line' ? [`${visual.labels[0]} · ${visual.points[0]}${unit}`, visual.labels[1]] : visual.labels} />
      {/* The marker's name under its own line, not at the chart's left edge. */}
      {visual.marker && (
        <span style={visual.kind === 'line' ? { paddingLeft: `${x(visual.marker.at) / 3}%` } : undefined}>
          <Quiet>┆ {visual.marker.label}</Quiet>
        </span>
      )}
    </div>
  )
}

/**
 * A risk's severity as one icon, no word, as Linear shows priority (Miky, 16 Nov: "too many labels"): Critical a filled
 * red square with "!", the rest bars as a signal's strength; hover names it.
 */
export function SeverityMark({ severity }: { severity?: Severity }) {
  if (!severity) return <span className="text-text-muted">—</span>
  const look = {
    Critical: { icon: <IconAlertSquareRoundedFilled size={16} />, text: 'text-error-default' },
    High: { icon: <IconAntennaBars5 size={16} stroke={1.5} />, text: 'text-warning-default' },
    Medium: { icon: <IconAntennaBars4 size={16} stroke={1.5} />, text: 'text-text-secondary' },
    Low: { icon: <IconAntennaBars3 size={16} stroke={1.5} />, text: 'text-text-muted' },
  }[severity]
  return (
    <WithTooltip label={severity}>
      <span role="img" aria-label={severity} className={cn('flex items-center', look.text)}>
        {look.icon}
      </span>
    </WithTooltip>
  )
}

/** How long a blocker has been waiting, counted to the prototype's today. */
export const waited = (day: string) => {
  const n = Math.round((Date.parse('2026-11-16') - Date.parse(day)) / 864e5)
  return n <= 0 ? 'today' : n === 1 ? '1 day' : `${n} days`
}

/** The question's phase in words, in the box's footer (Miky, 16 Nov: the footer says where it is, no row of steps): raised, options ready, in review, ready to decide. */
export const needs = (item: Item, me: string) => {
  const who = (p?: { key: string; name: string }) => (p ? (p.key === me ? 'you' : p.name) : 'someone')
  switch (item.step ?? 'raised') {
    case 'raised':
      return 'Needs its options researched'
    case 'options':
      return 'Options ready: needs your review'
    case 'review':
      return `In review · ${who(item.decider)} decide${who(item.decider) === 'you' ? '' : 's'} when it settles`
    case 'decide':
      return `Ready for ${who(item.decider)} to decide`
  }
}

/**
 * A question's options, wherever they show (Katerina, 29 Nov: "wherever they appear … the new redesign concept"): one
 * card, a row each, its letter a tile (lit for the one leant towards), the option's name with Leaning beside it, its gist
 * under it 4px down, who favours it on the right. `compact` (a question's card in a list): no gist.
 */
export function QuestionOptions({ options, compact = false }: { options: NonNullable<Item['options']>; compact?: boolean }) {
  return (
    <Card fill="none" clip>
      <ol aria-label="Options">
        {options.map((o, n) => (
          <li key={o.label} className="flex items-start gap-3 border-b border-border-subtle px-3 py-2.5 last:border-b-0">
            <LetterTile index={n} lit={o.lean} />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex flex-wrap items-center gap-x-2 text-body-2-strong text-text-primary">
                {o.label}
                {o.lean && <MetaText tone="secondary">Leaning</MetaText>}
              </span>
              {!compact && <span className="text-caption text-text-secondary">{o.gist}</span>}
            </span>
            {o.favouredBy && o.favouredBy.length > 0 && (
              <span className="mt-0.5 flex shrink-0">
                <AvatarGroup members={o.favouredBy.map((p) => ({ name: p.name, bot: p.bot }))} size={20} />
              </span>
            )}
          </li>
        ))}
      </ol>
    </Card>
  )
}

/** The page a question's options were researched in, to read whole before deciding (Miky, 27 Nov), as the redesign draws it. */
export function Brief({ title, by, at }: { title: string; by: string; at: string }) {
  return (
    <Card fill="surface" href="#" hover="hairline" className="flex items-center gap-3 px-3 py-2.5" onClick={(e) => e.preventDefault()}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-bg-hover text-text-secondary">
        <IconFileText size={16} stroke={1.5} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-body-2-strong text-text-primary">{title}</span>
        <MetaText tone="muted">
          Brief · Leaf · {by} · {at}
        </MetaText>
      </span>
      <IconExternalLink size={14} stroke={1.5} className="shrink-0 text-text-muted" aria-hidden />
    </Card>
  )
}

/**
 * An option's letter as a small tile, as the redesign draws it (Katerina, 29 Nov): filled in the accent when picked, lit
 * for the one leant towards, the rest quiet. A product mark nothing in the kit draws.
 */
function LetterTile({ index, lit = false, strong = false }: { index: number; lit?: boolean; strong?: boolean }) {
  return (
    <span
      className={cn(
        'mt-px flex size-5 shrink-0 items-center justify-center rounded text-chip',
        strong ? 'bg-accent-primary text-text-inverse' : lit ? 'bg-accent-muted text-accent-text' : 'bg-bg-hover text-text-secondary',
      )}
      aria-hidden
    >
      {'ABCDEF'[index]}
    </span>
  )
}

/**
 * Decide (Miky, 16 Nov: draw what happens after Decide): the kit's FormDialog, as Resolve is. Pick an option, the one
 * leant towards already picked, and say why if the gist does not; Decide writes the Decision into the Journal with
 * the options not chosen, and resolves the question.
 *
 * As the redesign draws it (Katerina, 29 Nov): titled "Make a decision"; the question at body-1; each option a card you
 * press (the kit has no radio group yet), its letter a tile filled when picked, Leaning quiet beside its name, its gist
 * under it 4px down; Why as the kit's Field, "(optional)" in its label and what happens to it as the note under it.
 */
export function DecideDialog({ item, onDecide, onClose }: { item: Item; onDecide: (choice: number, why: string) => void; onClose: () => void }) {
  const options = item.options ?? []
  const [choice, setChoice] = useState(Math.max(0, options.findIndex((o) => o.lean)))
  const [why, setWhy] = useState('')
  const picked = options[choice]
  const letters = 'ABCDEF'
  return (
    <FormDialog title="Make a decision" submitLabel="Decide" submitVariant="resolve" ready={!!picked} onSubmit={() => onDecide(choice, why)} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <span className="text-body-1 font-medium text-text-primary">{item.title}</span>
        <div className="flex flex-col gap-2" aria-label="Options">
          {options.map((o, n) => (
            <Card key={o.label} fill="surface" hover="hairline" selected={n === choice} onPress={() => setChoice(n)} aria-label={`${letters[n]}: ${o.label}${n === choice ? ', chosen' : ''}`} className="flex items-start gap-3 px-3 py-2.5">
              <LetterTile index={n} strong={n === choice} />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex items-center gap-2 text-body-2-strong text-text-primary">
                  {o.label}
                  {o.lean && <MetaText tone="secondary">Leaning</MetaText>}
                </span>
                <span className="text-caption text-text-secondary">{o.gist}</span>
              </span>
            </Card>
          ))}
        </div>
        <Field label="Why (optional)" helper="Goes into the Journal with the Decision.">
          <Textarea rows={2} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="In a sentence" />
        </Field>
        {picked && (
          <span className="text-caption text-text-muted">
            Writes “{picked.decision ?? picked.label}” into the Journal, decided by {item.decider?.name ?? 'you'}, with the {options.length - 1 === 1 ? 'option' : 'options'} not chosen. The question is resolved.
          </span>
        )}
      </div>
    </FormDialog>
  )
}
