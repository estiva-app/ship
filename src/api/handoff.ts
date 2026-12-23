import { useEffect, useState } from 'react'
import type { SignedEvent } from '@estiva-app/protocol'
import { KIND_BARE_FILE } from '@estiva-app/interop'
import { appNameOf, lookupFor, manifestOfLink, safeLink, samePathOn } from '@/lib/handoff'
import { isOwnKind } from '@/lib/ownKinds'
import { isRelayBusy } from '@/lib/relayBudget'
import { readManifests, resolveForeign, type ForeignObject } from './foreign'
import { relay } from './store'
import { readPastLimit } from './waitedRead'

/**
 * Another app's file, opened on Ship's host — the relay half of PRO-22.
 *
 * `lookupFor` says what the path names; this asks the relay for it and says
 * one of four things, which the page never collapses:
 *
 * - **`own`** — the file is Ship's after all: a word nobody declares that
 *   found a project or an issue (§7.7 rule 4), or a topic, which has its page
 *   here since SHIPS-4. The page moves to Ship's own
 *   route for it, the way a stale slug is refreshed.
 * - **`found`** — another app's file, resolved through the projection layer
 *   exactly as a reference in a comment is, so its title, its app and the
 *   link that opens it there come from that app's manifest (`web`).
 * - **`unclaimed`** — the file is on the relay and no app says how to open it.
 * - **`missing`** — nothing answered. A gated Folder returns the same nothing
 *   as an absent file, so the page says both.
 */
export type Handoff =
  | { state: 'own'; kind: number; d: string }
  /**
   * `openUrl` is the projection's link, `https:` only; `app` is the name of
   * the manifest whose `web` template built it (`manifestOfLink`).
   */
  | { state: 'found'; object: ForeignObject; app?: string; openUrl?: string }
  | { state: 'unclaimed' }
  | { state: 'missing' }

/**
 * The manifest of every app the workspace added, once per tab, from the
 * read Ship's cards share.
 *
 * A manifest changes when an app republishes it, which is rare and never
 * mid-visit; the hand-off is the only reader. A failed read is forgotten, and
 * so is an empty one — a relay always holds at least Ship's own manifest, so
 * none means the read did not really answer, and keeping it would make every
 * hand-off in the tab say "Nothing found" until a reload.
 */
let manifests: Promise<readonly SignedEvent[]> | null = null
export function declaredManifests(): Promise<readonly SignedEvent[]> {
  manifests ??= readManifests().then(
    (found) => {
      if (found.length === 0) manifests = null
      return found
    },
    (error: unknown) => {
      manifests = null
      throw error
    },
  )
  return manifests
}

/** Forget the manifests read, for a test that starts from a relay of its own. */
export function forgetDeclaredManifestsForTests(): void {
  manifests = null
}

export async function resolveHandoff(word: string, ref: string, query?: string): Promise<Handoff> {
  const all = await declaredManifests()
  const lookup = lookupFor(word, ref, all)
  if (!lookup || (lookup.by === 'd' && lookup.kinds.length === 0)) return { state: 'missing' }
  // Asks for two: a `d` two authors (or two kinds) hold names nothing (§13.1, OPT-19), as Leaf's `addressOfPath`
  // reads it — taking the newest would hand the page to a member who published the same `(kind, d)` later (LTX-6
  // security review).
  const filter = lookup.by === 'd' ? { kinds: lookup.kinds, '#d': [lookup.identifier], limit: 2 } : { ids: [lookup.identifier], limit: 1 }
  const found = await relay.query([filter] as never)
  if (new Set(found.map((held) => `${held.kind}:${held.pubkey}`)).size > 1) return { state: 'missing' }
  const [event] = found
  if (!event) return { state: 'missing' }
  if (lookup.by === 'd' && isOwnKind(event.kind)) return { state: 'own', kind: event.kind, d: lookup.identifier }
  // A topic has its page here too (SHIPS-4), unless the link names one message in it, which only Peek shows.
  if (lookup.by === 'd' && event.kind === KIND_BARE_FILE && !new URLSearchParams(query ?? '').has('thread')) {
    return { state: 'own', kind: event.kind, d: lookup.identifier }
  }
  // In full, not as a card: the page an outside link opens draws a deleted file too, which the card's read leaves out (ALO-23).
  const object = await resolveForeign(lookup.by === 'd' ? `${event.kind}:${event.pubkey}:${lookup.identifier}` : event.id, { full: true })
  if (!object) return { state: 'unclaimed' }
  const projected = safeLink(object.openUrl)
  const owner = projected ? manifestOfLink(projected, all) : undefined
  const app = owner ? appNameOf(owner) : undefined
  // The same path and query on the owner's host when it serves that shape, so
  // a thread link opens on its comment; the projection's link otherwise.
  const openUrl = (owner && safeLink(samePathOn(owner, word, ref, query))) ?? projected
  return { state: 'found', object, ...(app ? { app } : {}), ...(openUrl ? { openUrl } : {}) }
}

/**
 * `resolveHandoff` for a page: `undefined` while it runs, `busy` when the
 * server stayed busy through the wait, `failed` if it threw for any other
 * reason. Past the per-minute limit or while the server is busy it keeps
 * running and reads again (`readPastLimit`): opened in a busy moment, a link
 * said "This link could not be read." and never tried again (SHIPP-3).
 */
export function useHandoff(word: string, ref: string, query?: string): Handoff | 'failed' | 'busy' | undefined {
  const [answer, setAnswer] = useState<{ key: string; value: Handoff | 'failed' | 'busy' } | undefined>(undefined)
  const key = `${word}/${ref}?${query ?? ''}`
  useEffect(() => {
    let cancelled = false
    readPastLimit(() => resolveHandoff(word, ref, query), () => !cancelled).then(
      (value) => !cancelled && setAnswer({ key, value }),
      (error: unknown) => !cancelled && setAnswer({ key, value: isRelayBusy(error) ? 'busy' : 'failed' }),
    )
    return () => {
      cancelled = true
    }
  }, [word, ref, query, key])
  // An answer about the previous path is no answer about this one.
  return answer?.key === key ? answer.value : undefined
}
