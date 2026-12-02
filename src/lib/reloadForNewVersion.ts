/**
 * A tab opened before a deploy reloads once when it needs a part of Ship the deploy replaced (SHIP-T).
 *
 * Ship loads some parts only when they are first drawn: the app itself after sign-in, the ⌘K launcher, the comment
 * and Journal boxes, the title and description editors. Each deploy renames those files and the old ones are gone, so
 * a tab still on the old version that opens one of them for the first time cannot fetch it. On 1 Dec a person moved
 * to Projects in such a tab and got "Something went wrong" (Sentry SHIP-T). A reload would have worked, so Ship does
 * it: Vite says so with `vite:preloadError`, and the page reloads on the new version.
 *
 * Once a minute at most: a part still missing right after a reload is a real fault, not an old tab. It then fails as
 * before, and is reported.
 */
import { markPageLeaving } from '@/lib/pageLeaving'

/** How long after a reload for a missing part another one fails as it did before, instead of reloading again. */
export const RELOAD_AGAIN_AFTER_MS = 60_000

const KEY = 'ship:reloaded-for-new-version'

interface Options {
  target?: Window
  store?: Pick<Storage, 'getItem' | 'setItem'>
  now?: () => number
  reload?: () => void
}

/** Starts listening for a part of Ship that could not be fetched; safe to call once at start. */
export function reloadForNewVersion({
  target = window,
  store = target.sessionStorage,
  now = Date.now,
  reload = () => target.location.reload(),
}: Options = {}): void {
  target.addEventListener('vite:preloadError', (event) => {
    try {
      const last = Number(store.getItem(KEY)) || 0
      if (now() - last < RELOAD_AGAIN_AFTER_MS) return
      store.setItem(KEY, String(now()))
    } catch {
      // No session storage (a locked-down browser): no way to stop a loop, so fail as before.
      return
    }
    // The import then gives nothing instead of failing; what it was for breaks as the page goes, unseen.
    event.preventDefault()
    markPageLeaving()
    reload()
  })
}
