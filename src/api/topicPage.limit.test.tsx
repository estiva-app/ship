/**
 * An initiative's page past the relay's per-minute limit (SHI-70).
 *
 * Found while fixing SHI-61: an initiative page opened after a few opens in the same minute said "What it lists didn't
 * load." at once, where Ship's sidebar and team page show loading and then read again. The relay had only said wait
 * (`rate-limited: quota exceeded; retry in 12s`). Now its documents keep loading and arrive when the wait is over, and
 * its members pill appears then; anything else the relay refuses is still a failure at once.
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RelayBusyError } from '@estiva-app/protocol'
import { noteRateLimited, resetRelayBudget } from '@/lib/relayBudget'

vi.mock('./store', () => ({ relay: { query: async () => [], queryAll: async () => [] }, signer: { pubkey: 'c'.repeat(64) }, times: {} }))
const readTopicDocuments = vi.fn()
const readTopicPlace = vi.fn()
vi.mock('./foreign', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./foreign')>()),
  readTopicDocuments: (addresses: readonly string[]) => readTopicDocuments(addresses),
  readTopicPlace: (topic: unknown) => readTopicPlace(topic),
}))

import { useTopicDocuments, useTopicPlace } from './topics'

const QUOTA = 'rate-limited: quota exceeded; retry in 12s'
/** The relay's refusal as a read meets it: the transport records the wait, and the read rejects with the relay's words. */
async function refusedOnQuota(): Promise<never> {
  noteRateLimited(QUOTA)
  throw new Error(`query failed: ${QUOTA}`)
}

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const DOC = { kind: 30023, address: '30023:a:doc', slots: { title: { value: 'Plan' } } }
const TOPIC = { address: '30315:a:topic', folder: 'f1' }
const PLACE = { members: ['a'.repeat(64)] }

beforeEach(() => {
  vi.useFakeTimers()
  readTopicDocuments.mockReset()
  readTopicPlace.mockReset()
})
afterEach(() => {
  resetRelayBudget()
  vi.useRealTimers()
})

describe('an initiative page past the per-minute limit waits (SHI-70)', () => {
  it('keeps its documents loading while the relay says wait, then lists them, and never says they did not load', async () => {
    readTopicDocuments.mockImplementationOnce(refusedOnQuota).mockResolvedValue([DOC])
    const { result } = renderHook(() => useTopicDocuments('30023:a:doc'))

    await pass(5_000)
    expect(result.current.documents).toBeUndefined()
    expect(readTopicDocuments).toHaveBeenCalledTimes(1)

    // The relay said 12 s and rounds down: asked again a second after.
    await pass(8_100)
    expect(result.current.documents).toEqual([DOC])
    expect(readTopicDocuments).toHaveBeenCalledTimes(2)
  })

  it('keeps its documents loading while the server says busy, and says busy, not failed, once it stayed busy for a minute (SHIPP-3)', async () => {
    readTopicDocuments.mockRejectedValue(new RelayBusyError(503))
    const { result } = renderHook(() => useTopicDocuments('30023:a:doc'))

    await pass(55_000)
    expect(result.current.documents).toBeUndefined()

    await pass(10_000)
    expect(result.current.documents).toBe('busy')
  })

  it('says its documents did not load at once when the relay refuses for anything but the limit', async () => {
    readTopicDocuments.mockRejectedValue(new Error('query failed: restricted: not a member'))
    const { result } = renderHook(() => useTopicDocuments('30023:a:doc'))

    await pass(0)
    expect(result.current.documents).toBe('failed')
    expect(readTopicDocuments).toHaveBeenCalledTimes(1)
  })

  it('asks nothing more once the page has left the initiative while it waited', async () => {
    readTopicDocuments.mockImplementationOnce(refusedOnQuota).mockResolvedValue([DOC])
    const { unmount } = renderHook(() => useTopicDocuments('30023:a:doc'))

    await pass(2_000)
    unmount()
    await pass(30_000)
    expect(readTopicDocuments).toHaveBeenCalledTimes(1)
  })

  it('draws the members pill after the wait instead of leaving it out until a reload', async () => {
    readTopicPlace.mockImplementationOnce(refusedOnQuota).mockResolvedValue(PLACE)
    const { result } = renderHook(() => useTopicPlace(TOPIC))

    await pass(5_000)
    expect(result.current.place).toBeUndefined()

    await pass(8_100)
    expect(result.current.place).toEqual(PLACE)
    expect(readTopicPlace).toHaveBeenCalledTimes(2)
  })

  it('asks nothing more for the members of an initiative the page has left while it waited', async () => {
    readTopicPlace.mockImplementationOnce(refusedOnQuota).mockResolvedValue(PLACE)
    const OTHER = { address: '30315:a:other', folder: 'f2' }
    const { rerender } = renderHook(({ topic }) => useTopicPlace(topic), { initialProps: { topic: TOPIC } })

    await pass(2_000)
    rerender({ topic: OTHER })
    await pass(30_000)
    // Once for the first initiative, refused; once for the one the page moved to. Never again for the first.
    expect(readTopicPlace.mock.calls.map(([topic]) => (topic as typeof TOPIC).address)).toEqual([TOPIC.address, OTHER.address])
  })
})
