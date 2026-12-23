/**
 * A reopen of Ship catches up with the relay from the copy on the device, downloading only what changed (SPD-6): what
 * goes on the wire (HTTP `/query`, NIP-77 comparisons on the socket) and what the screen's read gets back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memorySnapshotStorage } from '@estiva-app/platform'
import { secretKeySigner, type ReconcileOutcome, type SignedEvent } from '@estiva-app/protocol'

const ME = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const RELAY = 'https://relay.test'
const TEAM = 'team-1'

vi.mock('../auth/estivaId', () => ({ currentToken: () => ({ pubkey: ME, accessToken: 't' }) }))

/** What the relay holds now, and what reads it saw. */
let onRelay: SignedEvent[] = []
let asked: Record<string, unknown>[][] = []
let compared: Record<string, unknown>[] = []
/** Files deleted on the relay: left out of a page after its limit is counted, as buzz's list read does. */
let deleted = new Set<string>()
/** The relay refuses every comparison, as it does a person with too many open at once. */
let refuse = false
let speaksNip77 = true

function tagOf(event: SignedEvent, name: string): string | undefined {
  return event.tags.find((tag) => tag[0] === name)?.[1]
}
function matches(filter: Record<string, unknown>, event: SignedEvent): boolean {
  if (Array.isArray(filter.kinds) && !(filter.kinds as number[]).includes(event.kind)) return false
  if (Array.isArray(filter.authors) && !(filter.authors as string[]).includes(event.pubkey)) return false
  for (const name of ['d', 'h']) {
    const want = filter[`#${name}`]
    // Any tag of that name, as the relay matches.
    if (Array.isArray(want) && !event.tags.some((tag) => tag[0] === name && (want as string[]).includes(tag[1] ?? ''))) return false
  }
  if (typeof filter.since === 'number' && event.created_at < filter.since) return false
  if (typeof filter.until === 'number' && event.created_at > filter.until) return false
  return true
}
/** The relay leaves a team's events out for a person its newest roster does not name. */
function readable(event: SignedEvent): boolean {
  const team = tagOf(event, 'h')
  if (!team || event.kind === 39002) return true
  const roster = onRelay.filter((e) => e.kind === 39002 && tagOf(e, 'd') === team).sort((a, b) => b.created_at - a.created_at)[0]
  return !!roster?.tags.some((tag) => tag[0] === 'p' && tag[1] === ME)
}
function answer(filters: Record<string, unknown>[]): SignedEvent[] {
  const out = new Map<string, SignedEvent>()
  for (const filter of filters) {
    if (Array.isArray(filter.ids)) for (const e of onRelay) if ((filter.ids as string[]).includes(e.id) && readable(e) && !deleted.has(e.id)) out.set(e.id, e)
    if (Array.isArray(filter.ids)) continue
    const found = onRelay.filter((e) => readable(e) && matches(filter, e)).sort((a, b) => b.created_at - a.created_at)
    for (const e of typeof filter.limit === 'number' ? found.slice(0, filter.limit) : found) if (!deleted.has(e.id)) out.set(e.id, e)
  }
  return [...out.values()]
}

vi.mock('./liveWorkspace', () => ({
  getLiveClient: () => ({
    state: () => 'live',
    onState: () => () => {},
    relay: {
      reconcile: async (filter: Record<string, unknown>, held: readonly { id: string }[]): Promise<ReconcileOutcome> => {
        compared.push(filter)
        if (refuse) return { ok: false, reason: 'refused', message: 'rate-limited: too many concurrent requests' }
        const there = new Set(answer([filter]).map((e) => e.id))
        const holds = new Set(held.map((h) => h.id))
        return { ok: true, need: [...there].filter((id) => !holds.has(id)), have: [...holds].filter((id) => !there.has(id)) }
      },
    },
  }),
}))

const page = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => page.get(key) ?? null,
  setItem: (key: string, value: string) => void page.set(key, value),
  removeItem: (key: string) => void page.delete(key),
})

let ids = 0
function event(kind: number, tags: string[][], created_at: number, pubkey = ME): SignedEvent {
  return { id: (++ids).toString(16).padStart(64, '0'), kind, pubkey, created_at, tags, content: '', sig: '0'.repeat(128) }
}
const roster = (at: number, ...members: string[]) => event(39002, [['d', TEAM], ...members.map((p) => ['p', p])], at)

const NOW = 1_800_000_000
const teamIssues = { kinds: [30851], '#h': [TEAM] }

/** A page load of Ship: its relay, its copy and its catch-up, as `store.ts` wires them. */
async function pageLoad(storage: ReturnType<typeof memorySnapshotStorage>) {
  vi.resetModules()
  const { openDeviceCopy, keepRelayAnswer, keepWholeList } = await import('../nostr/deviceCopy')
  const deviceCopy = await import('../nostr/deviceCopy')
  deviceCopy.resetDeviceCopyForTest(storage)
  const { ListReadRelay } = await import('../nostr/listReadRelay')
  const { setRelayInfo } = await import('../nostr/reopen')
  const { catchUpFromCopy, noteAnswered } = await import('./catchUp')
  const relay = new ListReadRelay(RELAY, secretKeySigner('1'.repeat(64)))
  openDeviceCopy(RELAY, ME)
  relay.onAnswer = (filters, events, askedAt) => {
    keepRelayAnswer(filters, events, askedAt)
    noteAnswered(RELAY, ME, filters)
  }
  relay.onWhole = keepWholeList
  setRelayInfo(RELAY, () => relay.info())
  relay.catchUp = (filters, plain) => catchUpFromCopy(RELAY, filters, plain)
  return relay
}
/** Long enough for the copy to keep the answers and save, and for the times to be written beside it. */
const settle = () => vi.advanceTimersByTimeAsync(12_000)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW * 1000)
  onRelay = []
  asked = []
  compared = []
  deleted = new Set()
  refuse = false
  speaksNip77 = true
  page.clear()
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === 'GET') return new Response(JSON.stringify(speaksNip77 ? { supported_nips: [1, 77] } : { supported_nips: [1] }), { status: 200 })
    const filters = JSON.parse(init!.body!) as Record<string, unknown>[]
    asked.push(filters)
    return new Response(JSON.stringify(answer(filters)), { status: 200 })
  })
})
afterEach(() => {
  vi.useRealTimers()
})

/** The first open of a team's issues, a reload an hour later, and what the relay holds by then. */
async function reopenedAfter(change: () => void) {
  const storage = memorySnapshotStorage()
  const before = Array.from({ length: 20 }, (_, i) => event(30851, [['d', `i${i}`], ['h', TEAM]], NOW - 20_000 + i))
  onRelay.push(roster(NOW - 30_000, ME), ...before)
  const first = await pageLoad(storage)
  await first.query([teamIssues])
  await settle()
  vi.setSystemTime((NOW + 3_600) * 1000)
  change()
  asked = []
  compared = []
  const relay = await pageLoad(storage)
  return { relay, before }
}

describe('a reopen of Ship catches up from the copy (SPD-6)', () => {
  it("asks a team's issues only for what is new since the last visit, and answers every issue with the one made meanwhile", async () => {
    let made!: SignedEvent
    const { relay, before } = await reopenedAfter(() => onRelay.push((made = event(30851, [['d', 'new'], ['h', TEAM]], NOW + 3_000, OTHER))))

    const got = await relay.query([teamIssues])

    // The roster first (asked whole: this copy never held it); then the issues asked from the last whole answer, less
    // the relay's half hour.
    expect(asked).toEqual([[{ kinds: [39002], '#d': [TEAM] }], [{ ...teamIssues, since: NOW - 1_800 }]])
    expect(compared).toEqual([])
    expect(got.map((e) => e.id).sort()).toEqual([...before, made].map((e) => e.id).sort())

    // The comparison after finds what the screen already shows: it does not read again.
    const { subscribeCaughtUpLater } = await import('./caughtUpLater')
    const reread = vi.fn()
    subscribeCaughtUpLater(reread)
    await vi.advanceTimersByTimeAsync(25_000)
    expect(compared).toContainEqual(teamIssues)
    expect(reread).not.toHaveBeenCalled()
  })

  it("catches up a team's issues a screen asks while another read pages to its end, not only when nothing pages", async () => {
    const { relay } = await reopenedAfter(() => {})
    // A read the catch-up cannot answer whole (a window), paged by `queryAll` and held at its first page.
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const relayAnswers = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.body?.includes('"since":1,')) await held
      return relayAnswers(url, init as never)
    })
    const paging = relay.queryAll([{ kinds: [1], since: 1 }])
    await vi.advanceTimersByTimeAsync(0)
    asked = []

    try {
      await relay.query([teamIssues])

      expect(asked.flat()).not.toContainEqual(teamIssues)
      expect(asked.flat()).toContainEqual({ ...teamIssues, since: NOW - 1_800 })
    } finally {
      release()
      await paging
    }
  })

  it("asks a queryAll's own pages plainly, as the relay cuts them back per filter, even of questions the copy holds", async () => {
    const { relay } = await reopenedAfter(() => {})
    // A window the catch-up cannot answer whole, of issues the copy holds: `queryAll` pages it at its page size.
    const windowed = { ...teamIssues, since: NOW - 20_000 }

    await relay.queryAll([windowed])

    expect(asked.flat()).toContainEqual({ ...windowed, limit: 1000 })
  })

  it('does not bring back an issue that went while the list was still being paged: the copy says nothing of it', async () => {
    const [stays, goes] = [event(30851, [['d', 'stays'], ['h', TEAM]], NOW - 100), event(30851, [['d', 'goes'], ['h', TEAM]], NOW - 200)]
    onRelay.push(roster(NOW - 30_000, ME), stays, goes)
    const relay = await pageLoad(memorySnapshotStorage())
    const { keepWholeList, readFromCopy } = await import('../nostr/deviceCopy')
    const { Store } = await import('../nostr/store')
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const relayAnswers = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.body?.includes('"until"')) await held
      return relayAnswers(url, init as never)
    })
    const store = new Store(relay, secretKeySigner('1'.repeat(64)), async () => 0, { whole: keepWholeList })
    const walk = (store as unknown as { listEvery(kind: number): Promise<unknown[]> }).listEvery(30851)
    await vi.advanceTimersByTimeAsync(1_000)

    const list = { kinds: [30851], fields: 'newest' }
    deleted.add(goes.id)
    await relay.query([list])
    await vi.advanceTimersByTimeAsync(1_000)
    release()
    await walk
    await settle()

    expect((await readFromCopy([list]))?.map((e) => e.id) ?? []).not.toContain(goes.id)
  })

  it('shows nothing of a team the person was removed from while Ship was closed, on the first answer', async () => {
    const { relay } = await reopenedAfter(() => onRelay.push(roster(NOW + 3_000, OTHER)))

    const got = await relay.query([teamIssues])

    expect(got).toEqual([])
  })

  it('reads as before on a first open, when the copy held nothing', async () => {
    onRelay.push(roster(NOW - 30_000, ME), event(30851, [['d', 'i'], ['h', TEAM]], NOW - 20_000))
    const relay = await pageLoad(memorySnapshotStorage())

    await relay.query([teamIssues])

    expect(asked).toEqual([[teamIssues]])
    expect(compared).toEqual([])
  })

  it('asks as before when the relay does not speak NIP-77', async () => {
    const { relay } = await reopenedAfter(() => {
      speaksNip77 = false
    })

    await relay.query([teamIssues])

    expect(asked).toEqual([[teamIssues]])
    expect(compared).toEqual([])
  })

  it('drops an issue deleted while Ship was closed once the comparison after has run, without a reload', async () => {
    const { relay, before } = await reopenedAfter(() => onRelay.splice(onRelay.indexOf(onRelay.find((e) => tagOf(e, 'd') === 'i0')!), 1))

    // Asked only for what is new, the reopen still shows it for now (decided: a few minutes at most).
    expect((await relay.query([teamIssues])).map((e) => e.id)).toContain(before[0].id)
    // The open screen hears the comparison changed what it drew, and reads again: with the socket live nothing polls.
    const { subscribeCaughtUpLater } = await import('./caughtUpLater')
    const reread = vi.fn()
    subscribeCaughtUpLater(reread)
    await vi.advanceTimersByTimeAsync(25_000)

    expect(compared).toContainEqual(teamIssues)
    expect(reread).toHaveBeenCalled()
    const { readFromCopy } = await import('../nostr/deviceCopy')
    expect((await readFromCopy([teamIssues]))?.map((e) => e.id)).not.toContain(before[0].id)
  })
})

describe("a reopen of Ship's issue list (SPD-6)", () => {
  const everyIssue = { kinds: [30851], limit: 1000, fields: 'newest' }

  /** The loader's own list of every issue (`loadByFields`), wired as `store.ts` wires it: it pages on its first records' times. */
  const listed = async (relay: Awaited<ReturnType<typeof pageLoad>>) => {
    const { Store } = await import('../nostr/store')
    const { keepWholeList } = await import('../nostr/deviceCopy')
    const store = new Store(relay, {} as never, undefined, { whole: keepWholeList, caughtUp: (filter) => relay.caughtUpWhole([filter]) })
    return (store as unknown as { listEvery(kind: number): Promise<unknown[]> }).listEvery(30851)
  }

  it("brings the workspace's issue list up to date with one comparison, not page by page as Ship's loader walks it", async () => {
    const storage = memorySnapshotStorage()
    onRelay.push(...Array.from({ length: 30 }, (_, i) => event(30851, [['d', `i${i}`]], NOW - 20_000 + i)))
    expect(await listed(await pageLoad(storage))).toHaveLength(30)
    await settle()
    vi.setSystemTime((NOW + 3_600) * 1000)
    const made = event(30851, [['d', 'new']], NOW + 3_000)
    onRelay.push(made)
    asked = []
    compared = []

    expect(await listed(await pageLoad(storage))).toHaveLength(31)
    expect(compared).toEqual([{ kinds: [30851], fields: 'newest' }])
    expect(asked).toEqual([[{ ids: [made.id] }]])
  })

  it('keeps the issue list whole in the copy when the comparison is refused, so the next reopen compares it instead of reading it all again', async () => {
    const storage = memorySnapshotStorage()
    const issues = Array.from({ length: 1010 }, (_, i) => event(30851, [['d', `i${i}`]], NOW - 20_000 + i))
    onRelay.push(...issues)
    expect(await listed(await pageLoad(storage))).toHaveLength(1010)
    await settle()
    vi.setSystemTime((NOW + 3_600) * 1000)
    // Deleted among the newest thousand: the relay's first page of the list comes back one short.
    deleted.add(issues[1005]!.id)
    refuse = true

    expect(await listed(await pageLoad(storage))).toHaveLength(1009)

    // Still whole in the copy: the next reopen, the comparison back, compares it once and downloads nothing.
    await settle()
    refuse = false
    asked = []
    compared = []
    expect(await listed(await pageLoad(storage))).toHaveLength(1009)
    expect(compared).toEqual([{ kinds: [30851], fields: 'newest' }])
    expect(asked).toEqual([])
  })

  it("compares every team's activity in one go when a screen reads them together, not one comparison per team", async () => {
    const storage = memorySnapshotStorage()
    const teams = Array.from({ length: 6 }, (_, t) => `team-${t}`)
    for (const team of teams) {
      onRelay.push(event(39002, [['d', team], ['p', ME]], NOW - 30_000))
      onRelay.push(...Array.from({ length: 20 }, (_, i) => event(1111, [["h", team]], NOW - 20_000 + i)))
    }
    const activity = teams.map((team) => ({ kinds: [30850, 9, 1111, 40003], '#h': [team], limit: 1000 }))
    const first = await pageLoad(storage)
    expect(await first.queryAll(activity)).toHaveLength(120)
    await settle()
    vi.setSystemTime((NOW + 3_600) * 1000)
    asked = []
    compared = []

    expect(await (await pageLoad(storage)).queryAll(activity)).toHaveLength(120)
    expect(compared.filter((filter) => Array.isArray(filter['#h']))).toHaveLength(1)
  })

  it("asks one file's list plainly, never as a comparison of its own on the socket, so a topic's documents are not paced", async () => {
    const storage = memorySnapshotStorage()
    const doc = event(30851, [['d', 'i0']], NOW - 20_000)
    onRelay.push(doc)
    const oneFile = { kinds: [30851], authors: [ME], '#d': ['i0'], limit: 1, fields: 'newest' }
    const anyAuthor = { kinds: [30851], '#d': ['i0'], limit: 1, fields: 'newest' }
    const first = await pageLoad(storage)
    await first.query([oneFile])
    await first.queryAll([anyAuthor])
    await settle()
    vi.setSystemTime((NOW + 3_600) * 1000)
    asked = []
    compared = []
    const relay = await pageLoad(storage)

    expect((await relay.query([oneFile])).map((e) => e.id)).toEqual([doc.id])
    // And paged to its end, as a topic reads each of its documents (no author named, so not one answer).
    expect((await relay.queryAll([anyAuthor])).map((e) => e.id)).toEqual([doc.id])
    expect(compared).toEqual([])
    expect(asked[0]).toEqual([oneFile])
  })

  it("catches up a team's issues read together with one file's list, asking only that list plainly", async () => {
    const oneFile = { kinds: [30851], authors: [ME], '#d': ['i0'], limit: 1, fields: 'newest' }
    const storage = memorySnapshotStorage()
    onRelay.push(roster(NOW - 30_000, ME), ...Array.from({ length: 20 }, (_, i) => event(30851, [['d', `i${i}`], ['h', TEAM]], NOW - 20_000 + i)))
    const first = await pageLoad(storage)
    await first.query([teamIssues, oneFile])
    await settle()
    vi.setSystemTime((NOW + 3_600) * 1000)
    asked = []
    compared = []
    const relay = await pageLoad(storage)

    expect(await relay.query([teamIssues, oneFile])).toHaveLength(20)
    expect(asked.flat()).not.toContainEqual(teamIssues)
    expect(asked.flat()).toContainEqual(oneFile)
  })

  it("catches up a topic's listing, lists naming several files in one call, as one comparison: a file deleted meanwhile is gone and nothing is read whole", async () => {
    const storage = memorySnapshotStorage()
    const docs = Array.from({ length: 15 }, (_, i) => event(30851, [['d', `i${i}`]], NOW - 20_000 + i))
    onRelay.push(...docs)
    const listing = [
      { kinds: [30851], authors: [ME], '#d': docs.slice(0, 10).map((_, i) => `i${i}`), limit: 10, fields: 'newest' },
      { kinds: [30851], authors: [ME], '#d': docs.slice(10).map((_, i) => `i${i + 10}`), limit: 5, fields: 'newest' },
    ]
    const first = await pageLoad(storage)
    expect(await first.query(listing)).toHaveLength(15)
    await settle()
    deleted.add(docs[3]!.id)
    vi.setSystemTime((NOW + 3_600) * 1000)
    asked = []
    compared = []
    const relay = await pageLoad(storage)

    const got = (await relay.query(listing)).map((e) => e.id)
    expect(got).toHaveLength(14)
    expect(got).not.toContain(docs[3]!.id)
    expect(compared.filter((filter) => Array.isArray(filter['#d']))).toHaveLength(1)
    expect(asked.flat()).not.toContainEqual(listing[0])
    expect(asked.flat()).not.toContainEqual(listing[1])
  })

  it('reads every topic by its name, by anyone, in one request, not one request a topic as Ship\'s Topics did', async () => {
    const storage = memorySnapshotStorage()
    const topics = Array.from({ length: 40 }, (_, i) => event(30840, [['d', `t${i}`]], NOW - 20_000 + i, i % 2 ? ME : 'b'.repeat(64)))
    onRelay.push(...topics)
    const each = topics.map((_, i) => ({ kinds: [30840], '#d': [`t${i}`], fields: 'newest' }))
    const relay = await pageLoad(storage)

    expect((await relay.queryAll(each)).map((e) => e.id).sort()).toEqual(topics.map((e) => e.id).sort())
    expect(asked).toHaveLength(1)
  })

  it('compares every topic read by name on a reopen instead of asking them again, a topic deleted meanwhile gone', async () => {
    const storage = memorySnapshotStorage()
    const topics = Array.from({ length: 12 }, (_, i) => event(30840, [['d', `t${i}`]], NOW - 20_000 + i))
    onRelay.push(...topics)
    const each = topics.map((_, i) => ({ kinds: [30840], '#d': [`t${i}`], fields: 'newest' }))
    const first = await pageLoad(storage)
    await first.queryAll(each)
    await settle()
    deleted.add(topics[5]!.id)
    vi.setSystemTime((NOW + 3_600) * 1000)
    asked = []
    compared = []
    const relay = await pageLoad(storage)

    const got = (await relay.queryAll(each)).map((e) => e.id)
    expect(got).toHaveLength(11)
    expect(got).not.toContain(topics[5]!.id)
    expect(compared.length).toBeGreaterThan(0)
    expect(asked.flat().filter((filter) => Array.isArray(filter['#d']))).toEqual([])
  })

  it('pages a name crowded by events naming it in a second d tag, so the real topic is not pushed off the page', async () => {
    const storage = memorySnapshotStorage()
    const real = event(30840, [['d', 'roadmap']], NOW - 30_000)
    const crowd = Array.from({ length: 1_000 }, (_, i) => event(30840, [['d', `junk${i}`], ['d', 'roadmap']], NOW - 20_000 + i, 'e'.repeat(64)))
    onRelay.push(real, ...crowd)
    const relay = await pageLoad(storage)

    expect((await relay.queryAll([{ kinds: [30840], '#d': ['roadmap'], fields: 'newest' }])).map((e) => e.id)).toContain(real.id)
  })

  it('pages a name a thousand authors hold to its end, as one answer cannot hold it', async () => {
    const storage = memorySnapshotStorage()
    const held = Array.from({ length: 1_005 }, (_, i) => event(30840, [['d', 'shared']], NOW - 20_000 + i, i.toString(16).padStart(64, 'c')))
    onRelay.push(...held)
    const relay = await pageLoad(storage)

    expect(await relay.queryAll([{ kinds: [30840], '#d': ['shared'], fields: 'newest' }])).toHaveLength(1_005)
  })

  it('catches a list of several pages up with one comparison, as Miky\'s issues are two pages', async () => {
    const storage = memorySnapshotStorage()
    const paged = { kinds: [30851], limit: 10, fields: 'newest' }
    onRelay.push(...Array.from({ length: 30 }, (_, i) => event(30851, [['d', `i${i}`]], NOW - 20_000 + i)))
    const first = await pageLoad(storage)
    expect(await first.queryAll([paged])).toHaveLength(30)
    await settle()
    vi.setSystemTime((NOW + 3_600) * 1000)
    asked = []
    compared = []
    const relay = await pageLoad(storage)

    const got = await relay.queryAll([paged])

    expect(compared).toEqual([{ kinds: [30851], fields: 'newest' }])
    expect(asked).toEqual([])
    expect(got).toHaveLength(30)
  })

  it('catches the whole list up with one comparison, instead of asking it again page by page', async () => {
    const storage = memorySnapshotStorage()
    onRelay.push(...Array.from({ length: 30 }, (_, i) => event(30851, [['d', `i${i}`]], NOW - 20_000 + i)))
    const first = await pageLoad(storage)
    await first.queryAll([everyIssue])
    await settle()
    vi.setSystemTime((NOW + 3_600) * 1000)
    const made = event(30851, [['d', 'new']], NOW + 3_000)
    onRelay.push(made)
    asked = []
    compared = []
    const relay = await pageLoad(storage)

    const got = await relay.queryAll([everyIssue])

    expect(compared).toEqual([{ kinds: [30851], fields: 'newest' }])
    // Only the new issue is fetched, by its id.
    expect(asked).toEqual([[{ ids: [made.id] }]])
    expect(got).toHaveLength(31)
  })
})
