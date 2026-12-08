// @vitest-environment jsdom
/**
 * A Ship page load's timing says where its wait went (record
 * a-page-open-timing-also-carries-when-the-copy-was-read-and-the-relay-asked-and-answered): when the saved picture
 * showed, when the copy on the device was read, when the relay was first asked and when it first answered that ask.
 * Read at the wire: the body that would leave the browser for Estiva ID.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/config', () => ({
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-ship' },
  RELEASE: 'abc123',
  RELAY_URL: 'wss://estiva.estiva.app',
}))
vi.mock('@/auth/estivaId', () => ({
  currentToken: () => ({ accessToken: 'qa-1-token' }),
  onLeavingForSignIn: () => () => {},
}))

/** A relay socket: what the page sends, and the relay's messages delivered by hand. */
class FakeSocket extends EventTarget {
  sent: string[] = []
  send(data: string) {
    this.sent.push(data)
  }
  answer(data: string) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
}

let bodies: Array<Record<string, unknown>>
let stop: () => void

async function flush() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
  vi.resetModules()
  bodies = []
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body))
      return new Response(null, { status: 202 })
    }),
  )
  window.history.replaceState({}, '', '/topics')
  document.body.innerHTML = '<main><div class="animate-pulse h-4"></div></main>'
})

afterEach(() => {
  stop()
  delete window.__shipPicture
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('a page load sends when its saved picture showed, its copy was read, and the relay was first asked and answered', async () => {
  window.__shipPicture = { shownAt: 0, path: '/topics' }
  const marks = vi.spyOn(performance, 'getEntriesByName').mockImplementation((name: string) =>
    name === 'ship-copy-loaded' ? ([{ startTime: 200 }] as PerformanceEntryList) : [],
  )
  const { startPageTimings } = await import('./pageTimings')
  stop = startPageTimings()
  await flush()

  vi.advanceTimersByTime(400)
  const socket = new FakeSocket()
  socket.send('["AUTH",{"kind":22242}]') // not an ask
  socket.send('["REQ","topics",{"kinds":[30850]}]')
  vi.advanceTimersByTime(600)
  socket.answer('["AUTH","challenge"]') // not an answer
  vi.advanceTimersByTime(100)
  socket.answer('["EOSE","topics"]')
  vi.advanceTimersByTime(500)
  document.body.innerHTML = '<main><h1>Topics</h1></main>'
  await flush()
  vi.advanceTimersByTime(1000)
  await flush()

  expect(bodies).toEqual([
    expect.objectContaining({ how: 'new-tab', waitMs: 1600, pictureMs: 0, copyMs: 200, askMs: 400, answerMs: 1100 }),
  ])
  // The ask is still sent as the page wrote it.
  expect(socket.sent).toEqual(['["AUTH",{"kind":22242}]', '["REQ","topics",{"kinds":[30850]}]'])
  marks.mockRestore()
})

it('a page load that asked the relay over HTTP first sends that ask and its answer, not a later socket ask', async () => {
  const resources = vi.spyOn(performance, 'getEntriesByType').mockImplementation(
    () =>
      [
        { name: 'https://id.estiva.app/sign', startTime: 100, responseEnd: 200 }, // not the relay
        { name: 'https://estiva.estiva.app/query', startTime: 250, responseEnd: 480 },
        { name: 'https://estiva.estiva.app/query', startTime: 300, responseEnd: 900 },
      ] as unknown as PerformanceEntryList,
  )
  const { startPageTimings } = await import('./pageTimings')
  stop = startPageTimings()
  await flush()
  vi.advanceTimersByTime(700)
  const socket = new FakeSocket()
  socket.send('["REQ","later",{}]')
  vi.advanceTimersByTime(100)
  socket.answer('["EOSE","later"]')
  document.body.innerHTML = '<main><h1>Topics</h1></main>'
  await flush()
  vi.advanceTimersByTime(1000)
  await flush()

  expect(bodies).toEqual([expect.objectContaining({ askMs: 250, answerMs: 480 })])
  resources.mockRestore()
})

it('a page load sends the relay’s last answer before it was ready, on its socket or to a POST /query', async () => {
  const resources = vi.spyOn(performance, 'getEntriesByType').mockImplementation(
    () =>
      [
        { name: 'https://estiva.estiva.app/query', startTime: 500, responseEnd: 1300 },
        { name: 'https://estiva.estiva.app/query', startTime: 1500, responseEnd: 2400 }, // after the page was ready
      ] as unknown as PerformanceEntryList,
  )
  const { startPageTimings } = await import('./pageTimings')
  stop = startPageTimings()
  await flush()
  vi.advanceTimersByTime(200)
  const socket = new FakeSocket()
  socket.send('["REQ","a",{}]')
  vi.advanceTimersByTime(400)
  socket.answer('["EOSE","a"]') // 600: the first answer
  vi.advanceTimersByTime(1000)
  socket.answer('["EVENT","b",{}]') // 1600: the last before ready
  vi.advanceTimersByTime(200)
  document.body.innerHTML = '<main><h1>Topics</h1></main>' // ready at 1800
  await flush()
  vi.advanceTimersByTime(100)
  socket.answer('["EOSE","c"]') // 1900, after ready: not the last
  vi.advanceTimersByTime(1000)
  await flush()

  expect(bodies).toEqual([expect.objectContaining({ waitMs: 1800, askMs: 200, answerMs: 600, lastMs: 1600 })])
  resources.mockRestore()
})

it('a page load whose relay never answered sends no answer time, and later asks are not timed', async () => {
  const { startPageTimings } = await import('./pageTimings')
  stop = startPageTimings()
  await flush()
  vi.advanceTimersByTime(300)
  new FakeSocket().send('["REQ","a",{}]')
  vi.advanceTimersByTime(300)
  new FakeSocket().send('["REQ","b",{}]')
  document.body.innerHTML = '<main><h1>Topics</h1></main>'
  await flush()
  vi.advanceTimersByTime(1000)
  await flush()

  expect(bodies).toHaveLength(1)
  expect(bodies[0]).toMatchObject({ askMs: 300 })
  expect(bodies[0]).not.toHaveProperty('answerMs')
  expect(bodies[0]).not.toHaveProperty('copyMs')
})
