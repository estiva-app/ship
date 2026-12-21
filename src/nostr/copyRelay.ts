/**
 * A relay that answers only from the copy on the device (SPD-5): a second `Store` reads through it to draw a screen
 * before the relay has answered. The shared package's (`createCopyRelay`, e52a0229); a read the copy cannot answer
 * throws `NotInCopy` and the whole pass is dropped, so the screen waits for the relay rather than drawing half of it.
 */
import { createCopyRelay, NotInCopy } from '@estiva-app/platform'
import type { Relay } from '@estiva-app/protocol'
import { readFromCopy } from './deviceCopy'

export { NotInCopy }

/** The reads the copy could not answer on this page, newest last: for the speed kit and a test, never shown. */
export const missedByCopy: Record<string, unknown>[][] = []
// The speed kit reads them from the page (`__shipCopyMissed`), to say why a reopen was not drawn from the copy.
if (typeof window !== 'undefined') Object.assign(window, { __shipCopyMissed: missedByCopy })

/** The copy as a `Relay`: reads only, no writes. */
export const copyRelay = (): Relay => createCopyRelay(readFromCopy, missedByCopy)
