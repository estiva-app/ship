import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REFRESH_MS } from '@/lib/useRefresh'
import { resetRelayBudget } from '@/lib/relayBudget'
import type { ReactNode } from 'react'
import { DrawnFromCopy } from '@/pages/useHeldPick'
import type { ForeignObject } from './foreign'

const resolveForeign = vi.fn<(reference: string) => Promise<ForeignObject | null>>()
const cardsFromCopy = vi.fn<(references: readonly string[]) => Promise<Map<string, ForeignObject>>>()
// Which cards from the copy are in a team the person has left: here, any card titled 'left team'.
const copyCardOnceLive = (object: ForeignObject) => ((object as unknown as { title: string }).title === 'left team' ? undefined : object)
vi.mock('@/api/foreign', () => ({ resolveForeign: (r: string) => resolveForeign(r), cardsFromCopy: (refs: readonly string[]) => cardsFromCopy(refs), copyCardOnceLive: (o: ForeignObject) => copyCardOnceLive(o) }))

const { useForeignObjects } = await import('./useForeignObjects')

const card = (ref: string, title: string) => ({ ref, title }) as unknown as ForeignObject

beforeEach(() => {
  vi.useFakeTimers()
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  resetRelayBudget()
  resolveForeign.mockReset()
  cardsFromCopy.mockReset()
  cardsFromCopy.mockResolvedValue(new Map())
})

afterEach(() => {
  vi.useRealTimers()
})

/** Let the resolve's promise chain settle inside `act`. */
const settle = () => act(async () => {})

describe('useForeignObjects — a refresh never puts a card back to its skeleton (PER-6)', () => {
  it('keeps the resolved cards on screen while a refresh is in flight', async () => {
    resolveForeign.mockImplementation(async (r) => card(r, 'first'))
    const seen: unknown[] = []
    const { result } = renderHook(() => {
      const objects = useForeignObjects(['nostr:a', 'nostr:b'])
      seen.push(objects)
      return objects
    })
    await settle()
    expect(result.current?.map((o) => (o as unknown as { title: string }).title)).toEqual(['first', 'first'])

    // The refresh hangs, so anything drawn meanwhile is what the tick left behind.
    let answer!: () => void
    resolveForeign.mockImplementation((r) => new Promise((done) => (answer = () => done(card(r, 'second')))))
    seen.length = 0
    await act(async () => {
      vi.advanceTimersByTime(REFRESH_MS)
    })
    expect(resolveForeign).toHaveBeenCalledTimes(4)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen).not.toContain(undefined)

    await act(async () => answer())
    expect(seen).not.toContain(undefined)
  })

  it('keeps a card whose refresh throws, and draws a first-read throw as nothing', async () => {
    resolveForeign.mockImplementation(async (r) => {
      if (r === 'nostr:b') throw new Error('refused')
      return card(r, 'held')
    })
    const { result } = renderHook(() => useForeignObjects(['nostr:a', 'nostr:b']))
    await settle()
    expect(result.current?.[1]).toBeNull()

    resolveForeign.mockImplementation(async () => {
      throw new Error('rate-limited')
    })
    await act(async () => {
      vi.advanceTimersByTime(REFRESH_MS)
    })
    await settle()
    expect((result.current?.[0] as unknown as { title: string }).title).toBe('held')
    expect(result.current?.[1]).toBeNull()
  })

  it('does blank when the references themselves change — what is held is somebody else’s', async () => {
    resolveForeign.mockImplementation(async (r) => card(r, r))
    const { result, rerender } = renderHook(({ refs }) => useForeignObjects(refs), {
      initialProps: { refs: ['nostr:a'] },
    })
    await settle()
    expect(result.current).toHaveLength(1)

    resolveForeign.mockImplementation(() => new Promise(() => {}))
    rerender({ refs: ['nostr:c'] })
    expect(result.current).toBeUndefined()
  })

  it('keeps what a grown set shares with the old one, and only the new reference waits (OPT-18)', async () => {
    resolveForeign.mockImplementation(async (r) => card(r, r))
    const { result, rerender } = renderHook(({ refs }) => useForeignObjects(refs), {
      initialProps: { refs: ['nostr:a'] },
    })
    await settle()

    resolveForeign.mockImplementation(() => new Promise(() => {}))
    rerender({ refs: ['nostr:a', 'nostr:b'] })
    expect((result.current?.[0] as unknown as { title: string }).title).toBe('nostr:a')
    expect(result.current?.[1]).toBeUndefined()
  })
})

const titles = (objects: (ForeignObject | null | undefined)[] | undefined) => objects?.map((o) => (o ? (o as unknown as { title: string }).title : o))
/** Rendered while the screen is drawn from the copy (a reopen, before the relay's first whole read), or after it. */
const drawn = (fromCopy: boolean) => ({ wrapper: ({ children }: { children: ReactNode }) => <DrawnFromCopy.Provider value={fromCopy}>{children}</DrawnFromCopy.Provider> })

describe('useForeignObjects — a reopened conversation draws its links from the copy on the device (8f26f67d)', () => {
  it('shows the copy’s card while the relay is asked, then the relay’s answer in its place', async () => {
    let answer!: () => void
    resolveForeign.mockImplementation((r) => new Promise((done) => (answer = () => done(card(r, 'live')))))
    cardsFromCopy.mockResolvedValue(new Map([['nostr:a', card('nostr:a', 'as last seen')]]))
    const { result } = renderHook(() => useForeignObjects(['nostr:a']), drawn(true))
    await settle()
    expect(titles(result.current)).toEqual(['as last seen'])

    await act(async () => answer())
    expect(titles(result.current)).toEqual(['live'])
  })

  it('leaves a link the copy holds nothing for waiting, and never says "nothing" from the copy', async () => {
    resolveForeign.mockImplementation(() => new Promise(() => {}))
    cardsFromCopy.mockResolvedValue(new Map([['nostr:a', card('nostr:a', 'as last seen')]]))
    const { result } = renderHook(() => useForeignObjects(['nostr:a', 'nostr:b']), drawn(true))
    await settle()
    expect(titles(result.current)).toEqual(['as last seen', undefined])
  })

  it('once the screen is live, a link waits for the relay: a team left since never shows from the copy', async () => {
    resolveForeign.mockImplementation(() => new Promise(() => {}))
    cardsFromCopy.mockResolvedValue(new Map([['nostr:a', card('nostr:a', 'as last seen')]]))
    const { result } = renderHook(() => useForeignObjects(['nostr:a']), drawn(false))
    await settle()
    expect(result.current).toBeUndefined()
  })

  it('a failed relay read does not leave the copy’s card up', async () => {
    let fail!: () => void
    resolveForeign.mockImplementation(() => new Promise((_, reject) => (fail = () => reject(new Error('429')))))
    cardsFromCopy.mockResolvedValue(new Map([['nostr:a', card('nostr:a', 'as last seen')]]))
    const { result } = renderHook(() => useForeignObjects(['nostr:a']), drawn(true))
    await settle()
    await act(async () => fail())
    expect(titles(result.current)).toEqual([null])
  })

  it('keeps the copy’s card when the set of links changes and the screen goes live, until the relay answers for it', async () => {
    const asked = new Map<string, (object: ForeignObject | null) => void>()
    resolveForeign.mockImplementation((r) => new Promise((done) => asked.set(r, done)))
    cardsFromCopy.mockResolvedValue(new Map([['nostr:a', card('nostr:a', 'as last seen')]]))
    let fromCopy = true
    const { result, rerender } = renderHook(({ refs }) => useForeignObjects(refs), {
      initialProps: { refs: ['nostr:a'] },
      wrapper: ({ children }: { children: ReactNode }) => <DrawnFromCopy.Provider value={fromCopy}>{children}</DrawnFromCopy.Provider>,
    })
    await settle()
    expect(titles(result.current)).toEqual(['as last seen'])

    // The live conversation lands with one more link: the drawn chip stays, only the new one waits.
    fromCopy = false
    rerender({ refs: ['nostr:a', 'nostr:b'] })
    await settle()
    expect(titles(result.current)).toEqual(['as last seen', undefined])

    await act(async () => asked.get('nostr:a')!(card('nostr:a', 'live')))
    await act(async () => asked.get('nostr:b')!(card('nostr:b', 'live b')))
    expect(titles(result.current)).toEqual(['live', 'live b'])
  })

  it('once the screen is live, a card from the copy in a team the person has left drops at once, and the others stay', async () => {
    resolveForeign.mockImplementation(() => new Promise(() => {}))
    cardsFromCopy.mockResolvedValue(new Map([['nostr:a', card('nostr:a', 'as last seen')], ['nostr:b', card('nostr:b', 'left team')]]))
    let fromCopy = true
    const { result, rerender } = renderHook(() => useForeignObjects(['nostr:a', 'nostr:b']), {
      wrapper: ({ children }: { children: ReactNode }) => <DrawnFromCopy.Provider value={fromCopy}>{children}</DrawnFromCopy.Provider>,
    })
    await settle()
    expect(titles(result.current)).toEqual(['as last seen', 'left team'])

    fromCopy = false
    rerender()
    expect(titles(result.current)).toEqual(['as last seen', undefined])
  })

  it('replaces the copy’s card as soon as the relay answers for that link, while another link still waits', async () => {
    const asked = new Map<string, (object: ForeignObject | null) => void>()
    resolveForeign.mockImplementation((r) => new Promise((done) => asked.set(r, done)))
    cardsFromCopy.mockResolvedValue(new Map([['nostr:a', card('nostr:a', 'as last seen')]]))
    const { result } = renderHook(() => useForeignObjects(['nostr:a', 'nostr:b']), drawn(true))
    await settle()
    expect(titles(result.current)).toEqual(['as last seen', undefined])

    // The person has lost access to a: the relay says so while b is still on its way.
    await act(async () => asked.get('nostr:a')!(null))
    expect(titles(result.current)).toEqual([null, undefined])
  })

  it('a failed relay read after the set changed does not leave the copy’s card up', async () => {
    const asked = new Map<string, (error: Error) => void>()
    resolveForeign.mockImplementation((r) => new Promise((_, fail) => asked.set(r, fail)))
    cardsFromCopy.mockResolvedValue(new Map([['nostr:a', card('nostr:a', 'as last seen')]]))
    let fromCopy = true
    const { result, rerender } = renderHook(({ refs }) => useForeignObjects(refs), {
      initialProps: { refs: ['nostr:a'] },
      wrapper: ({ children }: { children: ReactNode }) => <DrawnFromCopy.Provider value={fromCopy}>{children}</DrawnFromCopy.Provider>,
    })
    await settle()
    fromCopy = false
    rerender({ refs: ['nostr:a', 'nostr:b'] })
    await settle()
    await act(async () => {
      asked.get('nostr:a')!(new Error('429'))
      asked.get('nostr:b')!(new Error('429'))
    })
    expect(titles(result.current)).toEqual([null, null])
  })

  it('never puts the copy’s card over an answer the relay already gave', async () => {
    resolveForeign.mockImplementation(async (r) => card(r, 'live'))
    let fromCopy!: () => void
    cardsFromCopy.mockImplementation(() => new Promise((done) => (fromCopy = () => done(new Map([['nostr:a', card('nostr:a', 'as last seen')]])))))
    const { result } = renderHook(() => useForeignObjects(['nostr:a']), drawn(true))
    await settle()
    expect(titles(result.current)).toEqual(['live'])

    await act(async () => fromCopy?.())
    expect(titles(result.current)).toEqual(['live'])
  })
})
