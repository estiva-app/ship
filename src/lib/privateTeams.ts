/*
  A private team's two rooms, as Ship draws them (PRI-7): the team's own id is its inside, which only its members read;
  its front (`FolderSummary.front`) is what the whole company reads. A project is stored in one of them by its `h`, its
  `contentFolder`, and stays there.

  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-team-has-a-front-room-and-an-inside-room.md
  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/on-a-private-teams-front-anyone-adds-and-only-its-members-change.md
*/

/** A team as the private-team rules need it: its id, name, lock and front. */
export interface RoomTeam {
  id: string
  name?: string
  private?: boolean
  front?: string
}

/** The private team `folder` is a room of, and whether it is the front; none for an open team's, or no team's. */
export function privateRoomOf<T extends RoomTeam>(teams: readonly T[] | undefined, folder: string | undefined): { team: T; front: boolean } | undefined {
  if (!folder || !teams) return undefined
  const team = teams.find((candidate) => candidate.private && (candidate.id === folder || (!!candidate.front && candidate.front === folder)))
  return team && { team, front: team.front === folder }
}

/** Who reads a private team's project, in the words every app uses (PRI-1): "Everyone" or "Leadership only". */
export const readsLabel = (team: string | undefined, front: boolean): string => (front ? 'Everyone' : `${team ?? 'Team'} only`)

/**
 * The private team whose front holds `folder`, when the viewer is known to be outside it: they add there and change
 * only their own words. None while the teams you are in are read, so a member is never drawn shut; the relay refuses
 * the rest from someone outside either way.
 */
export function outsideOf<T extends RoomTeam>(teams: readonly T[] | undefined, yours: ReadonlySet<string> | undefined, folder: string | undefined): T | undefined {
  const room = privateRoomOf(teams, folder)
  return room && yours && !yours.has(room.team.id) ? room.team : undefined
}
