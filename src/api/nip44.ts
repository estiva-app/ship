/**
 * NIP-44 self-encryption with the person's own key (CRO-8; on the device since PEEKS-7).
 *
 * Ship holds no key. It asks the signer on the person's device, and Estiva ID's
 * `/nip44/*` only where the device cannot answer (`auth/deviceKeys.ts`). Both
 * are scoped to **self-encryption only** (CRO-1): a peer pubkey is refused
 * rather than ignored, which is deliberate — ignoring it would hand back a
 * self-encrypted blob to code that believed it was encrypting to somebody
 * else, and the mistake would surface days later as an undecryptable message.
 *
 * Read state and the sidebar's Topics are the callers. It is a general
 * capability, so it lives on its own rather than inside `readStateSync.ts`.
 */
import { Nip44Refused } from '@estiva-app/identity'
import { ID_CONFIG } from '../config'
import { currentToken } from '../auth/estivaId'
import { decryptOnDevice, encryptOnDevice } from '../auth/deviceKeys'
import type { Nip44 } from '@estiva-app/conversation'
import { heardFromId } from '../lib/heardFailures'

async function call<T>(op: 'encrypt' | 'decrypt', run: (token: string) => Promise<T>): Promise<T> {
  try {
    const token = currentToken()
    // Refused for now, like an expired sign-in: the session may come back.
    if (!ID_CONFIG || !token) throw new Nip44Refused(401, `${op}: no Estiva ID session`)
    // A wait on Estiva ID is counted in the page-open timing by `deviceKeys`, only when the request goes there.
    return await run(token.accessToken)
  } catch (error) {
    // Why, for the report of the failure a screen draws next (34396209): Estiva ID's own limit above all, which a
    // page of read state reaches before the relay's. A blob that will never decrypt is no failure, and is not said.
    if (refusedForNow(error)) heardFromId(error)
    throw error
  }
}

/**
 * Whether a failed call may succeed if asked again: a 429, an expired or
 * renewing token, the service down, no session, a signer that stopped
 * answering, or no answer at all. Anything else is a ciphertext that will never
 * decrypt — a rotated key.
 */
function refusedForNow(error: unknown): boolean {
  if (!(error instanceof Nip44Refused)) return true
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
      return await call('decrypt', (token) => decryptOnDevice(ciphertext, token))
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
    return call('encrypt', (token) => encryptOnDevice(plaintext, token))
  },
  async decrypt(ciphertext) {
    try {
      return await call('decrypt', (token) => decryptOnDevice(ciphertext, token))
    } catch {
      return undefined
    }
  },
}
