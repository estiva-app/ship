import { useCallback, useState } from 'react'
import { useToast } from '@/components/ui/Toast'
import { signalSuggestionWrites } from '@/api/writes'
import type { SuggestedSignal } from '@/api/useSuggestedSignals'
import type { Project } from '@/nostr/files'
import type { Say } from './act'

/** The tab a signal's word lands on when added, as its toast names it. */
const ADDED_TO: Record<SuggestedSignal['tab'], string> = {
  issues: 'Issues',
  insights: 'Insights',
  journal: 'the Journal',
  risks: 'Risks & questions',
}

/**
 * Add and ✕ on Newly suggested (HIGH-6), each with Undo in its toast as the approved story has it: ✕'s Undo deletes the
 * person's own no, so the suggestion waits again. Add's Undo is not offered: taking a signal off a project's list is
 * HIGH-7's tab.
 */
export function useSuggestionActions(project: Project | undefined, say: Say, reread: () => void) {
  const { showToast } = useToast()
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const hold = (id: string, on: boolean) =>
    setBusy((held) => {
      const next = new Set(held)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const add = useCallback(
    async (signal: SuggestedSignal) => {
      if (!project) return
      hold(signal.suggestion.id, true)
      const written = await signalSuggestionWrites.add(project, signal)
      hold(signal.suggestion.id, false)
      if (!written.ok) return say(`Not added: ${written.reason}`, 'error')
      showToast({ label: `Added to ${ADDED_TO[signal.tab]}`, type: 'success' })
      reread()
    },
     
    [project, say, reread, showToast],
  )

  const decline = useCallback(
    async (signal: SuggestedSignal) => {
      if (!project) return
      hold(signal.suggestion.id, true)
      const written = await signalSuggestionWrites.decline(signal)
      hold(signal.suggestion.id, false)
      if (!written.ok || !written.id) return say(`Not saved: ${written.ok ? 'try again' : written.reason}`, 'error')
      const no = written.id
      reread()
      showToast({
        label: 'Not for this project',
        type: 'neutral',
        actionLabel: 'Undo',
        onAction: () =>
          void signalSuggestionWrites.undoDecline(no, signal.suggestion.file.team).then((undone) => {
            if (!undone.ok) say(`Not undone: ${undone.reason}`, 'error')
            reread()
          }),
      })
    },
     
    [project, say, reread, showToast],
  )

  return { busy, add: (s: SuggestedSignal) => void add(s), decline: (s: SuggestedSignal) => void decline(s) }
}
