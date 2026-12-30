/**
 * One block of another object, shown live in a message — SPEC §13.6.1, COM-2.
 * Peek's `src/api/part.ts`, with Ship's relay and manifests.
 *
 * **Pointer, never copy.** The block is read from its object every time this
 * runs and held only in this module's polls, for the life of the view: nothing
 * here writes it to a draft, a cache that outlives the card, or a preview.
 * A copy would go stale, and would keep showing the text to somebody who has
 * since lost access to the Folder it came from.
 *
 * **Live by re-reading.** Neither the object's Folder nor its `h` is known
 * before the first read — the pointer carries neither, by decision — so the
 * workspace socket cannot be keyed on it. A shown part reads again on an
 * interval while the tab is visible, and when the tab comes back.
 */
import { useEffect, useState } from 'react'
import { readAbsence, resolvePart, type Block, type PartPointer, type SignedEvent } from '@estiva-app/protocol'
import { blockUrlOf, urlPatternsOf } from '@estiva-app/interop'
import type { RefreshHandle } from '@estiva-app/platform'
import { pausedForMs } from '@/lib/relayBudget'
import { subscribeRefresh } from '@/lib/useRefresh'
import { resolveForeign, type ForeignObject } from './foreign'
import { declaredManifests } from './handoff'
import { safeLink } from '@/lib/handoff'
import { isInside } from '@/lib/insideLinks'
import { relay } from './store'

/**
 * How often a shown part is read again while its tab is visible. One poll per
 * `address#block` however many cards show it, and the relay meters `/query`
 * per tab, so this stays well above the rate a description is edited at during
 * a conversation about it. Peek's figure.
 */
export const PART_REFRESH_MS = 30_000

/** A first read that failed is tried again this soon, rather than a whole interval later. */
const FIRST_RETRY_MS = 3_000

/** At most this many blocks are drawn live in one message (SPEC §13.6.1); the rest stay links. */
export const MAX_PARTS_PER_MESSAGE = 6

/** What a part draws. The five states of `resolvePart`, plus waiting. */
export type PartView =
  | { state: 'loading' }
  | { state: 'resolved'; block: Block; object: ForeignObject; link?: string }
  | { state: 'unaddressable' | 'detached'; object: ForeignObject; link?: string }
  | { state: 'deleted' }
  | { state: 'unreadable' }

const query = (filters: Record<string, unknown>[]): Promise<SignedEvent[]> => relay.query(filters as never)

/** Every app's inbound `urls` shapes, from the manifests the hand-off already reads once per tab. */
async function urlShapes() {
  return (await declaredManifests()).flatMap((manifest) => urlPatternsOf(manifest))
}

/** The Open link per address, title and block: it changes only on a rename, so it is built once. */
const links = new Map<string, Promise<string | undefined>>()

/** An app changed (ANE-4): each is built again from the shapes it declares now. */
export const forgetBlockLinks = (): void => links.clear()

function blockLinkOf(address: string, title: string | undefined, block: string): Promise<string | undefined> {
  // Inside a private team, no title (PRI-5, SPEC §7.7); kept apart, as a team's listing can arrive after the first ask.
  const inside = isInside(address)
  const key = `${address}\u0000${block}\u0000${title ?? ''}\u0000${inside}`
  let link = links.get(key)
  if (!link) {
    const [kind, , d] = address.split(':')
    link = d
      ? urlShapes().then(
          (shapes) => blockUrlOf(shapes, { kind: Number(kind), d, title, block, inside }),
          // A failed read is not the answer: the next tick asks again.
          () => {
            links.delete(key)
            return undefined
          },
        )
      : Promise.resolve(undefined)
    links.set(key, link)
  }
  return link
}

/**
 * The link Open follows: the block's, only when it is `https:` and on the host
 * the projection opens the object on; the object's own otherwise. The block
 * link is built from any manifest's `urls`, and any member can publish one, so
 * a `javascript:` or foreign-host shape must never reach `window.open` under
 * "Open in Ship" (COM-2 security review).
 */
export function openLinkOf(blockLink: string | undefined, openUrl: string | undefined): string | undefined {
  const object = safeLink(openUrl)
  const block = safeLink(blockLink)
  if (!block) return object
  try {
    return object && new URL(block).origin === new URL(object).origin ? block : object
  } catch {
    return object
  }
}

/** Read one part once, as the signed-in viewer. */
export async function readPart(pointer: PartPointer): Promise<PartView> {
  // In full: a part is a run of the page's text, which a card's read leaves out (ALO-23).
  const object = await resolveForeign(pointer.address, { full: true })
  // `unreachable` is interop's stand-in for an address the read could not see
  // (it carries the noun from the manifest and nothing else): the same empty read.
  if (!object || object.unreachable) {
    // A Folder the viewer is not in is skipped silently, so the empty answer
    // cannot say why; a deletion somebody was entitled to make is the one thing
    // that can. None found also covers an address that never existed. The
    // protocol's read (§13.6.1), the same in every app: the author's own
    // deletions asked for apart, since the relay checks only a deletion's first
    // `a` and anybody's could otherwise fill the window.
    return (await readAbsence(pointer.address, query)) === 'deleted' ? { state: 'deleted' } : { state: 'unreadable' }
  }
  const body = object.slots.body
  // An object with no body slot has no parts Ship can see — not "deleted".
  const part = body
    ? resolvePart(pointer.block, { value: body.value, format: body.format === 'blocks' ? 'blocks' : 'marker' })
    : ({ state: 'unaddressable' } as const)
  // `resolvePart` only says deleted or unreadable when told so, and it was not.
  if (part.state === 'deleted' || part.state === 'unreadable') return { state: 'unreadable' }
  // A title that is somebody's key is not a slug (the card shows none either).
  const title = object.slots.title?.isPubkey ? undefined : object.slots.title?.value
  const link = openLinkOf(await blockLinkOf(pointer.address, title, pointer.block), object.openUrl)
  return part.state === 'resolved' ? { state: 'resolved', block: part.block, object, link } : { state: part.state, object, link }
}

/** The part a message shows, kept current. `loading` until the first read. */
export function usePart(pointer: PartPointer): PartView {
  const { address, block } = pointer
  const [view, setView] = useState<PartView>({ state: 'loading' })
  useEffect(() => watchPart({ address, block }, setView), [address, block])
  return view
}

/**
 * One poll per `address#block`, however many cards show it — an issue with a
 * dozen messages pointing at one paragraph is read once per tick — and none
 * while the relay has asked this tab to pause (`relayBudget`, PER-13).
 */
interface Poll {
  listeners: Set<(view: PartView) => void>
  last?: PartView
  /** Whether it re-reads on the interval; otherwise only when the tab comes back. */
  live: boolean
  stop: () => void
}
const polls = new Map<string, Poll>()

/**
 * At most this many parts re-read on the interval in one tab; the rest read
 * once and again when the tab comes back. Any member can post links, and
 * without a ceiling sixty cards on one page would spend most of the reader's
 * `/query` quota and pause the whole app (COM-2 security review).
 */
export const MAX_LIVE_PARTS = 12

function watchPart(pointer: PartPointer, listener: (view: PartView) => void): () => void {
  const key = `${pointer.address}\u0000${pointer.block}`
  let poll = polls.get(key)
  if (!poll) {
    const live = [...polls.values()].filter((p) => p.live).length < MAX_LIVE_PARTS
    const created: Poll = { listeners: new Set(), live, stop: () => undefined }
    let retry: ReturnType<typeof setTimeout> | undefined
    let timer: RefreshHandle | undefined
    let askedAt = 0
    const read = () => {
      if (document.visibilityState === 'hidden') return
      if (pausedForMs() > 0) {
        // The first read met the relay's wait: the timer reads it when the wait ends (SHIPP-4).
        timer?.owe()
        return
      }
      // The shared timer also reads on every window focus: sixty cards must not spend sixty reads each
      // time the person clicks between two windows (the COM-2 ceiling's reason), so one read per half interval.
      if (Date.now() - askedAt < PART_REFRESH_MS / 2) return
      askedAt = Date.now()
      readPart(pointer)
        .then((next) => {
          // The last card left while this was read: its timer is stopped, and must not be started again.
          if (polls.get(key) !== created) return
          created.last = next
          // Gone, or never ours to read: nothing will change on a tick, so stop
          // ticking — a made-up address must not cost a read every 30 s.
          if ((next.state === 'deleted' || next.state === 'unreadable') && created.live) {
            timer?.()
            timer = subscribeRefresh(read, { interval: false })
            created.live = false
          }
          for (const notify of created.listeners) notify(next)
        })
        // A failed read keeps what was shown: a network blip is not a deletion.
        // Nothing shown yet means a skeleton, so try again soon rather than in a full interval.
        .catch(() => {
          askedAt = 0
          if (!created.last && !retry && polls.get(key) === created) retry = setTimeout(() => ((retry = undefined), read()), FIRST_RETRY_MS)
        })
    }
    // The tab's one refresh timer: every interval when live, when the tab comes back either way, never while
    // the relay has asked for a wait, and once when that wait ends if a turn or the first read met it.
    timer = subscribeRefresh(read, { interval: live, intervalMs: PART_REFRESH_MS })
    created.stop = () => {
      timer?.()
      if (retry) clearTimeout(retry)
    }
    polls.set(key, created)
    poll = created
    read()
  }
  const current = poll
  current.listeners.add(listener)
  if (current.last) listener(current.last)
  return () => {
    current.listeners.delete(listener)
    if (current.listeners.size === 0) {
      current.stop()
      polls.delete(key)
    }
  }
}

/** Test seam — the polls and links are module state and a suite must not inherit them. */
export function resetParts(): void {
  for (const poll of polls.values()) poll.stop()
  polls.clear()
  links.clear()
}

