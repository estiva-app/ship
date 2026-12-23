import { isStartingOver } from '@estiva-app/identity'
import { RATE_LIMITED_WRITE_WAIT_MS, type RelayOptions, type SignedEvent } from '@estiva-app/protocol'

/**
 * A change the relay refused for its per-minute limit waits for the minute to turn and goes through (SHI-69).
 *
 * The relay counts a person's requests, 300 a minute across every app and tab. On 20 Nov, a few opens in the same
 * minute spent them, and an archive and a save in the same second were refused: Ship said "Not archived" and "Not
 * saved". Reads already wait the limit out (SHI-61); now a write does too. The relay refuses before it takes the
 * event, so the same signed event is sent again after the wait it names (protocol's `writeWaitMs`), and the control
 * shows its usual saving state meanwhile, no words of its own. Past a little over a minute it gives up, and the
 * screen says what it said before ("Wait a moment, then try again.").
 *
 * **Leaving while a change waits asks first.** A wait is long enough to close the tab in, and a change lost then
 * would be lost with no word: no failure is said or reported from a page that is leaving (the platform reporter's `listen`). So while
 * a change of the person's is still waiting, closing or reloading the tab brings up the browser's own "Leave site?"
 * (Miky, SHI-69 kickoff, 1 Dec). Ship's background writes, the read-state slot among them, wait the same way but
 * never hold the person ({@link quietly}).
 */

/** Writes still waiting out the limit, the person's and Ship's own. */
const waiting = new Set<Promise<unknown>>()

/** The person's changes not yet answered: one sent after a write that waits is queued behind it (protocol's lane). */
const unanswered = new Set<Promise<unknown>>()

/** Events published for Ship's own bookkeeping, never a change the person made. */
const background = new WeakSet<object>()

let watching: EventTarget | undefined

/** Holds `promise` in `set` until it settles. */
function holdIn(set: Set<Promise<unknown>>, promise: Promise<unknown>): void {
  set.add(promise)
  const settled = () => {
    set.delete(promise)
  }
  promise.then(settled, settled)
}

function watch(target: EventTarget | undefined): void {
  if (!target || watching === target) return
  watching?.removeEventListener('beforeunload', warnWhileWaiting)
  target.addEventListener('beforeunload', warnWhileWaiting)
  watching = target
}

/**
 * A change of the person's is still on its way while a write waits out the limit: its own wait, or a write of Ship's
 * it is queued behind (security review of ship#472: a change queued behind the read-state write's wait was lost).
 */
function aChangeWaits(): boolean {
  return waiting.size > 0 && unanswered.size > 0
}

function warnWhileWaiting(event: Event): void {
  // Not when the page goes because somebody signed out: Cancel would keep it.
  if (!aChangeWaits() || isStartingOver()) return
  event.preventDefault()
  // Older browsers ask only when a value is set; the words are the browser's own.
  ;(event as BeforeUnloadEvent).returnValue = ''
}

/** Mark `event` as Ship's own bookkeeping: it waits out the limit like any write, and never holds the person on the page. */
export function quietly<E extends object>(event: E): E {
  background.add(event)
  return event
}

/** Told by the relay that `event` is waiting out the limit, until `done` settles. */
function holdWhileWaiting(event: SignedEvent, done: Promise<unknown>): void {
  holdIn(waiting, done)
  // The person's own change counts as unanswered already ({@link answering}); Ship's own only makes others wait.
  watch(typeof window === 'undefined' ? undefined : window)
}

/** `relay.publish`, keeping each of the person's changes as unanswered until the relay answers it. */
export function answering<R extends { publish(event: SignedEvent): Promise<unknown> }>(relay: R): R {
  const publish = relay.publish.bind(relay)
  relay.publish = ((event: SignedEvent) => {
    const answer = publish(event)
    if (!background.has(event)) holdIn(unanswered, answer)
    return answer
  }) as R['publish']
  return relay
}

/** The relay's options for a write past the limit: wait for the minute to turn, and hold the person while it does. */
export const WRITE_WAIT: Pick<RelayOptions, 'writeWaitMs' | 'onWriteWaiting'> = {
  writeWaitMs: RATE_LIMITED_WRITE_WAIT_MS,
  onWriteWaiting: (event, done) => holdWhileWaiting(event, done),
}
