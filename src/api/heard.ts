import { pointerToAddress, referenceToPointer } from '@estiva-app/protocol'
import type { WorkspaceState } from '@/nostr/store'

/**
 * Which link cards Ship's live socket keeps current, and the socket's word that one of their teams changed
 * (cdd9cdb8).
 *
 * A card re-read every link on the page on each 10 s tick, whatever the socket said. A project's card reads its
 * issue list with it (the manifest's `children`, up to 200 issues): on a topic page with two projects, 192 KB every
 * ten seconds as Miky, 1.1 MB a minute for as long as the page stays open, with nothing changed. A Ship project or
 * issue the workspace holds is in a team the socket already watches, and every write that changes its card (the
 * root, a `kind:1851` change, a deletion, an issue added under it) lands in one of those teams. So while the socket
 * delivers, such a card is re-read when one of its teams changes, not on the tick. A card of another app's file
 * (a Leaf page, a Peek topic) keeps the tick: Ship's socket hears none of its teams' writes.
 */
interface Watch {
  live: boolean
  /** Address → every team a write changing its card lands in: all of them watched by the socket. */
  teamsOf: ReadonlyMap<string, readonly string[]>
}

let watch: Watch = { live: false, teamsOf: new Map() }
const listeners = new Set<(teams: ReadonlySet<string>) => void>()

/**
 * The teams whose writes change each Ship file's card, for the files whose every such team is watched: a project's
 * content team and the teams of the issues under it, an issue's own team and its project's.
 */
export function cardTeams(state: Pick<WorkspaceState, 'projects' | 'issues' | 'folders'>): Map<string, string[]> {
  const watched = new Set(state.folders)
  const teams = new Map<string, Set<string>>()
  const add = (address: string, team: string | undefined) => {
    if (!team) return
    const set = teams.get(address) ?? new Set<string>()
    set.add(team)
    teams.set(address, set)
  }
  const projectTeam = new Map(state.projects.map((project) => [project.addr, project.contentFolder]))
  for (const project of state.projects) add(project.addr, project.contentFolder)
  for (const issue of state.issues) {
    add(issue.addr, issue.folder)
    if (!issue.projectAddr) continue
    add(issue.addr, projectTeam.get(issue.projectAddr))
    add(issue.projectAddr, issue.folder)
  }
  const covered = new Map<string, string[]>()
  for (const [address, set] of teams) if ([...set].every((team) => watched.has(team))) covered.set(address, [...set])
  return covered
}

/** What the workspace's socket covers now: called by the workspace on every read and every change of the socket. */
export function setHeard(live: boolean, teamsOf: ReadonlyMap<string, readonly string[]>): void {
  watch = { live, teamsOf }
}

function addressOf(reference: string): string | undefined {
  try {
    return pointerToAddress(referenceToPointer(/^(nostr:|\d+:)/.test(reference) ? reference : `nostr:${reference}`))
  } catch {
    return undefined
  }
}

/** The teams the live socket hears this link's card change in; `undefined` when it is not heard, so the tick keeps it current. */
export function heardTeams(reference: string): readonly string[] | undefined {
  if (!watch.live) return undefined
  const address = addressOf(reference)
  return address ? watch.teamsOf.get(address) : undefined
}

/** The socket said these teams changed. */
export function heard(teams: readonly string[]): void {
  if (!teams.length) return
  const set = new Set(teams)
  for (const listener of listeners) listener(set)
}

export function onHeard(listener: (teams: ReadonlySet<string>) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
