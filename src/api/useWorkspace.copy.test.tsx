/**
 * SPD-5 — a screen opened before is drawn from the copy on the device, whole, and the relay's first whole read
 * replaces it. The copy that cannot answer every read the screen needs draws nothing: the screen waits for the relay,
 * as it did before. What is under test is which state the page gets, and when; the copy's own reads are
 * `copyRelay.test.ts`'s and the platform's.
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./index', () => ({
  keepsCopy: true,
  loadFromCopy: vi.fn(),
  readThreadsFromCopy: vi.fn(),
  loadAllEvents: vi.fn(),
  loadOpened: vi.fn(),
  reloadFolders: vi.fn(),
  readThreads: vi.fn(),
  holdsThreads: () => true,
  foldWorkspace: (read: unknown) => read,
  rememberScreen: () => undefined,
  screenAt: () => undefined,
}))
vi.mock('./liveWorkspace', () => ({ useLiveWorkspace: () => ({ relayState: 'live', live: true }) }))

import type { WorkspaceEvents, WorkspaceState } from '../nostr/store'
import { loadAllEvents, loadFromCopy, loadOpened } from './index'
import { useWorkspace } from './useWorkspace'
import { REFRESH_MS } from '../lib/useRefresh'
import { RelayBusyError } from '@estiva-app/protocol'

type Read = WorkspaceState & WorkspaceEvents
const stateWith = (status: string): Read => ({ projects: [{ addr: 'p', status }], issues: [], activity: [], conversations: [], folders: ['f'] }) as unknown as Read
const statusOf = (state: WorkspaceState | null) => (state?.projects[0] as { status?: string } | undefined)?.status

function pending<T>() {
  let release!: (value: T) => void
  const promise = new Promise<T>((resolve) => {
    release = resolve
  })
  return { promise, release }
}

beforeEach(() => {
  vi.mocked(loadAllEvents).mockReset()
  vi.mocked(loadOpened).mockReset()
  vi.mocked(loadFromCopy).mockReset()
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a screen opened before, drawn from the copy on the device', () => {
  it('draws the copy’s workspace whole before the relay answers, then the relay’s, which replaces it', async () => {
    const relay = pending<Read>()
    vi.mocked(loadFromCopy).mockResolvedValue(stateWith('planned'))
    vi.mocked(loadAllEvents).mockReturnValue(relay.promise)

    const { result } = renderHook(() => useWorkspace())
    await waitFor(() => expect(statusOf(result.current.state)).toBe('planned'))
    expect(result.current.fromCopy).toBe(true)
    expect(result.current.partial).toBe(false)

    await act(async () => {
      relay.release(stateWith('in_progress'))
      await relay.promise
    })
    expect(statusOf(result.current.state)).toBe('in_progress')
    expect(result.current.fromCopy).toBe(false)
  })

  it('draws nothing from a copy that cannot answer every read, and the relay’s workspace when it lands', async () => {
    const relay = pending<Read>()
    vi.mocked(loadFromCopy).mockResolvedValue(null)
    vi.mocked(loadAllEvents).mockReturnValue(relay.promise)

    const { result } = renderHook(() => useWorkspace())
    await waitFor(() => expect(loadAllEvents).toHaveBeenCalled())
    expect(result.current.state).toBeNull()
    expect(result.current.fromCopy).toBe(false)

    await act(async () => {
      relay.release(stateWith('in_progress'))
      await relay.promise
    })
    expect(statusOf(result.current.state)).toBe('in_progress')
  })

  it('never puts the copy back over the relay’s workspace when the copy answers last', async () => {
    vi.useFakeTimers()
    const copy = pending<Read | null>()
    vi.mocked(loadFromCopy).mockReturnValue(copy.promise)
    vi.mocked(loadAllEvents).mockResolvedValue(stateWith('in_progress'))

    const { result } = renderHook(() => useWorkspace())
    // The copy is slow: the relay is asked anyway, after a short wait, and answers first.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    expect(statusOf(result.current.state)).toBe('in_progress')

    await act(async () => {
      copy.release(stateWith('planned'))
      await copy.promise
    })
    expect(statusOf(result.current.state)).toBe('in_progress')
    expect(result.current.fromCopy).toBe(false)
  })

  it('asks no read of the opened page’s own when the copy drew the whole screen', async () => {
    vi.mocked(loadFromCopy).mockResolvedValue(stateWith('planned'))
    vi.mocked(loadAllEvents).mockReturnValue(new Promise(() => {}))

    const { result } = renderHook(() => useWorkspace({ kind: 'project', d: 'p' }))
    await waitFor(() => expect(result.current.fromCopy).toBe(true))
    await waitFor(() => expect(loadAllEvents).toHaveBeenCalled())
    expect(loadOpened).not.toHaveBeenCalled()
  })

  it('asks the relay again when its first read was refused as busy, and replaces the copy with what it holds', async () => {
    // The socket is live and the copy names Folders, but no watch is open until a relay read has landed: without
    // the poll, a screen whose first read the relay was too busy for stayed on the copy until the tab was refocused.
    vi.useFakeTimers()
    vi.mocked(loadFromCopy).mockResolvedValue(stateWith('planned'))
    vi.mocked(loadAllEvents).mockRejectedValueOnce(new RelayBusyError(503)).mockResolvedValue(stateWith('in_progress'))
    const { result } = renderHook(() => useWorkspace())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    expect(statusOf(result.current.state)).toBe('planned')
    expect(result.current.fromCopy).toBe(true)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS)
    })
    expect(statusOf(result.current.state)).toBe('in_progress')
    expect(result.current.fromCopy).toBe(false)
  })
})
