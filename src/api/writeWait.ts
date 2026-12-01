import { RATE_LIMITED_WRITE_WAIT_MS, type RelayOptions, type SignedEvent } from '@estiva-app/protocol'

/**
 * A change the relay refused for its per-minute limit waits for the minute to turn and goes through (SHI-69).
 *
 * The relay counts a person's requests, 300 a minute across every app and tab. On 20 Nov, a few opens in the same
 * minute spent them, and an archive and a save in the same second were refused: Ship said "Not archived" and "Not
 * saved". Reads already wait the limit out (SHI-61); now a write does too. The relay refuses before it takes the
 * event, so the same signed event is sent again after the wait it names (protocol's `writeWaitMs`), and the control
 * shows its usual saving state meanwhile, no words of its own. Past a little over a minute it gives up, and the
 * screen says what it said before ("Too busy right now").
 *
 * **Leaving while a change waits asks first.** A wait is long enough to close the tab in, and a change lost then
 * would be lost with no word: no failure is said or reported from a page that is leaving (`pageLeaving.ts`). So while
 * a change of the person's is still waiting, closing or reloading the tab brings up the browser's own "Leave site?"
 * (Miky, SHI-69 kickoff, 1 Dec). Ship's background writes, the read-state slot among them, wait the same way but
 * never hold the person ({@link quietly}).
 */

/** Changes still waiting out the limit. */
const waiting = new Set<Promise<unknown>>()

/** Events published for Ship's own bookkeeping, never a change the person made. */
const background = new WeakSet<object>()

let watching: EventTarget | undefined

function warnWhileWaiting(event: Event): void {
  if (waiting.size === 0) return
  event.preventDefault()
  // Older browsers ask only when a value is set; the words are the browser's own.
  ;(event as BeforeUnloadEvent).returnValue = ''
}

/** Mark `event` as Ship's own bookkeeping: it waits out the limit like any write, and never holds the person on the page. */
export function quietly<E extends object>(event: E): E {
  background.add(event)
  return event
}

/** How many of the person's changes are still waiting out the limit. */
export function changesWaiting(): number {
  return waiting.size
}

/** Told by the relay that `event` is waiting out the limit, until `done` settles. */
export function holdWhileWaiting(event: SignedEvent, done: Promise<unknown>, target: EventTarget | undefined = typeof window === 'undefined' ? undefined : window): void {
  if (background.has(event)) return
  waiting.add(done)
  const settled = () => {
    waiting.delete(done)
  }
  done.then(settled, settled)
  if (target && watching !== target) {
    watching?.removeEventListener('beforeunload', warnWhileWaiting)
    target.addEventListener('beforeunload', warnWhileWaiting)
    watching = target
  }
}

/** The relay's options for a write past the limit: wait for the minute to turn, and hold the person while it does. */
export const WRITE_WAIT: Pick<RelayOptions, 'writeWaitMs' | 'onWriteWaiting'> = {
  writeWaitMs: RATE_LIMITED_WRITE_WAIT_MS,
  onWriteWaiting: (event, done) => holdWhileWaiting(event, done),
}
