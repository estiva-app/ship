import { MERGE_READS_MS, type FetchLike, type RelayFileReads } from '@estiva-app/protocol'
import type { TimesFn } from '@estiva-app/interop'
import { isRateLimited, noteRateLimited } from '@/lib/relayBudget'
import { estivaIdSigner, localSigner, type Signer } from '../nostr/signer'
import { Store } from '../nostr/store'
import { ListReadRelay } from '../nostr/listReadRelay'
import { copyRelay } from '../nostr/copyRelay'
import { readFileReads } from './fileReads'
import { ID_CONFIG, RELAY_URL } from '../config'
import { relayClockSkew } from './clock'
import { heldBearer, heldToken, renew, sessionEnded, subscribeSessionEnded } from '../auth/estivaId'
import { bindLegacySign, signOnDevice } from '../auth/deviceKeys'
import { clearDeviceCopy, keepRelayAnswer, keepWholeList, openDeviceCopy } from '../nostr/deviceCopy'
import { setRelayInfo } from '../nostr/reopen'
import { catchUpFromCopy, noteAnswered } from './catchUp'
import { heardRefusal } from '../lib/failureReports'
import { heardFromRelay, hearingSigner } from '../lib/heardFailures'
import { answerWithin } from './answerWithin'
import { WRITE_WAIT, answering } from './writeWait'

/**
 * Who signs, decided once.
 *
 * Signed in through Estiva ID: that identity holds the key and this process
 * never sees one. Otherwise: a throwaway per-browser key, exactly as before —
 * the relay wants a signature on every request even to read, and an anonymous
 * reader is a real mode, not a degraded one.
 *
 * **`Store` cannot tell the difference**, which is the point of the signer seam
 * (PEEK-44) and was the claim REW-1 left here to be cashed in REW-2. Nothing
 * below this line changed to support sign-in.
 *
 * ## Decided at module scope, which is why boot order matters
 *
 * The answer is knowable at load time, and threading it through React would make
 * every consumer aware of auth. The cost is that the session must already be
 * settled when this module first evaluates — so `main.tsx` awaits the boot
 * decision and imports `App` dynamically afterwards. See `auth/boot.ts`.
 *
 * Module-private on purpose: the rest of the seam reads and writes through
 * `store`; nothing outside `api/` sees a signer or a relay.
 */
// The held session, not `currentToken()`: a boot that stopped waiting on a slow renewal enters on an expired token
// (AUT-4), and the page is still that person's. Choosing on a valid token would sign as the device key for the rest
// of the page.
const token = heldToken()

const viaEstivaId: Signer | null =
  ID_CONFIG && token
    ? estivaIdSigner({
        base: ID_CONFIG.base,
        pubkey: token.pubkey,
        // A READER, not the token itself. This signer is built once, here, and
        // lives as long as the page — so a captured string would go stale the
        // moment `startRenewal` replaced it, and the retry below would spend a
        // second grant to reach a token already in storage (identity 0.2.2).
        token: heldBearer,
        // Still here, and still the safety net: a renewal can be late in a
        // background tab, where timers are throttled. Then a 401 from `/sign`
        // becomes an invisible retry rather than an error the person sees.
        renew,
      })
    : null

// Where the device cannot sign (no signer on this address, or the person's key does not open on devices), Estiva
// ID's `/sign` does, as before (PEEKS-7). The live socket's auth signs through the same device first (liveWorkspace).
if (viaEstivaId) bindLegacySign((unsigned) => viaEstivaId.sign(unsigned))

/** Signs on the person's device, else through Estiva ID; the same person, kind and checks either way. */
export const signer: Signer =
  viaEstivaId && token
    ? {
        pubkey: viaEstivaId.pubkey,
        kind: viaEstivaId.kind,
        sign: (unsigned) => signOnDevice(unsigned, heldBearer() ?? '', token.pubkey),
      }
    : localSigner('ship.secretkey')

/**
 * The relay, named so `foreign.ts` can query it (PRO-7).
 *
 * `Store` holds its own reference privately and offers Ship-shaped reads. The
 * projection runtime needs something lower: an arbitrary filter query, because
 * it is resolving another app's objects and Ship's methods only know Ship's.
 *
 * Still inside `api/`, so the rule above holds — nothing *outside* the seam
 * sees a relay or a signer.
 */
/**
 * Every relay response passes through here so a quota refusal is *seen* (SHI-12).
 *
 * The three pollers each swallow their own read errors — none of them wants a
 * failed poll to blank the screen — so none of them can notice that the tab as
 * a whole is over budget. The transport sees every 429, and is the one place
 * that does.
 *
 * The body is read once and handed on, because `FetchLike` promises a `text()`
 * the caller will await and a stream can only be consumed once.
 */
const fetchReportingQuota: FetchLike = async (url, init) => {
  let response: { status: number; body: string }
  try {
    // A read the relay goes silent on ends here, instead of loading for good (SHI-68).
    response = await answerWithin(url, init)
  } catch (error) {
    // Never answered: offline, cut, timed out, or the page leaving. Said for the failure a screen draws next (34396209).
    heardFromRelay(error)
    throw error
  }
  const { body } = response
  if (response.status === 429 || (response.status >= 400 && isRateLimited(body))) {
    noteRateLimited(body)
  }
  // Why a read failed, for the report of the failure it becomes: the relay's status and prefix, never its sentence.
  if (response.status >= 400) heardFromRelay(body, response.status)
  return { status: response.status, text: async () => body }
}

// Every refused write is reported by its reason code, busy answers included (PROD-5).
// A list read in one request, never paged (ISS-9).
// Plain reads asked together go out as one request: an open spent 74–99 of a person's 300 a minute (SHI-61).
// A change refused for the per-minute limit waits for the minute to turn and goes through (SHI-69).
export const relay = answering(new ListReadRelay(RELAY_URL, hearingSigner(signer), { fetch: fetchReportingQuota, onRefused: heardRefusal, mergeReadsMs: MERGE_READS_MS, ...WRITE_WAIT }))

/** The relay's NIP-11 document, read once a page load (again after a failed read): what it searches, whether it compares. */
let info: Promise<unknown> | undefined
const relayInfo = (): Promise<unknown> =>
  (info ??= relay.info().catch((error: unknown) => {
    info = undefined
    throw error
  }))

/*
  What the relay answered is kept on the device for the person signed in, and goes when that sign-in ends: signed
  out here or in another tab, or a renewal refused (SPD-4). The anonymous key keeps nothing.
  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/ship-shows-a-reopened-screen-as-it-was-last-seen-while-the-sign-in-can-still-be-used.md
*/
if (signer.kind === 'estiva-id') {
  openDeviceCopy(RELAY_URL, signer.pubkey)
  const pubkey = signer.pubkey
  relay.onAnswer = (filters, events, askedAt) => {
    keepRelayAnswer(filters, events, askedAt)
    // A page of a `queryAll` (`until`) is never asked again as it is: its time would only crowd out real questions.
    noteAnswered(RELAY_URL, pubkey, filters.filter((filter) => filter.until === undefined))
  }
  // A reopen catches up from the copy, downloading only what changed (SPD-6).
  setRelayInfo(RELAY_URL, relayInfo)
  relay.catchUp = (filters, plain) => catchUpFromCopy(RELAY_URL, filters, plain)
  // A list read to its end is kept whole, so the copy can draw it on the next open (SPD-5).
  relay.onWhole = keepWholeList
}
const wipeIfEnded = () => {
  if (sessionEnded()) void clearDeviceCopy()
}
subscribeSessionEnded(wipeIfEnded)
// A renewal refused after the boot entered and before this module loaded has already ended the sign-in.
wipeIfEnded()

/** The relay's NIP-11, asked once, on the first read that needs it: which types it searches by their current words. */
let fileReads: Promise<RelayFileReads> | undefined
const fileReadsNow = (): Promise<RelayFileReads> =>
  (fileReads ??= readFileReads(relayInfo, () => {
    fileReads = undefined
  }))

/** The types the relay finds by the words of their current fields (`file_search.types`, ALO-6). */
export const searchedTypes = async (): Promise<readonly string[]> => (await fileReadsNow()).search

/**
 * The relay's times read (SPEC §6.13): when each file and its changes were written, never the changes.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-relay-may-answer-when-a-file-changed-without-the-change.md
 */
export const times: TimesFn = (filters) => relay.queryTimes(filters as never)

// Each list walked to its end is kept whole in the copy, as the copy pass below asks it (SPD-5).
// A reopen brings each whole list up to date with one comparison instead of paging it again (SPD-6).
export const store = new Store(
  relay,
  signer,
  relayClockSkew,
  signer.kind === 'estiva-id' ? { whole: keepWholeList, caughtUp: (filter) => relay.caughtUpWhole([filter]) } : {},
)

/**
 * The same reads, answered only from the copy on the device (SPD-5): what a screen draws before the relay has
 * answered. `null` for the anonymous key, which keeps nothing.
 */
export const copyStore = signer.kind === 'estiva-id' ? new Store(copyRelay(), signer, relayClockSkew, { inOne: true }) : null
