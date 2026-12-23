import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

interface Request {
  id: string
  method: string
  params: string[]
}
interface Reply {
  id: string
  result?: string
  error?: string
}

const ME = 'a1'.repeat(32)

/** The signer on the device, as Estiva ID's `/signer` page answers it. */
const signer = vi.hoisted(() => ({
  sent: [] as Request[],
  deliver: (_reply: Reply) => {},
  /** A laptop that just woke: the signer's page is there and answers nothing. */
  silent: false,
}))

vi.mock('@estiva-app/identity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@estiva-app/identity')>()),
  frameTransport: () => ({
    send: (request: Request) => {
      signer.sent.push(request)
      // Who is signed in is answered whether or not the key is open.
      if (request.method === 'get_public_key' && !signer.silent)
        queueMicrotask(() => signer.deliver({ id: request.id, result: 'a1'.repeat(32) }))
    },
    listen: (onReply: (reply: Reply) => void) => {
      signer.deliver = onReply
      return () => {}
    },
    reload: async () => {},
    close: () => {},
  }),
}))
vi.mock('../config', () => ({ ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'ship' } }))
/** Ship's sign-in on this page: ended or not, as `estivaId.ts` keeps it. */
const session = vi.hoisted(() => {
  let ended: string | null = null
  const listeners = new Set<() => void>()
  return {
    ended: () => ended,
    end: () => {
      ended = 'session_expired'
      for (const listener of listeners) listener()
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    reset: () => void (ended = null),
  }
})
vi.mock('./estivaId', () => {
  const token = { accessToken: 'token', pubkey: 'a1'.repeat(32) }
  return {
    // `currentToken` for `api/nip44.ts`, `heldToken` for whose key the signer must hold.
    currentToken: () => token,
    heldToken: () => token,
    endSessionSignedOutOfEstivaId: session.end,
    sessionEnded: session.ended,
    subscribeSessionEnded: session.subscribe,
    comeBack: () => undefined,
  }
})
vi.mock('./boot', () => ({ enterFromShell: () => Promise.resolve() }))
vi.mock('../lib/heardFailures', () => ({ heardFromId: () => {} }))
/** What the app reported, by message. */
const reported = vi.hoisted(() => [] as string[])
vi.mock('../lib/errorReports', () => ({ errorReporter: { report: (error: Error) => reported.push(error.message) } }))

import { KeyGate, SessionGate } from './SessionGate'
import { nip44, nip44UnlessRefused } from '../api/nip44'
import { signOnDevice, useSignerSilent } from './deviceKeys'

const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/161.0 Safari/537.36'
const SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const CARD = 'https://id.estiva.app/unlock?app=Ship'
const ENTER = 'Continue with your passkey to enter.'

const assign = vi.fn()
const fetched = vi.fn()

beforeAll(() => {
  // The signer answers registered apps only: this page is Ship on its own address.
  vi.stubGlobal('location', Object.assign(new URL('https://ship.estiva.app/app/topics'), { assign }))
  // Anything that reached Estiva ID's `/sign` or `/nip44/*` would come through here.
  vi.stubGlobal('fetch', fetched)
})

afterEach(() => {
  signer.sent.length = 0
  sessionStorage.clear()
  localStorage.clear()
  vi.restoreAllMocks()
  assign.mockClear()
  fetched.mockClear()
  session.reset()
})

/** The last request of `method` the signer received. */
async function asked(method: string): Promise<Request> {
  await vi.waitFor(() => expect(signer.sent.some((r) => r.method === method)).toBe(true))
  return signer.sent.findLast((r) => r.method === method) as Request
}

describe('Ship signing and decrypting on the device', () => {
  it('decrypts a read-state blob with the key on the device, asking Estiva ID for nothing', async () => {
    const decrypting = nip44.decrypt('ciphertext')
    const request = await asked('nip44_decrypt')
    expect(request.params).toEqual([ME, 'ciphertext'])
    signer.deliver({ id: request.id, result: '{"markers":[]}' })
    expect(await decrypting).toBe('{"markers":[]}')
    expect(fetched).not.toHaveBeenCalled()
  })

  it('encrypts to the person themself on the device, asking Estiva ID for nothing', async () => {
    const encrypting = nip44.encrypt('{"markers":[]}')
    const request = await asked('nip44_encrypt')
    expect(request.params).toEqual([ME, '{"markers":[]}'])
    signer.deliver({ id: request.id, result: 'sealed' })
    expect(await encrypting).toBe('sealed')
    expect(fetched).not.toHaveBeenCalled()
  })

  it('signs an event in NIP-46 words and returns what the signer signed, asking Estiva ID for nothing', async () => {
    const unsigned = { kind: 22242, pubkey: ME, created_at: 1765400000, tags: [['relay', 'wss://relay']], content: '' }
    const signing = signOnDevice(unsigned, 'token', ME)
    const request = await asked('sign_event')
    expect(JSON.parse(request.params[0] ?? '{}')).toEqual({
      kind: 22242,
      created_at: 1765400000,
      tags: [['relay', 'wss://relay']],
      content: '',
    })
    signer.deliver({ id: request.id, result: JSON.stringify({ ...unsigned, id: 'e'.repeat(64), sig: 'f'.repeat(128) }) })
    expect((await signing).pubkey).toBe(ME)
    expect(fetched).not.toHaveBeenCalled()
  })

  it('when the signer says the browser is signed out of Estiva ID, shows the passkey screen in place of the page, asking Estiva ID for nothing', async () => {
    // 77d13eb4: Edge dropped Estiva ID's cookie overnight, and Ship said "Could not load — the sign-in had ended".
    render(
      <SessionGate>
        <p>the page</p>
      </SessionGate>,
    )
    expect(screen.getByText('the page')).toBeTruthy()
    const unsigned = { kind: 27235, pubkey: ME, created_at: 1765400000, tags: [], content: '' }
    const signing = signOnDevice(unsigned, 'token', ME).catch((error: unknown) => error)
    const request = await asked('sign_event')
    await act(async () => {
      signer.deliver({ id: request.id, error: 'not_signed_in' })
      await signing
    })
    expect(screen.queryByText('the page')).toBeNull()
    expect(screen.queryByText(/session ended/i)).not.toBeNull()
    expect(fetched).not.toHaveBeenCalled()
  })

  it('keeps a read-state slot the signer refuses for now, and drops only one it cannot ever decrypt', async () => {
    const refused = nip44UnlessRefused.decrypt('ciphertext')
    signer.deliver({ id: (await asked('nip44_decrypt')).id, error: 'kind_not_allowed' })
    await expect(refused).rejects.toThrow()
    signer.sent.length = 0

    const rotated = nip44UnlessRefused.decrypt('rotated')
    signer.deliver({ id: (await asked('nip44_decrypt')).id, error: 'undecryptable' })
    expect(await rotated).toBeUndefined()
  })
})

describe('Ship on a browser whose key is not open yet', () => {
  it('on Chrome, sends the tab to one Continue card that returns here, and shows the page once the key opens', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(CHROME)
    render(
      <KeyGate>
        <p>Topics</p>
      </KeyGate>,
    )
    const decrypting = nip44.decrypt('ciphertext')
    const request = await asked('nip44_decrypt')
    await act(async () => signer.deliver({ id: request.id, result: 'auth_url', error: CARD }))

    expect(screen.getByText(ENTER)).toBeTruthy()
    const toCard = `${CARD}&return=${encodeURIComponent('https://ship.estiva.app/app/topics')}`
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(toCard))

    // The card opened the key: the same request is answered with its own id.
    await act(async () => signer.deliver({ id: request.id, result: 'plain' }))
    expect(await decrypting).toBe('plain')
    await vi.waitFor(() => expect(screen.queryByText(ENTER)).toBeNull())
    expect(screen.getByText('Topics')).toBeTruthy()
  })

  it('on Safari, shows Ship’s sign-in screen with Estiva ID’s passkey button in a frame, not a trip away', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(SAFARI)
    render(
      <KeyGate>
        <p>Topics</p>
      </KeyGate>,
    )
    void nip44.decrypt('ciphertext')
    const request = await asked('nip44_decrypt')
    await act(async () => signer.deliver({ id: request.id, result: 'auth_url', error: CARD }))

    expect(screen.getByText(ENTER)).toBeTruthy()
    const frame = screen.getByLabelText('Continue with passkey') as HTMLIFrameElement
    expect(frame.getAttribute('src')).toBe('https://id.estiva.app/signer?tap=1')
    expect(frame.getAttribute('allow')).toBe('publickey-credentials-get')
    expect(assign).not.toHaveBeenCalled()
    await act(async () => signer.deliver({ id: request.id, result: 'plain' }))
  })
})

describe('Ship when the signer on the device says nothing', () => {
  it('fails the read for Try again, asks Estiva ID for nothing, keeps you signed in, and reports it once', async () => {
    vi.useFakeTimers()
    signer.silent = true
    try {
      render(
        <SessionGate>
          <p>the page</p>
        </SessionGate>,
      )
      for (let read = 0; read < 2; read++) {
        const failed = nip44UnlessRefused.decrypt('ciphertext').catch((error: unknown) => error)
        await vi.advanceTimersByTimeAsync(60_000)
        expect(await failed).toMatchObject({ name: 'SignerNoAnswer' })
      }
      expect(screen.getByText('the page')).toBeTruthy()
      expect(fetched).not.toHaveBeenCalled()
      expect(reported).toEqual(['device signer did not answer'])
    } finally {
      signer.silent = false
      vi.useRealTimers()
    }
  })

  it('knows the wait while the signer is asked again, and that it ended once it gave up', async () => {
    vi.useFakeTimers()
    signer.silent = true
    function Waits() {
      return <p>{useSignerSilent() ? 'waiting' : 'not waiting'}</p>
    }
    try {
      render(<Waits />)
      const failed = nip44UnlessRefused.decrypt('ciphertext').catch((error: unknown) => error)
      expect(screen.getByText('not waiting')).toBeTruthy()
      // 30 s at most before it counts as silent: less on a page it never answered on.
      let waited = 0
      while (!screen.queryByText('waiting') && waited++ < 30) await act(() => vi.advanceTimersByTimeAsync(1_000))
      expect(screen.getByText('waiting')).toBeTruthy()
      await act(() => vi.advanceTimersByTimeAsync(60_000))
      expect(await failed).toMatchObject({ name: 'SignerNoAnswer' })
      expect(screen.getByText('not waiting')).toBeTruthy()
    } finally {
      signer.silent = false
      vi.useRealTimers()
    }
  })
})
