/**
 * Everything Ship keeps in this browser goes: what its signed-out page does at a sign-out anywhere (LEAFO-12).
 *
 * The tab only passes through that page, so this loads the shared copy's code and nothing of Ship's own. It names what
 * stays, never what goes: a thing Ship starts to keep later is cleared without anybody remembering to add it here.
 * The sign-out's mark goes first and then the sign-in, so an open tab ends as signed out and holds nothing of what was
 * being typed.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/signing-out-clears-what-every-app-keeps-on-that-computer-what-you-read-and-what-you-typed.md
 */
import { createCaughtUpAt, createDeviceCopy, indexedDbSnapshotStorage, memorySnapshotStorage, type IdbFactoryLike } from '@estiva-app/platform'

/** Settings of this device: they say nothing of who was here. */
const KEPT = ['ship.readstate.slot', 'ship.sidebarFolded', 'ship.projects-layout']

const copy = createDeviceCopy({
  storage: () =>
    typeof indexedDB === 'undefined' ? memorySnapshotStorage() : indexedDbSnapshotStorage(indexedDB as unknown as IdbFactoryLike, 'ship-device-copy'),
  ownerStorage: () => localStorage,
  ownerKey: 'ship-device-copy-owner',
  version: 1,
  caughtUpAt: createCaughtUpAt({ storageKey: 'ship.caughtUpAt', storage: () => localStorage }),
})

/** Never throws. What does not finish while the page holds the tab is finished when Ship is next opened. */
export async function forgetOnDevice(): Promise<void> {
  try {
    localStorage.setItem('ship.estiva-id.signed-out', String(Date.now()))
    localStorage.removeItem('ship.estiva-id.token')
    const stay = [...KEPT, 'ship.estiva-id.signed-out']
    for (const key of Object.keys(localStorage)) if (!stay.includes(key)) localStorage.removeItem(key)
  } catch {
    // Blocked storage keeps nothing.
  }
  await copy.clear().catch(() => undefined)
}
