/**
 * Ship's page-open timings: how long a person waited for a page to open goes
 * to Estiva ID, signed in, and on to Sentry, beside the crash reports. Built
 * from a fixed list by `@estiva-app/platform`'s timer: the kind of screen (the
 * same page names crash reports use), how it was opened, the wait. Never the
 * address, a title or which issue or project it was.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/page-open-timings-go-to-sentry-named-by-the-person-built-from-an-allowed-list.md
 */
import { browserPage, createPageTimer, type OpenSteps } from '@estiva-app/platform'
import { currentToken, onLeavingForSignIn } from '@/auth/estivaId'
import { ID_CONFIG, RELAY_URL, RELEASE } from '@/config'
import { onOpen } from '@/router'
import { copyKeptAtOpen } from '@/nostr/deviceCopy'
import { SCREENS, screenOf } from './errorReports'

export const pageTimer = createPageTimer({
  endpoint: `${ID_CONFIG?.base ?? ''}/timing`,
  release: RELEASE,
  // Signed out, or a build without sign-in: nothing is sent.
  token: () => (ID_CONFIG ? currentToken()?.accessToken : undefined),
  screen: () => screenOf(window.location.pathname + window.location.search),
  screens: SCREENS,
  page: browserPage(window),
  // When index.html showed the screen as it was last seen.
  picture: () => window.__shipPicture?.shownAt,
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-page-open-timing-also-carries-when-the-copy-was-read-and-the-relay-asked-and-answered.md
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-page-open-timing-also-carries-the-relays-last-answer-before-the-screen-was-current.md
  steps: (ready) => ({
    ...firstRelayAsk(),
    last: lastRelayAnswer(ready),
    copy: performance.getEntriesByName('ship-copy-loaded')[0]?.startTime,
  }),
  // Where the wait went, and whether the copy on this device held anything when the page load read it.
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-page-open-timing-also-carries-where-its-wait-went-and-a-move-inside-the-app-sends-it-too.md
  tally: { kept: copyKeptAtOpen },
})

/** When each answer arrived on the socket that carried the load's first ask; at most this many are noted. */
const socketAnswers: number[] = []
const MAX_ANSWERS = 2000

/** The relay's last answer, on that socket or to a `POST /query`, that had arrived by `ready`. */
function lastRelayAnswer(ready: number): number | undefined {
  const times = [...socketAnswers, ...relayQueries().map((entry) => entry.responseEnd)].filter(
    (t) => t > 0 && t <= ready,
  )
  return times.length ? Math.max(...times) : undefined
}

/** The browser's own timings of this page's `POST /query` requests to the relay, oldest first. */
function relayQueries(): PerformanceResourceTiming[] {
  let host: string
  try {
    host = new URL(RELAY_URL).host
  } catch {
    return []
  }
  return (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter((entry) => {
    try {
      const url = new URL(entry.name)
      return url.host === host && url.pathname === '/query'
    } catch {
      return false
    }
  })
}

/** This page load's first ask of the relay and the relay's first answer to it, on the page's own clock. */
const relaySteps: OpenSteps = {}
const ASK = /^\["(REQ|COUNT|NEG-OPEN)"/

/**
 * The load's first ask of the relay, on its socket or as a `POST /query` (the browser's own timing of that request:
 * when it went, when its answer had arrived), whichever came first, with the answer to that same ask.
 */
function firstRelayAsk(): OpenSteps {
  const [query] = relayQueries()
  if (query && (relaySteps.ask === undefined || query.startTime < relaySteps.ask))
    return { ask: query.startTime, answer: query.responseEnd > 0 ? query.responseEnd : undefined }
  return { ...relaySteps }
}
const ANSWER = /^\["(EVENT|EOSE|CLOSED|COUNT|NEG-MSG|NEG-ERR)"/

/**
 * Notes the load's first ask, on whichever socket sends it, and when each answer on that socket arrived; then the
 * browser's own `send` is back. Reads only the message's first word, and keeps nothing of it but the time.
 */
function timeFirstRelayAsk(): () => void {
  const proto = typeof WebSocket === 'undefined' ? undefined : WebSocket.prototype
  if (!proto) return () => {}
  const send = proto.send
  const restore = () => {
    if (proto.send === timedSend) proto.send = send
  }
  function timedSend(this: WebSocket, ...args: Parameters<WebSocket['send']>): void {
    const [data] = args
    if (typeof data === 'string' && ASK.test(data)) {
      restore()
      relaySteps.ask = performance.now()
      const socket = this
      socket.addEventListener('message', function answered(event: MessageEvent) {
        if (typeof event.data !== 'string' || !ANSWER.test(event.data)) return
        const now = performance.now()
        relaySteps.answer ??= now
        socketAnswers.push(now)
        if (socketAnswers.length >= MAX_ANSWERS) socket.removeEventListener('message', answered)
      })
    }
    return send.apply(this, args)
  }
  proto.send = timedSend
  return restore
}

/** Times this page load, then every page opened in place: a click, back or forward. Returns the way to stop. */
export function startPageTimings(): () => void {
  const stopRelay = timeFirstRelayAsk()
  pageTimer.loaded()
  const off = onOpen(() => pageTimer.opened())
  // A new tab passing through Estiva ID to sign in is timed from its first page (Miky, 19 Nov).
  const offLeaving = onLeavingForSignIn(() => pageTimer.leaving())
  return () => {
    off()
    offLeaving()
    stopRelay()
    pageTimer.stop()
  }
}
