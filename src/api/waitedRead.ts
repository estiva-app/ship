import { DEFAULT_BACKOFF_MS, isRateLimited, isRelayBusy, pausedForMs, relayBudget, retryHintMs } from '@/lib/relayBudget'

/** What the relay's "retry in Ns" can fall short of its window by: it rounds down to whole seconds. */
const ROUNDED_DOWN_MS = 1_000

/** How long a busy server is waited out, past protocol's own quiet retries, before a page says it is busy: Leaf's minute (SHIPA-3). */
export const BUSY_WAIT_MS = 60_000

/** How often a busy server is asked again: the `Retry-After: 5` the relay answers busy with. */
const BUSY_PACE_MS = 5_000

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Resolves once the tab is shown: at once when it already is. */
function whenShown(): Promise<void> {
  if (document.visibilityState === 'visible') return Promise.resolve()
  return new Promise((resolve) => {
    const shown = () => {
      if (document.visibilityState !== 'visible') return
      document.removeEventListener('visibilitychange', shown)
      resolve()
    }
    document.addEventListener('visibilitychange', shown)
  })
}

/**
 * A page's own read that waits out the relay's per-minute limit (SHI-71).
 *
 * The relay refuses past 300 requests a minute and says how long to wait
 * (`rate-limited: quota exceeded; retry in 10s`). That is a wait, not a
 * failure: the caller keeps showing loading, and the read is asked again when
 * the wait is over — the tab's pause, which the transport records from every
 * refusal (`relayBudget`, SHI-12), and a second more, because the relay rounds
 * its wait down. For as long as the relay says wait, as the workspace's opened
 * read does (`useWorkspace`, APP-4).
 *
 * A busy server is a wait too: protocol has already retried it quietly for
 * about 7 s, and the read is asked again every {@link BUSY_PACE_MS} for
 * {@link BUSY_WAIT_MS} more, then rejects with the busy error, so the page can
 * say the server is busy. Opened in a busy moment, a team's page said "This
 * team could not be read." and a hand-off link "This link could not be read.",
 * with nothing to press (SHIPP-3). Any other failure rejects at once.
 *
 * A hidden tab does not ask: nobody is looking, and it reads when it is shown.
 * `live` is the caller's "still wanted" — the page still open on the same
 * thing; once it is not, the refusal rejects and nothing more is asked.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-busy-relay-says-it-is-busy.md
 */
export async function readPastLimit<T>(read: () => Promise<T>, live: () => boolean): Promise<T> {
  let busySince: number | undefined
  for (;;) {
    try {
      return await read()
    } catch (error) {
      if (!live()) throw error
      if (isRelayBusy(error)) {
        busySince ??= Date.now()
        if (Date.now() - busySince >= BUSY_WAIT_MS) throw error
        await sleep(BUSY_PACE_MS)
        // A hidden tab's wait is not the minute's: shown again, the minute starts over.
        if (document.visibilityState !== 'visible') {
          await whenShown()
          busySince = undefined
        }
        if (!live()) throw error
        continue
      }
      const reason = error instanceof Error ? error.message : String(error)
      if (!isRateLimited(reason)) throw error
      // The transport has recorded the pause; a refusal it did not see waits what the refusal names.
      if (pausedForMs() === 0) await sleep(retryHintMs(reason) ?? DEFAULT_BACKOFF_MS)
      // Again when the pause is back by the time the tab is shown: another tab of this person's was refused meanwhile.
      do {
        await relayBudget.whenClear()
        await sleep(ROUNDED_DOWN_MS)
        await whenShown()
      } while (live() && pausedForMs() > 0)
      if (!live()) throw error
    }
  }
}
