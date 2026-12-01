import type { OwnerOf } from '@estiva-app/conversation'
import { parseProfile, type SignedEvent } from '@estiva-app/protocol'
import { relay } from './store'

/** How long the list is trusted: a profile made meanwhile is read on the next page open after it. */
const HELD_MS = 60_000

/** Each agent's owner, from the newest profile's verified NIP-OA tag (PEE-79). */
let owners: ReadonlyMap<string, string> = new Map()
let held: { at: number; keys: string[] } | undefined
let asking: Promise<string[] | undefined> | undefined

/**
 * Every key with an Estiva profile (`kind:0`, which only Estiva ID publishes,
 * one per account): who a file's members are read by. A membership change
 * names its person (SPEC §11.8, MUST since ALO-19), so the changes naming one
 * of these are the fold's whole input. One read shared by every page for a
 * minute, and one in flight at a time; `undefined` when the relay did not
 * answer, and the caller then shows no members rather than read every change.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-membership-change-names-the-person-it-is-about.md
 */
export function profileKeys(): Promise<string[] | undefined> {
  if (held && Date.now() - held.at < HELD_MS) return Promise.resolve(held.keys)
  asking ??= Promise.resolve()
    // Paged to the end: a key left off this list is left out of every members count.
    .then(() => relay.queryAll([{ kinds: [0] }]))
    .then((events) => {
      const keys = [...new Set((events as SignedEvent[]).map((e) => e.pubkey))].sort()
      owners = ownersOf(events as SignedEvent[])
      held = { at: Date.now(), keys }
      return keys
    })
    .catch(() => undefined)
    .finally(() => {
      asking = undefined
    })
  return asking
}

function ownersOf(events: readonly SignedEvent[]): Map<string, string> {
  const newest = new Map<string, SignedEvent>()
  for (const e of events) {
    if (e.kind !== 0) continue
    const had = newest.get(e.pubkey)
    if (!had || e.created_at > had.created_at) newest.set(e.pubkey, e)
  }
  const out = new Map<string, string>()
  for (const [pubkey, event] of newest) {
    const { owner } = parseProfile(event)
    if (owner) out.set(pubkey, owner)
  }
  return out
}

/**
 * The agents `me` owns, by the verified owner tag on each agent's profile, from
 * the same shared read as {@link profileKeys}: their messages count as `me`'s
 * own and light no dot for them (SPEC §11.8). Empty when the relay did not answer.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-agents-profile-says-whose-it-is.md
 */
export async function ownAgents(me: string | undefined): Promise<ReadonlySet<string>> {
  if (!me) return new Set()
  await profileKeys()
  return new Set([...owners].filter(([agent, owner]) => owner === me && agent !== me).map(([agent]) => agent))
}

/**
 * Who each agent works for, from the same shared read: what an agent creates
 * is its owner's too, a file or a topic or space, for whoever opens it
 * (SPEC §11.8, THEJ-2). When the relay did not answer, the owners last read; before any read, nobody.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-agents-owner-is-a-member-of-the-files-their-agent-writes.md
 */
export async function agentOwners(): Promise<OwnerOf> {
  await profileKeys()
  const known = new Map(owners)
  return (author) => known.get(author)
}

/** Test seam. */
export function resetProfileKeysForTests(): void {
  held = undefined
  asking = undefined
  owners = new Map()
}
