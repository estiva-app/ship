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

/*
  What the relay's NIP-11 said last, kept on the device by its address: not the person's, so it stays at sign-out. A
  reopen took it as it was and caught up at once, while the document was read again behind it. Waiting for that read
  held every catch-up back 0.8–1.3 s of a reopen as Miky (b716f91d, 6 Dec). Should the relay have stopped comparing
  since, its comparisons are refused or go unanswered until their wait ends, each read is then asked plainly (the
  catch-up's own fallback), and the next load waits for the new answer.
*/
const SPEAKS_KEY = 'ship.relaySpeaksNip77'
const said = (relayUrl: string): boolean | undefined => {
  try {
    const kept = JSON.parse(localStorage.getItem(SPEAKS_KEY) ?? '{}') as Record<string, unknown>
    return typeof kept[relayUrl] === 'boolean' ? kept[relayUrl] : undefined
  } catch {
    return undefined
  }
}
const keepSaid = (relayUrl: string, speaks: boolean): void => {
  try {
    localStorage.setItem(SPEAKS_KEY, JSON.stringify({ [relayUrl]: speaks }))
  } catch {
    // A full or refused storage only costs the next reopen the wait.
  }
}

/** Ship's relay's NIP-11 says NIP-77; another relay, or one whose document cannot be read, is asked plainly. */
export async function speaksNip77(relayUrl: string): Promise<boolean> {
  if (!readRelayInfo || relayUrl !== shipRelayUrl) return false
  // Read once a page load; a failed read is read again on the next catch-up.
  const first = info === undefined
  const asked = (info ??= readRelayInfo().catch((error: unknown) => {
    info = undefined
    throw error
  }))
  const now = asked.then(
    (document) => {
      const speaks = relaySpeaksNip77(document)
      if (first) keepSaid(relayUrl, speaks)
      return speaks
    },
    () => false,
  )
  // Only a relay last seen comparing is trusted before it answers: one that did not is asked plainly until it says so.
  return said(relayUrl) === true ? true : now
}

export const copyCatchUp = createCopyCatchUp({ speaksNip77 })
