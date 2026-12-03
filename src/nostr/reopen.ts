/*
  Ship's reopen, from the shared package Peek's runs on (SPD-6): when each question last had a whole answer, and the
  catch-up from the copy that compares who is in which team first, asks the rest only what is new, and compares in full
  after. Kept under Ship's own key, beside Ship's own copy.
  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-reopen-asks-what-is-new-first-and-compares-in-full-after.md
  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/ship-shows-a-reopened-screen-as-it-was-last-seen-while-the-sign-in-can-still-be-used.md
*/
import { createCaughtUpAt, createCopyCatchUp, relaySpeaksNip77 } from '@estiva-app/platform'

export const caughtUpAt = createCaughtUpAt({
  storageKey: 'ship.caughtUpAt',
  storage: () => (typeof localStorage === 'undefined' ? null : localStorage),
})

/** The relay's NIP-11 document, which says whether it speaks NIP-77: set by `store.ts`, which owns the relay. */
let readRelayInfo: (() => Promise<unknown>) | undefined
let shipRelayUrl: string | undefined
let info: Promise<unknown> | undefined

export function setRelayInfo(relayUrl: string, read: () => Promise<unknown>): void {
  shipRelayUrl = relayUrl
  readRelayInfo = read
  info = undefined
}

/** Ship's relay's NIP-11 says NIP-77; another relay, or one whose document cannot be read, is asked plainly. */
export async function speaksNip77(relayUrl: string): Promise<boolean> {
  if (!readRelayInfo || relayUrl !== shipRelayUrl) return false
  // Read once a page load; a failed read is read again on the next catch-up.
  const asked = (info ??= readRelayInfo().catch((error: unknown) => {
    info = undefined
    throw error
  }))
  return relaySpeaksNip77(await asked.catch(() => null))
}

export const copyCatchUp = createCopyCatchUp({ speaksNip77 })
