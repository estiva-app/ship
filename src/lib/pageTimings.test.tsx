// @vitest-environment jsdom
/**
 * Ship's page-open timings, read at the wire: the body that would leave the
 * browser for Estiva ID names the kind of screen and how it was opened, and
 * none of the text planted in a title or the page address. The timer's own
 * rules (quiet spell, hidden tabs, allowance) are `@estiva-app/platform`'s,
 * tested there; here, which navigations in Ship start one.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JournalEntry } from '@/api/useJournal'

// The sign-in's own token handling is @estiva-app/identity's, tested there; here a signed-in QA-1.
vi.mock('@/config', () => ({
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-ship' },
  RELEASE: 'abc123',
  RELAY_URL: 'wss://estiva.estiva.app',
}))
const leaving = new Set<() => void>()
vi.mock('@/auth/estivaId', () => ({
  currentToken: () => ({ accessToken: 'qa-1-token' }),
  onLeavingForSignIn: (listener: () => void) => {
    leaving.add(listener)
    return () => leaving.delete(listener)
  },
}))

const PLANTED_TITLE = 'plantedtitle board offsite'
const PLANTED_SLUG = 'plantedslug-board-offsite'
const ISSUE = `/issue/${PLANTED_SLUG}-70a66624-a6d2-4ce9-968f-e5adc23e1ede`
const OTHER_ISSUE = `/issue/${PLANTED_SLUG}-two-9c69f247-be6a-4ae7-9703-71cb971f5f93`

let requests: Array<{ url: string; body: string }>
let stopTimings: () => void

/** MutationObserver callbacks and the token read are microtasks. */
async function flush() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

/** The page draws a loading placeholder in its main area, then the page itself. */
async function load(ms: number) {
  const main = document.createElement('main')
  main.innerHTML = '<div class="animate-pulse h-4"></div>'
  document.body.replaceChildren(main)
  await flush()
  vi.advanceTimersByTime(ms)
  main.innerHTML = `<h1>${PLANTED_TITLE}</h1>`
  await flush()
  vi.advanceTimersByTime(1000)
  await flush()
}

const bodies = () => requests.map((r) => JSON.parse(r.body))

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  requests = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: { body: string }) => {
      requests.push({ url, body: init.body })
      return new Response(null, { status: 202 })
    }),
  )
  window.history.replaceState({}, '', ISSUE)
  document.body.replaceChildren()
  const { startPageTimings } = await import('./pageTimings')
  stopTimings = startPageTimings()
  // This load drew no placeholder: it goes out as such, and the test starts clean.
  vi.advanceTimersByTime(5000)
  await flush()
  requests = []
})

afterEach(() => {
  cleanup()
  stopTimings()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Ship page-open timings', () => {
  it('times an issue opened by a click, named by kind of screen, with where the wait went and none of the planted text', async () => {
    const { navigateTo } = await import('@/router')
    navigateTo(OTHER_ISSUE)
    await load(700)
    // Nothing asked Estiva ID or the relay during this open, so all of it was Ship's own work.
    expect(bodies()).toEqual([
      {
        release: 'abc123',
        screen: 'issue',
        how: 'in-app',
        waitMs: 700,
        ready: 'placeholder-gone',
        spentSignInMs: 0,
        spentCodeMs: 0,
        spentCopyMs: 0,
        spentIdMs: 0,
        spentRelayMs: 0,
        spentWorkMs: 700,
        idAsks: 0,
        relayAsks: 0,
      },
    ])
    expect(requests[0]?.url).toBe('https://id.estiva.app/timing')
    expect(requests[0]?.body).not.toMatch(/planted|offsite|9c69f247/)
  })

  it('times the Issues page opened through go()', async () => {
    const { go } = await import('@/router')
    go({ name: 'issues' })
    await load(300)
    expect(bodies().map((b) => [b.screen, b.how])).toEqual([['issues', 'in-app']])
  })

  it('times a change of tab or view on the same page as an open inside the app, back to it included', async () => {
    const { navigateTo } = await import('@/router')
    navigateTo('/projects')
    await load(100)
    requests = []
    navigateTo('/projects?tab=all')
    await load(250)
    // Back, as the browser does it: the query changes, the path does not.
    window.history.replaceState({}, '', '/projects')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await load(150)
    expect(bodies().map((b) => [b.screen, b.how, b.waitMs, b.spentWorkMs])).toEqual([
      ['projects', 'in-app', 250, 250],
      ['projects', 'in-app', 150, 150],
    ])
  })

  it('times a filter the page keeps in its own state, and not a click on the filter already shown', async () => {
    const { ProjectJournal } = await import('@/components/JournalList')
    const entry: JournalEntry = {
      address: `30852:${'c'.repeat(64)}:1`,
      d: '1',
      author: 'c'.repeat(64),
      team: 'a78e60b1-a41f-48c9-bcb0-6ceacdee8c69',
      word: 'decision',
      title: 'One type, its word a field',
      status: 'accepted',
      about: '636ba7cd-9100-42cd-94c6-793eda3eb2fc',
      why: 'said in a Claude session',
      createdAt: 1_795_970_000,
    }
    render(<ProjectJournal read={{ state: 'ready', entries: [entry] }} isNew={() => false} onOpen={() => {}} nameOf={() => 'QA-1'} />)
    fireEvent.click(screen.getByRole('tab', { name: /All/ }))
    vi.advanceTimersByTime(5000)
    await flush()
    expect(requests).toEqual([])
    fireEvent.click(screen.getByRole('tab', { name: /Decided/ }))
    vi.advanceTimersByTime(5000)
    await flush()
    expect(bodies().map((b) => [b.screen, b.how])).toEqual([['issue', 'in-app']])
  })

  it('starts no timing for a redirect, nor for a link to a block on the same page', async () => {
    const { navigateTo, replace } = await import('@/router')
    navigateTo(`${ISSUE}#block-1`)
    await load(300)
    replace({ name: 'projects', tab: 'all' })
    await load(300)
    expect(requests).toEqual([])
  })

  it('counts a request already waiting when a move starts only from the move on, and not among its requests', async () => {
    const { waitingOn } = await import('@estiva-app/platform')
    const { navigateTo } = await import('@/router')
    const answered = waitingOn('relay')
    vi.advanceTimersByTime(500)
    navigateTo(OTHER_ISSUE)
    const main = document.createElement('main')
    main.innerHTML = '<div class="animate-pulse h-4"></div>'
    document.body.replaceChildren(main)
    await flush()
    vi.advanceTimersByTime(200)
    answered()
    const asked = waitingOn('relay')
    vi.advanceTimersByTime(100)
    asked()
    vi.advanceTimersByTime(400)
    main.innerHTML = `<h1>${PLANTED_TITLE}</h1>`
    await flush()
    vi.advanceTimersByTime(1000)
    await flush()
    // 200 ms of the old request inside the move, 100 ms of the new one, and only the new one counted.
    expect(bodies().map((b) => [b.waitMs, b.spentRelayMs, b.relayAsks, b.spentWorkMs])).toEqual([[700, 300, 1, 400]])
  })

  it("times the browser's own back button", async () => {
    const { navigateTo } = await import('@/router')
    navigateTo(OTHER_ISSUE)
    await load(100)
    navigateTo('/projects')
    await load(100)
    requests = []
    // Back, as the browser does it: the address changes, then a popstate the app did not send.
    window.history.replaceState({}, '', OTHER_ISSUE)
    window.dispatchEvent(new PopStateEvent('popstate'))
    await load(400)
    expect(bodies().map((b) => [b.screen, b.how, b.waitMs])).toEqual([['issue', 'in-app', 400]])
  })

  it('leaving for sign-in while a page loads sends nothing and keeps the open for the page the tab comes back to', async () => {
    sessionStorage.clear()
    const { navigateTo } = await import('@/router')
    navigateTo(OTHER_ISSUE)
    document.body.innerHTML = '<main><div class="animate-pulse"></div></main>'
    await flush()
    for (const leave of leaving) leave()
    vi.advanceTimersByTime(60_000)
    await flush()
    expect(requests).toEqual([])
    expect(JSON.parse(sessionStorage.getItem('estiva.pageTimer.carried') ?? 'null')).toMatchObject({ how: 'in-app' })
  })
})
