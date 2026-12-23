/**
 * What Ship keeps in this browser's `localStorage` goes, at Ship's own Sign out and at a sign-out anywhere (LEAFO-12). It
 * names what stays, never what goes: a thing Ship starts to keep later is cleared without anybody remembering to add it.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/signing-out-clears-what-every-app-keeps-on-that-computer-what-you-read-and-what-you-typed.md
 */

import { signOutNote } from '@estiva-app/identity'

/** The last sign-out Ship cleared for (`signOutNote`). index.html reads it too: rename both together. */
const CLEARED_FOR = 'ship.estiva-id.cleared-for'

/** Settings of this device: they say nothing of who was here. */
const SETTINGS = ['ship.readstate.slot', 'ship.sidebarFolded', 'ship.projects-layout']

/** Never throws. */
export function forgetKept(): void {
  try {
    // The mark first and then the sign-in, so an open tab ends as signed out and holds nothing of what was being typed.
    localStorage.setItem('ship.estiva-id.signed-out', String(Date.now()))
    localStorage.removeItem('ship.estiva-id.token')
    // The copy's owner mark stays: it is what makes the next open finish a clear that did not.
    const stay = [...SETTINGS, 'ship.estiva-id.signed-out', 'ship-device-copy-owner']
    for (const key of Object.keys(localStorage)) if (!stay.includes(key)) localStorage.removeItem(key)
    // A draft an open tab still writes after this belongs to nobody (`draftsBelongTo`), and goes when somebody signs in.
    localStorage.setItem('estiva.draft-person.v1', 'signed-out')
    const note = signOutNote()
    if (note) localStorage.setItem(CLEARED_FOR, note)
  } catch {
    // Blocked storage keeps nothing.
  }
}

/**
 * Ship opens after a sign-out that could not reach it (it did not answer, or there was no network): it clears before
 * anything is read or drawn.
 */
export function forgetIfSignedOutSince(): void {
  try {
    const note = signOutNote()
    if (!note || note === localStorage.getItem(CLEARED_FOR)) return
    forgetKept()
    // The copy is wiped by whatever opens it next.
    localStorage.setItem('ship-device-copy-owner', 'signed-out')
  } catch {
    // Blocked storage keeps nothing.
  }
}
