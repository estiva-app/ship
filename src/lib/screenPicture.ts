/**
 * A Ship screen as it was last seen: the markup Ship last drew for a screen, kept on the device and shown by
 * `index.html`'s inline script the moment the page arrives, before the app has loaded. The live screen replaces it in
 * place once it has drawn, and a click made on it in between is applied then, only if the same row is under it (Miky,
 * 3 Dec: "a reopened Ship screen shows as it was last seen within ~0.2 s, then the live screen replaces it, as Peek's
 * Desk does"; Peek's `src/lib/pagePicture.ts`, which this follows).
 *
 * It is markup, not an image, drawn with the stylesheet the page loads, so it is shown only when that stylesheet is
 * the one it was kept with. It belongs to the person whose copy on the device it sits beside: kept under the copy's
 * owner, shown only to them, and removed whenever the copy is (`nostr/deviceCopy.ts`). The inline script reads the
 * same keys: keep the two in step.
 */

/** Where each screen's picture is kept, by path and query: `ship-screen-picture:<path>`. */
export const PICTURE_PREFIX = 'ship-screen-picture:'
/** The screens kept, the most recently seen first. */
export const PICTURES_KEY = 'ship-screen-pictures'
/** How many screens are kept, and how much markup in all: `localStorage` holds about 5 MB for the whole of Ship. */
const PICTURES_KEPT = 8
const PICTURES_CHARS = 2_500_000
/** A screen bigger than this is not kept: it would push out every other. */
const PICTURE_CHARS = 1_000_000

/** The copy's owner on this device (`nostr/deviceCopy.ts` OWNER_KEY), read here without importing the store. */
const OWNER_KEY = 'ship-device-copy-owner'
const NOT_AN_OWNER = new Set(['signed-out', 'clearing'])
/** The session (`auth/estivaId.ts`): a picture is kept only when the person signed in is the copy's owner. */
const TOKEN_KEY = 'ship.estiva-id.token'
/** A Ship screen: each view marks itself (`data-surface`), the hand-off page aside. */
const SCREEN = '[data-surface]:not([data-surface=handoff])'

/** How long a saved screen may stand in before the live one shows regardless. */
const STAND_IN_MS = 4_000
/** How long the live screen must stay unchanged, with nothing loading, before it replaces a saved one that differs. */
const STILL_MS = 200
/** How long a drawn live screen waits for the rest when it keeps changing (Peek's SETTLE_MS, peek#492). */
const SETTLE_MS = 100
/** How long a drawn screen must stay unchanged before what it shows is kept again. */
const KEEP_AFTER_MS = 1_000

/** Anything still loading: the speed kit's placeholders (Peek's scripts/app-speed-recorder.js), the sidebar's included. */
const LOADING = '.animate-pulse,[aria-busy=true],[class*=skeleton],[data-skeleton]'
/** Something open over the screen — a dialog, a menu — is not what the next tab opens to. */
const OPEN_OVER = '[role=dialog],[role=menu],[role=listbox],[data-state=open][role]'

type Shown = {
  shownAt: number
  path?: string
  click?: { x: number; y: number }
  /** Letters typed after the click, kept for the live box (index.html). */
  typed?: string
  liveAt?: number
  drawnAt?: number
  clicked?: boolean
}

declare global {
  interface Window {
    __shipPicture?: Shown
  }
}

const COVER_ID = 'ship-picture'
/** Sent when the saved screen goes, so a save it held back can run. */
const GONE = 'ship-screen-picture-gone'

/**
 * The screen an address opens: a file's path without its title (`/topic/conversation-across-apps-<uuid>` and
 * `/topic/<uuid>` are one screen, and Ship rewrites the second to the first as it opens), then the query.
 */
const screenKey = () => location.pathname.replace(TITLED, '/$1') + location.search
// Kept the same as index.html's inline script.
const TITLED = /\/[^/]*-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?=\/|$)/g

function cover(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.getElementById(COVER_ID)
}

function stylesheet(): string | null {
  return document.querySelector('link[rel="stylesheet"][href*="/assets/"]')?.getAttribute('href') ?? null
}

const textOf = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

/** The live screen has nothing left to load: no placeholder anywhere in it, the sidebar's included. */
function liveScreenDrawn(): boolean {
  const root = document.getElementById('root')
  return !!root?.querySelector('main') && !root.querySelector(LOADING)
}

/**
 * The saved screen's element under a point, as a hit test would find it (the saved copy is inert, so the browser's
 * own does not): the deepest visible one whose box holds it — not a control drawn invisible until hover.
 */
function savedElementAt(root: HTMLElement, x: number, y: number): Element | undefined {
  let found: Element | undefined
  let foundDepth = -1
  for (const el of Array.from(root.querySelectorAll('*'))) {
    const box = el.getBoundingClientRect()
    if (!(x >= box.left && x < box.right && y >= box.top && y < box.bottom)) continue
    const style = getComputedStyle(el)
    if (style.visibility === 'hidden' || style.opacity === '0' || style.pointerEvents === 'none') continue
    let depth = 0
    let faded = false
    for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
      depth++
      if (getComputedStyle(p).opacity === '0') faded = true
    }
    if (!faded && depth >= foundDepth) [found, foundDepth] = [el, depth]
  }
  return found
}

/** A control that does something where it is (accept, undo, a status, a menu): never pressed for the person. */
const CONTROL = 'button,[role=button],[role=menuitem],[role=checkbox],[role=switch],[role=tab],select,summary'

/**
 * Where a click on an element goes: the link it opens — only when no control sits between it and the link — or the
 * box it puts the cursor in, by what the box reads. Nothing else is carried over to the live screen.
 */
function destinationOf(el: Element | null | undefined): string {
  if (!el) return ''
  const link = el.closest('a[href]')
  const control = el.closest(CONTROL)
  if (link && !(control && link.contains(control))) return `link|${link.getAttribute('href')}`
  const box = el.closest(BOX)
  if (box) return `box|${box.tagName}|${box.getAttribute('placeholder') ?? box.getAttribute('aria-label') ?? ''}|${textOf(box)}`
  return ''
}

/**
 * The live screen has drawn: the saved one goes. A click made on it opens the same link on the live screen, or puts
 * the cursor in the same box with the letters typed since — never anything else, so a list that moved meanwhile opens
 * nothing, and no button is ever pressed for the person (review-security: an Accept that moved under the point).
 */
export function revealLiveScreen(): void {
  const el = cover()
  const shown = typeof window === 'undefined' ? undefined : window.__shipPicture
  if (!el) return
  const click = shown?.click
  const saved = click ? destinationOf(savedElementAt(el, click.x, click.y)) : ''
  el.remove()
  if (shown) shown.liveAt = Math.round(performance.now())
  window.dispatchEvent(new Event(GONE))
  if (!click || !saved) return
  const live = document.elementFromPoint(click.x, click.y)
  if (!live || destinationOf(live) !== saved) return
  if (shown) shown.clicked = true
  if (saved.startsWith('box|')) typeInto(live, shown?.typed ?? '')
  else live.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: click.x, clientY: click.y }))
}

/** A box: a text field, or an editor's editable part. */
const BOX = 'textarea,input,[contenteditable=""],[contenteditable=true]'

/**
 * The letters typed on the saved screen after a click on a box go into the live box under the same point, at its end,
 * as typing would have put them (core flow 4: "typing in the comment box as soon as it shows keeps every letter").
 */
function typeInto(live: Element, typed: string): void {
  const box = (live.closest(BOX) ?? live.querySelector(BOX)) as HTMLElement | null
  if (!box) return
  box.focus()
  if (!typed) return
  if (box instanceof HTMLTextAreaElement || box instanceof HTMLInputElement) {
    box.setRangeText(typed, box.value.length, box.value.length, 'end')
    box.dispatchEvent(new Event('input', { bubbles: true }))
    return
  }
  // An editor takes it as typed text, through its own input handling.
  const selection = window.getSelection()
  selection?.selectAllChildren(box)
  selection?.collapseToEnd()
  document.execCommand('insertText', false, typed)
}

/**
 * Started with the app, when `index.html` showed a saved screen: it gives way to the live one as soon as that has
 * drawn and reads the same or has stopped changing, at once when the person goes to another screen, and after
 * {@link STAND_IN_MS} whatever happened — a sign-in screen or an error must never sit under it.
 */
export function watchScreenPicture(): void {
  const el = cover()
  const root = typeof document === 'undefined' ? null : document.getElementById('root')
  if (!el || !root) return
  const path = window.__shipPicture?.path ?? screenKey()
  const saved = textOf(el.querySelector('main'))
  const started = performance.now()
  let changedAt = started
  const changes = new MutationObserver(() => (changedAt = performance.now()))
  // What is drawn, not attributes: a live screen restyling itself must not hold the saved one up.
  changes.observe(root, { subtree: true, childList: true, characterData: true })
  let drawnAt: number | undefined
  const check = () => {
    if (!cover()) return changes.disconnect()
    const now = performance.now()
    // Search, a menu or a dialog opened on the live screen (Ctrl+K, core flow 10) is shown at once.
    const opened = Array.from(document.querySelectorAll(OPEN_OVER)).some((o) => !el.contains(o))
    if (screenKey() !== path || now - started > STAND_IN_MS || opened) {
      changes.disconnect()
      return revealLiveScreen()
    }
    const drawn = liveScreenDrawn()
    // A screen that goes back to a placeholder starts the wait again.
    drawnAt = drawn ? (drawnAt ?? now) : undefined
    const shown = window.__shipPicture
    if (shown && drawnAt !== undefined && shown.drawnAt === undefined) shown.drawnAt = Math.round(drawnAt)
    const same = saved !== '' && textOf(root.querySelector('main')) === saved
    const settled = same || now - changedAt > STILL_MS || (drawnAt !== undefined && now - drawnAt > SETTLE_MS)
    if (drawn && settled) {
      changes.disconnect()
      return revealLiveScreen()
    }
    requestAnimationFrame(check)
  }
  requestAnimationFrame(check)
}

/** Whom the session on this device is for, or undefined. */
function signedInPerson(): string | undefined {
  try {
    const session = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as { pubkey?: unknown } | null
    return typeof session?.pubkey === 'string' ? session.pubkey : undefined
  } catch {
    return undefined
  }
}

function keptScreens(): string[] {
  try {
    const kept = JSON.parse(localStorage.getItem(PICTURES_KEY) ?? '[]') as unknown
    return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

/**
 * Keep what this screen shows now, for the next tab. Only a whole screen — nothing loading, nothing open over it — and
 * only for the copy's owner. Element ids are dropped (the live screen has its own), and so are pictures this page made
 * for itself, which mean nothing in another.
 */
export function saveScreenPicture(person: string): void {
  try {
    if (cover() || !liveScreenDrawn() || document.querySelector(OPEN_OVER)) return
    const owner = localStorage.getItem(OWNER_KEY)
    const css = stylesheet()
    const root = document.getElementById('root')
    if (!owner || NOT_AN_OWNER.has(owner) || !css || !root) return
    // One of Ship's screens, never the sign-in page or a hand-off on its way elsewhere; and the person signed in here
    // is the copy's owner, as the inline script checks before showing it.
    if (!root.querySelector(SCREEN)) return
    // The person this page opened as, still the one signed in and the copy's owner: a tab left open while someone else
    // signed in elsewhere keeps nothing under their name (review-security).
    if (owner.slice(owner.lastIndexOf('|') + 1) !== person || signedInPerson() !== person) return
    // On a copy of the elements, never on the markup's text: a title reading ` id="` would steer a pattern into the
    // next element's attributes (peek#492 review).
    const copy = root.cloneNode(true) as HTMLElement
    copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'))
    copy.querySelectorAll('img[src^="blob:"]').forEach((img) => img.removeAttribute('src'))
    const html = copy.innerHTML
    if (html.length > PICTURE_CHARS) return
    const key = screenKey()
    const value = JSON.stringify({ owner, css, html })
    const before = keptScreens()
    // A screen that settled back to what is kept, already the most recent, costs no write.
    if (before[0] === key && localStorage.getItem(PICTURE_PREFIX + key) === value) return
    const screens = [key, ...before.filter((k) => k !== key)]
    localStorage.setItem(PICTURE_PREFIX + key, value)
    // The oldest go first: past the count, past the size, or when storage is full.
    let chars = 0
    const keep: string[] = []
    for (const k of screens) {
      const size = localStorage.getItem(PICTURE_PREFIX + k)?.length ?? 0
      if (!size) continue
      if (keep.length >= PICTURES_KEPT || chars + size > PICTURES_CHARS) {
        localStorage.removeItem(PICTURE_PREFIX + k)
        continue
      }
      chars += size
      keep.push(k)
    }
    localStorage.setItem(PICTURES_KEY, JSON.stringify(keep))
  } catch {
    // Full or blocked storage: the oldest screen goes, and the next tab draws this one as before.
    try {
      const screens = keptScreens()
      const oldest = screens.at(-1)
      if (oldest !== undefined) {
        localStorage.removeItem(PICTURE_PREFIX + oldest)
        localStorage.setItem(PICTURES_KEY, JSON.stringify(screens.slice(0, -1)))
      }
    } catch {
      // Nothing more to do without storage.
    }
  }
}

/**
 * Keep each screen as it is seen: once it has stopped changing for a second, and as the tab is left, so the next tab
 * opening it gets what this one showed last. Started once with the app.
 */
export function keepScreenPictures(): () => void {
  const root = typeof document === 'undefined' ? null : document.getElementById('root')
  // Kept for the person signed in as Ship enters the app, and only for them, for this page's life.
  const person = signedInPerson()
  if (!root || !person) return () => undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const save = () => saveScreenPicture(person)
  // Off the path of anything the person does.
  const keepSoon = () => {
    clearTimeout(timer)
    timer = setTimeout(() => (typeof requestIdleCallback === 'function' ? requestIdleCallback(save, { timeout: 2_000 }) : save()), KEEP_AFTER_MS)
  }
  const onHide = () => {
    if (document.visibilityState === 'hidden') save()
  }
  const changes = new MutationObserver(keepSoon)
  changes.observe(root, { subtree: true, childList: true, characterData: true, attributes: true })
  keepSoon()
  window.addEventListener(GONE, keepSoon)
  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('pagehide', save)
  return () => {
    clearTimeout(timer)
    changes.disconnect()
    window.removeEventListener(GONE, keepSoon)
    document.removeEventListener('visibilitychange', onHide)
    window.removeEventListener('pagehide', save)
  }
}

/** Sign-out, or another person's copy: every saved screen goes with it. */
export function clearScreenPictures(): void {
  try {
    const keys = new Set(keptScreens().map((k) => PICTURE_PREFIX + k))
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith(PICTURE_PREFIX)) keys.add(key)
    }
    for (const key of keys) localStorage.removeItem(key)
    localStorage.removeItem(PICTURES_KEY)
  } catch {
    // Nothing kept without storage.
  }
}
