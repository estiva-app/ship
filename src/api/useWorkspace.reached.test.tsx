import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/*
  SHI-72: a server not reached for a moment under a page already drawn (Katerina's open topic page, 24 Nov). The
  poll's real timer, with the socket live, as `useWorkspace.poll.test.tsx` runs it: live, nothing polls by itself.
*/
vi.mock('./index', () => ({
  keepsCopy: false,
  loadFromCopy: vi.fn(),
  readThreadsFromCopy: vi.fn(),
  loadAllEvents: vi.fn(),
  loadOpened: vi.fn(),
  reloadFolders: vi.fn(),
  readThreads: vi.fn(),
  holdsThreads: () => true,
  foldWorkspace: (read: unknown) => read,
}))
vi.mock('./liveWorkspace', () => ({ useLiveWorkspace: () => ({ relayState: 'live', live: true }) }))

import { loadAllEvents } from './index'
import { REFRESH_MS } from '../lib/useRefresh'
import { resetRelayBudget } from '../lib/relayBudget'
import { useWorkspace } from './useWorkspace'

const FOLDER = '11111111-1111-4111-8111-111111111111'
const workspace = (projects: number) => ({
  projects: Array.from({ length: projects }, (_, i) => ({ addr: `p${i}`, status: 'todo' })),
  issues: [],
  activity: [],
  conversations: [],
  folders: [FOLDER],
})

/** What a browser throws for a request that never reached the server: offline, a dropped wifi, a waking laptop. */
const notReached = async (): Promise<never> => {
  throw new TypeError('Failed to fetch')
}

async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(loadAllEvents).mockReset()
})
afterEach(() => {
  resetRelayBudget()
  vi.useRealTimers()
})

describe('useWorkspace — the server not reached for a moment (SHI-72)', () => {
  it('keeps a drawn page as it was with no error, and draws the next read once the server answers again', async () => {
    vi.mocked(loadAllEvents)
      .mockResolvedValueOnce(workspace(1) as never)
      .mockImplementationOnce(notReached)
      .mockResolvedValue(workspace(2) as never)

    const { result } = renderHook(() => useWorkspace())
    await tick(0)
    expect(result.current.state?.projects).toHaveLength(1)

    // The tab is looked at again (focus) while the connection is down.
    await act(async () => {
      await result.current.refresh()
    })
    expect(result.current.error).toBeNull()
    expect(result.current.state?.projects).toHaveLength(1)

    // With the socket live nothing used to ask again; now the next tick does, and the page is current.
    await tick(REFRESH_MS + 100)
    expect(result.current.state?.projects).toHaveLength(2)
    expect(result.current.error).toBeNull()
  })

  it('keeps a drawn page as it was when the signer on the device did not answer (PEEKS-26)', async () => {
    vi.mocked(loadAllEvents)
      .mockResolvedValueOnce(workspace(1) as never)
      .mockRejectedValueOnce(Object.assign(new Error('Estiva ID did not answer. Try again.'), { name: 'SignerNoAnswer' }))
      .mockResolvedValue(workspace(2) as never)

    const { result } = renderHook(() => useWorkspace())
    await tick(0)
    await act(async () => {
      await result.current.refresh()
    })
    expect(result.current.error).toBeNull()
    expect(result.current.state?.projects).toHaveLength(1)

    await tick(REFRESH_MS + 100)
    expect(result.current.state?.projects).toHaveLength(2)
  })

  it('takes the failure down while "Try again" reads a page that never drew (PEEKS-26)', async () => {
    let land: (read: unknown) => void = () => {}
    vi.mocked(loadAllEvents)
      .mockRejectedValueOnce(Object.assign(new Error('Estiva ID did not answer. Try again.'), { name: 'SignerNoAnswer' }))
      .mockImplementation(() => new Promise((resolve) => (land = resolve as never)))

    const { result } = renderHook(() => useWorkspace())
    await tick(0)
    expect(result.current.error).not.toBeNull()

    act(() => void result.current.refresh())
    expect(result.current.error).toBeNull()
    await act(async () => land(workspace(1)))
    expect(result.current.state?.projects).toHaveLength(1)
  })

  it('asks at once when the browser says it is back online', async () => {
    vi.mocked(loadAllEvents)
      .mockResolvedValueOnce(workspace(1) as never)
      .mockImplementationOnce(notReached)
      .mockResolvedValue(workspace(2) as never)

    const { result } = renderHook(() => useWorkspace())
    await tick(0)
    await act(async () => {
      await result.current.refresh()
    })

    await act(async () => {
      window.dispatchEvent(new Event('online'))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(result.current.state?.projects).toHaveLength(2)
  })

  it('still says it could not load when nothing was drawn yet', async () => {
    vi.mocked(loadAllEvents).mockImplementation(notReached)

    const { result } = renderHook(() => useWorkspace())
    await tick(0)
    expect(result.current.state).toBeNull()
    expect(result.current.error).toBe('Failed to fetch')
  })

  it('still says a drawn page could not be read when the relay answered with a failure', async () => {
    vi.mocked(loadAllEvents)
      .mockResolvedValueOnce(workspace(1) as never)
      .mockRejectedValue(new Error('internal'))

    const { result } = renderHook(() => useWorkspace())
    await tick(0)
    await act(async () => {
      await result.current.refresh()
    })
    expect(result.current.error).toBe('internal')
  })
})
