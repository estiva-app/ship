import { DEFAULT_BACKOFF_MS, isRateLimited, pausedForMs, relayBudget, retryHintMs } from '@/lib/relayBudget'

/** What the relay's "retry in Ns" can fall short of its window by: it rounds down to whole seconds. */
const ROUNDED_DOWN_MS = 1_000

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
 * Any other failure rejects at once, a busy relay included: protocol has
 * already retried that quietly, and then it shows its error.
 *
 * A hidden tab does not ask: nobody is looking, and it reads when it is shown.
 * `live` is the caller's "still wanted" — the page still open on the same
 * thing; once it is not, the refusal rejects and nothing more is asked.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-busy-relay-says-it-is-busy.md
 */
export async function readPastLimit<T>(read: () => Promise<T>, live: () => boolean): Promise<T> {
  for (;;) {
    try {
      return await read()
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      if (!isRateLimited(reason) || !live()) throw error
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
