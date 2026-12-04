/**
 * A reopen of Ship catches up with the relay instead of reading everything again (SPD-6).
 *
 * Since SPD-5 a screen opened before is drawn from the copy on the device, and the relay was then asked everything
 * again over HTTP: 8.7–19 MB on every reopen as Miky (3 Dec). Now each question the copy holds is brought up to date
 * the way Peek's are, by the shared package: who is in which team compared in full first, so a team the person left
 * drops at once; every other question asked only for what is newer than its last whole answer; and the full
 * comparison after, in the background, which drops what was deleted while Ship was closed.
 *
 * The comparisons (NIP-77) go over the tab's socket, Ship's share of the person's allowance. What is new, and what a
 * comparison finds missing, is asked over HTTP as every other Ship read is. A first open, an open after a sign-out,
 * and a relay that does not speak NIP-77 or refuses read as before.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-copy-on-the-device-catches-up-with-nip-77.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-reopen-asks-what-is-new-first-and-compares-in-full-after.md
 */
import {
  createRelayBudget,
  createSocketReader,
  DEFAULT_BACKOFF_MS,
  quickable,
  type BudgetChannel,
  type EventSnapshot,
  type LanedSocketReader,
  type SnapshotFilter,
  type SocketReaderPacing,
} from '@estiva-app/platform'
import type { SignedEvent } from '@estiva-app/protocol'
import { relayBudget } from '@/lib/relayBudget'
import { currentToken } from '../auth/estivaId'
import { copyToCatchUp, keepRelayAnswer } from '../nostr/deviceCopy'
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

type Plain = (filters: Record<string, unknown>[]) => Promise<SignedEvent[]>

/**
 * `filters` brought up to date from the copy, or `null` to ask the relay as before: an open that found the copy empty,
 * no sign-in, a socket that cannot compare now, or questions the copy holds too little of.
 */
export async function catchUpFromCopy(relayUrl: string, filters: Record<string, unknown>[], plain: Plain): Promise<SignedEvent[] | null> {
  const me = currentToken()?.pubkey
  if (!me) return null
  const copy = await copyToCatchUp(relayUrl, me)
  // A relay that cannot compare is asked as before: asked only what is new, nothing would ever find what went away.
  if (!copy || !(await speaksNip77(relayUrl)) || !(socketReader().canReconcile?.(relayUrl, me) ?? true)) return null
  return caughtUp(relayUrl, copy, filters, plain, me, 'click')
}

/**
 * The full comparison after a quick answer, in the background: what it finds deleted, or no longer readable, leaves
 * the copy and the next read. One that cannot compare now asks the question whole, as before, and keeps that.
 */
async function compareAfter(relayUrl: string, copy: EventSnapshot, filters: Record<string, unknown>[], plain: Plain, me: string): Promise<void> {
  const before = new Set((copy.answer(filters as SnapshotFilter[]) ?? []).map((event) => event.id))
  let after = await caughtUp(relayUrl, copy, filters, plain, me, 'ahead')
  if (!after) {
    after = await plain(filters)
    keepRelayAnswer(filters, after)
    noteAnswered(relayUrl, me, filters)
  }
  // The screen drew the quick answer: it reads again only when the comparison changed it.
  if (after.length !== before.size || after.some((event) => !before.has(event.id))) caughtUpLater()
}

async function caughtUp(
  relayUrl: string,
  copy: EventSnapshot,
  filters: Record<string, unknown>[],
  plain: Plain,
  me: string,
  lane: 'click' | 'ahead',
): Promise<SignedEvent[] | null> {
  const askedAt = Math.floor(Date.now() / 1000)
  // What HTTP threw, so a read that fails fails as it did before: a busy relay or a spent minute keeps its own error.
  let failure: unknown
  const answer = await copyCatchUp.catchUpFromCopy(copy, filters, {
    relayUrl,
    reconcile: (filter, held) => socketReader().reconcile!(relayUrl, filter, held, me, { lane }),
    ask: async (asking) => {
      try {
        return { ok: true, events: await plain(asking) }
      } catch (error) {
        failure = error
        return { ok: false, events: [], reason: error instanceof Error ? error.message : String(error) }
      }
    },
    keep: keepRelayAnswer,
    member: me,
    // The first time this page load asks a question the copy holds: only what is newer (`undefined` after).
    quickSince: lane === 'click' ? (filter) => caughtUpAt.lastCaughtUp(relayUrl, me, filter) : undefined,
    later: (answered) => void setTimeout(() => void compareAfter(relayUrl, copy, answered, plain, me).catch(() => {}), COMPARE_AFTER_MS),
  })
  if (!answer) return null
  if (!answer.ok) throw failure ?? new Error(`query failed: ${answer.reason ?? 'refused'}`)
  noteAnswered(relayUrl, me, filters, askedAt)
  return answer.events
}

/** A whole answer, from the relay or a catch-up: the next reopen asks these questions only what is newer. */
export function noteAnswered(relayUrl: string, pubkey: string, filters: Record<string, unknown>[], at = Math.floor(Date.now() / 1000)): void {
  // Only what can be asked quickly (a team's lists, a person's profile): a search or a read by id is never noted.
  const quick = filters.filter(quickable)
  if (quick.length) caughtUpAt.noteCaughtUp(relayUrl, pubkey, quick, at)
}
