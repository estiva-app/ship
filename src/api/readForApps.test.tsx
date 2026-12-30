/**
 * The lists Ship reads once and keeps — a topic's documents, Related, a linked team's files, the link of a signal's page
 * — follow a changed app while they are open (ANE-4), and stay drawn while the read made for it is refused.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, renderHook } from '@testing-library/react'
import type { ForeignObject } from './foreign'

const relay = vi.hoisted(() => ({ noun: 'customer', refuse: false }))
const file = () => ({ ref: 'file', address: 'file', kind: 30852, noun: relay.noun, slots: { title: { value: 'Ana' } } })
const answer = async <T,>(value: () => T): Promise<T> => {
  if (relay.refuse) throw new Error('refused')
  return value()
}
vi.mock('./foreign', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./foreign')>()),
  readTopicDocuments: () => answer(() => [file()]),
  readRelated: () => answer(() => ({ files: [file()], inside: {}, counts: {} })),
  resolveForeign: (reference: string) => answer(() => ({ ref: reference, kind: 39000, openUrl: `https://acme.test/${relay.noun}/ana`, children: [file()] })),
}))

import { PageLink } from '@/components/PageLink'
import { sayAppsChanged } from './appsVersion'
import { useTopicDocuments } from './topics'
import { useFolderFiles } from './useFolderFiles'
import { useRelated } from './useRelated'

const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const nounOf = (files: unknown) => (Array.isArray(files) ? (files as { noun?: string }[])[0]?.noun : files)
const TEAM = { ref: 'team', kind: 39000 } as unknown as ForeignObject

const drawn: Record<string, () => () => unknown> = {
  'a topic’s documents': () => {
    const { result } = renderHook(() => useTopicDocuments('file').documents)
    return () => nounOf(result.current)
  },
  'a file’s Related': () => {
    const { result } = renderHook(() => useRelated('team', 'project'))
    return () => (typeof result.current === 'object' ? nounOf(result.current.files) : result.current)
  },
  'a linked team’s files': () => {
    const { result } = renderHook(() => useFolderFiles('team', TEAM))
    return () => nounOf(result.current.children)
  },
  'the link of a signal’s page': () => {
    const { container } = render(<PageLink address="file" title="Ana" />)
    return () => container.querySelector('a')?.getAttribute('href')?.split('/').at(-2)
  },
}

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(relay, { noun: 'customer', refuse: false })
  sayAppsChanged()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe.each(Object.entries(drawn))('%s', (_what, open) => {
  it('says what a changed app calls it, at once and with no reload', async () => {
    const now = open()
    await settle()
    expect(now()).toBe('customer')
    relay.noun = 'client'
    await act(async () => sayAppsChanged())
    await settle()
    expect(now()).toBe('client')
  })

  it('stays as it was while that read is refused, and follows once it is answered', async () => {
    const now = open()
    await settle()
    Object.assign(relay, { noun: 'client', refuse: true })
    await act(async () => sayAppsChanged())
    await settle(1_000)
    expect(now()).toBe('customer')
    relay.refuse = false
    await settle(60_000)
    expect(now()).toBe('client')
  })
})
