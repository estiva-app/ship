import { useCallback, useRef, useState } from 'react'
import { useToast } from '@/components/ui/Toast'
import { signalSuggestionWrites } from '@/api/writes'
import type { SuggestedSignal } from '@/api/useSuggestedSignals'
import { addRefusal, type SignalHit } from '@/api/signalSearch'
import type { Project } from '@/nostr/files'
import type { Say } from './act'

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

  // Answered here: hidden at once, whatever a read in flight still says, so nothing can answer it twice (review). Undo
  // brings it back.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const hide = (id: string, on: boolean) =>
    setGone((was) => {
      const next = new Set(was)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const undo = useCallback(
    async (id: string, write: () => Promise<{ ok: boolean }>) => {
      hold(id, true)
      const undone = await write()
      if (!undone.ok) say('Couldn’t undo. Try again.', 'error')
      else hide(id, false)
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
      hide(id, true)
      await reread()
      hold(id, false)
      showToast({
        // Not "Added to <tab>": nothing draws an added signal on its tab until HIGH-7 (review-product).
        label: 'Added to this project',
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
        return say('Couldn’t set it aside. Try again.', 'error')
      }
      const no = written.id
      hide(id, true)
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

  return { busy, gone, add: (s: SuggestedSignal) => void add(s), decline: (s: SuggestedSignal) => void decline(s) }
}

/**
 * Add on a signal found on the project's tab (Miky, 15 Dec): the same add as a suggestion's, naming none, with Undo in
 * its toast. A refusal because someone on the project cannot read the signal says so in plain words.
 */
export function useFoundSignalAdd(project: Project | undefined, say: Say, reread: () => Promise<void>) {
  const { showToast } = useToast()
  const undoing = useRef(new Set<string>())
  return useCallback(
    async (signal: SignalHit): Promise<boolean> => {
      if (!project) return false
      const written = await signalSuggestionWrites.add(project, signal)
      if (!written.ok) {
        console.warn('[found] add refused', written.reason)
        say(addRefusal(written.reason), 'error')
        return false
      }
      const added = 'added' in written ? written.added : undefined
      await reread()
      showToast({
        label: 'Added to this project',
        type: 'success',
        ...(added
          ? {
              actionLabel: 'Undo',
              // One undo per add: a second press while it is written writes nothing.
              onAction: () => {
                if (undoing.current.has(added.id)) return
                undoing.current.add(added.id)
                void signalSuggestionWrites.undoAdd(added).then(async (undone) => {
                  if (!undone.ok) say('Couldn’t undo. Try again.', 'error')
                  await reread()
                  undoing.current.delete(added.id)
                })
              },
            }
          : {}),
      })
      return true
    },
    [project, say, reread, showToast],
  )
}
