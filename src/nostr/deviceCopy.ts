/**
 * The copy on the device of what the relay told Ship (SPD-4).
 *
 * Every answer the relay gives a `POST /query` is kept here, for the person
 * signed in, when the tab is idle: `@estiva-app/platform`'s event snapshot,
 * signed events and never a folded view, in IndexedDB per relay and person.
 * The code around it is the shared package's (`createDeviceCopy`, e52a0229),
 * which Peek and Leaf use too; what stays here is Ship's own: its database and
 * owner key, the screens it remembers, and the marks its speed kit reads.
 *
 * It lasts exactly as long as the Ship sign-in. Signing out of Ship wipes it,
 * every tab following; a sign-in that ends on the page wipes it; Ship opened
 * without a valid sign-in wipes it before it draws anything (`auth/boot.ts`); a
 * different person signing in wipes it before theirs is read. Signing out of
 * Peek alone leaves it. The anonymous key a page runs on without a sign-in is
 * somebody else, and keeps nothing.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/ship-shows-a-reopened-screen-as-it-was-last-seen-while-the-sign-in-can-still-be-used.md
 */
import {
  createDeviceCopy,
  DEVICE_COPY_SIGNED_OUT,
  indexedDbSnapshotStorage,
  memorySnapshotStorage,
  type DeviceCopyPageRead,
  type EventSnapshot,
  type IdbFactoryLike,
  type SnapshotStorage,
} from '@estiva-app/platform'
import type { SignedEvent } from '@estiva-app/protocol'
import type { ThreadsWanted } from './store'
import { clearScreenPictures } from '../lib/screenPicture'
import { caughtUpAt } from './reopen'

/**
 * Bump when what Ship folds from the copy changes meaning: a copy written
 * under another version is dropped unread and the next load reads the relay.
 */
export const DEVICE_COPY_VERSION = 1

/** Ship's own database, apart from Peek's on its own origin and from the shared copy to come. */
export const DATABASE = 'ship-device-copy'

/** Whose copy this device last held: somebody else signing in wipes it first. */
export const OWNER_KEY = 'ship-device-copy-owner'

/** Kept as the owner while a sign-out's clear may not have finished: the next copy opened wipes first. */
export const SIGNED_OUT = DEVICE_COPY_SIGNED_OUT

const pageStorage = () => (typeof localStorage === 'undefined' ? null : localStorage)

/** What index.html's script started reading, before any of the app's code had loaded (SPD-5). */
type ShipPage = { __shipCopyEarly?: DeviceCopyPageRead }

/** For the speed kit: when the stored copy was asked for, read into the page, and read early (SPD-5). */
const MARKS = { open: 'ship-copy-open', loaded: 'ship-copy-loaded', 'early-read': 'ship-copy-early-read' } as const

const copy = createDeviceCopy({
  storage: (): SnapshotStorage =>
    typeof indexedDB === 'undefined' ? memorySnapshotStorage() : indexedDbSnapshotStorage(indexedDB as unknown as IdbFactoryLike, DATABASE),
  ownerStorage: pageStorage,
  ownerKey: OWNER_KEY,
  version: DEVICE_COPY_VERSION,
  caughtUpAt,
  // The screens as they were last seen, and what each asked for, belong to the same person and go with the copy.
  forget: () => forgetScreens(),
  // Ship draws a project or an issue opened from the copy with its text read-only until the relay has answered (SPD-5).
  answersOpens: true,
  pageRead: () => (globalThis as ShipPage).__shipCopyEarly,
  dropPageRead: () => void delete (globalThis as ShipPage).__shipCopyEarly,
  mark: (step) => performance.mark(MARKS[step]),
})

/** The conversations each screen last asked for, by path, for the person whose copy this is. */
const SCREENS_KEY = 'ship-device-copy-screens'
/** Screens remembered at most: the oldest asked goes first. */
const SCREENS_KEPT = 40

function readScreens(): { scope: string; screens: Record<string, ThreadsWanted> } | null {
  try {
    const kept = JSON.parse(localStorage.getItem(SCREENS_KEY) ?? 'null') as { scope?: unknown; screens?: unknown } | null
    return kept && typeof kept.scope === 'string' && kept.screens && typeof kept.screens === 'object'
      ? { scope: kept.scope, screens: kept.screens as Record<string, ThreadsWanted> }
      : null
  } catch {
    return null
  }
}

function forgetScreens(): void {
  // The screens as they were last seen belong to the same person, and go with the copy (src/lib/screenPicture.ts).
  clearScreenPictures()
  try {
    localStorage.removeItem(SCREENS_KEY)
  } catch {
    // Nothing kept without storage.
  }
}

/**
 * Remember the conversations a screen asked for, so the next time it is opened the copy draws it with them in one
 * go, rather than drawing it, then reading them and folding the workspace again (SPD-6). Kept for the copy's owner
 * only, and wiped with the copy.
 */
export function rememberScreen(path: string, wanted: ThreadsWanted): void {
  const scope = copy.keepingFor()
  if (!scope || copy.ownerOnDevice() !== scope) return
  const kept = readScreens()
  const screens = kept?.scope === scope ? kept.screens : {}
  delete screens[path]
  screens[path] = wanted
  const paths = Object.keys(screens)
  for (const old of paths.slice(0, Math.max(0, paths.length - SCREENS_KEPT))) delete screens[old]
  try {
    localStorage.setItem(SCREENS_KEY, JSON.stringify({ scope, screens }))
  } catch {
    // Full or refused: the screen reads its conversations after it is drawn, as without this.
  }
}

/** What the screen at `path` asked for when this person last opened it here, if it did. */
export function screenAt(path: string): ThreadsWanted | undefined {
  const owner = copy.ownerOnDevice()
  const kept = readScreens()
  return kept && owner && kept.scope === owner && !copy.leaving() ? kept.screens[path] : undefined
}

/**
 * Start reading the stored copy at once, before sign-in has settled and the app's code has loaded: the person this
 * device last kept a copy for is very likely the one opening Ship again (SPD-5). Theirs only, never anyone else's.
 */
export const readCopyEarly = (): void => copy.readEarly()

/** Keep a copy for this person on this relay, from now on; another person's copy on this device goes first. */
export const openDeviceCopy = (relayUrl: string, pubkey: string): void => copy.open(relayUrl, pubkey)

/** Whether this page load is a reopen whose copy can catch lists up: read and not empty, and no sign-out under way. */
export const copyWasKept = (): boolean => copy.wasKept()

/**
 * For the page-open timing's kind of open: whether the copy held anything when this page load read it, `undefined`
 * when that is not known.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-page-open-timing-also-carries-where-its-wait-went-and-a-move-inside-the-app-sends-it-too.md
 */
export const copyKeptAtOpen = (): boolean | undefined => copy.keptAtOpen()

/** The copy, once read, for a reopen's catch-up with the relay (SPD-6); `null` to read from the relay as before. */
export const copyToCatchUp = (relayUrl: string, pubkey: string): Promise<EventSnapshot | null> => copy.toCatchUp(relayUrl, pubkey)

/** Whether `held` is still the copy open: an answer landing after a sign-out, or in another person's copy, is not kept. */
export const copyIsOpen = (held: EventSnapshot): boolean => copy.isOpen(held)

/** What the copy holds for these filters, or `null` when it has never seen the relay answer them, or nobody is signed in. */
export const readFromCopy = (filters: Record<string, unknown>[]): Promise<SignedEvent[] | null> => copy.read(filters)

/**
 * Keep the relay's answer to one `POST /query`: what it sent, and what it no longer has.
 * `askedAt` is when it was asked (`askClock`): an older answer never undoes a newer one.
 */
export const keepRelayAnswer = (filters: Record<string, unknown>[], events: SignedEvent[], askedAt?: number): void =>
  copy.keep(filters, events, askedAt)

/** A list read paged to its end (`Store.listEvery`): the copy then answers it whole, as the copy pass asks it (SPD-5). */
export const keepWholeList = (filter: Record<string, unknown>, events: SignedEvent[], askedAt?: number): void =>
  copy.keepWholeList(filter, events, askedAt)

/** The sign-in ended (signed out here or in another tab, refused, or never there): every copy on this device goes. */
export const clearDeviceCopy = (ms?: number): Promise<void> => copy.clear(ms)

/** Another tab wiped the copy: this tab stops keeping anything and clears again. */
export const followWipeElsewhere = (event: Pick<StorageEvent, 'key' | 'newValue'>): void => copy.followWipeElsewhere(event)
if (typeof window !== 'undefined') window.addEventListener('storage', followWipeElsewhere)

/** Tests: forget the open copy and use this storage. */
export const resetDeviceCopyForTest = (next?: SnapshotStorage): void => copy.resetForTest(next)
