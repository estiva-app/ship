/**
 * Topics' order on a reopen (SPD-6): Your initiatives wait for each topic's newest activity, and on a screen opened
 * before that comes from the copy on the device at once, rather than from the relay seconds later (8.5 s on Miky's
 * Topics, 2 Dec). The relay's answer, when it lands, replaces it.
 *
 * `readTopicActivity` is interop's, covered there; here it answers with the newest event the read it is given returns,
 * so the test sees which read — the copy's or the relay's — a time came from. That the copy holds the relay's activity
 * answers under the filters asked is `deviceCopy.test.ts`'s ("an answer to a POST /query is in the copy afterwards"),
 * and on Miky's workspace the speed kit's ship-topics-reopen leg (Topics whole at 1.2 s, from 12.7 s, 3 Dec).
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { TopicsRead } from '@estiva-app/interop'

const TOPIC = `30840:${'a'.repeat(64)}:topic`
const FROM_COPY = 1_700_000_100
const FROM_RELAY = 1_700_000_200

const slots = vi.hoisted(() => ({ keepsCopy: true, copy: undefined as undefined | (() => Promise<{ created_at: number }[]>), relay: undefined as undefined | (() => Promise<{ created_at: number }[]>) }))

vi.mock('@estiva-app/interop', async (original) => ({
  ...(await original<object>()),
  activityTopics: (topics: unknown) => topics,
  readTopicActivity: async (query: (filters: unknown[]) => Promise<{ created_at: number }[]>, topics: { address: string }[]) => {
    const events = await query([])
    return { at: new Map(topics.map((topic) => [topic.address, Math.max(...events.map((e) => e.created_at))])) }
  },
}))
vi.mock('./index', () => ({
  get keepsCopy() {
    return slots.keepsCopy
  },
}))
vi.mock('./store', () => ({ relay: { query: () => slots.relay!() }, signer: { pubkey: 'b'.repeat(64) }, times: undefined }))
vi.mock('./foreign', () => ({ fromCopy: { query: () => slots.copy!(), times: undefined } }))

const { useTopicActivity } = await import('./topics')

function deferred<T>() {
  let resolve!: (value: T) => void
  return { promise: new Promise<T>((r) => (resolve = r)), resolve }
}
const topics = { topics: [{ address: TOPIC }] } as unknown as TopicsRead

describe('Your initiatives on a reopen, ordered by their activity', () => {
  it('draws the activity the copy on the device holds before the relay answers, and the relay’s only when you come back to the tab, so no row moves under the pointer', async () => {
    const relay = deferred<{ created_at: number }[]>()
    slots.copy = async () => [{ created_at: FROM_COPY }]
    slots.relay = () => relay.promise
    const { result } = renderHook(() => useTopicActivity(topics, [TOPIC]))
    await waitFor(() => expect(result.current.values?.get(TOPIC)).toBe(FROM_COPY))
    await act(async () => relay.resolve([{ created_at: FROM_RELAY }]))
    expect(result.current.values?.get(TOPIC)).toBe(FROM_COPY)
    // Away and back: the order may change now.
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    expect(result.current.values?.get(TOPIC)).toBe(FROM_RELAY)
  })

  it('never puts the copy’s older activity back over the relay’s when the copy answers last', async () => {
    const copy = deferred<{ created_at: number }[]>()
    slots.copy = () => copy.promise
    slots.relay = async () => [{ created_at: FROM_RELAY }]
    const other = `30840:${'c'.repeat(64)}:topic`
    const { result } = renderHook(() => useTopicActivity({ topics: [{ address: other }] } as unknown as TopicsRead, [other]))
    await waitFor(() => expect(result.current.values?.get(other)).toBe(FROM_RELAY))
    await act(async () => copy.resolve([{ created_at: FROM_COPY }]))
    expect(result.current.values?.get(other)).toBe(FROM_RELAY)
  })
})
