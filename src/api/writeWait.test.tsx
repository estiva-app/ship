import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { resetRelayBudget } from '@/lib/relayBudget'
import { publishReadState } from './readStateSync'
import { signer, store } from './store'

const signedOut = vi.hoisted(() => ({ startingOver: false }))
vi.mock('@estiva-app/identity', async (original) => ({
  ...(await original<object>()),
  isStartingOver: () => signedOut.startingOver,
}))

/*
  SHI-69. 20 Nov, 19:51: a person past the relay's 300 requests a minute archived a project and Ship said "Not
  archived"; a save in the same second said "Not saved". The relay refuses such a write before taking it, and says
  how long to wait. Through Ship's own relay, the write now waits that long and is sent again; while it waits,
  leaving the page asks first (Miky, SHI-69 kickoff, 1 Dec).
*/

const TEAM = '4b1c6c1e-2f3a-4d5e-8f90-1a2b3c4d5e6f'
const ARCHIVE = { folder: TEAM, channel: TEAM, archived: true }
const QUOTA = JSON.stringify({ error: 'rate-limited: quota exceeded; retry in 12s' })
const TAKEN = JSON.stringify({ accepted: true, event_id: 'e1' })

/** The relay: `answers` to each POST /events in turn (the last repeats); the events sent, in order. */
function relayAnswering(answers: { status: number; body: string }[]) {
  const sent: { kind: number; id: string; body: string }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: { body: string }) => {
      if (!String(url).endsWith('/events')) return new Response('[]', { status: 200 })
      const answer = answers[Math.min(sent.length, answers.length - 1)]
      const event = JSON.parse(init.body) as { kind: number; id: string }
      sent.push({ kind: event.kind, id: event.id, body: init.body })
      return new Response(answer.body, { status: answer.status })
    }),
  )
  return sent
}

/** Whether leaving the page now would ask first. */
function leavingAsks(): boolean {
  const leave = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(leave)
  return leave.defaultPrevented
}

/** Moves the clock until `promise` settles. */
async function settled<T>(promise: Promise<T>): Promise<T> {
  let done = false
  void promise.finally(() => {
    done = true
  }).catch(() => {})
  for (let i = 0; i < 200 && !done; i++) await vi.advanceTimersByTimeAsync(1_000)
  return promise
}

describe('a change past the per-minute limit', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetRelayBudget()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('waits the time the relay names and goes through, sending the same archive again', async () => {
    const sent = relayAnswering([{ status: 429, body: QUOTA }, { status: 200, body: TAKEN }])
    const result = await settled(store.archiveFolder(ARCHIVE))
    expect(result.ok).toBe(true)
    expect(sent).toHaveLength(2)
    expect(sent[1].body).toBe(sent[0].body)
  })

  it('asks before the page is left while it waits, and not once it is through', async () => {
    relayAnswering([{ status: 429, body: QUOTA }, { status: 200, body: TAKEN }])
    const archive = store.archiveFolder(ARCHIVE)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(leavingAsks()).toBe(true)
    expect((await settled(archive)).ok).toBe(true)
    expect(leavingAsks()).toBe(false)
  })

  it('does not ask when the page goes because somebody signed out, where Cancel would keep it', async () => {
    relayAnswering([{ status: 429, body: QUOTA }, { status: 200, body: TAKEN }])
    const archive = store.archiveFolder(ARCHIVE)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(leavingAsks()).toBe(true)
    signedOut.startingOver = true
    onTestFinished(() => void (signedOut.startingOver = false))
    expect(leavingAsks()).toBe(false)
    await settled(archive)
  })

  it('gives up after a little over a minute and hands the refusal to the screen, which says it as before', async () => {
    const sent = relayAnswering([{ status: 429, body: QUOTA }])
    const result = await settled(store.archiveFolder(ARCHIVE))
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/^rate-limited:/)
    expect(sent.length).toBeGreaterThan(1)
    expect(leavingAsks()).toBe(false)
  })

  it("Ship's own read-state write waits too, but never holds the person on the page", async () => {
    const sent = relayAnswering([{ status: 429, body: QUOTA }, { status: 200, body: TAKEN }])
    // The read-state queue's publish, as readStateSync hands it to the relay.
    const slot = await signer.sign({ pubkey: signer.pubkey, kind: 30078, created_at: 1, tags: [['d', 'read-state']], content: '' })
    const publish = publishReadState(slot)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(leavingAsks()).toBe(false)
    expect((await settled(publish)).ok).toBe(true)
    expect(sent).toHaveLength(2)
  })

  it('stops asking before the page is left once a wait ends with the resend failing to reach the relay', async () => {
    let asks = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (!String(url).endsWith('/events')) return new Response('[]', { status: 200 })
        if (asks++ === 0) return new Response(QUOTA, { status: 429 })
        throw new TypeError('Failed to fetch')
      }),
    )
    const archive = store.archiveFolder(ARCHIVE)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(leavingAsks()).toBe(true)
    await settled(archive).catch(() => {})
    expect(leavingAsks()).toBe(false)
  })

  it("a change made while the read-state write waits is held behind it, and leaving asks until both are through", async () => {
    const sent = relayAnswering([{ status: 429, body: QUOTA }, { status: 200, body: TAKEN }])
    const slot = await signer.sign({ pubkey: signer.pubkey, kind: 30078, created_at: 1, tags: [['d', 'read-state']], content: '' })
    const reading = publishReadState(slot)
    await vi.advanceTimersByTimeAsync(1_000)
    const archive = store.archiveFolder(ARCHIVE)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(leavingAsks()).toBe(true)
    expect((await settled(archive)).ok).toBe(true)
    await settled(reading)
    // The read-state write, its resend after the wait, and only then the archive.
    expect(sent.map((e) => e.kind === 30078)).toEqual([true, true, false])
    expect(leavingAsks()).toBe(false)
  })
})
