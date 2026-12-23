/**
 * A reopen of Ship catches up with the relay instead of reading everything again (SPD-6).
 *
 * Since SPD-5 a screen opened before is drawn from the copy on the device, and the relay was then asked everything
 * again over HTTP: 8.7–19 MB on every reopen as Miky (3 Dec). Now each question the copy holds is brought up to date
 * by the shared package's `createCopyReads` (e52a0229), which Leaf and Peek use too: who is in which team compared in
 * full first, every other question asked only for what is newer than its last whole answer, and the full comparison
 * after, in the background. What stays here is Ship's own: its share of the socket and how long after it compares.
 *
 * The comparisons (NIP-77) go over the tab's socket, Ship's share of the person's allowance. What is new, and what a
 * comparison finds missing, is asked over HTTP as every other Ship read is.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-copy-on-the-device-catches-up-with-nip-77.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-reopen-asks-what-is-new-first-and-compares-in-full-after.md
 */
import {
  createCopyReads,
  createRelayBudget,
  createSocketReader,
  DEFAULT_BACKOFF_MS,
  type BudgetChannel,
  type LanedSocketReader,
  type SocketReaderPacing,
} from '@estiva-app/platform'
import { relayBudget } from '@/lib/relayBudget'
import { currentToken } from '../auth/estivaId'
import { copyIsOpen, copyToCatchUp, keepRelayAnswer } from '../nostr/deviceCopy'
import { caughtUpAt, copyCatchUp, speaksNip77 } from '../nostr/reopen'
import { getLiveClient } from './liveWorkspace'
import { caughtUpLater } from './caughtUpLater'

/**
 * Ship's share of the person's 50 metered frames per 5 s on the relay, paced over 6 s as Peek's is. Peek takes 40
 * when it is busy (OPT-2), and a reopen of Ship compares 20–60 questions: 30 brings most screens current in one round
 * while Peek is quiet. Two apps reopening in the same seconds still meet the relay's limit: Miky's reopens beside a
 * just-reloaded Peek were refused 1–19 times and waited each out, asking nothing whole (SPD-7, 4 Dec). Since platform
 * 0.19.2 the comparisons go again as soon as the relay's window starts again, not when these 30 have aged out of 6 s.
 */
export const SHIP_PACING: SocketReaderPacing = {
  perWindow: 30,
  windowMs: 6_000,
  aheadReserve: 10,
  // Plain reads stay on HTTP: the reader's spill is only for a read sent to it, which Ship never does.
  spillPerMinute: 60,
  aheadSpillPerMinute: 15,
}

/** A question answered quickly on a reopen is compared in full this long after, in the background (as Peek, THE-22). */
export const COMPARE_AFTER_MS = 20_000

function otherTabs(): BudgetChannel | undefined {
  if (typeof window === 'undefined' || typeof window.BroadcastChannel !== 'function') return undefined
  return new window.BroadcastChannel('ship-socket-budget')
}

let reader: LanedSocketReader | undefined
function socketReader(): LanedSocketReader {
  return (reader ??= createSocketReader({
    getClient: getLiveClient,
    currentPubkey: () => currentToken()?.pubkey ?? null,
    // The socket's own pause, apart from HTTP's: two meters on the relay.
    budget: createRelayBudget({ defaultBackoffMs: DEFAULT_BACKOFF_MS, channel: otherTabs() }),
    httpBudget: relayBudget,
    pacing: SHIP_PACING,
  }))
}

const reads = createCopyReads({
  copy: { toCatchUp: copyToCatchUp, isOpen: copyIsOpen, keep: keepRelayAnswer },
  catchUp: copyCatchUp,
  caughtUpAt,
  reader: socketReader,
  me: () => currentToken()?.pubkey,
  speaksNip77,
  // The screen drew the quick answer: it reads again only when the comparison after changed it.
  changedLater: caughtUpLater,
  compareAfterMs: COMPARE_AFTER_MS,
})

/**
 * `filters` brought up to date from the copy, or `null` to ask the relay as before: an open that found the copy empty,
 * no sign-in, a socket that cannot compare now, or questions the copy holds too little of.
 */
export const catchUpFromCopy = reads.catchUpFromCopy

/** A whole answer, from the relay or a catch-up: the next reopen asks these questions only what is newer. */
export const noteAnswered = reads.noteAnswered
