/**
 * The copy on the device of what the relay told Ship (SPD-4): every answer is
 * kept for the person signed in, and nothing outlives their Ship sign-in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memorySnapshotStorage, snapshotScope } from '@estiva-app/platform'
import { secretKeySigner, type SignedEvent } from '@estiva-app/protocol'
import {
  OWNER_KEY,
  SIGNED_OUT,
  clearDeviceCopy,
  copyKeptAtOpen,
  followWipeElsewhere,
  keepRelayAnswer,
  keepWholeList,
  openDeviceCopy,
  readCopyEarly,
  readFromCopy,
  rememberScreen,
  resetDeviceCopyForTest,
  screenAt,
} from './deviceCopy'
import { ListReadRelay } from './listReadRelay'
import { caughtUpAt } from './reopen'

const RELAY = 'https://relay.test'
const ME = 'a'.repeat(64)
const SOMEONE = 'b'.repeat(64)
const issue: SignedEvent = {
  id: '1'.repeat(64),
  kind: 30851,
  pubkey: ME,
  created_at: 1_800_000_000,
  tags: [['d', 'private-issue']],
  content: '',
  sig: '0'.repeat(128),
}
const filter = { kinds: [30851], authors: [ME] }
/** Moves the fake clock on, letting every timer and promise due by then run. */
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
/** Past the idle slot an answer is kept in and the copy's save after it. */
const saved = () => wait(1_200)

// The page's localStorage, which this environment lacks: where the device remembers whose copy it holds.
const page = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => page.get(key) ?? null,
  setItem: (key: string, value: string) => void page.set(key, value),
  removeItem: (key: string) => void page.delete(key),
})

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  resetDeviceCopyForTest()
  page.clear()
})

describe('the copy on the device', () => {
  it('keeps what the relay answered, and a new page signed in as the same person reads it', async () => {
    const storage = memorySnapshotStorage()
    resetDeviceCopyForTest(storage)
    openDeviceCopy(RELAY, ME)
    keepRelayAnswer([filter], [issue])
    await saved()
    expect(storage.records.size).toBe(1)

    resetDeviceCopyForTest(storage) // a reload
    openDeviceCopy(RELAY, ME)
    const read = readFromCopy([filter])
    await wait(0)
    expect(await read).toEqual([issue])
  })

  it('a different person signing in on this device wipes the previous person’s copy before reading theirs', async () => {
    const storage = memorySnapshotStorage()
    resetDeviceCopyForTest(storage)
    openDeviceCopy(RELAY, ME)
    keepRelayAnswer([filter], [issue])
    await saved()

    resetDeviceCopyForTest(storage) // a new page, signed in as somebody else
    openDeviceCopy(RELAY, SOMEONE)
    const read = readFromCopy([filter])
    await wait(0)
    expect(await read).toBeNull()
    expect(storage.records.size).toBe(0)
  })

  it('a wipe for a different person that fails is tried again by the next page, never marked done', async () => {
    const storage = memorySnapshotStorage()
    resetDeviceCopyForTest(storage)
    openDeviceCopy(RELAY, ME)
    keepRelayAnswer([filter], [issue])
    await saved()

    // A new page signed in as somebody else, whose clear fails (storage error, quota, the tab closed).
    resetDeviceCopyForTest({ ...storage, clear: () => Promise.reject(new Error('quota')) })
    openDeviceCopy(RELAY, SOMEONE)
    await wait(0)
    expect(storage.records.size).toBe(1)

    resetDeviceCopyForTest(storage) // the next page, signed in as the same somebody else
    openDeviceCopy(RELAY, SOMEONE)
    await wait(0)
    expect(storage.records.size).toBe(0)
  })

  it('a sign-out whose wipe never finished is wiped by the next page, whoever signs in', async () => {
    const storage = memorySnapshotStorage()
    resetDeviceCopyForTest(storage)
    openDeviceCopy(RELAY, ME)
    keepRelayAnswer([filter], [issue])
    await saved()
    // The page left before its clear landed: the owner says signed out, the rows are still there.
    page.set(OWNER_KEY, SIGNED_OUT)

    resetDeviceCopyForTest(storage)
    openDeviceCopy(RELAY, ME)
    const read = readFromCopy([filter])
    await wait(0)
    expect(await read).toBeNull()
    expect(storage.records.size).toBe(0)
  })

  it('a page with nobody signed in (the anonymous key) keeps nothing', async () => {
    const storage = memorySnapshotStorage()
    resetDeviceCopyForTest(storage)
    keepRelayAnswer([filter], [issue])
    await saved()
    expect(storage.records.size).toBe(0)
  })

  it('signing out empties it, and an answer still arriving afterwards is not kept', async () => {
    const storage = memorySnapshotStorage()
    resetDeviceCopyForTest(storage)
    openDeviceCopy(RELAY, ME)
    keepRelayAnswer([filter], [issue])
    await saved()
    expect(storage.records.size).toBe(1)

    await clearDeviceCopy()
    keepRelayAnswer([filter], [issue])
    openDeviceCopy(RELAY, ME)
    await saved()
    expect(storage.records.size).toBe(0)
    expect(page.get(OWNER_KEY)).toBe(SIGNED_OUT)
  })

  it('signing out forgets when each question was last answered, so the next sign-in asks everything whole (SPD-6)', async () => {
    const storage = memorySnapshotStorage()
    resetDeviceCopyForTest(storage)
    openDeviceCopy(RELAY, ME)
    caughtUpAt.reload() // a fresh page load: an earlier test's sign-out no longer stops noting
    caughtUpAt.noteCaughtUp(RELAY, ME, [filter], 1_800_000_100)
    keepRelayAnswer([filter], [issue])
    await saved()
    expect(page.get('ship.caughtUpAt')).toContain(ME)

    await clearDeviceCopy()
    expect(page.get('ship.caughtUpAt') ?? '').not.toContain(ME)
    expect(caughtUpAt.lastCaughtUp(RELAY, ME, filter)).toBeUndefined()
  })

  it('an answer waiting to be kept when the sign-out comes is dropped, not saved after the wipe', async () => {
    const storage = memorySnapshotStorage()
    resetDeviceCopyForTest(storage)
    openDeviceCopy(RELAY, ME)
    keepRelayAnswer([filter], [issue])
    await clearDeviceCopy()
    await saved()
    expect(storage.records.size).toBe(0)
  })

  it('another tab signing out: this tab wipes too and stops keeping', async () => {
    const storage = memorySnapshotStorage()
    resetDeviceCopyForTest(storage)
    openDeviceCopy(RELAY, ME)
    keepRelayAnswer([filter], [issue])
    await saved()

    followWipeElsewhere({ key: OWNER_KEY, newValue: SIGNED_OUT })
    keepRelayAnswer([filter], [issue])
    await saved()
    expect(storage.records.size).toBe(0)
  })

  it('another tab writing anything else to the page’s storage leaves the copy alone', async () => {
    const storage = memorySnapshotStorage()
    resetDeviceCopyForTest(storage)
    openDeviceCopy(RELAY, ME)
    keepRelayAnswer([filter], [issue])
    await saved()

    followWipeElsewhere({ key: OWNER_KEY, newValue: 'someone-else-scope' })
    followWipeElsewhere({ key: 'ship.estiva-id.token', newValue: SIGNED_OUT })
    await saved()
    expect(storage.records.size).toBe(1)
  })
})

/** SPD-6: the conversations a screen asked for are remembered with the copy, so a reopen draws them in one go. */
describe('the conversations each screen asked for', () => {
  const issues = { folders: ['39000:team-a', '39000:team-b'], about: [] }

  it('are there for the same person on the next page load, by the screen’s path', async () => {
    resetDeviceCopyForTest(memorySnapshotStorage())
    openDeviceCopy(RELAY, ME)
    await wait(0)
    rememberScreen('/issues', issues)

    resetDeviceCopyForTest(memorySnapshotStorage()) // a reload
    expect(screenAt('/issues')).toEqual(issues)
    expect(screenAt('/projects')).toBeUndefined()
  })

  it('are gone after a sign-out, and never handed to somebody else signing in next', async () => {
    resetDeviceCopyForTest(memorySnapshotStorage())
    openDeviceCopy(RELAY, ME)
    await wait(0)
    rememberScreen('/issues', issues)
    await clearDeviceCopy()
    expect(screenAt('/issues')).toBeUndefined()
    expect([...page.values()].some((value) => value.includes('team-a'))).toBe(false)

    resetDeviceCopyForTest(memorySnapshotStorage())
    openDeviceCopy(RELAY, ME)
    await wait(0)
    rememberScreen('/issues', issues)
    resetDeviceCopyForTest(memorySnapshotStorage()) // a new page, signed in as somebody else
    openDeviceCopy(RELAY, SOMEONE)
    expect(screenAt('/issues')).toBeUndefined()
    expect([...page.values()].some((value) => value.includes('team-a'))).toBe(false)
  })
})

/**
 * SPD-5: index.html's script starts reading the stored copy before the app's code has loaded, for the person the
 * device last kept one for (`__shipCopyEarly`). The page takes that read up only when the copy it opens is theirs.
 */
describe('the copy read while the page boots', () => {
  /** What index.html's script reads for `pubkey`: the storage's meta row and blocks (platform 0.19), from a page that kept `issue`. */
  async function bootRead(pubkey: string) {
    const kept = memorySnapshotStorage()
    resetDeviceCopyForTest(kept)
    openDeviceCopy(RELAY, ME)
    keepRelayAnswer([filter], [issue])
    await saved()
    const scope = snapshotScope(RELAY, ME)
    const { events, lists, ...rest } = kept.records.get(scope)!
    const meta = { scope, ...rest, listsText: JSON.stringify(lists ?? {}) }
    const blocks = [{ scope, n: 0, text: JSON.stringify(events) }]
    resetDeviceCopyForTest(memorySnapshotStorage()) // a reload, its own storage empty: only the boot read holds the copy
    return { scope: snapshotScope(RELAY, pubkey), read: Promise.resolve({ meta, blocks }) }
  }
  afterEach(() => {
    delete (globalThis as { __shipCopyEarly?: unknown }).__shipCopyEarly
  })

  it('answers the reopen from what the boot read for the person signing in again', async () => {
    Object.assign(globalThis, { __shipCopyEarly: await bootRead(ME) })
    readCopyEarly()
    openDeviceCopy(RELAY, ME)
    const read = readFromCopy([filter])
    await wait(0)
    expect(await read).toEqual([issue])
  })

  it('negative control: a boot read for someone other than the device’s owner is not taken up', async () => {
    Object.assign(globalThis, { __shipCopyEarly: await bootRead(SOMEONE) })
    readCopyEarly()
    openDeviceCopy(RELAY, ME)
    const read = readFromCopy([filter])
    await wait(0)
    expect(await read).toBeNull()
  })

  it('never hands the device owner’s copy to somebody else who signs in on this page', async () => {
    Object.assign(globalThis, { __shipCopyEarly: await bootRead(ME) })
    readCopyEarly()
    openDeviceCopy(RELAY, SOMEONE)
    const read = readFromCopy([filter])
    await wait(0)
    expect(await read).toBeNull()
  })

  it('never hands one person’s boot read to another, even when another tab made them the device’s owner meanwhile', async () => {
    Object.assign(globalThis, { __shipCopyEarly: await bootRead(ME) })
    readCopyEarly()
    page.set(OWNER_KEY, snapshotScope(RELAY, SOMEONE)) // another tab signed in as somebody else
    openDeviceCopy(RELAY, SOMEONE)
    const read = readFromCopy([filter])
    await wait(0)
    expect(await read).toBeNull()
  })

  it('leaves nothing of the boot read on the page for its console or scripts to reach', async () => {
    Object.assign(globalThis, { __shipCopyEarly: await bootRead(ME) })
    readCopyEarly()
    expect((globalThis as { __shipCopyEarly?: unknown }).__shipCopyEarly).toBeUndefined()
  })
})

describe('Ship’s relay keeps every answer', () => {
  it('an answer to a POST /query is in the copy afterwards, under the filters that were sent', async () => {
    resetDeviceCopyForTest(memorySnapshotStorage())
    openDeviceCopy(RELAY, ME)
    const relay = new ListReadRelay(RELAY, secretKeySigner('11'.repeat(32), 'local'), {
      fetch: async () => ({ status: 200, text: async () => JSON.stringify([issue]) }),
    })
    relay.onAnswer = keepRelayAnswer
    expect(await relay.query([filter])).toEqual([issue])
    await saved()
    const read = readFromCopy([filter])
    await wait(0)
    expect(await read).toEqual([issue])
  })

  /** Ship's relay keeping answers and whole lists in the copy, as `store.ts` wires it. */
  function keepingRelay() {
    resetDeviceCopyForTest(memorySnapshotStorage())
    openDeviceCopy(RELAY, ME)
    const relay = new ListReadRelay(RELAY, secretKeySigner('11'.repeat(32), 'local'), {
      fetch: async () => ({ status: 200, text: async () => JSON.stringify([issue]) }),
    })
    relay.onAnswer = keepRelayAnswer
    relay.onWhole = keepWholeList
    return relay
  }
  const list = { kinds: [30851], authors: [ME], fields: 'newest' }

  it('a list read paged to its end answers the same list read from the copy on the next open', async () => {
    const relay = keepingRelay()
    expect(await relay.queryAll([list])).toEqual([issue])
    await saved()
    const read = readFromCopy([list])
    await wait(0)
    expect(await read).toEqual([issue])
  })

  it('a list paged to its end from an `until` is only its older part, and leaves the whole list to the relay', async () => {
    const relay = keepingRelay()
    expect(await relay.queryAll([{ ...list, until: issue.created_at + 60 }])).toEqual([issue])
    await saved()
    const read = readFromCopy([list])
    await wait(0)
    expect(await read).toBeNull()
  })
})

/*
 * What the page-open timing is told: whether the copy held anything, which Sentry shows as a browser with nothing
 * kept or a new tab or reload, and how long each request to the relay kept the page waiting.
 */
describe('the page-open timing', () => {
  const HOOK = Symbol.for('estiva.open-tally')
  const heard: string[] = []
  afterEach(() => {
    delete (globalThis as Record<symbol, unknown>)[HOOK]
    heard.length = 0
  })

  it('is told nothing was kept on a first open, and something was on the reopen after it', async () => {
    const storage = memorySnapshotStorage()
    resetDeviceCopyForTest(storage)
    openDeviceCopy(RELAY, ME)
    await wait(0)
    expect(copyKeptAtOpen()).toBe(false)
    keepRelayAnswer([filter], [issue])
    await saved()

    resetDeviceCopyForTest(storage) // a reload
    openDeviceCopy(RELAY, ME)
    await wait(0)
    expect(copyKeptAtOpen()).toBe(true)
  })

  it('is told nothing at all before the copy has been read, or once a sign-out began, rather than a guess', async () => {
    const storage = memorySnapshotStorage()
    resetDeviceCopyForTest(storage)
    openDeviceCopy(RELAY, ME)
    keepRelayAnswer([filter], [issue])
    await saved()
    resetDeviceCopyForTest(storage)
    expect(copyKeptAtOpen()).toBeUndefined()
    openDeviceCopy(RELAY, ME)
    expect(copyKeptAtOpen()).toBeUndefined()
    await wait(0)
    expect(copyKeptAtOpen()).toBe(true)
    void clearDeviceCopy()
    expect(copyKeptAtOpen()).toBeUndefined()
  })

  it('hears a POST /query as one wait on the relay, held from before the request until its answer', async () => {
    ;(globalThis as Record<symbol, unknown>)[HOOK] = {
      waiting: (kind: string) => {
        heard.push(`${kind} waits`)
        return () => heard.push(`${kind} answered`)
      },
    }
    const relay = new ListReadRelay(RELAY, secretKeySigner('11'.repeat(32), 'local'), {
      fetch: async () => {
        heard.push('request')
        return { status: 200, text: async () => JSON.stringify([issue]) }
      },
    })
    expect(await relay.query([filter])).toEqual([issue])
    expect(heard).toEqual(['relay waits', 'request', 'relay answered'])
  })
})
