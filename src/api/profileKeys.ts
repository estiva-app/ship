import { personOfFrom, type PersonOf } from '@estiva-app/conversation'
import { parseProfile, type SignedEvent } from '@estiva-app/protocol'
import { relay } from './store'

/** How long the list is trusted: a profile made meanwhile is read on the next page open after it. */
const HELD_MS = 60_000

/** A profile as far as "whose is this key" reads it: NIP-24 `bot`, and the owner its verified NIP-OA tag names. */
type Standing = { pubkey: string; bot?: boolean; owner?: string }

/** Every agent's profile, from the newest one per key (PEE-79): a person's agent with its owner, an agent nobody owns without. */
let agents: readonly Standing[] = []
/** Each agent's owner, from the same profiles. */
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
      agents = agentsOf(events as SignedEvent[])
      owners = new Map(agents.flatMap((agent) => (agent.owner ? [[agent.pubkey, agent.owner] as const] : [])))
      held = { at: Date.now(), keys }
      return keys
    })
    .catch(() => undefined)
    .finally(() => {
      asking = undefined
    })
  return asking
}

function agentsOf(events: readonly SignedEvent[]): Standing[] {
  const newest = new Map<string, SignedEvent>()
  for (const e of events) {
    if (e.kind !== 0) continue
    const had = newest.get(e.pubkey)
    if (!had || e.created_at > had.created_at) newest.set(e.pubkey, e)
  }
  const out: Standing[] = []
  for (const [pubkey, event] of newest) {
    const { bot, owner } = parseProfile(event)
    if (bot || owner) out.push({ pubkey, ...(bot ? { bot: true } : {}), ...(owner ? { owner } : {}) })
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
 * Whom each key stands for, from the same shared read — Ship's one answer to
 * "is this key a person's agent, and whose?" (SPEC §11.8, the shared
 * `personOfFrom`, as Peek asks it): a person stands for themselves, a person's
 * agent for its owner, and an agent whose profile names no person, such as a
 * service's bot, for nobody (`null`). What an agent creates or writes is its
 * person's (THEJ-2, NOA-4), so every fold of who is in something reads this,
 * and no list holds an agent. When the relay did not answer, the profiles last
 * read; before any read, every key is a person, as for a reader without the
 * agent's profile.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-agents-owner-is-a-member-of-the-files-their-agent-writes.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/naming-a-persons-agent-places-its-person.md
 */
export async function standingOf(): Promise<PersonOf> {
  await profileKeys()
  return personOfFrom(agents)
}

/** Test seam. */
export function resetProfileKeysForTests(): void {
  held = undefined
  asking = undefined
  agents = []
  owners = new Map()
}
