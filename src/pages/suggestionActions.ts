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
 * Add and ✕ on a suggested signal (HIGH-6), each with Undo in its toast as the approved story has it. ✕'s Undo deletes
 * the person's own no; Add's Undo writes a second change naming the add (Miky, 10 Dec: the history keeps both). Either
 * way the suggestion waits again. A suggestion stays busy until the read after its write has landed, so a second press
 * cannot answer it twice.
 */
export function useSuggestionActions(project: Project | undefined, say: Say, reread: () => Promise<void>) {
  const { showToast } = useToast()
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const hold = (id: string, on: boolean) =>
    setBusy((held) => {
      const next = new Set(held)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const undo = useCallback(
    async (id: string, write: () => Promise<{ ok: boolean }>) => {
      hold(id, true)
      const undone = await write()
      if (!undone.ok) say('Couldn’t undo. Try again.', 'error')
      await reread()
      hold(id, false)
    },
    [say, reread],
  )

  const add = useCallback(
    async (signal: SuggestedSignal) => {
      const id = signal.suggestion.id
      if (!project || busy.has(id)) return
      hold(id, true)
      const written = await signalSuggestionWrites.add(project, signal)
      if (!written.ok) {
        console.warn('[suggested] add refused', written.reason)
        hold(id, false)
        return say('Couldn’t add it. Try again.', 'error')
      }
      const added = 'added' in written ? written.added : undefined
      await reread()
      hold(id, false)
      showToast({
        label: `Added to ${ADDED_TO[signal.tab]}`,
        type: 'success',
        ...(added ? { actionLabel: 'Undo', onAction: () => void undo(id, () => signalSuggestionWrites.undoAdd(added)) } : {}),
      })
    },
    [project, busy, say, reread, showToast, undo],
  )

  const decline = useCallback(
    async (signal: SuggestedSignal) => {
      const id = signal.suggestion.id
      if (!project || busy.has(id)) return
      hold(id, true)
      const written = await signalSuggestionWrites.decline(signal)
      if (!written.ok || !('id' in written) || !written.id) {
        if (!written.ok) console.warn('[suggested] no refused', written.reason)
        hold(id, false)
        return say('Couldn’t save that. Try again.', 'error')
      }
      const no = written.id
      await reread()
      hold(id, false)
      showToast({
        label: 'Not for this project. It stays in Leaf.',
        type: 'neutral',
        actionLabel: 'Undo',
        onAction: () => void undo(id, () => signalSuggestionWrites.undoDecline(no, signal.suggestion.file.team)),
      })
    },
    [project, busy, say, reread, showToast, undo],
  )

  return { busy, add: (s: SuggestedSignal) => void add(s), decline: (s: SuggestedSignal) => void decline(s) }
}
