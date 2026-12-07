// @vitest-environment jsdom
/**
 * b716f91d: whether the relay compares (its NIP-11 says NIP-77) is what every catch-up of a reopen asks first. Kept on
 * the device, a reopen catches up at once instead of waiting 0.8–1.3 s for the document; a relay that stopped comparing
 * is believed on the next load.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const RELAY = 'wss://relay.example'
const COMPARES = { supported_nips: [1, 11, 77] }
const PLAIN = { supported_nips: [1, 11] }

/** A page load: the module afresh, with a NIP-11 read the test answers when it chooses. */
async function load() {
  vi.resetModules()
  const reopen = await import('./reopen')
  let answer!: (document: unknown) => void
  const read = vi.fn(() => new Promise<unknown>((resolve) => (answer = resolve)))
  reopen.setRelayInfo(RELAY, read)
  return { speaksNip77: reopen.speaksNip77, answer: (document: unknown) => answer(document), read }
}

/** What the promise has settled to once every queued microtask has run, with no timer: 'waiting' if it has not. */
async function settledYet<T>(promise: Promise<T>): Promise<T | 'waiting'> {
  let settled: { value: T } | undefined
  void promise.then((value) => (settled = { value }))
  for (let i = 0; i < 20; i++) await Promise.resolve()
  return settled ? settled.value : 'waiting'
}

describe('whether the relay compares, on a reopen', () => {
  beforeEach(() => localStorage.clear())

  it('waits for the relay to say so on a first load, then catches up at once on the next while it is read again', async () => {
    const first = await load()
    const asked = first.speaksNip77(RELAY)
    expect(await settledYet(asked)).toBe('waiting')
    first.answer(COMPARES)
    expect(await asked).toBe(true)

    const next = await load()
    expect(await settledYet(next.speaksNip77(RELAY))).toBe(true)
    expect(next.read).toHaveBeenCalledTimes(1)
  })

  it('believes a relay that stopped comparing from the load after it said so', async () => {
    const first = await load()
    const asked = first.speaksNip77(RELAY)
    first.answer(COMPARES)
    await asked

    const stopped = await load()
    const trusted = stopped.speaksNip77(RELAY)
    stopped.answer(PLAIN)
    expect(await trusted).toBe(true)

    const after = await load()
    const now = after.speaksNip77(RELAY)
    expect(await settledYet(now)).toBe('waiting')
    after.answer(PLAIN)
    expect(await now).toBe(false)
  })

  it('never trusts the kept answer for another relay', async () => {
    const first = await load()
    const asked = first.speaksNip77(RELAY)
    first.answer(COMPARES)
    await asked

    const next = await load()
    expect(await next.speaksNip77('wss://elsewhere.example')).toBe(false)
  })
})
