import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkspaceEvents, WorkspaceState } from '../nostr/store'
import { useRefresh } from '../lib/useRefresh'
import { failedOnTheWay, isRateLimited, isRelayBusy, pausedForMs, relayBudget } from '../lib/relayBudget'
import { forgetClockSkew, readClockProblem } from './clock'
import { useLiveWorkspace } from './liveWorkspace'
import { cardTeams, setHeard } from './heard'
import { subscribeCaughtUpLater } from './caughtUpLater'
import { foldWorkspace, holdsThreads, keepsCopy, loadAllEvents, loadFromCopy, loadOpened, readThreads, readThreadsFromCopy, reloadFolders, rememberScreen, screenAt, type ThreadsWanted } from './index'

/** What the relay's "retry in Ns" can fall short of its window by: it rounds down to whole seconds. */
const ROUNDED_DOWN_MS = 1_000

/** How long the opened page's read goes alone before the whole read starts anyway: a stalled read must not hold the rest back. */
const OPENED_ALONE_MS = 2_000

/** How long the relay's first read waits for the copy on the device to draw (SPD-5): a copy that slow is no help. */
const COPY_FIRST_MS = 1_500

/** The project or issue the tab was opened on, read first so its page draws before the workspace — APP-4. */
export interface Opened {
  kind: 'project' | 'issue'
  d: string
}

export interface Workspace {
  /** `null` until the first read completes, or the opened page's own read — see `partial`. */
  state: WorkspaceState | null
  /**
   * `state` is only the opened project or issue and its own Folder, while the
   * whole read runs (APP-4). Its page draws from it; everything else — the
   * sidebar's counts, the other lists — waits as it does with no state, and
   * nothing that judges the whole workspace (a ref claim) reads it.
   */
  partial: boolean
  /**
   * `state` is the whole workspace as the copy on the device last saw it (SPD-5), drawn on a new tab or a reload
   * before the relay has answered. Unlike `partial` it is drawn whole, sidebar and lists included, with no mark;
   * a change picked meanwhile waits until the relay's read has landed (`useHeldPick`).
   */
  fromCopy?: boolean
  /** The last read's failure, or `null`. A stale `state` is kept alongside it. */
  error: string | null
  /**
   * The clock sentence when the last read failed because this computer's
   * clock is off, or `null`. Said instead of `error`, which is then the
   * relay's NIP-98 wording (SHI-53).
   */
  clock: string | null
  /**
   * The first read has not landed yet — distinct from an empty workspace.
   *
   * `state` is `null` for both, and the page rendered nothing for both, which
   * is how a slow or refused first read looked like an app that had simply
   * stopped. A caller must be able to tell "still coming" from "there is
   * nothing here".
   */
  loading: boolean
  /**
   * The relay is refusing on quota, and there is nothing on screen yet.
   *
   * SHI-12's rule — a quota refusal is not a broken relay and must not be
   * reported as one — was written for the steady state, where the last good
   * read stays correct and a banner would describe a working app as failing.
   * **Before the first read there is no last good read**, so the same silence
   * leaves a person looking at an empty page with no projects, no issues and
   * no explanation. That is the one case where saying something is right.
   */
  busy: boolean
  /**
   * Re-read now, starting a new read rather than joining one already running.
   *
   * This is what a write awaits, so it may not be coalesced: a read that began
   * before the write cannot contain it. See `read` below.
   *
   * **Pass the Folders the write went into** and only they are re-read — one
   * request instead of the whole workspace (PER-17). Omit them when the write
   * is outside any Folder, such as a global project record, or when it is not
   * known where it went; that reads everything, as before.
   */
  refresh: (folders?: string[]) => Promise<void>
  /**
   * The conversations the screen draws (APP-5): read now if they are not
   * held, and with every whole read from then on. The last call wins — one
   * screen at a time. See `useThreads`.
   */
  wantThreads: (wanted: ThreadsWanted) => void
  /**
   * The socket is delivering, so the poll is standing down (PER-3).
   *
   * `false` also covers the build with no sign-in, which has no socket at all
   * and is polled exclusively — see `useLiveWorkspace`.
   */
  live: boolean
}

/**
 * The workspace, kept fresh.
 *
 * Reads once on mount, then whenever the relay says a Folder changed, and on
 * the refresh hook's schedule as a fallback: every `REFRESH_MS` while the tab
 * is visible **and the socket is not live**, on the tab becoming visible, and
 * on window focus.
 *
 * **Ship subscribes now (PER-3).** This module's own comment used to say "Ship
 * polls; it does not subscribe (REW-6)", and that was the largest of the three
 * structural differences between Ship and Peek. The poll is still here and
 * still matters: it is what makes the socket's one silent failure mode
 * survivable, which is a live subscription the relay never matches — measured,
 * and possible on a relay built from a different branch. See `liveWorkspace`.
 *
 * A read that fails keeps the last good state on screen and records the
 * reason, rather than blanking the app.
 *
 * Opened on a project or issue, that page's own read runs beside the first
 * whole one and is shown until the whole one lands (APP-4; Miky, 28 Oct): on
 * 28 Oct the whole read took 5–6 s and the opened page's own 0.4–0.7 s. Only
 * the tab's first route counts; a later page waits for the whole read.
 *
 * Conversations are read only for the screen that draws them (APP-5): the
 * whole read asks each Folder the screen wants for its messages, comments and
 * edits as it reads it, and the rest for none; whatever it missed — a Folder
 * named after the read began, the Folders mentioning the screen's file — is
 * read before it lands, so a screen never loses its conversations to a poll.
 */
export function useWorkspace(opened?: Opened): Workspace {
  const first = useRef(opened)
  const [state, setState] = useState<WorkspaceState | null>(null)
  const [partial, setPartial] = useState(false)
  const [fromCopy, setFromCopy] = useState(false)
  /** What the copy drew, unfolded, until the relay's first whole read replaces it: the conversations a screen asks for meanwhile are added to it from the copy. */
  const copied = useRef<WorkspaceEvents | null>(null)
  /** When the read on screen began (ms): the live watch needs nothing older (fadc320c). */
  const [readAt, setReadAt] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [clock, setClock] = useState<string | null>(null)
  const clockSaid = useRef(false)
  const [busy, setBusy] = useState(false)
  /** A read failed unheard (not reached) under a page already drawn: the poll runs until one lands (SHI-72). */
  const [behind, setBehind] = useState(false)
  /** Whether the page has drawn anything: a whole read, or the opened page's own. */
  const drawn = useRef(false)
  const inFlight = useRef<Promise<void> | null>(null)
  /** Asks the refresh timer for one read when the relay's wait ends; set once the timer is subscribed, below. */
  const oweRead = useRef<() => void>(() => undefined)
  const latest = useRef(0)
  const mounted = useRef(true)
  /** The last applied read, unfolded — what a Folder-scoped re-read keeps. */
  const events = useRef<WorkspaceEvents | null>(null)
  const scoped = useRef<Promise<void>>(Promise.resolve())
  /** Folders whose re-read the relay refused on quota: all a page under a live socket is missing (SHIPP-4). */
  const missed = useRef(new Set<string>())
  /** Whether a whole read was refused on quota since the last catch-up. */
  const missedWhole = useRef(false)
  const wanted = useRef<ThreadsWanted>({ folders: [], about: [] })
  /** The wanted conversations being read now, so a screen drawing again does not ask twice. */
  const asking = useRef<ThreadsWanted | null>(null)

  /**
   * One read, always a new one.
   *
   * Two reads may therefore overlap, and the older can land second — a full
   * `loadAll` takes seconds against production, so this is ordinary rather
   * than pathological. `latest` is what keeps that safe: a result is applied
   * only if no newer read has started since, so state never goes backwards.
   * Without it the fix for a stale re-read would introduce a worse bug, where
   * a slow poll overwrites the state a write just produced.
   */
  const start = useCallback((load: () => Promise<WorkspaceEvents>, whole: boolean): Promise<void> => {
    const ticket = ++latest.current
    const startedAt = Date.now()
    const run = load()
      .then((next) => {
        if (!mounted.current || ticket !== latest.current) return
        events.current = next
        copied.current = null
        drawn.current = true
        setState(foldWorkspace(next))
        setReadAt(startedAt)
        setPartial(false)
        setFromCopy(false)
        setError(null)
        setBehind(false)
        // Set right: the skew a write would reuse is the wrong one now.
        if (clockSaid.current) forgetClockSkew()
        clockSaid.current = false
        setClock(null)
        setBusy(false)
      })
      .catch((reason: unknown) => {
        if (!mounted.current || ticket !== latest.current) return
        const text = reason instanceof Error ? reason.message : String(reason)
        /*
          A quota refusal is not a broken relay and must not be reported as one.

          `relayBudget` has already recorded how long to wait and the poll is
          holding off; the workspace on screen is the last good read and stays
          correct until it resumes. Showing "Could not read from the relay"
          over it would describe a working app as failing, and — because the
          banner outranks every other one — would sit there through a condition
          that clears itself in seconds.

          The stale state is kept either way. This only decides whether a person
          is told about a wait they cannot act on. SHI-12.

          A relay that stayed busy through protocol's quiet retries is the same
          kind of wait (APP-9), and the next poll asks again.
        */
        if (isRateLimited(text) || isRelayBusy(reason)) {
          /* Refused on quota: read once more when the wait ends (SHIPP-4).
             Under a live socket the timer is off, and the re-read a live
             update asked for was refused and never asked again: on 8 Dec a
             comment written during the wait showed only when the tab was
             focused, 100 s after the wait ended. The same on a first read,
             which used to wait the pause out here by hand (APP-4). A busy
             relay records no pause and keeps the poll's pace (APP-9). */
          if (isRateLimited(text)) {
            // A whole read exists to drop what is gone as well: owed whole, never as the refused Folders alone.
            if (whole) missedWhole.current = true
            oweRead.current()
          }
          // Recorded rather than swallowed: with a workspace on screen this
          // stays invisible, and without one it is the only thing that can
          // explain the empty page.
          setBusy(true)
          return
        }
        /*
          A server not reached for a moment under a page already drawn — a laptop
          waking, the wifi dropping — is the same kind of wait: the page keeps what
          it shows, says nothing, and reads again until a read lands (SHI-72; Miky,
          1 Dec). Katerina's open topic page got the red banner on 24 Nov, and it
          stayed after the connection was back: with the socket live, nothing
          polled. A page that never drew still says it could not load. A signer that
          did not answer is the same wait (PEEKS-26).
        */
        if (drawn.current && failedOnTheWay(reason)) {
          setBehind(true)
          return
        }
        console.warn('[ship] workspace read failed', text)
        setError(text)
        // A wrong clock fails every read first, and only its sentence says what to do (SHI-53).
        // Not awaited: a caller waiting on the read need not wait for the clock too.
        void readClockProblem().then((sentence) => {
          if (!mounted.current || ticket !== latest.current) return
          clockSaid.current = sentence !== null
          setClock(sentence)
        })
      })
      .finally(() => {
        // Only if it is still ours: a newer read may already have claimed it.
        if (inFlight.current === run) inFlight.current = null
      })
    // Only a whole read is one the poll may join: a focus that joined a
    // Folder-scoped read would skip the full read it exists to make.
    if (whole) inFlight.current = run
    return run
  }, [])

  const read = useCallback(
    (): Promise<void> =>
      start(async () => {
        // Asked of each Folder as it is read, so a screen that asked while the read ran still gets its own.
        const whole = await loadAllEvents((folder) => wanted.current.folders.includes(folder))
        return holdsThreads(whole, wanted.current) ? whole : readThreads(whole, wanted.current)
      }, true),
    [start],
  )

  const wantThreads = useCallback(
    (next: ThreadsWanted): void => {
      wanted.current = next
      // So the copy draws this screen with them next time, in one fold (SPD-6). A screen leaving asks for none.
      if (keepsCopy && (next.folders.length || next.about.length || next.own?.length || next.live?.length)) rememberScreen(location.pathname, next)
      // Drawn from the copy: the screen's conversations come from the copy too, when it holds them (SPD-5).
      const fromDevice = copied.current
      if (fromDevice && !events.current && !holdsThreads(fromDevice, next)) {
        void readThreadsFromCopy(fromDevice, next).then((more) => {
          if (!more || !mounted.current || events.current || copied.current !== fromDevice) return
          copied.current = more
          setState(foldWorkspace(more))
        })
      }
      // Before the first whole read there is nothing to add to, and while one runs it brings them: a read
      // started here would throw that one away, and with it a Folder this reader has lost since.
      if (!events.current || inFlight.current || holdsThreads(events.current, next) || asking.current === next) return
      asking.current = next
      // Queued behind the Folder re-reads, as they are behind each other, so neither drops the other's events.
      const run = scoped.current.then(() => {
        const held = events.current
        return held && !holdsThreads(held, next) ? start(() => readThreads(held, next), false) : undefined
      })
      scoped.current = run
      void run.finally(() => {
        if (asking.current === next) asking.current = null
      })
    },
    [start],
  )

  /**
   * Re-read only the Folders that changed — PER-17.
   *
   * Deleting issues with a few Ship tabs open re-read the whole workspace,
   * 3,483 events, 32 times in one minute: once for the write and once per tab
   * for the socket's echo of it, each a full `loadAll`. The socket already says
   * *which* Folder changed and a write knows where it went, so this replaces
   * that Folder's part of the last read and keeps the rest — one request.
   *
   * Queued one behind another so each starts from the read before it; two
   * running side by side would each drop the other's Folder. Before the first
   * read has landed there is nothing to keep, so it reads everything.
   */
  const reread = useCallback(
    (folders?: string[]): Promise<void> => {
      if (!folders) {
        // Asked anew, by "Try again" or after a write: the last read's failure is not this one's.
        setError(null)
        return read()
      }
      const next = scoped.current.then(async () => {
        // A write on the opened page before the whole read lands (APP-4): let
        // that read land rather than start a second, then re-read this Folder on it.
        if (!events.current && inFlight.current) await inFlight.current
        const previous = events.current
        if (!previous) return read()
        return start(
          () =>
            reloadFolders(previous, folders).catch((reason: unknown) => {
              // Refused on quota: these Folders are what the page is missing when the wait ends (SHIPP-4).
              if (isRateLimited(reason instanceof Error ? reason.message : String(reason))) for (const folder of folders) missed.current.add(folder)
              throw reason
            }),
          false,
        )
      })
      scoped.current = next
      return next
    },
    [read, start],
  )

  /**
   * The poll's read, which *is* coalesced — two identical reads a second apart
   * are waste, and switching to a tab raises both `visibilitychange` and
   * `focus`.
   *
   * A write must not come through here. `act` awaits this promise and then
   * shows what it resolves with, so joining a read that started before the
   * write puts the pre-write value back on screen: the status snaps to what it
   * was, the write having succeeded (Ship #63).
   */
  const poll = useCallback((): Promise<void> => inFlight.current ?? read(), [read])

  useEffect(() => {
    mounted.current = true
    /* The opened page's own read, refused on quota with nothing on screen:
       asked again the moment the relay's stated wait ends (APP-4). It is not
       the refresh timer's read, so the timer cannot owe it; the whole read
       is, and its refusal is owed there (`start`, SHIPP-4). The relay rounds
       its wait down, so asking at once was refused again a moment before its
       window reset: a second is added. A hidden tab does not ask: nobody is
       looking, and the poll reads when it is shown. */
    const whenClear = async (): Promise<boolean> => {
      if (pausedForMs() === 0) return false
      await relayBudget.whenClear()
      await new Promise((resolve) => setTimeout(resolve, ROUNDED_DOWN_MS))
      return mounted.current && !events.current && document.visibilityState === 'visible'
    }
    const firstRead = async (): Promise<void> => {
      // A focus may have read the whole workspace while the opened page was being read.
      if (events.current) return
      // Refused on quota, the read is owed and the refresh timer asks again when the wait ends.
      await poll()
    }
    /* Shown only while no whole read has landed, and never kept as one: a
       re-read keeps `events`, and this holds one Folder. Any other failure
       leaves the page to the whole read, as before. */
    const opened = first.current
    const openedRead = (asked: Promise<WorkspaceEvents>): Promise<void> =>
      asked.then(
        (own) => {
          // Drawn whole from the copy already: one project's Folder would take the sidebar and lists back to placeholders.
          if (!mounted.current || events.current || copied.current) return
          drawn.current = true
          setState(foldWorkspace(own))
          setPartial(true)
        },
        async (reason: unknown) => {
          if (!isRateLimited(reason instanceof Error ? reason.message : String(reason))) return
          if (opened && !events.current && (await whenClear())) await openedRead(loadOpened(opened))
        },
      )
    /* The opened page's read goes alone, and the whole read starts when it
       has answered (APP-4). Side by side, its 0.3 MB shared the connection
       with the whole read's 10 MB pages of changes and finished with them,
       then waited out their parse: drawn at 1.7–2.7 s on 28 Oct, though its
       own answers took 0.4 s. A refusal or a failure answers too: the whole
       read then goes as before. So does a read that has not answered in
       OPENED_ALONE_MS: the relay's queries carry no timeout, and a stalled
       one would otherwise leave the sidebar and every list unread. */
    /* The copy on the device first (SPD-5): the screen as the person left it, whole, while the relay is asked as
       before. Only when the copy answers every read the screen needs; otherwise it waits for the relay, never
       drawn half-filled. The relay's first whole read replaces it. */
    const fromDevice = keepsCopy && loadFromCopy(opened, () => false, screenAt(location.pathname)).then(
      (own) => {
        if (!own || !mounted.current || events.current) return false
        copied.current = own
        drawn.current = true
        setState(foldWorkspace(own))
        setPartial(false)
        setFromCopy(true)
        performance.mark('ship-copy-drawn')
        return true
      },
      () => false,
    )
    let alone: ReturnType<typeof setTimeout> | undefined
    let waited: ReturnType<typeof setTimeout> | undefined
    const askRelay = (drewFromCopy: boolean): void => {
      if (!mounted.current) return
      // Drawn whole from the copy, the opened page needs no read of its own before the whole one.
      if (opened && !drewFromCopy) {
        const asked = loadOpened(opened)
        void openedRead(asked)
        let started = false
        const startWhole = (): void => {
          clearTimeout(alone)
          if (started) return
          started = true
          void firstRead()
        }
        alone = setTimeout(startWhole, OPENED_ALONE_MS)
        void asked.then(startWhole, startWhole)
      } else void firstRead()
    }
    /* The relay is asked once the copy has drawn or could not, and at most COPY_FIRST_MS after: its first answers,
       megabytes parsed on this thread, held the copy's own draw back. */
    let asked = false
    const askOnce = (drewFromCopy: boolean): void => {
      clearTimeout(waited)
      if (asked) return
      asked = true
      askRelay(drewFromCopy)
    }
    if (!fromDevice) askOnce(false)
    else {
      waited = setTimeout(() => askOnce(false), COPY_FIRST_MS)
      void fromDevice.then(askOnce)
    }
    return () => {
      mounted.current = false
      clearTimeout(waited)
      clearTimeout(alone)
    }
  }, [poll])

  /*
    The socket triggers `reread` with the Folders it saw change, not `poll`.

    `poll` joins a read already in flight, and a read that began before the
    pushed event cannot contain it — the same reasoning that keeps writes off
    `poll` (Ship #63). Joining one here would drop the change until the next
    tick, which is precisely the latency this ticket exists to remove.

    The debounce lives in `useLiveWorkspace`, so a burst is one read.

    `state?.folders` is empty until the first read lands, so no subscription
    opens before there is a Folder set to subscribe to. Discovery derives that
    set while reading; there is no index to consult.
  */
  // Not on the opened page's own read: a change there before the whole read
  // lands would re-read the whole workspace again, and that read brings it.
  const { live } = useLiveWorkspace(partial ? [] : (state?.folders ?? []), reread, readAt)

  // The interval stands down while the socket delivers; `visibilitychange` and
  // `focus` still fire, because a tab that was hidden has had no frames either.
  // A socket that watches no Folder delivers nothing, live or not — before the
  // first read lands, or when it found none. The poll then keeps asking, or a
  // first read the relay was too busy for is never asked again and the busy
  // banner's "clears on its own" never comes true (APP-9). The same rate as a
  // tab with no socket. A screen drawn from the copy has Folders but no watch yet (it opens with the relay's first
  // read), so it keeps asking too, or a first read refused as busy leaves it on the copy (SPD-5).
  /* What the timer runs. Under a live socket a page that stayed visible is
     missing only the Folders whose re-read was refused, so the turn it is owed
     when the wait ends reads those — one request, where the whole read is
     fifteen and took 4 s on 8 Dec. Anything else reads everything: no socket,
     a tab that was hidden (it had no frames), nothing refused. */
  const whole = !live || behind || fromCopy
  const catchUp = useCallback((): Promise<void> => {
    const folders = [...missed.current]
    const everything = missedWhole.current
    missed.current.clear()
    missedWhole.current = false
    return folders.length && !everything && !whole && document.visibilityState === 'visible' ? reread(folders) : poll()
  }, [whole, reread, poll])
  useEffect(() => {
    const forget = (): void => {
      if (document.visibilityState !== 'visible') {
        // A hidden tab may have had no frames: whatever is refused from here on, its return reads everything.
        missed.current.clear()
        missedWhole.current = true
      }
    }
    document.addEventListener('visibilitychange', forget)
    return () => document.removeEventListener('visibilitychange', forget)
  }, [])
  const owe = useRefresh(catchUp, { interval: !live || !state?.folders.length || behind || fromCopy })
  // The link cards of Ship's own files stand down from the tick under the same socket, and read when it signals their
  // teams (cdd9cdb8): only while it watches the whole workspace, as the workspace's own poll does.
  const heardNow = live && !partial && !behind && !fromCopy && !!state?.folders.length
  useEffect(() => {
    setHeard(heardNow, heardNow && state ? cardTeams(state) : new Map())
  }, [heardNow, state])
  useEffect(() => () => setHeard(false, new Map()), [])
  useEffect(() => {
    oweRead.current = owe
  }, [owe])

  // The comparison after a reopen found something gone or missed: read again, or it shows until the next change (SPD-6).
  const pollNow = useRef(poll)
  useEffect(() => {
    pollNow.current = poll
  }, [poll])
  useEffect(() => subscribeCaughtUpLater(() => void pollNow.current()), [])

  // Behind: the browser saying it is back online asks at once, rather than at the next tick (SHI-72).
  useEffect(() => {
    if (!behind) return
    const back = (): void => void poll()
    window.addEventListener('online', back)
    return () => window.removeEventListener('online', back)
  }, [behind, poll])

  return {
    state,
    partial,
    fromCopy,
    error,
    clock,
    loading: state === null && !busy,
    busy: busy && state === null,
    refresh: reread,
    wantThreads,
    live,
  }
}
