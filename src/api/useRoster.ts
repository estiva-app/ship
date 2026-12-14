import { useEffect, useState } from 'react'
import type { SignedEvent } from '@estiva-app/protocol'
import { KIND_MEMBERSHIP_LIST, rosterOf, withAgentsOf } from '@estiva-app/conversation'
import { profileKeys, standingOf } from './profileKeys'
import { relay } from './store'

let asked: Promise<ReadonlySet<string> | null> | undefined

/**
 * Whom `@` offers, read once per tab (CON-25): the workspace's members from the
 * one `kind:13534` the relay signs, the read Peek makes for the same list, and
 * each listed person's own agent beside them. An agent has no entry of its own
 * on that list (SPEC §2.1); its profile's NIP-OA tag, signed by its person,
 * says whose it is, from the profiles every page already shares
 * ({@link profileKeys}). `undefined` while it loads, `null` on a relay that keeps none or a read
 * that failed: the caller falls back to the people in the snapshot.
 */
// why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-persons-agent-is-in-the-company-through-its-person-and-holds-no-workspace-role.md
export function useRoster(): ReadonlySet<string> | null | undefined {
  const [roster, setRoster] = useState<ReadonlySet<string> | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    asked ??= Promise.all([relay.query([{ kinds: [KIND_MEMBERSHIP_LIST], limit: 1 }] as never), profileKeys(), standingOf()])
      .then(([found, keys, personOf]) => {
        const members = rosterOf(found as SignedEvent[])
        const ownerOf = (pubkey: string) => {
          const person = personOf(pubkey)
          return person && person !== pubkey ? person : undefined
        }
        return members && withAgentsOf(members, (keys ?? []).map((pubkey) => ({ pubkey, owner: ownerOf(pubkey) })))
      })
      .catch(() => {
        asked = undefined // A refused read is asked again on the next mount.
        return null
      })
    void asked.then((found) => live && setRoster(found))
    return () => {
      live = false
    }
  }, [])
  return roster
}
