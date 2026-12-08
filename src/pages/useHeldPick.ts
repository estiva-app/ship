import { createContext, useCallback, useEffect, useState } from 'react'

/** The page is drawn from the copy on the device and the relay's read has not landed (SPD-5): `useWorkspace`'s `fromCopy`. */
export const DrawnFromCopy = createContext(false)

/**
 * The teams the person is in, by the relay's rosters compared in full (never caught up from the copy): App's `yours`.
 * `undefined` until read. A link's card from the copy, in a team not in it, drops once the screen is live (8f26f67d).
 */
export const TeamsYouAreIn = createContext<ReadonlySet<string> | undefined>(undefined)

/** How long a held pick waits for the relay: past a slow whole read (9.8 s at worst, 30 Nov), not forever. */
export const HELD_PICK_MS = 20_000

/**
 * A field picked on a page drawn from the copy on the device (SPD-5): shown at once, sent once the relay's read has
 * landed, and not sent when someone changed that field while Ship was closed — the control then says so, as Peek's
 * cards do (`useHeldCard`). Miky, at SPD-5's kickoff, 2 Dec 2026: "Hold, then send or drop".
 */
export interface HeldPick {
  /** The value to draw for `field`: the held pick, else `shown`. */
  valueOf(field: string, shown: string): string
  /** Pick `value` for `field`, which the page showed as `shown`: sent now, or held while drawn from the copy. */
  pick(field: string, value: string, shown: string): void
  /** What the page says under its fields: a pick dropped, or none. */
  note: string | undefined
}

interface Waiting {
  field: string
  value: string
  shown: string
}

/**
 * `fromCopy` is the workspace's: the page is drawn from the copy and the relay has not answered yet. `current` reads a
 * field's value from what is on screen, `label` names a value in the person's words, and `send` writes it — called
 * on the render the relay's read landed on, so it writes from the file as the relay holds it, never from the copy's.
 */
export function useHeldPick(
  fromCopy: boolean,
  current: (field: string) => string,
  label: (field: string, value: string) => string,
  send: (field: string, value: string) => void,
  /** Why the file cannot be changed now (archived or deleted while Ship was closed), read from the relay's file. */
  locked: () => string | undefined = () => undefined,
): HeldPick {
  const [waiting, setWaiting] = useState<Waiting[]>([])
  const [note, setNote] = useState<string>()

  // A relay that never answers drops them too, rather than leave a pick that never goes.
  useEffect(() => {
    if (!waiting.length) return
    const timer = setTimeout(() => {
      setWaiting([])
      setNote('Not sent: Ship could not reach the server. Try again.')
    }, HELD_PICK_MS)
    return () => clearTimeout(timer)
  }, [waiting])

  // The relay has answered: each held pick is sent, already true, or dropped with a note.
  useEffect(() => {
    if (fromCopy || !waiting.length) return
    // Archived or deleted meanwhile: the pickers are shut on the current page, so nothing held goes either.
    const shut = locked()
    if (shut) {
      setWaiting([])
      setNote(`Not sent: ${shut}`)
      return
    }
    const dropped: string[] = []
    for (const held of waiting) {
      const now = current(held.field)
      if (now === held.value) continue
      if (now !== held.shown) {
        dropped.push(label(held.field, now))
        continue
      }
      send(held.field, held.value)
    }
    setWaiting([])
    if (dropped.length) setNote(`Not sent: changed meanwhile to ${dropped.join(', ')}.`)
  }, [fromCopy, waiting, current, label, send, locked])

  const pick = useCallback(
    (field: string, value: string, shown: string) => {
      setNote(undefined)
      if (!fromCopy) return send(field, value)
      // A second pick of the same field replaces the first, and keeps the value the page first showed.
      setWaiting((held) => {
        const before = held.find((h) => h.field === field)
        return [...held.filter((h) => h.field !== field), { field, value, shown: before?.shown ?? shown }]
      })
    },
    [fromCopy, send],
  )

  const valueOf = useCallback((field: string, shown: string) => waiting.find((h) => h.field === field)?.value ?? shown, [waiting])

  return { valueOf, pick, note }
}
