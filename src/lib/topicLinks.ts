import { useSyncExternalStore } from 'react'
import { KIND_BARE_FILE, type TopicsRead, type YourTopicsRead } from '@estiva-app/interop'
import { ID_CONFIG } from '@/config'
import { href } from '@/router'
import { dOf, pagePathOf } from './fileLinks'
import { safeLink } from './handoff'

/**
 * Where a topic opens from inside Ship (SHIPS-4): its page here, except a
 * space, which is Peek's (Decided 3 Nov). Apart from `lib/topics` so a link
 * can ask without reading the relay.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-link-opens-in-the-app-you-are-in-when-it-has-a-page-made-for-that-kind.md
 */

/** A topic's page here, slug and all. */
export function topicHref(address: string, title?: string): string {
  return href({ name: 'topic', d: dOf(address), slug: title })
}

/** Whether an address is a topic's: a bare file (KINDS), which is what Peek's topics are. */
export function isTopicAddress(address: string | undefined): address is string {
  return !!address && address.startsWith(`${KIND_BARE_FILE}:`)
}

/**
 * The topic on Peek: the same path on the host its manifest's link names, as
 * §7.7 has a person move between apps by changing the host: only the host
 * changes (Miky, 2026-10-01). The path is Ship's own page path, from the shared
 * writer with Ship's page words, never a word off the manifests: on another
 * app's host Ship cannot know which root paths are that app's own pages, and any
 * member can publish a newer manifest giving the topic one of them (LIN-4
 * security review). Absent when Peek's manifest gave no `https:` link, or for an
 * id no file can have.
 */
export function topicInPeek(openUrl: string | undefined, address: string, title: string): string | undefined {
  const link = safeLink(openUrl)
  const path = pagePathOf(KIND_BARE_FILE, dOf(address), title)
  return link && path ? `${new URL(link).origin}${path}` : undefined
}

/**
 * Whether a link is on a host beside this one, under the same parent domain
 * (`peek.estiva.app` from `ship.estiva.app`): the only place a page may send
 * the reader without a click. Peek's link comes from the newest manifest any
 * member may publish (until WOR-2), so anywhere else it stays a link. Never
 * Estiva ID, whose pages act on the sign-in.
 */
export function isSiblingHost(url: string, here: string, identity = ID_CONFIG?.base): boolean {
  const parent = here.split('.').slice(1).join('.')
  if (!parent.includes('.')) return false
  const host = new URL(url).hostname
  if (identity && host === new URL(identity).hostname) return false
  return host !== here && host.endsWith(`.${parent}`) && host.split('.').length === here.split('.').length
}

/** The spaces the topics reads named. */
let spaces: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const snapshot = () => spaces

/**
 * Called as a read of the topics lands: every topic, or the sidebar's on every page (ALO-17). Each names every topic a
 * team marks as its own, whether or not you are in it (PEE-127). The same spaces again draw nothing again.
 */
export function knowSpaces(read: Pick<TopicsRead, 'topics'> | Pick<YourTopicsRead, 'spaces'>): void {
  const next = 'spaces' in read ? read.spaces : new Set(read.topics.filter((topic) => topic.space).map((topic) => topic.address))
  if (next.size === spaces.size && [...next].every((address) => spaces.has(address))) return
  spaces = next
  for (const listener of listeners) listener()
}

/**
 * Whether the topics read knows this topic for a space; `false` before any
 * read, and the topic's page sends a space on to Peek once it knows.
 */
export function isKnownSpace(address: string): boolean {
  return spaces.has(address)
}

/** For a component that draws a link or a file's icon: draws again when the known spaces change, as each wears # (PEE-127). */
export function useKnownSpaces(): typeof isKnownSpace {
  useSyncExternalStore(subscribe, snapshot, snapshot)
  return isKnownSpace
}
