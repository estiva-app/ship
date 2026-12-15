import { IconAlertTriangle, IconBulb, IconGavel, IconHandStop, IconHelp, IconNews, IconSeedling, IconSquareCheck } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import { Chip } from '@estiva-app/ui'

// A 2px line at 10px: the house 1.5 draws a line fainter than one screen pixel at this size (chips only).
const WORDS: Record<string, { label: string; icon: ReactNode; tone: 'info' | 'warning' | 'error' | 'success' }> = {
  // Concept (ideas board): an Idea, a seedling that grows, in the success colour.
  idea: { label: 'Idea', icon: <IconSeedling size={10} stroke={2} />, tone: 'success' },
  decision: { label: 'Decision', icon: <IconGavel size={10} stroke={2} />, tone: 'info' },
  update: { label: 'Update', icon: <IconNews size={10} stroke={2} />, tone: 'info' },
  todo: { label: 'To-do', icon: <IconSquareCheck size={10} stroke={2} />, tone: 'info' },
  insight: { label: 'Insight', icon: <IconBulb size={10} stroke={2} />, tone: 'warning' },
  question: { label: 'Question', icon: <IconHelp size={10} stroke={2} />, tone: 'warning' },
  concern: { label: 'Concern', icon: <IconAlertTriangle size={10} stroke={2} />, tone: 'error' },
  blocker: { label: 'Blocker', icon: <IconHandStop size={10} stroke={2} />, tone: 'error' },
}

/**
 * A signal's word as the kit's small chip with its icon: a gavel for a Decision, a newspaper for an Update, a checkbox
 * for a To-do, in the info colour; a bulb or a question mark for an Insight or a Question, a warning or a raised hand
 * for a Concern or a Blocker. The one chip every list of signals in Ship uses.
 */
export function JournalWordChip({ word }: { word: string }) {
  const known = WORDS[word] ?? WORDS.update!
  return <Chip type={known.tone} size="small" leadingIcon={known.icon} label={WORDS[word] ? known.label : word} className="shrink-0" />
}
