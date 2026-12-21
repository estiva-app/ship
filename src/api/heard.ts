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
/** Each listener is given whether a link's card is touched by what the socket just heard. */
const listeners = new Set<(touches: (reference: string) => boolean) => void>()

/** The kinds a Ship card draws from: a root, a change to it (a move included), a deletion. Chat and comments wake the workspace, never a card. */
export const CARD_KINDS: ReadonlySet<number> = new Set([30850, 30851, 1851, 5])

/** Every address an event names in its tags: a move's `value` names the project an issue goes to. */
export function namedAddresses(event: { tags: string[][] }): string[] {
  return event.tags.flatMap((tag) => tag.slice(1).filter((value) => /^\d+:[0-9a-f]{64}:./.test(value)))
}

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
  // A card the socket stops covering reads at once, not at the next tick: a team the person was taken out of, or the
  // socket going down, answers now (ship#596's security review).
  const dropped = watch.live ? [...watch.teamsOf.keys()].filter((address) => !live || !teamsOf.has(address)) : []
  watch = { live, teamsOf }
  if (dropped.length) heard([], dropped)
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

/**
 * The socket heard a card's kind in these teams, naming these addresses. A card is touched when it is heard in one of
 * the teams, or when the event names it: an issue moved in from a team none of the project's issues are in names the
 * project it moves to.
 */
export function heard(teams: readonly string[], named: readonly string[] = []): void {
  if (!teams.length && !named.length) return
  const changed = new Set(teams)
  const names = new Set(named)
  const touches = (reference: string) => {
    const address = addressOf(reference)
    if (!address) return false
    return names.has(address) || (heardTeams(reference)?.some((team) => changed.has(team)) ?? false)
  }
  for (const listener of listeners) listener(touches)
}

export function onHeard(listener: (touches: (reference: string) => boolean) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
