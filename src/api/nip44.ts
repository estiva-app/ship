/**
 * NIP-44 self-encryption through Estiva ID (CRO-8).
 *
 * Ship holds no key, so encryption is a round trip exactly as signing is. The
 * endpoints are scoped to **self-encryption only** (CRO-1): they refuse a peer
 * pubkey with a `400` rather than ignoring one, which is deliberate — ignoring
 * it would hand back a self-encrypted blob to code that believed it was
 * encrypting to somebody else, and the mistake would surface days later as an
 * undecryptable message.
 *
 * Read state is the only caller today. It is a general capability, so it lives
 * on its own rather than inside `readStateSync.ts`.
 */
import { ID_CONFIG } from '../config'
import { currentToken } from '../auth/estivaId'
import type { Nip44 } from '@estiva-app/conversation'
import { heardFromId } from '../lib/heardFailures'
import { waitingOn } from '@estiva-app/platform'

async function call(op: 'encrypt' | 'decrypt', body: object): Promise<unknown> {
  try {
    return await ask(op, body)
  } catch (error) {
    // Why, for the report of the failure a screen draws next (34396209): Estiva ID's own limit above all, which a
    // page of read state reaches before the relay's. A blob that will never decrypt is no failure, and is not said.
    if (refusedForNow(error)) heardFromId(error)
    throw error
  }
}

/**
 * One request to Estiva ID, its time counted as waiting for Estiva ID in the page-open timing.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-page-open-timing-also-carries-where-its-wait-went-and-a-move-inside-the-app-sends-it-too.md
 */
async function ask(op: 'encrypt' | 'decrypt', body: object): Promise<unknown> {
  const waited = waitingOn('id')
  try {
    return await askOnce(op, body)
  } finally {
    waited()
  }
}

async function askOnce(op: 'encrypt' | 'decrypt', body: object): Promise<unknown> {
  const token = currentToken()
  if (!ID_CONFIG || !token) throw new Error(`/nip44/${op}: no Estiva ID session`)
  const response = await fetch(`${ID_CONFIG.base.replace(/\/+$/, '')}/nip44/${op}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token.accessToken}` },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    // 429 is real: the endpoint allows 120 operations per minute per app per
    // person, shared between encrypt and decrypt. Read-state writes are
    // debounced, so single digits per minute is the expected shape.
    throw new Nip44Error(`POST /nip44/${op} failed: ${response.status} ${await response.text()}`, response.status)
  }
  return response.json()
}

/** `/nip44/*` answered, and not with 200. */
class Nip44Error extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/**
 * Whether a failed call may succeed if asked again: a 429, an expired or
 * renewing token, the service down, no session, or no answer at all. Anything
 * else is a ciphertext that will never decrypt — a rotated key.
 */
function refusedForNow(error: unknown): boolean {
  if (!(error instanceof Nip44Error)) return true
  // 422 is a policy refusal for the whole app, not for this ciphertext.
  return [401, 403, 408, 422, 429].includes(error.status) || error.status >= 500
}

/**
 * The read-state seam: like {@link nip44}'s `decrypt`, but a refusal that may
 * pass — a 429 above all — throws instead of answering `undefined`, so the
 * package keeps that slot's last markers rather than dropping them as a
 * rotated key (`Nip44.decrypt`, Peek 23130326).
 */
export const nip44UnlessRefused: Pick<Nip44, 'decrypt'> = {
  async decrypt(ciphertext) {
    try {
      const { plaintext } = (await call('decrypt', { ciphertext })) as { plaintext: string }
      return plaintext
    } catch (error) {
      if (refusedForNow(error)) throw error
      return undefined
    }
  },
}

/**
 * The seam `@estiva-app/conversation`'s read state takes.
 *
 * `decrypt` returns `undefined` for anything unreadable rather than throwing: a
 * blob written under a rotated key is the realistic cause, and it should cost
 * the state it held, never the read that asked for it.
 */
export const nip44: Nip44 = {
  async encrypt(plaintext) {
    const { ciphertext } = (await call('encrypt', { plaintext })) as { ciphertext: string }
    return ciphertext
  },
  async decrypt(ciphertext) {
    try {
      const { plaintext } = (await call('decrypt', { ciphertext })) as { plaintext: string }
      return plaintext
    } catch {
      return undefined
    }
  },
}
