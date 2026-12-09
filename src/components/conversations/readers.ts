import { createContext, useEffect, useState } from 'react'
import { readTeamMembers } from '@/api/foreign'
import { privateRoomOf, type RoomTeam } from '@/lib/privateTeams'

/*
  Who reads what is written in a page's boxes, when only a private team's members do (PRI-12, as Peek's box since
  PRI-6): the page whose things are stored inside the team says so, and every box on it hands it to the kit's
  `CommentBox` (`readers`), which warns of a mention of anyone else. Nothing is refused: it still sends.

  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-team-has-a-front-room-and-an-inside-room.md
*/

/** The team's name and, once read, its members' keys: what `CommentBox`'s `readers` takes. */
export interface BoxReaders {
  name: string
  members?: ReadonlySet<string>
}

/** The readers of the boxes under it; none where the whole company reads them. */
export const BoxReadersContext = createContext<BoxReaders | undefined>(undefined)

/** Each team's members as read once this session, so a second page in the same team does not read them again. */
const read = new Map<string, Promise<ReadonlySet<string>>>()

function membersOf(team: string): Promise<ReadonlySet<string>> {
  let held = read.get(team)
  if (!held) {
    held = readTeamMembers(team).then((members) => new Set(members.map((member) => member.pubkey)))
    // A failed read is asked again next time, and warns of nobody meanwhile.
    held.catch(() => read.delete(team))
    read.set(team, held)
  }
  return held
}

/**
 * Who reads what is written in `folder`: a private team's members when it is the team's inside; none on its front,
 * in an open team or outside any team. The members are read once per team, only for an inside.
 */
export function useBoxReaders(teams: readonly RoomTeam[] | undefined, folder: string | undefined): BoxReaders | undefined {
  const room = privateRoomOf(teams, folder)
  const inside = room && !room.front ? room.team : undefined
  const [members, setMembers] = useState<{ team: string; keys: ReadonlySet<string> }>()
  const team = inside?.id
  useEffect(() => {
    if (!team) return
    let live = true
    membersOf(team).then(
      (keys) => live && setMembers({ team, keys }),
      () => {},
    )
    return () => {
      live = false
    }
  }, [team])
  if (!inside) return undefined
  return { name: inside.name ?? 'the team', ...(members?.team === inside.id ? { members: members.keys } : {}) }
}

/** For tests: forget what was read. */
export function forgetBoxReaders(): void {
  read.clear()
}
