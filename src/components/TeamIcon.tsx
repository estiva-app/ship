import { IconLock, IconUsers } from '@tabler/icons-react'
import { WithTooltip } from '@estiva-app/ui'

const ICON = { size: 16, stroke: 1.5 } as const

/** The words a private team's lock says, the same in every app (Peek's `TeamIcon`, Katerina asked, 7 December). */
export const PRIVATE_TEAM = 'Private: only members see inside'

/*
  A lock on a private team that says what it means, in the same words in every app (Katerina asked, 7 December): on the
  team only, never what is inside it, whether you are in it or not. The same icon heads the team's page.

  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-team-has-a-front-room-and-an-inside-room.md
*/
/** A team's icon: the people on an open team, a lock with what it means on a private one. */
export function TeamIcon({ team }: { team: { private?: boolean } }) {
  return team.private ? (
    <WithTooltip inline label={PRIVATE_TEAM}>
      <IconLock {...ICON} aria-label="Private team" />
    </WithTooltip>
  ) : (
    <IconUsers {...ICON} aria-hidden />
  )
}
