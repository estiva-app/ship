/**
 * The copy on the device of what the relay told Ship (SPD-4): every answer is
 * kept for the person signed in, and nothing outlives their Ship sign-in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memorySnapshotStorage } from '@estiva-app/platform'
import { secretKeySigner, type SignedEvent } from '@estiva-app/protocol'
import {
  OWNER_KEY,
  SIGNED_OUT,
  clearDeviceCopy,
  followWipeElsewhere,
  keepRelayAnswer,
  openDeviceCopy,
  readFromCopy,
  resetDeviceCopyForTest,
} from './deviceCopy'
import { ListReadRelay } from './listReadRelay'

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
})
