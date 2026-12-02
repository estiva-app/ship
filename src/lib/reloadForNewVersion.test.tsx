// @vitest-environment jsdom
/**
 * A tab on an old version that cannot fetch a part a deploy replaced reloads once (SHIP-T): the person gets the page
 * on the new version instead of "Something went wrong", and the doomed page sends no report. A part still missing
 * within a minute of that reload fails as before.
 */
import { Suspense, lazy } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ErrorBoundary } from '@estiva-app/ui'

vi.mock('@/config', () => ({
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-ship' },
  RELEASE: 'abc123',
}))
vi.mock('@/auth/estivaId', () => ({ currentToken: () => ({ accessToken: 'qa-1-token' }) }))

/** What Vite's preload helper dispatches when a dynamic import cannot be fetched. */
function partNotFetched(target: EventTarget): Event {
  const event = new Event('vite:preloadError', { cancelable: true })
  target.dispatchEvent(event)
  return event
}

function memoryStore() {
  const map = new Map<string, string>()
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) }
}

beforeEach(() => {
  vi.resetModules()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a part a deploy replaced', () => {
  it('reloads the tab once and keeps the import from failing; a second miss within the minute fails as before; after the minute it reloads again', async () => {
    const { reloadForNewVersion, RELOAD_AGAIN_AFTER_MS } = await import('./reloadForNewVersion')
    const target = new EventTarget() as unknown as Window
    const reload = vi.fn()
    let clock = 1_000_000
    const store = memoryStore()
    reloadForNewVersion({ target, store: () => store, now: () => clock, online: () => true, reload })

    expect(partNotFetched(target).defaultPrevented).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)

    // The new version still lacks it: a real fault, not an old tab. No loop.
    clock += RELOAD_AGAIN_AFTER_MS - 1
    expect(partNotFetched(target).defaultPrevented).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)

    clock += 1
    expect(partNotFetched(target).defaultPrevented).toBe(true)
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('starts, and fails as before, in a browser that blocks storage, so it cannot loop', async () => {
    const { reloadForNewVersion } = await import('./reloadForNewVersion')
    const target = new EventTarget() as unknown as Window
    const reload = vi.fn()
    const blocked = () => {
      throw new DOMException('denied', 'SecurityError')
    }
    expect(() => reloadForNewVersion({ target, store: blocked, online: () => true, reload })).not.toThrow()

    expect(partNotFetched(target).defaultPrevented).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('does not reload an offline tab into the browser’s “no internet” page: the part fails as before', async () => {
    const { reloadForNewVersion } = await import('./reloadForNewVersion')
    const target = new EventTarget() as unknown as Window
    const reload = vi.fn()
    let online = false
    const store = memoryStore()
    reloadForNewVersion({ target, store: () => store, online: () => online, reload })

    expect(partNotFetched(target).defaultPrevented).toBe(false)
    expect(reload).not.toHaveBeenCalled()

    // Back online, the next miss is an old tab again.
    online = true
    expect(partNotFetched(target).defaultPrevented).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('sends no crash report for the part that broke as the page reloads, and reports a crash again on a page that stayed', async () => {
    const reports: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: { body: string }) => {
        if (String(url).endsWith('/report')) reports.push(init.body)
        return new Response(null, { status: 202 })
      }),
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { startErrorReports } = await import('./errorReports')
    const { reloadForNewVersion, RELOAD_HOLDS_MS } = await import('./reloadForNewVersion')
    startErrorReports()
    const reload = vi.fn()
    const store = memoryStore()
    let reloadedAt = 0
    reloadForNewVersion({ store: () => store, online: () => true, reload: () => void (reload(), (reloadedAt = Date.now())) })

    // The Journal box's file is gone: Vite says so, the import then gives nothing, and the box breaks.
    const Box = lazy(async () => {
      partNotFetched(window)
      return undefined as unknown as { default: () => null }
    })
    render(
      <ErrorBoundary>
        <Suspense fallback={null}>
          <Box />
        </Suspense>
      </ErrorBoundary>,
    )
    await screen.findByText(/Something went wrong/)
    for (let i = 0; i < 5; i++) await Promise.resolve()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(reports).toEqual([])

    // The reload never happened (a "Leave site?" the person answered Stay): a crash after the hold is one a person sees.
    cleanup()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(reloadedAt + RELOAD_HOLDS_MS + 1)
    function Crash(): null {
      throw new Error('a real crash')
    }
    render(
      <ErrorBoundary>
        <Crash />
      </ErrorBoundary>,
    )
    for (let i = 0; i < 5; i++) await Promise.resolve()
    expect(reports).toHaveLength(1)
  })
})
