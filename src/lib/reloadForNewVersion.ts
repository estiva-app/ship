/**
 * A tab opened before a deploy reloads once when it needs a part of Ship the deploy replaced (SHIP-T).
 *
 * Ship loads some parts only when they are first drawn: the app itself after sign-in, the comment and Journal boxes,
 * the title and description editors; the ⌘K launcher once the app is idle. Each deploy renames those files and the old ones are gone, so
 * a tab still on the old version that opens one of them for the first time cannot fetch it. On 1 Dec a person moved
 * to Projects in such a tab and got "Something went wrong" (Sentry SHIP-T). A reload would have worked, so Ship does
 * it: Vite says so with `vite:preloadError`, and the page reloads on the new version.
 *
 * Not when the browser is offline: a reload then shows the browser's own "no internet" page in place of Ship. And
 * once a minute at most: a part still missing right after a reload is a real fault, not an old tab. Both fail as
 * before, and are reported.
 */

/** How long after a reload for a missing part another one fails as it did before, instead of reloading again. */
export const RELOAD_AGAIN_AFTER_MS = 60_000

/** How long the crash of the part that broke goes unreported while the page reloads; a reload the person cancelled
 * ("Leave site?", Stay) reports again after it. */
export const RELOAD_HOLDS_MS = 10_000

const KEY = 'ship:reloaded-for-new-version'

let reloadingUntil = 0

/** True while Ship is reloading the page for a new version: a crash now is the part that broke, seen by nobody. */
export function reloadingForNewVersion(): boolean {
  return Date.now() < reloadingUntil
}

interface Options {
  target?: Window
  /** sessionStorage by default, read only when a part fails: a browser that blocks storage throws on reading it. */
  store?: () => Pick<Storage, 'getItem' | 'setItem'>
  now?: () => number
  online?: () => boolean
  reload?: () => void
}

/** Starts listening for a part of Ship that could not be fetched; safe to call once at start. */
export function reloadForNewVersion({
  target = window,
  store = () => target.sessionStorage,
  now = Date.now,
  online = () => target.navigator?.onLine !== false,
  reload = () => target.location.reload(),
}: Options = {}): void {
  target.addEventListener('vite:preloadError', (event) => {
    if (!online()) return
    try {
      const storage = store()
      const last = Number(storage.getItem(KEY)) || 0
      if (now() - last < RELOAD_AGAIN_AFTER_MS) return
      storage.setItem(KEY, String(now()))
    } catch {
      // No session storage (a locked-down browser): no way to stop a loop, so fail as before.
      return
    }
    // The import then gives nothing instead of failing; what it was for breaks as the page goes, unseen.
    event.preventDefault()
    reloadingUntil = Date.now() + RELOAD_HOLDS_MS
    reload()
  })
}
