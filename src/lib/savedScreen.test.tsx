// @vitest-environment jsdom
/**
 * What Ship decides about a screen as it was last seen: which screens, whose, and when it goes. How one is kept, shown
 * and gives way to the live screen is the shared package's, and tested there (LEAFO-5).
 */
import { memorySnapshotStorage } from '@estiva-app/platform'
import { savedScreenScript } from '@estiva-app/platform/saved-screen'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OWNER_KEY, clearDeviceCopy, openDeviceCopy, resetDeviceCopyForTest } from '../nostr/deviceCopy'
import { savedScreen } from './savedScreen'

const RELAY = 'https://relay.test'
const ME = 'a'.repeat(64)
const SOMEONE = 'b'.repeat(64)

/** The page at `path` shows `screen` until it is kept. */
async function seen(path: string, screen: string) {
  history.replaceState(null, '', path)
  document.head.innerHTML = '<link rel="stylesheet" href="/assets/index-abc.css">'
  document.body.innerHTML = `<div id="root"><nav>Sidebar</nav><main>${screen}</main></div>`
  const stop = savedScreen.keep()
  await vi.advanceTimersByTimeAsync(3_500)
  stop()
}

/** What a new tab at `path` shows before Ship's code has loaded. */
function opened(path: string): string | undefined {
  history.replaceState(null, '', path)
  document.body.innerHTML = '<div id="root"></div>'
  new Function(savedScreenScript('ship'))()
  return document.querySelector('#ship-picture main')?.textContent ?? undefined
}

describe('a Ship screen as it was last seen', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    resetDeviceCopyForTest(memorySnapshotStorage())
    localStorage.setItem('ship.estiva-id.token', JSON.stringify({ accessToken: 'at', refreshToken: 'rt', pubkey: ME, expiresAt: 0 }))
    localStorage.setItem(OWNER_KEY, `${RELAY}|${ME}`)
  })
  afterEach(() => {
    vi.useRealTimers()
    resetDeviceCopyForTest()
  })

  it('is on screen at once in the next tab, for every view', async () => {
    await seen('/projects', '<div data-surface="projects">Ship opens instantly</div>')
    await seen('/my-issues', '<div data-surface="my-issues">Fix the login</div>')
    expect(opened('/projects')).toBe('Ship opens instantly')
    expect(opened('/my-issues')).toBe('Fix the login')
  })

  it('is never the sign-in page or a page on its way to another app', async () => {
    await seen('/projects', '<div>Sign in with Estiva ID</div>')
    await seen('/o/abc', '<div data-surface="handoff">Opening Leaf</div>')
    expect(opened('/projects')).toBeUndefined()
    expect(opened('/o/abc')).toBeUndefined()
  })

  it('goes when another person’s copy opens on the device', async () => {
    await seen('/projects', '<div data-surface="projects">Ship opens instantly</div>')
    openDeviceCopy(RELAY, SOMEONE)
    localStorage.setItem(OWNER_KEY, `${RELAY}|${ME}`)
    expect(opened('/projects')).toBeUndefined()
  })

  it('goes with the copy at sign-out', async () => {
    await seen('/projects', '<div data-surface="projects">Ship opens instantly</div>')
    expect(opened('/projects')).toBe('Ship opens instantly')
    const cleared = clearDeviceCopy()
    await vi.advanceTimersByTimeAsync(1_000)
    await cleared
    localStorage.setItem(OWNER_KEY, `${RELAY}|${ME}`)
    expect(opened('/projects')).toBeUndefined()
  })
})
