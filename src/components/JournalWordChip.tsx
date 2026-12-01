/**
 * FORK: no estiva-ui ticket yet. The kit's Chip has one size (20px); this is the small chip the Ship prototype drew
 * for a highlight's word (16px, the chip size in the body font, a 10px icon, no outline). Whether the kit grows a small
 * size, or this goes back to the kit's Chip, is a call for the person who decides what goes into estiva-ui.
 */
import { IconGavel, IconNews } from '@tabler/icons-react'
import { cn } from '@estiva-app/ui'
import type { JournalEntry } from '@/api/useJournal'

/** Both words in Jan's info colour, as the kit Chip's muted tint and type colour, without its outline. */
const WORD_CHIP_CLASSES = 'inline-flex h-4 shrink-0 items-center gap-1 rounded-full bg-info-muted px-1.5 text-chip leading-none text-info-default'

/** A Journal entry's word as a small chip: a newspaper for an Update, a gavel for a Decision. */
export function JournalWordChip({ word, className }: { word: JournalEntry['word']; className?: string }) {
  return (
    <span className={cn(WORD_CHIP_CLASSES, className)}>
      {/* A 2px line at 10px: the house 1.5 draws a line fainter than one screen pixel at this size (chips only). */}
      {word === 'decision' ? <IconGavel size={10} stroke={2} aria-hidden /> : <IconNews size={10} stroke={2} aria-hidden />}
      {word === 'decision' ? 'Decision' : 'Update'}
    </span>
  )
}
