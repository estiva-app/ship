/**
 * An open tab follows the workspace's apps (ANE-4): what an app's changed manifest draws differently is drawn anew, with
 * no reload; a read that fails never takes a card off the screen; and Ship's own statuses are worded as its manifest says.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { SignedEvent } from '@estiva-app/protocol'

const APP = 'a'.repeat(64)
const SHIP = '88ac6aae1a874652ef05e2deba8c8a9526cda0c78e6b7d98b815cd0b5a710d13'
const D = 'f78c3b96-2a3b-4d92-910a-ac25aba672cd'
const CARD = `30852:${'b'.repeat(64)}:${D}`

const relay = vi.hoisted(() => ({
  stage: 'Lead',
  added: true,
  refuse: false,
  cancelled: 'Canceled' as unknown,
  asked: 0,
  push: [] as ((event: unknown) => void)[],
}))
const manifest = () =>
  ({
    id: `manifest-${relay.stage}`, sig: 's', pubkey: APP, kind: 31990, created_at: relay.stage === 'Lead' ? 1 : 2,
    tags: [['d', 'acme'], ['k', '30852'], ['web', 'https://acme.test/o/<bech32>', 'naddr'], ['urls', 'https://acme.test/customer/<slug>-<d>', '30852'], ['k', '30851'], ['urls', 'https://acme.test/ticket/<slug>-<d>', '30851']],
    content: JSON.stringify({ name: 'Acme', projections: { 30851: { title: { tag: 'title' } } } }),
  }) as unknown as SignedEvent
const own = () =>
  ({
    id: `ship-${JSON.stringify(relay.cancelled)}`, sig: 's', pubkey: SHIP, kind: 31990, created_at: relay.cancelled === 'Canceled' ? 1 : 2,
    tags: [['d', 'estiva-ship'], ['k', '30851']],
    content: JSON.stringify({
      name: 'Ship',
      vocabularies: { issueStatuses: [{ value: 'cancelled', label: relay.cancelled, colour: 'red', stage: 'done' }, { value: 'made-up', label: 'Made up' }] },
    }),
  }) as unknown as SignedEvent
const list = () =>
  ({
    id: `list-${relay.added}`, sig: 's', pubkey: 'f'.repeat(64), kind: 13534, created_at: relay.added ? 1 : 2, content: '',
    tags: [['member', SHIP, 'app'], ...(relay.added ? [['member', APP, 'app']] : [])],
  }) as unknown as SignedEvent

vi.mock('./liveWorkspace', () => ({
  getLiveClient: () => ({
    state: () => 'live',
    relay: {
      subscribe: (_filters: unknown, onEvent: (event: unknown) => void, options: { onEose: () => void }) => {
        relay.push.push(onEvent)
        options.onEose()
        return { close: () => { relay.push = relay.push.filter((each) => each !== onEvent) } }
      },
    },
  }),
}))
vi.mock('./store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./store')>()),
  relay: {
    query: async (filters: { kinds?: number[] }[]) => {
      const kinds = new Set(filters.flatMap((filter) => filter.kinds ?? []))
      return [...(kinds.has(31990) ? [manifest(), own()] : []), ...(kinds.has(13534) ? [list()] : [])]
    },
  },
}))
vi.mock('./foreign', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./foreign')>()),
  cardsFromCopy: async () => new Map(),
  resolveForeign: async (reference: string) => {
    relay.asked += 1
    if (relay.refuse) throw new Error('busy')
    return { ref: reference, address: reference, kind: 30852, slots: { title: { value: relay.added ? relay.stage : 'plain' } }, meta: [], actions: [], comments: [] }
  },
}))

type Loaded = {
  followApps: typeof import('./followApps').followApps
  useForeignObjects: typeof import('./useForeignObjects').useForeignObjects
  heldLinkWords: typeof import('./fileLinks').heldLinkWords
  loadLinkWords: typeof import('./fileLinks').loadLinkWords
  words: typeof import('@/nostr/statusWords')
}
let ship: Loaded
let stop = () => {}

const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const publish = (event: SignedEvent) => act(async () => { for (const each of relay.push) each(event) })
/** Every tab reads within 2.5 s of hearing a change. */
const HEARD_MS = 3_000
const REFERENCES = [CARD]
const drawn = () => renderHook(() => ship.useForeignObjects(REFERENCES)?.map((object) => object?.slots.title?.value))
const cancelled = () => ship.words.issueStatuses().find((status) => status.value === 'cancelled')!

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  Object.assign(relay, { stage: 'Lead', added: true, refuse: false, cancelled: 'Canceled', asked: 0, push: [] })
  ship = {
    ...(await import('./followApps')),
    ...(await import('./useForeignObjects')),
    ...(await import('./fileLinks')),
    words: await import('@/nostr/statusWords'),
  }
  ;(await import('./foreign')).forgetManifestsForTests()
})
afterEach(() => {
  stop()
  vi.useRealTimers()
})

describe('an app the workspace added', () => {
  it('publishes its manifest again: the card on screen says so with no reload', async () => {
    stop = ship.followApps()
    const { result } = drawn()
    await settle(100)
    expect(result.current).toEqual(['Lead'])
    relay.stage = 'Prospect'
    await publish(manifest())
    await settle(HEARD_MS)
    expect(result.current).toEqual(['Prospect'])
  })

  it('is removed: its card goes plain and its links lose its word', async () => {
    stop = ship.followApps()
    const { result } = drawn()
    void ship.loadLinkWords()
    await settle(100)
    expect(ship.heldLinkWords()?.byKind[30851]).toBe('ticket')
    relay.added = false
    await publish(list())
    await settle(HEARD_MS)
    expect(result.current).toEqual(['plain'])
    expect(ship.heldLinkWords()?.byKind[30851]).toBeUndefined()
  })

  it('is gone soon after the open when it was taken back while the tab was closed, which the first read cannot see', async () => {
    stop = ship.followApps()
    const { result } = drawn()
    void ship.loadLinkWords()
    await settle(100)
    // Nothing is heard: the change is older than what the tab listens for.
    relay.added = false
    await settle(60_000)
    expect(result.current).toEqual(['plain'])
    expect(ship.heldLinkWords()?.byKind[30851]).toBeUndefined()
  })

  it('keeps its card drawn while the relay refuses the read, and changes it once the relay answers', async () => {
    stop = ship.followApps()
    const { result } = drawn()
    await settle(100)
    relay.stage = 'Prospect'
    relay.refuse = true
    await publish(manifest())
    await settle(HEARD_MS)
    expect(result.current).toEqual(['Lead'])
    relay.refuse = false
    await settle(60_000)
    expect(result.current).toEqual(['Prospect'])
  })
})

describe('Ship’s own statuses', () => {
  it('are worded as its manifest says from the open, and anew when it is published again, in the colour and place they had', async () => {
    const before = ship.words.issueStatuses()
    expect(cancelled().label).toBe('Cancelled')
    stop = ship.followApps()
    await settle(100)
    expect(cancelled()).toEqual({ ...before.find((status) => status.value === 'cancelled'), label: 'Canceled' })
    expect(ship.words.issueStatuses().map((status) => status.value)).toEqual(before.map((status) => status.value))
    relay.cancelled = 'Dropped'
    await publish(own())
    await settle(HEARD_MS)
    expect(cancelled().label).toBe('Dropped')
  })

  it('keep this build’s word where the manifest has none to draw', async () => {
    relay.cancelled = '  '
    stop = ship.followApps()
    await settle(100)
    expect(cancelled().label).toBe('Cancelled')
  })
})
