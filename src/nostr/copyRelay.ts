/**
 * A relay that answers only from the copy on the device (SPD-5): a second
 * `Store` reads through it to draw a screen before the relay has answered.
 *
 * It never reaches the network. A read the copy cannot answer — it never saw
 * the relay answer it, or nobody is signed in — throws `NotInCopy`, and the
 * whole pass is dropped: the screen then waits for the relay as it does today,
 * rather than drawing half of what it shows (prereview-product, SPD-5 kickoff).
 */
import { RELAY_PAGE_CEILING, type Relay, type SignedEvent } from '@estiva-app/protocol'
import { readFromCopy } from './deviceCopy'

export class NotInCopy extends Error {
  constructor(readonly filters: Record<string, unknown>[]) {
    super('not in the copy')
  }
}

/** The reads the copy could not answer on this page, newest last: for the speed kit and a test, never shown. */
export const missedByCopy: Record<string, unknown>[][] = []
// The speed kit reads them from the page (`__shipCopyMissed`), to say why a reopen was not drawn from the copy.
if (typeof window !== 'undefined') Object.assign(window, { __shipCopyMissed: missedByCopy })

async function answer(filters: Record<string, unknown>[]): Promise<SignedEvent[]> {
  const held = await readFromCopy(filters)
  if (held) return held
  missedByCopy.push(filters)
  throw new NotInCopy(filters)
}

/**
 * `queryAll` asks the relay a page of `RELAY_PAGE_CEILING` at a time, and the copy keeps each answer under the filter
 * as asked: asked again the same way, a whole first page is the whole answer. A page the relay filled was followed by
 * an older one, which the copy cannot answer, so the pass waits for the relay. A list read (`fields`) is kept whole by
 * the reader that paged it to its end (`keepWholeList`, `onWhole`), and asked of the copy as it was asked, with no
 * page's `limit`: a page that came back short may still have more after it, so no single page answers it.
 */
const asPaged = (filters: Record<string, unknown>[]) => filters.map((filter) => ('limit' in filter || filter.fields !== undefined ? filter : { ...filter, limit: RELAY_PAGE_CEILING }))

/** The copy as a `Relay`: reads only, no writes. */
export function copyRelay(): Relay {
  const reader = {
    query: answer,
    queryAll: (filters: Record<string, unknown>[]) => answer(asPaged(filters)),
    queryWithMatches: async (filters: Record<string, unknown>[]) => ({ events: await answer(filters) }),
    /*
      The copy keeps no times answer (§6.13): it holds events, and a times row is none. Asked of a file in no list —
      a deleted project or issue, for who deleted it on the Archived view's deleted filter — it says nothing, and that
      row comes with the relay's read a few seconds later. None of the screens a reopen draws first shows it.
    */
    queryTimes: async () => [],
    publish: async () => {
      throw new Error('The copy on the device is read-only.')
    },
  }
  return reader as unknown as Relay
}
