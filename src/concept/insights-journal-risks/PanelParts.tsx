/**
 * CONCEPT — the small parts the highlight panel is laid out with, taken from Peek's and Leaf's rebuilt panel (Katerina,
 * 29 Nov: "no mono fonts", "Details, Source and Used use the kit's section header", "be very careful with the design"),
 * and in Ship (Katerina, 29 Nov, Q1: "take the inspiration from the Peek and Leaf improvements and bring them into Jan's
 * panel in Ship"): a section's header carries Jan's count, his trailing words and his one action.
 */
import type { ComponentProps, ReactNode } from 'react'
import { Card, InlineChip, RichText, SectionHeader, cn, type RichTextRun } from '@estiva-app/ui'

/**
 * Quiet words — a byline, a place, "As marked", "Not used yet": the caption size in the muted text colour, the third of
 * the kit's text colours, in the body font. The kit's MetaText says the same in Peek's theme in mono, as a time; these
 * are words, not times.
 */
export function Quiet({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('text-caption text-text-muted', className)}>{children}</span>
}

/**
 * One section of the panel: the kit's SectionHeader, then what it holds 8px under it. The header brings its own 8px in;
 * the wrapper takes it back, so its title lines up with the panel's words. Ship's sections keep Jan's trailing words
 * ("last yesterday", "by Claude") and his one action (⇄ File under…), always shown, as his groups had them.
 */
export function PanelSection({ title, count, trailing, action, children }: { title: string; count?: number; trailing?: ReactNode; action?: { tooltip: string; icon: ReactNode; onClick: () => void }; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="-mx-2">
        <SectionHeader
          title={title}
          {...(count ? { count } : {})}
          {...(trailing ? { trailing: typeof trailing === 'string' ? <Quiet>{trailing}</Quiet> : trailing } : {})}
          {...(action ? { actions: [action], showActions: 'always' as const } : {})}
          hover="none"
        />
      </div>
      {children}
    </section>
  )
}

/**
 * A list's section heading on its boxes' edge (Katerina, 29 Nov, second look, 6): the kit's SectionHeader brings its own
 * 8px in, which stood its title 8px in from the boxes under it; this takes it back, as the panel's sections do.
 */
export function EdgeHeader(props: ComponentProps<typeof SectionHeader>) {
  return (
    <div className="-mx-2">
      <SectionHeader {...props} />
    </div>
  )
}

/**
 * A highlight's notice — what waits on you, archived, changed by a loop, no source left — in the look of the kit's
 * ArchivedNotice and DeletedNotice, as Peek's panel draws it (Katerina, 29 Nov: one look, Jan's words kept): the inset
 * card, 12px on all four sides, a muted 16px icon, the line in body-2-strong, what follows in its own words, and the way
 * forward at its end, on the title's line (Katerina, 29 Nov: "the buttons should be aligned with the Fades in 27 days"):
 * a small button is 24px, the line 20px, so it stands 2px above and below it, its middle on the line's.
 */
export function HighlightNotice({ icon, title, children, action }: { icon: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <Card fill="inset" className="flex items-start gap-3 p-3">
      <span className="mt-0.5 flex shrink-0 text-text-muted">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body-2-strong text-text-primary">{title}</span>
        {children}
      </span>
      {action && <span className="-my-0.5 flex shrink-0 items-center">{action}</span>}
    </Card>
  )
}

/**
 * A comment's words as the kit draws them: its RichText, a person named in them the kit's person tag, inside the
 * sentence. The panel's comments and the comments column draw them alike (third look, 25).
 */
export function CommentWords({ text }: { text: string }) {
  const inline: RichTextRun[] = text.split(/(@(?:Miky|Katerina|Claude)\b)/).flatMap((part, i): RichTextRun[] =>
    part ? [i % 2 ? { text: part, marks: [], reference: `person:${part.slice(1)}` } : { text: part, marks: [] }] : [],
  )
  return <RichText blocks={[{ type: 'paragraph', inline }]} renderReference={(reference) => <InlineChip tone="person">{`@${reference.slice('person:'.length)}`}</InlineChip>} />
}
