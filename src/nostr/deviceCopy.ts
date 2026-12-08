/**
 * The copy on the device of what the relay told Ship (SPD-4).
 *
 * Every answer the relay gives a `POST /query` is kept here, for the person
 * signed in, when the tab is idle: `@estiva-app/platform`'s event snapshot,
 * signed events and never a folded view, in IndexedDB per relay and person, as
 * Peek's `deviceCopy.ts`. Nothing draws from it yet; "Every Ship screen draws
 * from the copy first" does.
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
  answerFromCopy,
  byRelayOrder,
  createEventSnapshot,
  indexedDbSnapshotStorage,
  memorySnapshotStorage,
  snapshotRecordFromRows,
  snapshotScope,
  type EventSnapshot,
  type IdbFactoryLike,
  type SnapshotStorage,
  type StoredSnapshotBlock,
  type StoredSnapshotMeta,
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
export const SIGNED_OUT = 'signed-out'

/** Kept as the owner while a different person's sign-in clears the last copy: other tabs ignore it, the next copy opened wipes. */
const CLEARING = 'clearing'

/** How long a read from the copy waits for it to load: the relay's read runs beside it and wins if it lands first. */
const READY_WAIT_MS = 3_000

let storage: SnapshotStorage | undefined
function deviceStorage(): SnapshotStorage {
  storage ??=
    typeof indexedDB === 'undefined'
      ? memorySnapshotStorage()
      : indexedDbSnapshotStorage(indexedDB as unknown as IdbFactoryLike, DATABASE)
  return storage
}

/** The person this page keeps a copy for: set once, when the page is signed in. */
let current: { scope: string; snapshot: EventSnapshot } | undefined
/** Set by a wipe: from then on this page keeps nothing, whatever answers still arrive. */
let leaving = false

function ownerOnDevice(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY)
  } catch {
    return null
  }
}

function rememberOwner(scope: string): void {
  try {
    localStorage.setItem(OWNER_KEY, scope)
  } catch {
    // Without storage the copy is this page's alone anyway.
  }
}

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
  const scope = current?.scope
  if (!scope || leaving || ownerOnDevice() !== scope) return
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
  const owner = ownerOnDevice()
  const kept = readScreens()
  return kept && owner && kept.scope === owner && !leaving ? kept.screens[path] : undefined
}

/** The stored copy of the person this device last kept one for, read while the page is still booting (SPD-5). */
let early: { scope: string; read: ReturnType<SnapshotStorage['load']> } | undefined

/**
 * Start reading the stored copy at once, before sign-in has settled and the app's code has loaded: the person this
 * device last kept a copy for is very likely the one opening Ship again. Their copy is used only when the copy then
 * opened is theirs ({@link openDeviceCopy}); anyone else's is never handed to the page.
 */
export function readCopyEarly(): void {
  const owner = ownerOnDevice()
  if (!owner || owner === CLEARING || early) return
  // What index.html's script started reading, before any of the app's code had loaded.
  const page = (globalThis as { __shipCopyEarly?: { scope: string; read: Promise<RawStored> } }).__shipCopyEarly
  const read = page?.scope === owner ? page.read.then(storedFrom).catch(() => deviceStorage().load(owner)) : deviceStorage().load(owner)
  read.then(() => performance.mark('ship-copy-early-read'), () => undefined)
  // Held here only, where `openDeviceCopy` and a wipe let go of it; never left on the page.
  delete (globalThis as { __shipCopyEarly?: unknown }).__shipCopyEarly
  early = { scope: owner, read }
}

/** Let go of what the page read early (SPD-5): taken up by the copy opened, turned down, or wiped. */
function forgetEarly(): void {
  early = undefined
  delete (globalThis as { __shipCopyEarly?: unknown }).__shipCopyEarly
}

/** What index.html's script read: the storage's rows as they are kept (`@estiva-app/platform` 0.19's blocks). */
interface RawStored {
  signOuts?: { epoch: number }
  meta?: StoredSnapshotMeta
  blocks?: StoredSnapshotBlock[]
}

/**
 * As the storage's own `load` answers it. No copy found there throws, so the storage's own load is asked instead:
 * it moves a copy kept in the layout before 0.19, which this early read does not see.
 */
function storedFrom(raw: RawStored): Awaited<ReturnType<SnapshotStorage['load']>> {
  if (!raw.meta || !raw.blocks) throw new Error('no copy in blocks')
  return { epoch: raw.signOuts?.epoch ?? 0, record: snapshotRecordFromRows(raw.meta, raw.blocks) }
}

/**
 * Keep a copy for this person on this relay, from now on. Another person's
 * copy on this device — they signed out somewhere other than Ship's menu, or
 * their sign-in ran out — is removed before this one is read.
 */
export function openDeviceCopy(relayUrl: string, pubkey: string): void {
  if (leaving) return
  const scope = snapshotScope(relayUrl, pubkey)
  if (current?.scope === scope) return
  current?.snapshot.discard()
  const base = deviceStorage()
  /*
    The new owner is written only once the clear has landed: a clear that fails, or a page closed before it commits,
    leaves CLEARING as the owner, so the next copy opened wipes again. An owner this device does not know (none, or
    storage cleared by hand) is wiped too.
  */
  let wiped: Promise<unknown> = Promise.resolve()
  if (ownerOnDevice() === scope) rememberOwner(scope)
  else {
    rememberOwner(CLEARING)
    forgetScreens()
    // When another person's questions last had an answer says which teams and people they follow (SPD-6).
    caughtUpAt.clear()
    wiped = base.clear().then(
      () => current?.scope === scope && !leaving && rememberOwner(scope),
      () => undefined,
    )
  }
  // Read early for this same owner, nothing wiped since: that read is this load (`readCopyEarly`).
  const before = early?.scope === scope && ownerOnDevice() === scope ? early.read : undefined
  forgetEarly()
  const held: SnapshotStorage = {
    load: (s) => (before && s === scope ? before : wiped.then(() => base.load(s))),
    /*
      A save holds every answer noted before the first one still waiting to be kept: only then is "this question had a
      whole answer at" true of the copy on the device, so a reopen can ask it only what is newer (SPD-6).
    */
    save: (s, change) => {
      const upTo = toKeep.length ? toKeep[0].noted - 1 : caughtUpAt.caughtUpNoted()
      return base.save(s, change).then(() => caughtUpAt.caughtUpSaved(upTo))
    },
    clear: () => base.clear(),
  }
  const snapshot = createEventSnapshot({ storage: held, scope, version: DEVICE_COPY_VERSION })
  current = { scope, snapshot }
  keptBeforeOpen = undefined
  // For the speed kit: when the stored copy has been read into the page (SPD-5).
  performance.mark('ship-copy-open')
  void snapshot.ready.then(() => {
    performance.mark('ship-copy-loaded')
    if (current?.snapshot === snapshot) keptBeforeOpen = snapshot.size() > 0
  })
}

/**
 * Whether the copy held anything when this page load read it: a reopen, which catches up rather than reads again.
 * `undefined` until it has been read, and with no copy open.
 */
let keptBeforeOpen: boolean | undefined

/** Whether this page load is a reopen whose copy can catch lists up: read and not empty, and no sign-out under way. */
export function copyWasKept(): boolean {
  return keptBeforeOpen === true && !leaving
}

/**
 * For the page-open timing's kind of open: whether the copy held anything when this page load read it, and
 * `undefined` when that is not known — not read yet, no copy open, or a sign-out under way — so an open is never
 * called one with nothing kept on a guess.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-page-open-timing-also-carries-where-its-wait-went-and-a-move-inside-the-app-sends-it-too.md
 */
export function copyKeptAtOpen(): boolean | undefined {
  return leaving ? undefined : keptBeforeOpen
}

/**
 * The copy, once read, for a reopen's catch-up with the relay (SPD-6): `null` on an open that found it empty (a first
 * open, or the first after a sign-out), which reads from the relay as before, and for a copy not this person's or not
 * read within {@link READY_WAIT_MS}.
 */
export async function copyToCatchUp(relayUrl: string, pubkey: string): Promise<EventSnapshot | null> {
  const snapshot = current?.snapshot
  if (!snapshot || leaving || current?.scope !== snapshotScope(relayUrl, pubkey)) return null
  await settled(snapshot.ready, READY_WAIT_MS)
  return current?.snapshot === snapshot && !leaving && keptBeforeOpen ? snapshot : null
}

function settled<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))])
}

/**
 * What the copy holds for these filters, or `null` when it has never seen the
 * relay answer them, or nobody is signed in: a read that waits for the relay.
 */
export async function readFromCopy(filters: Record<string, unknown>[]): Promise<SignedEvent[] | null> {
  const snapshot = current?.snapshot
  if (!snapshot || leaving) return null
  await settled(snapshot.ready, READY_WAIT_MS)
  return current?.snapshot === snapshot && !leaving ? answerWithOpens(snapshot, filters) : null
}

/**
 * `answerFromCopy`, and an open read (a list read with `text`, §6.13) answered by its last answer as a list read is.
 * The shared copy never answers one: Peek writes on the text it opens. Ship draws a project or an issue opened from
 * the copy with its text read-only until the relay has answered (SPD-5), so its last answer is what it draws.
 */
function answerWithOpens(snapshot: EventSnapshot, filters: Record<string, unknown>[]): SignedEvent[] | null {
  const opens = filters.filter((filter) => filter.fields !== undefined && filter.text === true)
  if (!opens.length) return answerFromCopy(snapshot, filters)
  const rest = filters.filter((filter) => !opens.includes(filter))
  const answered = rest.length ? answerFromCopy(snapshot, rest) : []
  if (!answered) return null
  const events = new Map(answered.map((event) => [event.id, event]))
  for (const open of opens) {
    const held = snapshot.held(open)
    if (!held) return null
    for (const event of held) events.set(event.id, event)
  }
  return [...events.values()].sort(byRelayOrder)
}

/** Relay answers waiting to be kept: taken in when the tab is idle, never in front of a click. */
const toKeep: { snapshot: EventSnapshot; filters: Record<string, unknown>[]; events: SignedEvent[]; noted: number }[] = []
/** Whole lists waiting to be kept (`keepWholeList`), each after the pages it is made of. */
const toKeepWhole: { snapshot: EventSnapshot; filter: Record<string, unknown>; events: SignedEvent[] }[] = []
let keeping = false

function keepWhenIdle(): void {
  if (keeping) return
  keeping = true
  const run = () => {
    keeping = false
    const started = performance.now()
    // About one frame's work per idle slot, in the order the answers came.
    while (toKeep.length && performance.now() - started < 12) {
      const { snapshot, filters, events } = toKeep.shift()!
      if (snapshot === current?.snapshot && !leaving) snapshot.absorb(filters, events)
    }
    while (!toKeep.length && toKeepWhole.length && performance.now() - started < 12) {
      const { snapshot, filter, events } = toKeepWhole.shift()!
      if (snapshot === current?.snapshot && !leaving) snapshot.keepWholeList(filter, events)
    }
    if (toKeep.length || toKeepWhole.length) keepWhenIdle()
  }
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2_000 })
  else setTimeout(run, 50)
}

/** Keep the relay's answer to one `POST /query`: what it sent, and what it no longer has. */
export function keepRelayAnswer(filters: Record<string, unknown>[], events: SignedEvent[]): void {
  if (!current || leaving) return
  toKeep.push({ snapshot: current.snapshot, filters, events, noted: caughtUpAt.caughtUpNoted() })
  keepWhenIdle()
}
caughtUpAt.copyIdleIs(() => toKeep.length === 0)

/** A list read paged to its end (`Store.listEvery`): the copy then answers it whole, as the copy pass asks it (SPD-5). */
export function keepWholeList(filter: Record<string, unknown>, events: SignedEvent[]): void {
  const snapshot = current?.snapshot
  if (!snapshot || leaving) return
  // After the pages it is made of, which wait for an idle moment too.
  toKeepWhole.push({ snapshot, filter, events })
  keepWhenIdle()
}

/** The sign-in ended (signed out here or in another tab, refused, or never there): every copy on this device goes. Never throws; waits at most `ms`. */
export async function clearDeviceCopy(ms = 1_000): Promise<void> {
  leaving = true
  current?.snapshot.discard()
  current = undefined
  keptBeforeOpen = undefined
  toKeep.length = 0
  toKeepWhole.length = 0
  caughtUpAt.clear({ signOut: true })
  // What the page read early goes with it: never kept in the page past the wipe of the copy it came from.
  forgetEarly()
  // If the clear below does not finish before the page leaves, the next copy opened wipes first.
  rememberOwner(SIGNED_OUT)
  forgetScreens()
  await settled(
    deviceStorage()
      .clear()
      .catch(() => undefined),
    ms,
  )
}

/**
 * Another tab wiped the copy. This tab stops keeping anything and clears
 * again: a save it had in flight could otherwise land after the other tab's
 * clear and refill the copy.
 */
export function followWipeElsewhere(event: Pick<StorageEvent, 'key' | 'newValue'>): void {
  if (event.key !== OWNER_KEY || event.newValue !== SIGNED_OUT || leaving) return
  void clearDeviceCopy()
}
if (typeof window !== 'undefined') window.addEventListener('storage', followWipeElsewhere)

/** Tests: forget the open copy and use this storage. */
export function resetDeviceCopyForTest(next?: SnapshotStorage): void {
  current?.snapshot.close()
  current = undefined
  keptBeforeOpen = undefined
  toKeep.length = 0
  toKeepWhole.length = 0
  early = undefined
  leaving = false
  storage = next
  // A reload: the times noted stay on the device, and a sign-out before it no longer stops noting.
  caughtUpAt.reload()
}
