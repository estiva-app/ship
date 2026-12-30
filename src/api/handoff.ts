import { useEffect, useRef, useState } from 'react'
import { retryDelayMs } from '@estiva-app/platform'
import { FILE_KINDS, RelayBusyError, type SignedEvent } from '@estiva-app/protocol'
import { KIND_BARE_FILE, openFile, type QueryFn } from '@estiva-app/interop'
import { KIND } from '@/nostr/kinds'
import { appNameOf, lookupFor, manifestOfLink, safeLink, samePathOn } from '@/lib/handoff'
import { isOwnKind } from '@/lib/ownKinds'
import { isRelayBusy } from '@/lib/relayBudget'
import { useAppsVersion } from './appsVersion'
import { readManifests, resolveForeign, type ForeignObject } from './foreign'
import { relay } from './store'
import { readPastLimit } from './waitedRead'

/**
 * Another app's file, opened on Ship's host — the relay half of PRO-22.
 *
 * `lookupFor` says what the path names; this asks the relay for it and says
 * one of three things, which the page never collapses:
 *
 * - **`own`** — the file is Ship's after all: a word nobody declares that
 *   found a project or an issue (§7.7 rule 4), or a topic, which has its page
 *   here since SHIPS-4. The page moves to Ship's own
 *   route for it, the way a stale slug is refreshed.
 * - **`found`** — another app's file, resolved through the projection layer
 *   exactly as a reference in a comment is, so its title, its app and the
 *   link that opens it there come from that app's manifest (`web`). When no
 *   added app opens it, the object says so itself (`unclaimed`).
 * - **`missing`** — nothing answered. A gated Folder returns the same nothing
 *   as an absent file, so the page says both.
 *
 * A file that is there and has no reading throws as a busy server does, so it
 * is asked again: the list of apps was not heard, which says nothing about who
 * opens it.
 */
export type Handoff =
  | { state: 'own'; kind: number; d: string }
  /**
   * `openUrl` is the projection's link, `https:` only; `app` is the name of
   * the manifest whose `web` template built it (`manifestOfLink`).
   */
  | { state: 'found'; object: ForeignObject; app?: string; openUrl?: string }
  | { state: 'missing' }

/**
 * The manifest of every app the workspace added, once per tab, from the
 * read Ship's cards share.
 *
 * A change to them is heard while the tab is open and replaces them here
 * (`followApps`). A failed read is forgotten, and
 * so is an empty one — a relay always holds at least Ship's own manifest, so
 * none means the read did not really answer, and keeping it would make every
 * hand-off in the tab say "Nothing found" until a reload.
 */
let manifests: Promise<readonly SignedEvent[]> | null = null
let hearing: ((manifests: readonly SignedEvent[]) => void) | null = null
export function declaredManifests(): Promise<readonly SignedEvent[]> {
  if (manifests) return manifests
  const read: Promise<readonly SignedEvent[]> = readManifests().then(
    (found) => {
      // An app changed while this was out: what was heard since is newer.
      if (manifests && manifests !== read) return manifests
      if (found.length === 0) manifests = null
      else hearing?.(found)
      return found
    },
    (error: unknown) => {
      if (manifests && manifests !== read) return manifests
      manifests = null
      throw error
    },
  )
  manifests = read
  return read
}

/** Tell `heard` of the manifests read, at once when they already are (`followApps`). Returns how to stop. */
export function onManifestsRead(heard: (manifests: readonly SignedEvent[]) => void): () => void {
  hearing = heard
  manifests?.then((found) => hearing === heard && found.length && heard(found)).catch(() => {})
  return () => {
    if (hearing === heard) hearing = null
  }
}

/** The apps changed: every reader here answers from these, also when no app is left. */
export function takeManifests(found: readonly SignedEvent[]): void {
  manifests = Promise.resolve(found)
}

/** Forget the manifests read, for a test that starts from a relay of its own. */
export function forgetDeclaredManifestsForTests(): void {
  manifests = null
}

const PROJECT_KIND: number = KIND.PROJECT

/**
 * The address of the one file these records of a `d` are, or null when they name no one file: two authors hold it, or
 * kinds a file never changes between. One author's file that changed its form (a To-do that became an issue) holds its
 * `d` under both kinds, and is what it is now (§6.15).
 */
async function oneFileOf(found: readonly SignedEvent[], d: string, read: QueryFn): Promise<string | null> {
  const [first] = found
  if (!first || found.some((held) => held.pubkey !== first.pubkey)) return null
  if (found.every((held) => held.kind === first.kind)) return `${first.kind}:${first.pubkey}:${d}`
  if (found.some((held) => !FILE_KINDS.includes(held.kind) || held.kind === PROJECT_KIND)) return null
  return (await openFile(read, { kind: first.kind, pubkey: first.pubkey, d }, { text: false }))?.address ?? null
}

export async function resolveHandoff(word: string, ref: string, query?: string): Promise<Handoff> {
  const all = await declaredManifests()
  const lookup = lookupFor(word, ref, all)
  if (!lookup || (lookup.by === 'd' && lookup.kinds.length === 0)) return { state: 'missing' }
  // Asks for one more than one author can hold: a `d` two authors hold names nothing (§13.1, OPT-19), as Leaf's
  // `addressOfPath` reads it — taking the newest would hand the page to a member who published the same `(kind, d)`
  // later (LTX-6 security review).
  const filter =
    lookup.by === 'd' ? { kinds: lookup.kinds, '#d': [lookup.identifier], limit: lookup.kinds.length + 1 } : { ids: [lookup.identifier], limit: 1 }
  const read: QueryFn = (filters) => relay.query(filters as never)
  const found = await read([filter])
  const reference = lookup.by === 'd' ? await oneFileOf(found, lookup.identifier, read) : found[0]?.id
  if (!reference) return { state: 'missing' }
  const kind = lookup.by === 'd' ? Number(reference.split(':')[0]) : found[0]!.kind
  if (lookup.by === 'd' && isOwnKind(kind)) return { state: 'own', kind, d: lookup.identifier }
  // A topic has its page here too (SHIPS-4), unless the link names one message in it, which only Peek shows.
  if (lookup.by === 'd' && kind === KIND_BARE_FILE && !new URLSearchParams(query ?? '').has('thread')) {
    return { state: 'own', kind, d: lookup.identifier }
  }
  // In full, not as a card: the page an outside link opens draws a deleted file too, which the card's read leaves out (ALO-23).
  const object = await resolveForeign(reference, { full: true })
  if (!object) throw lookup.by === 'd' ? new RelayBusyError(503) : new Error('No app here says how to show a message')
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
  const apps = useAppsVersion()
  // The path whose answer is drawn.
  const drawn = useRef<string>(undefined)
  useEffect(() => {
    let cancelled = false
    let again: ReturnType<typeof setTimeout> | undefined
    const read = (failures: number): void =>
      void readPastLimit(() => resolveHandoff(word, ref, query), () => !cancelled).then(
        (value) => {
          if (cancelled) return
          drawn.current = key
          setAnswer({ key, value })
        },
        (error: unknown) => {
          if (cancelled) return
          // Read again because an app changed (ANE-4): the page there is stays, and it is asked until it answers.
          if (drawn.current === key) again = setTimeout(() => read(failures + 1), retryDelayMs(failures + 1, error))
          else {
            drawn.current = undefined
            setAnswer({ key, value: isRelayBusy(error) ? 'busy' : 'failed' })
          }
        },
      )
    read(0)
    return () => {
      cancelled = true
      clearTimeout(again)
    }
  }, [word, ref, query, key, apps])
  // An answer about the previous path is no answer about this one.
  return answer?.key === key ? answer.value : undefined
}
