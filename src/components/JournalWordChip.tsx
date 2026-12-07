import { IconGavel, IconNews, IconSquareCheck } from '@tabler/icons-react'
import { Chip } from '@estiva-app/ui'
import type { JournalEntry } from '@/api/useJournal'

/** A Journal entry's word as the kit's small chip, in the info colour: a newspaper for an Update, a gavel for a Decision, a checkbox for a To-do. */
export function JournalWordChip({ word }: { word: JournalEntry['word'] }) {
  return (
    <Chip
      type="info"
      size="small"
      // A 2px line at 10px: the house 1.5 draws a line fainter than one screen pixel at this size (chips only).
      leadingIcon={word === 'decision' ? <IconGavel size={10} stroke={2} /> : word === 'todo' ? <IconSquareCheck size={10} stroke={2} /> : <IconNews size={10} stroke={2} />}
      label={word === 'decision' ? 'Decision' : word === 'todo' ? 'To-do' : 'Update'}
      className="shrink-0"
    />
  )
}
