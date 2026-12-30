import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createRetryingRead } from '@estiva-app/platform'
import { activityTopics, addableTopics, readTopicActivity, type ReadTopic, type TopicsRead, type YourTopicsRead } from '@estiva-app/interop'
import { fromCopy, readAllTopics, readSidebarTopics, readTopicDocuments, readTopicMembers, readTopicPlace, topicAsDrawn, type ForeignObject, type FolderSummary, type TopicOfFile } from './foreign'
import { keepsCopy } from './index'
import { knowSpaces } from '@/lib/topicLinks'
import { foldersNow, heldFolders } from './useFolders'
import { useLandedReadState } from './readStateSync'
import { readMuted } from './useFeedJudges'
import { nip44 } from './nip44'
import { useReadForApps } from './appsVersion'
import { copyFirst, useCopyFirst } from './copyFirst'
import { relay, signer, times } from './store'
import { failedOnTheWay, isRateLimited, isRelayBusy } from '@/lib/relayBudget'
import { BUSY_WAIT_MS, readPastLimit } from './waitedRead'

/**
 * A wait, not a failure: read again with the platform's backoff, showing
 * loading meanwhile. The relay saying the person's requests for the minute are
 * spent is waited out every time: opening Ship a few times in a minute said
 * "Didn't load" under Topics, and never read again (SHI-61). A busy server is
 * waited out for {@link BUSY_WAIT_MS} past protocol's own quiet retries, then
 * it shows the line it has, as the record says: opened in a busy moment, the
 * sidebar said "Couldn't load your initiatives. Reload to try again." and then
 * drew them by itself (SHIPA-3). A read that failed on the way, the network
 * dropped or the signer silent, is asked again until it answers, and says so
 * meanwhile ({@link topicsReadAgain}, LFB-40), as Leaf's sidebar. Any other
 * failure, a refusal among them, is left to the next open or Try again.
 *
 * One per read, as each counts its own wait: it starts at the first busy
 * answer and ends when the read lands, gives up, or fails another way.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-busy-relay-says-it-is-busy.md
 */
function waitingOut(now: () => number = () => Date.now()) {
  let busySince: number | undefined
  return {
    retryable: (error: unknown): boolean => {
      if (isRateLimited(error instanceof Error ? error.message : String(error))) return true
      // A relay too slow to answer (`answerWithin`) is waited out as a busy one is, never asked for good.
      if (!isRelayBusy(error) && !isTimeout(error)) {
        busySince = undefined
        return failedOnTheWay(error)
      }
      const at = now()
      busySince ??= at
      if (at - busySince < BUSY_WAIT_MS) return true
      busySince = undefined
      return false
    },
    /** The read wrapped so that its landing ends the wait. */
    landing: <T, A extends unknown[]>(load: (...args: A) => Promise<T>) => async (...args: A): Promise<T> => {
      const value = await load(...args)
      busySince = undefined
      return value
    },
  }
}

/** Whether the relay was too slow to answer (`answerWithin`). */
const isTimeout = (error: unknown): boolean => error instanceof Error && error.name === 'TimeoutError'

/** Whether a read has no answer and says so: it gave up, or it failed on the way and is asked again meanwhile. */
const saysFailed = ({ error, retrying }: { error?: unknown; retrying: boolean }): boolean => error !== undefined && (!retrying || failedOnTheWay(error))

/**
 * Every topic the reader can read, held per tab (SHIPS-2) — interop's
 * `readTopics`, held as the Folder listing is (`useFolders`), so Add to topic
 * opened again draws at once while it reads again, and opens filled once the
 * Topics page has read them (SHIPS-3). Retried on its own only after a wait
 * ({@link waitingOut}): otherwise the next open reads, or Try again, and a failed
 * read never replaces a good one.
 */
const everyWait = waitingOut()
const held = createRetryingRead<TopicsRead>({ retryable: everyWait.retryable })
/** Every topic, as `held` asks for it: its landing ends a busy wait. */
const readEvery = everyWait.landing(() => readAllTopics())

/** The order this tab's reads landed in, by the answer each gave (ALO-17): the sidebar draws its five from the latest. */
const landings = new WeakMap<object, number>()
let landingsSoFar = 0
function stampLanding(value: object | undefined): void {
  if (value && !landings.has(value)) landings.set(value, ++landingsSoFar)
}
/** When an answer landed, in this tab's order of landings; 0 for none. */
export function landedAt(value: object | undefined): number {
  return (value && landings.get(value)) || 0
}

// A link to a space opens Peek, not the topic's page (SHIPS-4): each read says which topics are spaces.
held.subscribe(() => {
  const read = held.snapshot().value
  stampLanding(read)
  if (read) knowSpaces(read)
  offerLatest(read)
})

/**
 * `[`'s own later reads, beside `held`: the sidebar draws its five from the page read that landed last, so a read made
 * by typing `[` would move them while you work.
 */
const readForList = createRetryingRead<TopicsRead>({ retryable: () => false })
/**
 * What `[`'s list offers: whichever read landed last, and when. Never an earlier one: a read that fails tells its
 * listeners about the answer it still keeps, and after the relay has ended the reader's access that answer would bring
 * the topics back.
 */
let offered: { read: TopicsRead; at: number } | undefined
function offerLatest(read: TopicsRead | undefined): void {
  if (landedAt(read) > landedAt(offered?.read)) offered = { read: read!, at: Date.now() }
}
readForList.subscribe(() => {
  const read = readForList.snapshot().value
  if (!read || read === offered?.read) return
  stampLanding(read)
  offerLatest(read)
  if (read === offered?.read) knowSpaces(read)
})

/**
 * Every topic for `[`'s list (PEE-118), as Ship reads and holds them: when they are asked for, and when none is left to
 * offer, is `referenceFiles`' in `@estiva-app/conversation` (PEE-126).
 */
export const everyTopic = {
  subscribe(listener: () => void): () => void {
    const stops = [held.subscribe(listener), readForList.subscribe(listener)]
    return () => stops.forEach((stop) => stop())
  },
  now: () => offered,
  ask(refused: (error: unknown) => void): void {
    if (!held.snapshot().value) void held.ensure(readEvery)
    else
      void readForList.reload(() =>
        readAllTopics().catch((error: unknown) => {
          refused(error)
          throw error
        }),
      )
  },
}

/** Every topic, read now or joining a read on the way; rejects while there is none to give. */
async function topicsFresh(): Promise<TopicsRead> {
  await held.reload(readEvery)
  const { value, error } = held.snapshot()
  if (value) return value
  throw error ?? new Error('Initiatives could not be read.')
}

/** Test seam: forget the held topics and choices. */
export function resetTopicsForTests(): void {
  held.clear()
  readForList.clear()
  offered = undefined
  yourRead.clear()
  yoursReadAt = 0
  activity.reset()
  members.reset()
  mutes.reset()
  choices = undefined
  knowSpaces({ topics: [] })
}

/** The Topics page's read: `undefined` while the first one is out, `failed` when it did not land. */
export type TopicsState = TopicsRead | 'failed' | undefined

/**
 * Read the topics afresh as the Topics route opens, beside the workspace and
 * before the page mounts, so a topic started since shows; joins a read on the
 * way. This is the open's one read: the page draws it, and reads only when
 * nothing is held or on the way (155 relay reads were two of each, SHIPS-3).
 */
export function prefetchTopics(): Promise<void> {
  return held.reload(readEvery)
}

/**
 * Every topic the reader can read, for the Topics page (SHIPS-3): the held
 * answer at once, or the route's read on the way ({@link prefetchTopics}).
 * `failed` only once this open's read has failed: an error left by an earlier
 * read is not this one's. `on` false (the sidebar away from Topics) reads
 * nothing and answers what the tab holds, if anything.
 */
export function useTopics(on = true): TopicsState {
  const snapshot = useSyncExternalStore(held.subscribe, held.snapshot)
  const [settled, setSettled] = useState(false)
  // Turned on again, a read starts: an error an earlier one left is not this one's.
  const [wasOn, setWasOn] = useState(on)
  if (wasOn !== on) {
    setWasOn(on)
    if (on) setSettled(false)
  }
  useEffect(() => {
    if (!on) return
    let live = true
    void held.ensure(readEvery).finally(() => live && setSettled(true))
    return () => {
      live = false
    }
  }, [on])
  const copied = useCopyFirst(topicsFromCopy, on)
  // Off, it reads nothing but still hands over what the tab holds.
  if (!on) return snapshot.value
  // A read waiting out the relay is still on its way, not failed; the copy's answer is drawn meanwhile (SPD-5).
  return snapshot.value ?? copied ?? (settled && saysFailed(snapshot) ? 'failed' : undefined)
}

/**
 * Only your topics, newest first (ALO-17): interop's lean read, held per tab,
 * what the sidebar draws on every page but Topics and a topic's. Read when the
 * first such page opens, and again when you come back to the tab
 * {@link REREAD_AFTER_MS} after the last read, never live, as the five have
 * always moved (Miky, 6 Nov). Retried on its own only after a wait
 * ({@link waitingOut}); otherwise Try again reads.
 */
const yoursWait = waitingOut()
const yourRead = createRetryingRead<YourTopicsRead>({ retryable: yoursWait.retryable })
yourRead.subscribe(() => stampLanding(yourRead.snapshot().value))
/** When the lean read was last asked for, so a quick look away and back reads nothing. */
let yoursReadAt = 0
const readYours = yoursWait.landing(async () => {
  yoursReadAt = Date.now()
  const asked = mutes.ticket()
  const read = await readSidebarTopics((ciphertext) => nip44.decrypt(ciphertext))
  // Which topics are a team's, for every link to one; and the mute list it opened, for the tab's one list.
  knowSpaces(read)
  if (read.muted) mutes.give(read.muted, asked)
  return read
})

/** Every topic, and only yours, as the copy on the device last saw them: drawn until the relay's read lands (SPD-5). */
const topicsFromCopy = copyFirst(() => readAllTopics('copy'))
const yoursFromCopy = copyFirst(async () => {
  const read = await readSidebarTopics((ciphertext) => nip44.decrypt(ciphertext), 'copy')
  // Never the copy's over the relay's, when the copy is the slower one.
  if (!yourRead.snapshot().value) knowSpaces(read)
  return read
})

/**
 * Whether the read the sidebar draws from (every topic on Topics, only yours
 * elsewhere) gave up on a busy server: it says so in the decided words rather
 * than Reload (round 2's Decision, 7 Dec: "When an app gives up it says … The
 * server is busy").
 */
export function topicsGaveUpBusy(onTopics: boolean): boolean {
  const { error } = (onTopics ? held : yourRead).snapshot()
  return error !== undefined && isRelayBusy(error)
}

/** Whether that read failed on the way and is asked again on its own: the sidebar says so rather than Reload (LFB-40). */
export function topicsReadAgain(onTopics: boolean): boolean {
  const { error, retrying } = (onTopics ? held : yourRead).snapshot()
  return retrying && failedOnTheWay(error)
}

/** The lean read of your topics, while `on`: `undefined` while the first one is out, `failed` when it did not land. Off, what the tab holds, read nothing. */
export function useYourTopics(on: boolean): { read: YourTopicsRead | 'failed' | undefined; retry: () => void } {
  const snapshot = useSyncExternalStore(yourRead.subscribe, yourRead.snapshot)
  const [settled, setSettled] = useState(false)
  // Turned on again, a read starts: an error an earlier one left is not this one's.
  const [wasOn, setWasOn] = useState(on)
  if (wasOn !== on) {
    setWasOn(on)
    if (on) setSettled(false)
  }
  useEffect(() => {
    if (!on) return
    let live = true
    void yourRead.ensure(readYours).finally(() => live && setSettled(true))
    const onReturn = () => {
      if (document.visibilityState === 'visible' && Date.now() - yoursReadAt > REREAD_AFTER_MS) void yourRead.reload(readYours)
    }
    document.addEventListener('visibilitychange', onReturn)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [on])
  const copied = useCopyFirst(yoursFromCopy, on)
  // Off, it reads nothing but still hands over what the tab holds.
  // A read waiting out the relay is still on its way, not failed; the copy's answer is drawn meanwhile (SPD-5).
  const read = !on ? snapshot.value : (snapshot.value ?? copied ?? (settled && saysFailed(snapshot) ? ('failed' as const) : undefined))
  return { read, retry: () => void yourRead.reload(readYours) }
}

/**
 * A topic's page reads the topics only when none are held or on the way
 * (SHIPS-4): opened from Topics it draws from that read, with no request.
 */
export function ensureTopics(): Promise<unknown> {
  return held.ensure(readEvery)
}

/**
 * The Leaf documents a topic's page lists, with their titles: one read for
 * all of them (SHIPS-4). `undefined` while it reads, `failed` when it did not
 * land. `key` is their addresses, space-separated. Refused for the relay's
 * per-minute limit, it keeps reading and asks again when the wait is over
 * (SHI-70), as the team page does. A busy server is waited out the same way,
 * and is `busy` once it stayed busy past the wait (SHIPP-3); anything else is
 * `failed` at once.
 */
export function useTopicDocuments(key: string): { documents: ForeignObject[] | 'failed' | 'busy' | undefined; retry: () => void } {
  const [answer, setAnswer] = useState<{ key: string; value: ForeignObject[] | 'failed' | 'busy' }>()
  const [attempt, setAttempt] = useState(0)
  const { again, answered, failed } = useReadForApps()
  useEffect(() => {
    let live = true
    readPastLimit(() => readTopicDocuments(key ? key.split(' ') : []), () => live).then(
      (value) => {
        if (!live) return
        answered()
        setAnswer({ key, value })
      },
      (error: unknown) => {
        if (!live) return
        failed(error)
        // Read again because an app changed (ANE-4): what is drawn stays until that read answers.
        setAnswer((was) => (was?.key === key && Array.isArray(was.value) ? was : { key, value: isRelayBusy(error) ? 'busy' : 'failed' }))
      },
    )
    return () => {
      live = false
    }
  }, [key, attempt, again, answered, failed])
  const documents = answer?.key === key ? answer.value : undefined
  return { documents, retry: () => setAttempt((n) => n + 1) }
}

/**
 * Who a topic lists, and its own events, for its page's members pill (TOPI-8): one read when the page opens and
 * again after a Join, Leave or Add. `undefined` until it lands; a failed read keeps the pill out, as a file's does.
 * Refused for the per-minute limit, it asks again when the wait is over (SHI-70), while the page is still on it.
 */
export function useTopicPlace(topic: { address: string; folder: string } | undefined): { place: Awaited<ReturnType<typeof readTopicPlace>> | undefined; reload: () => Promise<void> } {
  const [answer, setAnswer] = useState<{ key: string; value: Awaited<ReturnType<typeof readTopicPlace>> }>()
  const key = topic ? `${topic.address} ${topic.folder}` : ''
  // The topic the page is on now; '' once it has closed. A wait for another one stops asking.
  const onKey = useRef(key)
  useEffect(() => {
    onKey.current = key
    return () => {
      onKey.current = ''
    }
  }, [key])
  const load = useCallback(async () => {
    if (!topic) return
    try {
      const value = await readPastLimit(() => readTopicPlace(topic, heldFolders()), () => onKey.current === key)
      if (onKey.current !== key) return
      setAnswer({ key, value })
    } catch (error) {
      console.warn('[topics] members:', error)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the topic
  }, [key])
  useEffect(() => {
    void load()
  }, [load])
  return { place: answer?.key === key ? answer.value : undefined, reload: load }
}

/** Read every topic again; whether that read landed (a failed one keeps the topics already held). */
export async function rereadTopics(): Promise<boolean> {
  // The held read says an error only while it has no answer to keep, so the failure is caught on its way.
  let landed = true
  await held.reload(() =>
    readEvery().catch((error: unknown) => {
      landed = false
      throw error
    }),
  )
  return landed
}

/** Try again after a failed read: read every topic now. */
export function reloadTopics(): Promise<void> {
  return held.reload(readEvery)
}

/**
 * Your mute list, held per tab and shared by every hook that asks (ALO-17):
 * Topics and the sidebar beside it read it once between them. `round` moves
 * when you come back to the tab and the topics are read again
 * ({@link useTopicsOnReturn}), so a topic muted or unmuted elsewhere moves then.
 * The lean read of your topics opens the same list and hands it over
 * ({@link give}), so moving from Issues to Topics reads it no second time.
 * Every answer carries the ticket taken when its read was asked, and only a
 * newer one replaces the list held: a slow, older answer landing last never wins.
 */
const mutes = (() => {
  let now: { muted?: ReadonlySet<string>; settled: boolean; round: number; ticket: number } = { settled: false, round: -1, ticket: 0 }
  let round = 0
  let reading: { round: number } | undefined
  /** A read in flight across a reset writes nothing. */
  let epoch = 0
  let tickets = 0
  const listeners = new Set<() => void>()
  const tell = () => {
    for (const listener of listeners) listener()
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    snapshot: () => now,
    round: () => round,
    /** Read the list, unless a read for this round is on the way. */
    read(at: number) {
      if (reading && reading.round >= at) return
      const mine = { round: at }
      reading = mine
      const from = epoch
      const ticket = ++tickets
      const land = (next: (was: typeof now) => typeof now) => {
        if (from !== epoch) return
        if (reading === mine) reading = undefined
        now = next(now)
        tell()
      }
      void readMuted((filters) => relay.query(filters as never), (ciphertext) => nip44.decrypt(ciphertext), signer.pubkey).then(
        (keys) => land((was) => (keys && ticket > was.ticket ? { muted: keys, settled: true, round: at, ticket } : { ...was, settled: true })),
        () => land((was) => ({ ...was, settled: true })),
      )
    },
    /** A ticket for a read of the list made elsewhere, taken as it is asked. */
    ticket: () => ({ ticket: ++tickets, epoch, round }),
    /** The list another read opened, held for the round it was asked in unless a newer answer is. */
    give(keys: ReadonlySet<string>, asked: { ticket: number; epoch: number; round: number }) {
      if (asked.epoch !== epoch || asked.ticket <= now.ticket) return
      now = { muted: keys, settled: true, round: asked.round, ticket: asked.ticket }
      tell()
    },
    again() {
      round += 1
      tell()
    },
    reset() {
      epoch += 1
      now = { settled: false, round: -1, ticket: 0 }
      round = 0
      tickets = 0
      reading = undefined
    },
  }
})()

/**
 * The files and channels you muted (`estiva:muted:v1`, encrypted to you):
 * `muted` is `undefined` until the list is in hand, and `settled` once the
 * first read came back, in hand or not. One read for the tab, shared by every
 * page and the sidebar; asked again when your read state moves while the list
 * would not decrypt (a busy nip44), rather than never, and when you come back
 * to the tab and the topics are read again. `on` false reads nothing and
 * answers what the tab holds.
 */
export function useMuted(on = true): { muted: ReadonlySet<string> | undefined; settled: boolean } {
  const merged = useLandedReadState()
  const now = useSyncExternalStore(mutes.subscribe, mutes.snapshot)
  const round = useSyncExternalStore(mutes.subscribe, mutes.round)
  useEffect(() => {
    if (!on || (now.muted && now.round >= round)) return
    mutes.read(round)
  }, [on, now.muted, now.round, round, merged])
  return { muted: now.muted, settled: now.settled }
}

/** How long after a read coming back to the tab reads again: a quick look away and back reads nothing. */
export const REREAD_AFTER_MS = 60_000

/** How long after a dropped read it is asked again, and the longest wait between two asks. */
const DROPPED_AGAIN_MS = 5_000
const DROPPED_AGAIN_MAX_MS = 60_000

/** A per-topic answer as a page draws it: `undefined` while it is read, `failed` when it did not land. */
export interface PerTopic<T> {
  values: ReadonlyMap<string, T> | undefined
  failed: boolean
  /** `failed`, and asked again by itself: the read got no answer (LFB-40). */
  retrying: boolean
  retry: () => void
}

/**
 * One answer per topic, read for a set of topics at a time and held in this
 * tab across pages, so the sidebar and Explore topics share it and a page
 * opened again reads nothing it holds (TOPI-9). Read again when you come back
 * to the tab, {@link REREAD_AFTER_MS} after the last read, and never while
 * you are working in it: a topic moves on the next open or the next return,
 * not under the pointer (Miky, 6 Nov). No live watch.
 *
 * A read that got no answer, the network gone, is asked again until one lands: {@link DROPPED_AGAIN_MS} later, then
 * twice as long each time (LFB-40).
 */
function perTopicRead<T>(
  read: (topics: ReadTopic[]) => Promise<ReadonlyMap<string, T>>,
  {
    onReturn: rereads = true,
    copy,
  }: {
    onReturn?: boolean
    /**
     * The same read answered from the copy on the device (SPD-6), drawn while the relay is asked. What the relay then
     * says about a topic drawn from the copy waits for the next return to the tab, so a row never moves under the
     * pointer (Miky, 6 Nov); a reload draws it, the copy having kept it.
     */
    copy?: (topics: ReadTopic[]) => Promise<ReadonlyMap<string, T>>
  } = {},
) {
  let values = new Map<string, T>()
  /** Topics drawn from the copy, and the relay's answers about them waiting for the next return. */
  const drawnFromCopy = new Set<string>()
  const waiting = new Map<string, T>()
  const failed = new Set<string>()
  /** The dropped reads waiting to be asked again, and how long each waits. */
  const again = new Map<string, { timer: ReturnType<typeof setTimeout>; wait: number }>()
  const forget = (key: string) => {
    clearTimeout(again.get(key)?.timer)
    again.delete(key)
  }
  const inFlight = new Map<string, Promise<void>>()
  /** When each topic's answer was last read, by its address. */
  const readAt = new Map<string, number>()
  const listeners = new Set<() => void>()
  let version = 0
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  const load = (key: string, topics: ReadTopic[]): Promise<void> => {
    const on = inFlight.get(key)
    if (on) return on
    let landed = false
    // Only while some of them has no answer at all: a reread on return has nothing to draw from the copy.
    if (copy && keepsCopy && topics.some((topic) => !values.has(topic.address)))
      void copy(topics).then(
        (next) => {
          // Only what nothing has answered yet: the relay's answer always wins.
          const fresh = [...next].filter(([address]) => !values.has(address))
          if (landed || !fresh.length) return
          for (const [address] of fresh) drawnFromCopy.add(address)
          values = new Map([...values, ...fresh])
          version += 1
          for (const listener of listeners) listener()
        },
        () => undefined,
      )
    const reading = read(topics)
      .then(
        (next) => {
          landed = true
          for (const [address, value] of next) if (drawnFromCopy.has(address)) waiting.set(address, value)
          values = new Map([...values, ...[...next].filter(([address]) => !drawnFromCopy.has(address))])
          stampLanding(values)
          failed.delete(key)
          forget(key)
          for (const address of next.keys()) readAt.set(address, Date.now())
        },
        (error: unknown) => {
          console.warn('[topics] could not read:', error)
          failed.add(key)
          const wait = Math.min((again.get(key)?.wait ?? DROPPED_AGAIN_MS / 2) * 2, DROPPED_AGAIN_MAX_MS)
          forget(key)
          if (!failedOnTheWay(error) || isTimeout(error)) return
          const timer = setTimeout(() => {
            // Nobody draws it any more, or another read answered every one of them since.
            if (listeners.size === 0 || topics.every((topic) => readAt.has(topic.address))) forget(key)
            else void load(key, topics)
          }, wait)
          again.set(key, { timer, wait })
        },
      )
      .finally(() => {
        inFlight.delete(key)
        version += 1
        for (const listener of listeners) listener()
      })
    inFlight.set(key, reading)
    return reading
  }
  return {
    reset() {
      values = new Map()
      drawnFromCopy.clear()
      waiting.clear()
      failed.clear()
      for (const key of [...again.keys()]) forget(key)
      inFlight.clear()
      readAt.clear()
    },
    /** `addresses`: the topics to answer for; `undefined` while which ones is not known. */
    /**
     * `values` once every topic asked is answered, and from then on: a topic
     * asked later (joined, or started) is read on its own and has no answer
     * until it lands, so what is drawn never goes back to loading.
     */
    useRead(topics: TopicsRead | undefined, addresses: readonly string[] | undefined): PerTopic<T> {
      useSyncExternalStore(subscribe, () => version)
      const key = addresses ? [...addresses].sort().join(' ') : undefined
      const asked = () => {
        const wanted = new Set(key ? key.split(' ') : [])
        return topics?.topics.filter((topic) => wanted.has(topic.address)) ?? []
      }
      const drew = useRef(false)
      useEffect(() => {
        if (!topics || key === undefined) return
        const wanted = asked()
        // Only what is not held: the sidebar's topics are held when Explore asks for all of them.
        const missing = wanted.filter((topic) => !values.has(topic.address))
        if (missing.length > 0) void load(missing.map((topic) => topic.address).join(' '), missing)
        const onReturn = () => {
          if (document.visibilityState !== 'visible') return
          // Coming back is when a row may move: the relay's answers about topics drawn from the copy are drawn now.
          drawnFromCopy.clear()
          if (waiting.size) {
            values = new Map([...values, ...waiting])
            waiting.clear()
            version += 1
            for (const listener of listeners) listener()
          }
          if (!rereads) return
          const stale = wanted.some((topic) => Date.now() - (readAt.get(topic.address) ?? 0) > REREAD_AFTER_MS)
          if (document.visibilityState === 'visible' && stale) void load(key, wanted)
        }
        document.addEventListener('visibilitychange', onReturn)
        return () => document.removeEventListener('visibilitychange', onReturn)
        // `asked` is `topics` and `key`.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [topics, key])
      const all = key !== undefined && (key === '' || key.split(' ').every((address) => values.has(address)))
      if (all) drew.current = true
      const missingKey = () =>
        asked()
          .filter((topic) => !values.has(topic.address))
          .map((topic) => topic.address)
          .join(' ')
      return {
        values: all || drew.current ? values : undefined,
        failed: !all && !drew.current && key !== undefined && failed.has(missingKey()),
        retrying: again.has(missingKey()),
        retry: () => {
          const missing = asked().filter((topic) => !values.has(topic.address))
          if (missing.length > 0) void load(missingKey(), missing)
        },
      }
    },
  }
}

/**
 * Each topic's newest activity, the one rule Peek, Ship and Leaf order topics
 * by (interop's `readTopicActivity`, TOPI-10): the sidebar's five and Your
 * topics, and Explore's Last active.
 */
const activity = perTopicRead<number>(async (topics) => (await readTopicActivity((filters) => relay.query(filters as never), activityTopics(topics), { times })).at, {
  copy: async (topics) => (await readTopicActivity(fromCopy.query, activityTopics(topics), { times: fromCopy.times })).at,
})

/**
 * Who each topic lists, by key (record a-place-lists-who-chose-a-level-and-its-teams-members): Explore's Members, a count and faces.
 * Read once per topic in a tab, not again on return: it reads each topic's whole roster and changes, and a count a minute old orders nothing.
 */
const members = perTopicRead<string[] | undefined>((topics) => readTopicMembers(topics, heldFolders()), { onReturn: false })

export const useTopicActivity = activity.useRead
export const useTopicMembers = members.useRead

/**
 * Read the topics again when you come back to the tab (TOPI-9), at most once
 * a {@link REREAD_AFTER_MS}: a topic joined in Peek, or started since, enters
 * the sidebar's five then, never while you work; your mute list with them.
 * Only while `on`: on Topics and a topic's page, where the sidebar draws from
 * every topic's read.
 */
export function useTopicsOnReturn(on = true): void {
  useEffect(() => {
    if (!on) return
    let last = Date.now()
    const onReturn = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last <= REREAD_AFTER_MS) return
      last = Date.now()
      void rereadTopics()
      mutes.again()
    }
    document.addEventListener('visibilitychange', onReturn)
    return () => document.removeEventListener('visibilitychange', onReturn)
  }, [on])
}

/** Add to topic's choices: the topics you are a member of, then the rest. */
export interface TopicChoices {
  yours: TopicOfFile[]
  others: TopicOfFile[]
}

const drawn = (topic: ReadTopic) => topicAsDrawn(topic.address, topic.folder, topic.object)

/** The last choices, so an unchanged read draws the same object. */
let choices: { read: TopicsRead; folders: FolderSummary[]; value: TopicChoices } | undefined

function choicesOf(read: TopicsRead, folders: FolderSummary[]): TopicChoices {
  if (choices?.read === read && choices.folders === folders) return choices.value
  const { yours, others } = addableTopics(read, new Set(folders.map((folder) => folder.id)))
  const value = { yours: yours.map(drawn), others: others.map(drawn) }
  choices = { read, folders, value }
  return value
}

/** Add to topic's choices from what this tab holds, for the palette to draw at once; `undefined` before the first read. */
export function topicChoicesNow(): TopicChoices | undefined {
  const read = held.snapshot().value
  const folders = heldFolders()
  return read && folders ? choicesOf(read, folders) : undefined
}

/**
 * What Add to topic offers (TOP-5, SHIPS-2): the open topics in a Folder the
 * relay lists for you — where it accepts your entry — yours first, then the
 * rest, each A–Z; none archived, by itself or with its project. Read afresh
 * on each open, so a topic made or archived since shows; the palette draws
 * {@link topicChoicesNow} until this lands.
 */
export async function readTopicChoices(): Promise<TopicChoices> {
  const [read, folders] = await Promise.all([topicsFresh(), foldersNow()])
  return choicesOf(read, folders)
}
