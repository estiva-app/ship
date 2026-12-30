/**
 * A hand-off link opened while the server is busy (SHIPP-3).
 *
 * Found in code on 7 Dec: any failed read made the link's page say "This link could not be read. Try again in a
 * moment." with nothing to press, and it never read again. Now a busy server is waited out for a minute past
 * protocol's own retries, showing loading, and only then does the page say the server is busy; any other failure
 * still says the link could not be read, at once.
 */
import { act, renderHook } from '@testing-library/react'
import { withAddedApps } from '@/test/addedApps'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RelayBusyError } from '@estiva-app/protocol'

const query = vi.fn()
const resolveForeign = vi.fn()
vi.mock('./store', () => ({ relay: { query: (filters: unknown) => query(filters) } }))
vi.mock('./foreign', async () => {
  const { readAllManifests } = await import('@estiva-app/interop')
  return {
    resolveForeign: (reference: string, options?: unknown) => resolveForeign(reference, options),
    readManifests: () => readAllManifests(query as never),
  }
})

const { useHandoff, forgetDeclaredManifestsForTests } = await import('./handoff')
const { sayAppsChanged } = await import('./appsVersion')

const D = '2a48e88d-d999-4ebf-a1de-1668880a8cdc'
const PK = 'f'.repeat(64)
const LEAF = {
  id: 'leaf',
  pubkey: 'b'.repeat(64),
  created_at: 1,
  kind: 31990,
  content: JSON.stringify({ name: 'Leaf' }),
  tags: [
    ['web', 'https://leaf.estiva.app/o/<bech32>', 'naddr'],
    ['urls', 'https://leaf.estiva.app/document/<slug>-<d>', '30842'],
  ],
}
const DOC = { kind: 30842, pubkey: PK, id: 'e1', created_at: 1 }

/** The relay answering: the manifests for a 31990 read, the document for anything else. */
async function answers(filters: { kinds?: number[] }[]) {
  return filters[0]!.kinds?.includes(31990) ? withAddedApps([LEAF]) : [DOC]
}
async function busy(): Promise<never> {
  throw new RelayBusyError(503)
}

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  query.mockReset()
  resolveForeign.mockReset()
  resolveForeign.mockResolvedValue({ ref: 'r', appName: 'Leaf', openUrl: 'https://leaf.estiva.app/document/plan' })
  forgetDeclaredManifestsForTests()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useHandoff — a busy server is waited out (SHIPP-3)', () => {
  it('stays loading while the server says busy, then finds the file, and never says it failed', async () => {
    query.mockImplementationOnce(busy).mockImplementationOnce(busy).mockImplementation(answers)
    const { result } = renderHook(() => useHandoff('document', `plan-${D}`))

    await pass(4_000)
    expect(result.current).toBeUndefined()

    await pass(6_100)
    expect(result.current).toEqual(expect.objectContaining({ state: 'found', object: expect.objectContaining({ appName: 'Leaf' }) }))
  })

  it('says busy, not failed, once the server stayed busy for a minute, and then asks no more', async () => {
    query.mockImplementation(busy)
    const { result } = renderHook(() => useHandoff('document', `plan-${D}`))

    await pass(55_000)
    expect(result.current).toBeUndefined()

    await pass(10_000)
    expect(result.current).toBe('busy')
    const asked = query.mock.calls.length
    await pass(60_000)
    expect(query).toHaveBeenCalledTimes(asked)
  })

  it('keeps the page while a read made for a changed app fails, and shows the file as it is once the relay answers (ANE-4)', async () => {
    query.mockImplementation(answers)
    const { result } = renderHook(() => useHandoff('document', `plan-${D}`))
    await pass(0)
    expect(result.current).toMatchObject({ state: 'found', object: { appName: 'Leaf' } })
    query.mockRejectedValue(new TypeError('Failed to fetch'))
    resolveForeign.mockRejectedValue(new TypeError('Failed to fetch'))
    act(() => sayAppsChanged())
    await pass(1000)
    expect(result.current).toMatchObject({ state: 'found', object: { appName: 'Leaf' } })
    query.mockImplementation(answers)
    resolveForeign.mockResolvedValue({ ref: 'r', unclaimed: true })
    await pass(60_000)
    expect(result.current).toMatchObject({ state: 'found', object: { unclaimed: true } })
  })

  it('says failed, not loading, on the way back to a page whose read is refused after another page failed', async () => {
    query.mockImplementation(answers)
    const { result, rerender } = renderHook(({ word }) => useHandoff(word, `plan-${D}`), { initialProps: { word: 'document' } })
    await pass(0)
    expect(result.current).toMatchObject({ state: 'found' })
    query.mockRejectedValue(new TypeError('Failed to fetch'))
    resolveForeign.mockRejectedValue(new TypeError('Failed to fetch'))
    rerender({ word: 'topic' })
    await pass(1000)
    expect(result.current).toBe('failed')
    rerender({ word: 'document' })
    await pass(1000)
    expect(result.current).toBe('failed')
  })

  it('still says failed at once when the relay refuses for another reason', async () => {
    query.mockImplementation(async () => {
      throw new Error('query failed: restricted: not a channel member')
    })
    const { result } = renderHook(() => useHandoff('document', `plan-${D}`))

    await pass(0)
    expect(result.current).toBe('failed')
    await pass(60_000)
    expect(query).toHaveBeenCalledTimes(1)
  })
})
