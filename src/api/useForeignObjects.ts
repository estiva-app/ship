import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { cardsFromCopy, copyCardOnceLive, resolveForeign, type ForeignObject } from '@/api/foreign'
import { DrawnFromCopy, TeamsYouAreIn } from '@/pages/useHeldPick'
import { useRefresh } from '@/lib/useRefresh'
import { heardTeams, onHeard } from '@/api/heard'
import { appsVersion, onAppsChanged } from '@/api/appsVersion'

/** A resolve that threw — not an answer, unlike `null`. */
const FAILED: unique symbol = Symbol('failed')

/** References whose last resolve threw with no answer before it, so they draw as `null` without being one. */
const failedNow = new Set<string>()

/**
 * Whether a `null` for this reference is a failed read (a 429, the network)
 * rather than an answer of nothing: a card remembers "not available" only for
 * the second (Peek's OPT-10 rule).
 */
export function resolveFailed(reference: string): boolean {
  return failedNow.has(reference)
}

/**
 * Resolve a body's `nostr:` references, once for the whole body.
 *
 * Extracted from `ForeignReferences` by RIC-10, which needed the same answers
 * in two places: the objects drawn *below* the text, and the ones drawn **in
 * place** inside a sentence. Resolving twice would mean two fetches per
 * reference and — worse — two chances for the same object to be shown in two
 * states on one screen.
 *
 * ## The refresh cadence is the load-bearing part
 *
 * A referenced object belongs to another app and this one controls none of its
 * lifecycle: somebody replies in Peek and a Ship reader is looking at something
 * that has moved on. Resolving once on mount made the widget a screenshot with
 * no timestamp, which is worse than a stale list — a list that is obviously a
 * list invites a refresh, a live-looking card does not. PRO-10's central claim
 * is liveness and it was not true.
 *
 * `useRefresh` rather than a socket, deliberately: it is what every other view
 * already uses (`REFRESH_MS` while visible, immediately on focus, never in a
 * hidden tab), so a reference is exactly as fresh as the page around it. A
 * refresh never blanks what is on screen — see the effects below.
 *
 * Except a Ship project or issue in a team the live socket watches (cdd9cdb8,
 * `heard.ts`): it is as fresh as the page around it by the same socket the
 * workspace stays current by, and re-reads when that socket says its team
 * changed. On the tick, a project's card re-read its issue list every time,
 * 192 KB for two projects every ten seconds as Miky, with nothing changed.
 *
 * @returns `undefined` while the first resolve is in flight, then one entry per
 *   reference — `null` where nothing resolved, which is a real answer and not
 *   an error, and `undefined` for a reference added since, until it resolves.
 */
export function useForeignObjects(references: readonly string[]): (ForeignObject | null | undefined)[] | undefined {
  const [objects, setObjects] = useState<(ForeignObject | null | undefined)[] | undefined>(undefined)
  // A refresh asked: every reference, or `only` these (cdd9cdb8: the tick leaves out the cards the socket keeps current).
  const [ask, setAsk] = useState<{ only?: readonly string[] }>({})
  // The last answer for each reference drawn, by reference, so a new set keeps what it shares with the old one.
  const answers = useRef(new Map<string, ForeignObject | null>())
  // A card drawn from the copy, by reference, until the relay answers for it: never an answer itself, so a refresh's
  // failure never falls back to it, but a new set keeps it, so a reopened conversation's chips do not go back to
  // pending each time its set of links changes (8f26f67d: they did, at 2.1 s, until the relay answered at 3.3 s).
  const held = useRef(new Map<string, ForeignObject>())
  const drawnNow = (r: string) => (answers.current.has(r) ? answers.current.get(r) : held.current.get(r))
  // The set drawn now, for an answer that lands after its own resolve gave way to a newer set.
  const latest = useRef(references)
  // Drawn as an app said it before it changed (ANE-4): the tick asks again until each has answered.
  const outdated = useRef(new Set<string>())

  // The joined string rather than the array: a new array every render would
  // re-resolve on every keystroke in the editor above.
  const key = references.join(',')
  // The set a read's answers belong to: one that lands after the set changed is dropped.
  const keyNow = useRef(key)
  const asks = useRef(0)
  const newestAsk = useRef(new Map<string, number>())
  const drawnFromCopy = useRef(false)
  const fromCopyNow = useContext(DrawnFromCopy)
  drawnFromCopy.current = fromCopyNow
  const teamsYouAreIn = useContext(TeamsYouAreIn)

  const resolve = useCallback((only?: readonly string[]) => {
    if (references.length === 0) {
      setObjects([])
      return undefined
    }
    const asking = only ? references.filter((r) => only.includes(r)) : references
    if (asking.length === 0) return undefined
    // Only a new set of references drops what this read brings: a refresh of some of them never cancels a read of
    // the others, or the tick's read could lose its answers to the socket's.
    const mine = key
    const stale = () => keyNow.current !== mine
    // Each link's answer is taken only from the newest read that asked for it: an older, slower read never puts back
    // what a newer one replaced.
    const seq = ++asks.current
    for (const r of asking) newestAsk.current.set(r, seq)
    const newest = (r: string) => newestAsk.current.get(r) === seq
    let landed = false
    const appsNow = appsVersion()
    // A reference with no answer yet draws as the copy on the device last saw it, until the relay's answer below
    // replaces it (8f26f67d): on a reopen, a conversation's chips and cards are there with the rest of the screen.
    // Only while the screen itself is drawn from the copy, before the relay's first whole read: after that, lost
    // access is not delayed and a left team's files drop at once (the record below), so a link waits for the relay.
    // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/ship-shows-a-reopened-screen-as-it-was-last-seen-while-the-sign-in-can-still-be-used.md
    const waiting = drawnFromCopy.current ? asking.filter((r) => !answers.current.has(r) && !held.current.has(r)) : []
    if (waiting.length) {
      void cardsFromCopy(waiting).then(
        (fromCopy) => {
          if (stale() || landed || fromCopy.size === 0) return
          fromCopy.forEach((object, r) => {
            if (!answers.current.has(r)) held.current.set(r, object)
          })
          setObjects(references.map(drawnNow))
        },
        () => undefined,
      )
    }
    // A card from the copy gives way as soon as the relay says anything about its own link, not when the whole set has
    // answered, and even when a newer set took over meanwhile: a failed read draws nothing, never the copy's card.
    const settled = (r: string, f: ForeignObject | null | typeof FAILED) => {
      if (!held.current.has(r) || !latest.current.includes(r)) return
      held.current.delete(r)
      if (f === FAILED) {
        if (!answers.current.has(r)) failedNow.add(r)
        answers.current.set(r, answers.current.get(r) ?? null)
      } else {
        failedNow.delete(r)
        answers.current.set(r, f)
      }
      setObjects(latest.current.map(drawnNow))
    }
    const asked = asking.map((r) =>
      resolveForeign(r)
        .catch((): typeof FAILED => FAILED)
        .then((f) => {
          settled(r, f)
          return f
        }),
    )
    Promise.all(asked).then((found) => {
      landed = true
      // The body can change while this is in flight, and a late answer about a
      // reference that is no longer there would be worse than none.
      if (stale()) return
      // A throw is not an answer. On the first resolve it draws as `null`, as
      // it always has; on a refresh it keeps the card that is already there,
      // so one dropped request does not take a correct card off the page.
      found.forEach((f, i) => {
        const r = asking[i]
        if (!newest(r)) return
        if (f !== FAILED) {
          failedNow.delete(r)
          if (appsNow === appsVersion()) outdated.current.delete(r)
        } else if (!answers.current.has(r)) failedNow.add(r)
        answers.current.set(r, f === FAILED ? (answers.current.get(r) ?? null) : f)
        held.current.delete(r)
      })
      setObjects(references.map(drawnNow))
    })
    return undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  /*
    Only a new set of references blanks the list (PER-6).

    This used to run `setObjects(undefined)` on `nonce` as well, so every tick
    put every card back to its skeleton and every in-place mention back to its
    pending state until the re-resolve landed — on the project page that is
    each message carrying an issue pointer, which is most of them, and it is
    what "reloads the conversations" was. What is held belongs to the same
    references until `key` changes, so a refresh replaces it in one step.

    A new set keeps the answers it shares with the old one, and only what is new
    waits (OPT-18): a conversation's set grows each time a link's answer comes
    back, and blanking it then put every chip and card on the page back to
    pending for one new reference.
  */
  useEffect(() => {
    const kept = new Map(references.flatMap((r) => (answers.current.has(r) ? [[r, answers.current.get(r) ?? null] as const] : [])))
    answers.current = kept
    latest.current = references
    keyNow.current = key
    // A card from the copy stays for a reference still in the set, until the relay's answer for it replaces it.
    held.current = new Map(references.flatMap((r) => (held.current.has(r) ? [[r, held.current.get(r)!] as const] : [])))
    setObjects(kept.size > 0 || held.current.size > 0 ? references.map(drawnNow) : undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // A new set reads every link in it; a refresh asked for some of them reads those.
  useEffect(
    () => resolve(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  )
  useEffect(
    () => (ask.only ? resolve(ask.only) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ask],
  )

  /*
    The tick, a return to the tab and focus read again every card the live
    socket does not keep current (cdd9cdb8): another app's file, or any card
    while the socket is down. A Ship project or issue in a watched team reads
    when the socket says its team changed, below. A tab that was hidden may
    have had no frames, so its return reads every card, as the workspace does.
  */
  const wasHidden = useRef(false)
  useEffect(() => {
    const hidden = (): void => {
      if (document.visibilityState !== 'visible') wasHidden.current = true
    }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [])
  useRefresh(() => {
    const everything = wasHidden.current
    wasHidden.current = false
    const ticked = everything ? latest.current : latest.current.filter((r) => outdated.current.has(r) || !heardTeams(r))
    if (ticked.length) setAsk({ only: ticked })
  })
  useEffect(
    () =>
      onHeard((touches) => {
        const changed = latest.current.filter(touches)
        if (changed.length) setAsk({ only: changed })
      }),
    [],
  )
  useEffect(
    () =>
      onAppsChanged(() => {
        outdated.current = new Set(latest.current)
        if (latest.current.length) setAsk({ only: latest.current })
      }),
    [],
  )

  // Once the screen is live, a card from the copy in a team the person has left drops at once (Miky, 7 Dec): its link
  // waits for the relay. Every other card from the copy stays until the relay answers for its link.
  return useMemo(
    () => (objects && !fromCopyNow ? objects.map((object) => (object ? copyCardOnceLive(object, teamsYouAreIn) : object)) : objects),
    [objects, fromCopyNow, teamsYouAreIn],
  )
}

/** The same answers keyed by reference, for a caller drawing them in place. */
export function byReference(
  references: readonly string[],
  objects: (ForeignObject | null | undefined)[] | undefined,
): Record<string, ForeignObject | null | undefined> {
  const out: Record<string, ForeignObject | null | undefined> = {}
  references.forEach((r, i) => {
    out[r] = objects?.[i]
  })
  return out
}
