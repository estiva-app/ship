/**
 * Ship's live socket (PER-3). One connection, one subscription, every Folder.
 *
 * Ship polled and Peek subscribed, and that was the largest of the three
 * structural differences between them. This closes it, using the plumbing
 * `@estiva-app/platform` holds — so Ship is the second consumer of an API that
 * had only ever had one, which is the whole of SHA-7.
 *
 * ## Why one subscription rather than one per Folder
 *
 * `REQ` is a client→server frame and is metered on the relay's
 * `LimitType::WsEvents`. Measured against production (LIV-1): **50 unpaced REQs
 * are accepted and the 51st is refused** `rate-limited: quota exceeded`. A
 * subscription per Folder would spend one frame each on every connect *and
 * every reconnect* — 34 today, sixteen short of the ceiling, and a workspace
 * that grows past fifty would silently stop subscribing to the remainder.
 *
 * One filter carrying every Folder's `#h` spends one frame, and was measured
 * delivering 34 of 34 live. `watchFolders` chunks at 128, which is the relay's
 * own `MAX_EXPLICIT_CHANNEL_VALUES`.
 *
 * **It is also a property of the deployed relay branch, and the failure is
 * silent.** On a `main`-descended Buzz the same filter registers as a global
 * subscription that `fan_out_scoped` never consults for an event carrying an
 * `h`: 0 of 34 delivered, no error, socket reporting `live`. Production runs
 * `nfb-demo-kinds`, which is why this works. The poll below is what makes that
 * survivable rather than fatal — see `useLiveWorkspace`.
 *
 * ## Why a pushed event triggers a re-read instead of being merged
 *
 * Ship's fold is rebuilt wholesale from a complete read, and it is correct
 * *because* it sees everything at once. Merging a pushed event in would turn a
 * stateless client into one with a cache, and lose deletions and re-links: an
 * incremental reader never re-asks for an event that stopped coming back.
 *
 * Since PER-1 a full re-read is 3 requests and ~577 ms, which is what makes the
 * cheap answer affordable where it was not before. This is also the answer to
 * PER-2, and it is recorded there rather than built.
 */
import { useEffect, useRef, useState } from 'react'
import {
  browserOnlineSource,
  createLiveClientHolder,
  type LiveClient,
} from '@estiva-app/platform'
import type { RelayState } from '@estiva-app/protocol'
import { ID_CONFIG, RELAY_URL } from '../config'
import { currentToken } from '../auth/estivaId'
import { signOnDevice } from '../auth/deviceKeys'
import { CARD_KINDS, heard, namedAddresses } from './heard'

/**
 * The tab's one binding.
 *
 * `@estiva-app/platform` hands out a holder and keeps nothing, so this line is
 * where "one connection per tab" actually lives. It matters more than it looks:
 * the relay authenticates a connection once and `max_subscriptions` is per
 * connection, so a socket per component mount is wrong rather than wasteful —
 * and React StrictMode builds anything owned by an effect twice.
 */
const holder = createLiveClientHolder()

/**
 * The kinds Ship's workspace is made of.
 *
 * Explicit rather than kindless, and not by taste: a kindless wide filter was
 * refused outright on one relay build with `restricted: p-gated events require
 * #p matching your pubkey` (LIV-1). Naming them also means an unrelated kind
 * landing in a shared Folder — a Peek message, somebody else's app — does not
 * wake a full workspace re-read.
 */
const WORKSPACE_KINDS = [
  30850, // Project
  30851, // Issue
  1851, // Change
  9, // Message
  1111, // Comment (NIP-22)
  5, // Deletion
  40003, // Edit
]

/** How long to wait for a burst to settle before re-reading. */
const DEBOUNCE_MS = 400

/**
 * How far before the read the watch starts (fadc320c).
 *
 * Without `since` the relay answers the REQ with its stored history first, up
 * to its default limit: 10.66 MB as Miky on 10 Nov, every byte of it already in
 * the read that produced `folders`, and each event waking a re-read besides.
 *
 * The relay matches `since` against live events too, and it accepts an event
 * whose `created_at` is up to 15 minutes off its own clock
 * (`BUZZ_MAX_TIMESTAMP_DRIFT_SECS`, default 900). A colleague whose clock runs
 * ten minutes slow writes a change dated ten minutes ago; a watch starting at
 * the read would never hear it, and with the socket live the poll stands down.
 * `readAt` is this computer's clock, which may itself run up to a minute fast
 * of the relay's and still read (`READ_LIMIT_MS` in `./clock`, 60 s; not
 * imported, because a dozen tests mock that module). So the watch starts both
 * allowances before the read: the replay is the last sixteen minutes'
 * changes, which wake one re-read of their Folders at most.
 */
const CLOCK_WINDOW_S = 15 * 60 + 60

/**
 * The client, or `null` when this build cannot authenticate.
 *
 * A relay `REQ` before auth is refused outright, so an anonymous build has
 * nothing to gain from a socket — it would connect, fail to authenticate, and
 * retry. Returning `null` keeps the poll as the only mechanism, which is
 * exactly right there.
 */
function liveClient(): LiveClient | null {
  const base = ID_CONFIG?.base
  if (!base) return null
  return holder.get({
    relayUrl: RELAY_URL,
    // Read fresh on every connect attempt. A token captured once survives a
    // silent renewal as a dead credential, and the reconnect after a renewal
    // would then sign its 22242 with the expired one.
    getCredential: () => {
      const token = currentToken()
      if (!token) return null
      return { accessToken: token.accessToken, pubkey: token.pubkey }
    },
    // The socket's sign-in (22242) is signed on the person's device, else by
    // Estiva ID's `/sign` (PEEKS-7). `expectedPubkey` is a *check*, not a
    // request: an event authored by anybody else is refused either way.
    sign: (unsigned, token, expectedPubkey) => signOnDevice(unsigned, token, expectedPubkey),
    online: typeof window === 'undefined' ? undefined : browserOnlineSource(window),
    subscriptionPrefix: 'ship-',
    log: (message, detail) => console.debug('[relay]', message, detail ?? ''),
  })
}

/**
 * The tab's socket for the shared socket reader (SPD-6), which compares the copy on the device with the relay over it
 * on a reopen: `null` for another relay, whose socket would replace the tab's one, or a build that cannot sign in.
 */
export function getLiveClient(relayUrl: string): LiveClient | null {
  return relayUrl === RELAY_URL ? liveClient() : null
}

export interface LiveWorkspace {
  /** `'off'` when this build cannot authenticate and there is no socket at all. */
  relayState: RelayState | 'off'
  /** True while the socket is delivering, which is when the poll stands down. */
  live: boolean
}

/**
 * Subscribe to every Folder in `folders`, and call `onChange` with the ones
 * that changed.
 *
 * `folders` comes from the last read, because discovery *derives* it — so the
 * first subscription can only open after a read has landed, and the set is
 * re-subscribed when it changes. Compared by value: an unchanged tick must not
 * tear down and rebuild 34 subscriptions, and a re-linked project must.
 *
 * `readAt` is when the read on screen began (ms). A subscription starts
 * {@link CLOCK_WINDOW_S} before it; a new `readAt` alone does not resubscribe,
 * because the open subscription is already live from an earlier point.
 * `null` means no read from the relay has begun: the screen is drawn from the
 * copy on the device (SPD-5), whose Folders are known before any read is. Then
 * nothing opens until one begins, since a watch without `since` is answered
 * with the relay's stored history (4.2 MB on each reopen as Miky, 2 Dec).
 */
export function useLiveWorkspace(
  folders: string[],
  onChange: (changed: string[]) => void,
  readAt?: number | null,
): LiveWorkspace {
  const [relayState, setRelayState] = useState<RelayState | 'off'>('off')
  const latest = useRef(onChange)
  useEffect(() => {
    latest.current = onChange
  }, [onChange])
  const readStart = useRef(readAt)
  useEffect(() => {
    readStart.current = readAt
  }, [readAt])

  // The identity of the array changes on every read; its contents rarely do.
  const key = [...folders].sort().join(',')
  // Drawn from the copy, no relay read begun yet: no watch, or it would replay the relay's history.
  const unread = readAt === null

  useEffect(() => {
    const client = liveClient()
    if (!client) {
      setRelayState('off')
      return
    }
    setRelayState(client.state())
    const releaseState = client.onState(setRelayState)
    if (!key || unread) return releaseState

    let timer: ReturnType<typeof setTimeout> | undefined
    // The Folders signalled since the last call — what the re-read is scoped to (PER-17).
    let changed = new Set<string>()
    // What the link cards of Ship's own files are told (cdd9cdb8): the teams a card's kind landed in, and the
    // addresses those events name. A message or a comment wakes the workspace, never a card.
    let cardTeamsChanged = new Set<string>()
    let named = new Set<string>()
    const from = readStart.current
    const watch = client.watchFolders(
      key.split(','),
      (folder, event) => {
        // Debounced: one gesture in another app can be several events — a
        // status change is a `kind:1851` and a comment is a `kind:1111`, and a
        // re-link is both — and each would otherwise be its own re-read.
        changed.add(folder)
        if (!event || CARD_KINDS.has(event.kind)) {
          cardTeamsChanged.add(folder)
          if (event) for (const address of namedAddresses(event)) named.add(address)
        }
        if (timer !== undefined) clearTimeout(timer)
        timer = setTimeout(() => {
          const folders = [...changed]
          const cards = { teams: [...cardTeamsChanged], named: [...named] }
          changed = new Set()
          cardTeamsChanged = new Set()
          named = new Set()
          latest.current(folders)
          heard(cards.teams, cards.named)
        }, DEBOUNCE_MS)
      },
      {
        kinds: WORKSPACE_KINDS,
        ...(from != null ? { since: Math.floor(from / 1000) - CLOCK_WINDOW_S } : {}),
      },
    )

    return () => {
      if (timer !== undefined) clearTimeout(timer)
      watch.stop()
      releaseState()
    }
  }, [key, unread])

  return { relayState, live: relayState === 'live' }
}
