// @vitest-environment jsdom
/**
 * A Ship screen as it was last seen (Miky, 3 Dec): kept for the copy's owner, shown by index.html before the app has
 * loaded only to that person, wiped with the copy, and replaced by the live screen once it has drawn.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memorySnapshotStorage } from '@estiva-app/platform'
import { PICTURE_PREFIX, keepScreenPictures, saveScreenPicture, watchScreenPicture } from './screenPicture'
import { OWNER_KEY, SIGNED_OUT, clearDeviceCopy, openDeviceCopy, resetDeviceCopyForTest } from '../nostr/deviceCopy'

const RELAY = 'https://relay.test'
const ME = 'a'.repeat(64)
const SOMEONE = 'b'.repeat(64)
const OWNER = `${RELAY}|${ME}`
const PATH = '/projects'
const CSS = '/assets/index-abc.css'

/** index.html's inline script that shows the saved screen, run as the browser runs it when the page arrives. */
const showScript = (() => {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')
  const found = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('ship-screen-picture:'))
  if (!found) throw new Error('index.html shows no saved screen')
  return found
})()

function signIn(pubkey: string, token: { expiresAt?: number; refreshToken?: string } = { refreshToken: 'rt' }) {
  localStorage.setItem('ship.estiva-id.token', JSON.stringify({ accessToken: 'at', pubkey, expiresAt: 0, ...token }))
}

function draw(screen: string, css = CSS) {
  document.head.innerHTML = `<link rel="stylesheet" href="${css}">`
  document.body.innerHTML = `<div id="root"><nav>Sidebar</nav><main>${screen}</main></div>`
}

/** A new tab opening the same address: the page arrives empty and index.html's script runs. */
function reopen(css = CSS) {
  delete window.__shipPicture
  document.head.innerHTML = `<link rel="stylesheet" href="${css}">`
  document.body.innerHTML = '<div id="root"></div>'
  new Function(showScript)()
  return document.getElementById('ship-picture')
}

const kept = (path = PATH) => localStorage.getItem(PICTURE_PREFIX + path)

describe('a Ship screen as it was last seen', () => {
  beforeEach(() => {
    localStorage.clear()
    history.replaceState(null, '', PATH)
    localStorage.setItem(OWNER_KEY, OWNER)
    signIn(ME)
  })
  afterEach(() => {
    vi.useRealTimers()
    resetDeviceCopyForTest()
  })

  it('opens the next tab on what this one showed, without its element ids or the pictures only this page could show', () => {
    draw('<div data-surface="projects"><span id="row-1">Ship opens instantly</span><img src="blob:https://ship.estiva.app/1"></div>')
    saveScreenPicture(ME)
    const cover = reopen()
    expect(cover?.textContent).toContain('Ship opens instantly')
    expect(cover?.textContent).toContain('Sidebar')
    expect(cover?.querySelector('[id]')).toBeNull()
    expect(cover?.querySelector('img')?.hasAttribute('src')).toBe(false)
  })

  it('runs nothing written into a kept screen by anything but Ship: no script, frame or handler is shown', () => {
    const value = { owner: OWNER, css: CSS, html: '<main>Rows<img src="x" onerror="window.__ran=1"><script>window.__ran=2</script><iframe src="https://evil.test"></iframe><a href="javascript:void 0">x</a></main>' }
    localStorage.setItem(PICTURE_PREFIX + PATH, JSON.stringify(value))
    const cover = reopen()
    expect(cover?.textContent).toContain('Rows')
    expect(cover?.querySelector('script,iframe,[onerror]')).toBeNull()
    expect(cover?.querySelector('a')?.hasAttribute('href')).toBe(false)
  })

  it('keeps each screen at its own address: another screen opens on nothing saved', () => {
    draw('<div data-surface="projects">Ship opens instantly</div>')
    saveScreenPicture(ME)
    history.replaceState(null, '', '/issues')
    expect(reopen()).toBeNull()
    history.replaceState(null, '', PATH)
    expect(reopen()?.textContent).toContain('Ship opens instantly')
  })

  it('opens a file on what it showed whether its address carries the title or not, as Ship rewrites one to the other', () => {
    const id = 'de0f339b-f24e-4d3c-8932-459a11fc9f71'
    history.replaceState(null, '', `/topic/conversation-across-apps-${id}`)
    draw('<div data-surface="topic">Conversation across apps</div>')
    saveScreenPicture(ME)
    history.replaceState(null, '', `/topic/${id}`)
    expect(reopen()?.textContent).toContain('Conversation across apps')
  })

  it('is never shown to someone else signed in on the device, nor after a deploy changed the stylesheet', () => {
    draw('<div data-surface="projects">Ship opens instantly</div>')
    saveScreenPicture(ME)
    signIn(SOMEONE)
    expect(reopen()).toBeNull()
    signIn(ME)
    expect(reopen('/assets/index-new.css')).toBeNull()
    localStorage.removeItem('ship.estiva-id.token')
    expect(reopen()).toBeNull()
  })

  it('is shown while the sign-in on the device can still be used or renewed, and never once it cannot', () => {
    draw('<div data-surface="projects">Ship opens instantly</div>')
    saveScreenPicture(ME)
    signIn(ME, { refreshToken: undefined, expiresAt: Date.now() - 1 })
    expect(reopen()).toBeNull()
    signIn(ME, { refreshToken: undefined, expiresAt: Date.now() + 60_000 })
    expect(reopen()).not.toBeNull()
    signIn(ME, { refreshToken: 'rt', expiresAt: Date.now() - 1 })
    expect(reopen()).not.toBeNull()
  })

  it('keeps nothing while the screen is loading, has a dialog open, is the sign-in page, or nobody owns the copy', () => {
    draw('<div data-surface="projects"><div class="animate-pulse"></div></div>')
    saveScreenPicture(ME)
    expect(kept()).toBeNull()

    draw('<div data-surface="projects">Ship opens instantly<div role="dialog">New issue</div></div>')
    saveScreenPicture(ME)
    expect(kept()).toBeNull()

    draw('<div>Sign in with Estiva ID</div>')
    saveScreenPicture(ME)
    expect(kept()).toBeNull()

    draw('<div data-surface="projects">Ship opens instantly</div>')
    signIn(SOMEONE)
    saveScreenPicture(ME)
    expect(kept()).toBeNull()

    signIn(ME)
    localStorage.setItem(OWNER_KEY, SIGNED_OUT)
    saveScreenPicture(ME)
    expect(kept()).toBeNull()
  })

  it('keeps nothing from a tab still showing one person after another signed in elsewhere on the device', () => {
    draw('<div data-surface="projects">Only I can read this</div>')
    signIn(SOMEONE)
    localStorage.setItem(OWNER_KEY, `${RELAY}|${SOMEONE}`)
    saveScreenPicture(ME)
    expect(kept()).toBeNull()
    expect(reopen()).toBeNull()
  })

  it('goes with the copy at sign-out, and when another person’s copy opens on the device', async () => {
    resetDeviceCopyForTest(memorySnapshotStorage())
    draw('<div data-surface="projects">Ship opens instantly</div>')
    saveScreenPicture(ME)
    expect(kept()).not.toBeNull()
    await clearDeviceCopy()
    expect(kept()).toBeNull()

    resetDeviceCopyForTest(memorySnapshotStorage())
    localStorage.setItem(OWNER_KEY, OWNER)
    saveScreenPicture(ME)
    expect(kept()).not.toBeNull()
    openDeviceCopy(RELAY, SOMEONE)
    expect(kept()).toBeNull()
  })

  it('keeps the screen once it has stopped changing for a second, not while it is still drawing', async () => {
    vi.useFakeTimers()
    draw('<div data-surface="projects"><div class="animate-pulse"></div></div>')
    const stop = keepScreenPictures()
    const main = document.querySelector('main')!
    main.innerHTML = '<div data-surface="projects">Ship opens instantly</div>'
    await vi.advanceTimersByTimeAsync(500)
    expect(kept()).toBeNull()
    await vi.advanceTimersByTimeAsync(3_000)
    expect(JSON.parse(kept()!).html).toContain('Ship opens instantly')
    stop()
  })

  describe('the live screen takes over', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      draw('<div data-surface="projects">Ship opens instantly</div>')
      saveScreenPicture(ME)
    })

    it('only once it has drawn: never while it still shows a placeholder', async () => {
      reopen()
      document.getElementById('root')!.innerHTML = '<main><div class="animate-pulse"></div></main>'
      watchScreenPicture()
      await vi.advanceTimersByTimeAsync(1_000)
      expect(document.getElementById('ship-picture')).not.toBeNull()
      const live = document.getElementById('root')!.querySelector('main')!
      live.innerHTML = '<div data-surface="projects">Ship opens instantly, and a new row</div>'
      await vi.advanceTimersByTimeAsync(300)
      expect(document.getElementById('ship-picture')).toBeNull()
      expect(document.querySelector('main')?.textContent).toContain('a new row')
    })

    it('after 4 s whatever the live page shows, so a sign-in page or an error never sits under it', async () => {
      reopen()
      document.getElementById('root')!.innerHTML = '<div class="animate-pulse">Signing in…</div>'
      watchScreenPicture()
      await vi.advanceTimersByTimeAsync(3_500)
      expect(document.getElementById('ship-picture')).not.toBeNull()
      await vi.advanceTimersByTimeAsync(1_000)
      expect(document.getElementById('ship-picture')).toBeNull()
    })

    it('at once when Search or a dialog opens on the live screen under it', async () => {
      reopen()
      document.getElementById('root')!.innerHTML = '<main><div class="animate-pulse"></div></main>'
      watchScreenPicture()
      await vi.advanceTimersByTimeAsync(100)
      document.body.insertAdjacentHTML('beforeend', '<div role="dialog">Search</div>')
      await vi.advanceTimersByTimeAsync(50)
      expect(document.getElementById('ship-picture')).toBeNull()
    })

    it('at once when the person goes to another screen', async () => {
      reopen()
      document.getElementById('root')!.innerHTML = '<main><div class="animate-pulse"></div></main>'
      watchScreenPicture()
      await vi.advanceTimersByTimeAsync(100)
      history.pushState(null, '', '/issues')
      await vi.advanceTimersByTimeAsync(50)
      expect(document.getElementById('ship-picture')).toBeNull()
    })
  })

  describe('a click on the saved screen', () => {
    /** jsdom lays nothing out: the row under the click is the one marked, in both the saved and the live screen. */
    function underClick(live: () => Element | null) {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const hit = this.hasAttribute('data-row')
        return { left: 0, top: 0, right: hit ? 100 : 0, bottom: hit ? 100 : 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }
      })
      document.elementFromPoint = () => live()
    }

    /** The saved screen shows `savedRow`, the click lands on it, the live screen draws `liveRow`: what was clicked there. */
    async function clickThenDraw(savedRow: string, liveRow: string) {
      vi.useFakeTimers()
      draw(`<div data-surface="projects"><ul>${savedRow}</ul></div>`)
      saveScreenPicture(ME)
      reopen()!.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 }))
      const opened: string[] = []
      const root = document.getElementById('root')!
      root.innerHTML = `<main><div data-surface="projects"><ul>${liveRow}</ul></div></main>`
      root.addEventListener('click', (e) => opened.push((e.target as Element).textContent ?? ''))
      underClick(() => root.querySelector('[data-row]'))
      watchScreenPicture()
      await vi.advanceTimersByTimeAsync(300)
      expect(document.getElementById('ship-picture')).toBeNull()
      return opened
    }
    const row = (href: string, title: string) => `<li><a href="${href}"><span data-row>${title}</span></a></li>`

    afterEach(() => vi.restoreAllMocks())

    it('opens the same row on the live screen', async () => {
      const ship = row('/project/ship-opens-instantly-1', 'Ship opens instantly')
      expect(await clickThenDraw(ship, ship)).toEqual(['Ship opens instantly'])
    })

    it('opens nothing when another row has moved under it meanwhile, even one that reads the same', async () => {
      const ship = row('/project/ship-opens-instantly-1', 'Ship opens instantly')
      expect(await clickThenDraw(ship, row('/project/peek-opens-instantly-2', 'Peek opens instantly'))).toEqual([])
      expect(await clickThenDraw(ship, row('/project/ship-opens-instantly-3', 'Ship opens instantly'))).toEqual([])
    })

    it('never presses a button for the person: an Accept on the saved screen accepts nothing on the live one', async () => {
      const accept = '<li><span>Insight waiting<button data-row>Accept</button></span></li>'
      expect(await clickThenDraw(accept, accept)).toEqual([])
    })

    it('on the comment box keeps every letter typed before the live box was there', async () => {
      vi.useFakeTimers()
      draw('<div data-surface="issue"><textarea data-row placeholder="Write a comment"></textarea></div>')
      saveScreenPicture(ME)
      reopen()!.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 }))
      for (const key of ['H', 'i', 'x', 'Backspace', '!']) document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      const root = document.getElementById('root')!
      root.innerHTML = '<main><div data-surface="issue"><textarea data-row placeholder="Write a comment"></textarea></div></main>'
      underClick(() => root.querySelector('[data-row]'))
      watchScreenPicture()
      await vi.advanceTimersByTimeAsync(300)
      const box = root.querySelector('textarea')!
      expect(box.value).toBe('Hi!')
      expect(document.activeElement).toBe(box)
    })
  })
})
