import type { AgentOf } from '@estiva-app/ui'
import type { Person } from '@/api/useDirectory'
import type { Profile } from '@/nostr/profiles'

/** Who a comment, a history line or a row is drawn as: its author, or for a person's agent the person, with the agent named on the mark. */
export interface AuthorShown {
  name?: string
  picture?: string
  /** The author's profile flag, undefined when none was read; for a person's agent `false`, since the face is the person's. */
  bot?: boolean
  /** A person's agent wrote it: `name` and `picture` are its person's, and the face carries the mark. */
  agent?: AgentOf
}

/**
 * A person's agent is drawn as its person: their picture and name, with the kit's agent mark naming the agent — Peek's
 * rule (src/lib/authorShown.ts there), so a row reads alike in every app. The person is the owner its profile names by
 * a verified NIP-OA tag (SPEC §6.5), so no agent can wear someone else's face. Until the person's profile is read, the
 * agent's own name and the mark, never a blank face; an agent that works for nobody keeps the robot.
 * For drawing only: the directory's `personOf` and its `bot` stay what the controls and the note rules read (§6.5).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-persons-agent-is-with-them-wherever-they-are-and-is-never-a-member-beside-them.md
 */
export function authorOf(directory: { profileOf?: (pubkey: string) => Profile | undefined; personOf: (pubkey: string) => Person }, pubkey: string): AuthorShown {
  const profileOf = (key: string) => directory.profileOf?.(key)
  const profile = profileOf(pubkey)
  const owner = profile?.owner
  // Anyone else is drawn as the directory draws them: a person, or an agent of nobody as the robot.
  if (!profile || !owner || owner === pubkey) return directory.personOf(pubkey)
  // An agent that has not named itself yet is still named as one when you point at its mark, never a bare key.
  const agent: AgentOf = { name: profile.name ?? 'An agent' }
  const person = profileOf(owner)
  if (!person?.name) return { name: agent.name, bot: false, agent }
  return { name: person.name, picture: person.picture, bot: false, agent }
}
