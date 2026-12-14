import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { personOfFrom, type PersonOf } from '@estiva-app/conversation'
import type { Directory, Profile } from '../nostr/profiles'
import { profiles, profilesFromCopy } from './index'
import { short } from './people'

/** What a component needs to draw a person: a name and a face, never a key. */
export interface Person {
  name?: string
  picture?: string
  /** The profile's `bot` flag; undefined when no profile was read (SPEC §6.5 then offers the controls). */
  bot?: boolean
}

export interface DirectoryView {
  /** Everything learnt so far. */
  directory: Directory
  /** Display name, or the shortened key while there is none. */
  nameOf: (pubkey: string) => string
  /** `{ name, picture }` for the UI — the shortened key as the name while there is no profile, as the old app shows one. */
  personOf: (pubkey: string) => Person
  profileOf: (pubkey: string) => Profile | undefined
  /**
   * Whom a key stands for, from the profiles read so far — the shared `personOfFrom`, as the folds ask it
   * (`standingOf`): itself for a person, its person for a person's agent, `null` for an agent nobody owns. A key whose
   * profile is not read yet stands for itself.
   */
  standing: PersonOf
}

/**
 * Who everyone is, from `kind:0`, on the old app's two-speed rule
 * (`learn` in apps/ship/app.ts):
 *
 * - When `navKey` changes — a navigation, an explicit reload — every key in
 *   `pubkeys` is re-read, so a rename made in Peek shows on the next screen.
 * - Otherwise (the poll handing in a new snapshot) only keys never seen
 *   are asked for, so sitting on an issue does not re-query the whole cast
 *   every tick for names that almost never change.
 *
 * Failure is swallowed: a missing name degrades to a shortened key, which is
 * where this app started, and is not worth a banner over a list that loaded.
 */
export function useDirectory(pubkeys: string[], navKey: string): DirectoryView {
  const [directory, setDirectory] = useState<Directory>(() => new Map())
  const known = useRef<Directory>(new Map())
  const lastNavKey = useRef<string | null>(null)
  const mounted = useRef(true)
  const wanted = pubkeys.join()

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    const refresh = lastNavKey.current !== navKey
    lastNavKey.current = navKey
    const keys = wanted ? wanted.split(',') : []
    const ask = refresh ? keys : keys.filter((pubkey) => !known.current.has(pubkey))
    if (!ask.length) return
    let cancelled = false
    let answered = false
    const learn = (learnt: Directory) => {
      const next = new Map(known.current)
      for (const [pubkey, profile] of learnt) next.set(pubkey, profile)
      known.current = next
      setDirectory(next)
    }
    // The names the copy on the device holds, until the relay's answer lands (SPD-5).
    void profilesFromCopy(ask).then(
      (learnt) => {
        if (learnt && !answered && !cancelled && mounted.current) learn(learnt)
      },
      () => undefined,
    )
    profiles(ask)
      .then((learnt) => {
        answered = true
        if (cancelled || !mounted.current) return
        learn(learnt)
        // A person's agent is drawn with its person's face (WHA-6): read the owners nobody on screen brought in — again on a
        // navigation, as everyone on screen is, so a rename of the person shows on their agent's rows too.
        const owners = [...new Set([...learnt.values()].map((profile) => profile.owner).filter((owner): owner is string => !!owner && !ask.includes(owner) && (refresh || !known.current.has(owner))))]
        if (!owners.length) return
        return profiles(owners).then((people) => {
          if (!cancelled && mounted.current) learn(people)
        })
      })
      .catch(() => {
        // Names are a nicety; the record is what matters and it already loaded.
      })
    return () => {
      cancelled = true
    }
  }, [wanted, navKey])

  const profileOf = useCallback((pubkey: string) => directory.get(pubkey), [directory])
  const nameOf = useCallback((pubkey: string) => directory.get(pubkey)?.name ?? short(pubkey), [directory])
  const personOf = useCallback(
    (pubkey: string): Person => {
      const profile = directory.get(pubkey)
      return { name: profile?.name ?? short(pubkey), picture: profile?.picture, ...(profile ? { bot: profile.bot === true } : {}) }
    },
    [directory],
  )

  const standing = useMemo(() => personOfFrom(directory.values()), [directory])

  return { directory, nameOf, personOf, profileOf, standing }
}
