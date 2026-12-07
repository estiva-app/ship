import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ISSUE_MILESTONE_FIELD, KIND_SUGGESTION, suggestionState, suggestionsFor, todoPlaceOf, type TodoPlace } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { relay } from './store'
import type { JournalEntry, JournalRead } from './useJournal'
import { useRefresh } from '../lib/useRefresh'

/**
 * Scope to decide (SCO-5): a project's To-dos on its Issues tab, placed by where they stand and grouped by the
 * suggestion waiting on each.
 *
 * A To-do waits until a person answers it: Proposed, or kept or turned down by an agent, since in our workspace only
 * a person answers (TYPES.md, our own rule). A person's Open is Ship's Later, a person's Rejected its Not doing, and a
 * Resolved one (kept, then simply done) is listed nowhere.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-to-do-stays-a-simple-to-do-kept-or-turned-down-on-a-highlights-statuses-and-later-is-ships-name.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-suggestion-is-a-signed-statement-beside-the-item-and-an-accept-is-one-change-that-names-it.md
 */

/** Where a To-do stands in Ship's lists. */
export type ScopePlace = 'decide' | 'later' | 'not' | 'done'

/** One suggestion about a To-do: where it would go and why, from whom and when (ms). */
export interface ScopeSuggestion {
  id: string
  place: TodoPlace
  reason: string
  by: string
  at: number
  waiting: boolean
  /**
   * Into a milestone its project no longer lists (ISSU-6, story 9): not offered for accept while that holds, but
   * still grouped by it, so the line says why it has no Accept and can be answered another way.
   */
  milestoneRemoved?: boolean
}

export interface ScopeLine {
  todo: JournalEntry
  place: ScopePlace
  /** The newest suggestion still waiting, which groups a line in Scope to decide; on an answered line, the newest one. */
  suggestion?: ScopeSuggestion
}

/** A group of Scope to decide: the move its heading says, or none suggested (Miky, SCO-5 kickoff: a last group). */
export type GroupKey =
  | { to: 'here'; project: string; milestone?: string }
  | { to: 'project'; project: string; milestone?: string }
  | { to: 'new-project'; title: string }
  | { to: 'keep' }
  | { to: 'turn-down' }
  | { to: 'removed' }
  | { to: 'none' }

export interface ScopeGroup {
  key: GroupKey
  /**
   * Stable, for React and the page: `here`, `here:<milestone>`, `project:<address>`, `project:<address>:<milestone>`,
   * `new:<title>`, `keep`, `turn-down`, `removed`, `none`.
   */
  id: string
  lines: ScopeLine[]
}

export interface ScopeLists {
  decide: ScopeGroup[]
  later: ScopeLine[]
  not: ScopeLine[]
}

/** The most suggestions one read takes: a To-do has one or two, and a flood cannot make the read too big to send. */
const MAX_SUGGESTIONS = 300
const KIND_CHANGE = 1851
const KIND_ASSERTION = 9101

/** Where a To-do stands, by its status and who set it (`isPerson`: a key whose profile does not say bot). */
export function placeOf(todo: JournalEntry, isPerson: (key: string) => boolean): ScopePlace {
  const byPerson = todo.statusBy !== undefined && isPerson(todo.statusBy)
  switch (todo.status) {
    case 'resolved':
      // Done is a person's answer too: an agent's Resolved leaves it waiting, as the agent's own reader has it.
      return byPerson ? 'done' : 'decide'
    case 'open':
      return byPerson ? 'later' : 'decide'
    case 'rejected':
      return byPerson ? 'not' : 'decide'
    default:
      return 'decide'
  }
}

/**
 * The suggestions about these To-dos and what answers them (SPEC §6.16): the `kind:1853`s naming them, then, only
 * when there is one, the changes and statements naming those. The To-dos themselves come from the Journal's read.
 */
export async function readSuggestions(todos: readonly JournalEntry[]): Promise<SignedEvent[]> {
  if (!todos.length) return []
  const stored = ((await relay.queryAll([{ kinds: [KIND_SUGGESTION], '#O': todos.map((t) => t.d), limit: MAX_SUGGESTIONS }] as never)) as SignedEvent[]).filter(
    (e) => e.kind === KIND_SUGGESTION,
  )
  if (!stored.length) return []
  const answers = (await relay.queryAll([{ kinds: [KIND_CHANGE, KIND_ASSERTION], '#e': stored.map((e) => e.id) }] as never)) as SignedEvent[]
  return [...stored, ...answers]
}

const groupOf = (suggestion: ScopeSuggestion | undefined, project: string): GroupKey => {
  if (suggestion?.milestoneRemoved) return { to: 'removed' }
  if (!suggestion?.waiting) return { to: 'none' }
  const { place } = suggestion
  if (place.to === 'issue') {
    const milestone = place.milestone ? { milestone: place.milestone } : {}
    return place.project === project ? { to: 'here', project, ...milestone } : { to: 'project', project: place.project, ...milestone }
  }
  if (place.to === 'new-project') return { to: 'new-project', title: place.title }
  return { to: place.to }
}
const idOf = (key: GroupKey): string => {
  const into = 'milestone' in key && key.milestone ? `:${key.milestone}` : ''
  return key.to === 'here' ? `here${into}` : key.to === 'project' ? `project:${key.project}${into}` : key.to === 'new-project' ? `new:${key.title}` : key.to
}
// This project's milestones first, in the plan's order (story 1: "Into 3. …"), then today's groups; a suggestion
// into a milestone removed since sits just before the lines nobody suggested a place for (story 9).
const RANK: Record<GroupKey['to'], number> = { here: 1, project: 2, 'new-project': 3, keep: 4, 'turn-down': 5, removed: 6, none: 7 }

/** The milestones a project lists now, by its address, among the projects this reader holds: `undefined` when not held. */
export type MilestonesOf = (address: string) => readonly { id: string; number: number }[] | undefined

/**
 * Whether a suggestion's project no longer lists the milestone it would set (TYPES.md, "A suggestion may name a
 * milestone"): read by interop's reader, it lapses while that holds. A project this reader does not hold is
 * `parentGone`'s to say.
 */
export const lacksMilestone =
  (milestonesOf: MilestonesOf) =>
  (address: string, field: string, value: string): boolean => {
    const listed = milestonesOf(address)
    return field === ISSUE_MILESTONE_FIELD && listed !== undefined && !listed.some((m) => m.id === value)
  }

/**
 * The three lists, newest first: Scope to decide grouped by the suggestion waiting on each line (this project, each
 * other project, each new one, Later, Not doing, then none), and Later and Not doing as they are.
 *
 * `project` is this project's address; `parentGone` (`cannotTakeIn`) says a project a suggestion names can no longer take a To-do of
 * `team` (deleted, archived, or in another team than the To-do's: a convert never changes the team), which lapses
 * that suggestion.
 */
export function scopeLists(
  todos: readonly JournalEntry[],
  events: readonly SignedEvent[],
  {
    project,
    isPerson,
    parentGone,
    milestonesOf = () => undefined,
  }: { project: string; isPerson: (key: string) => boolean; parentGone: (address: string, team: string) => boolean; milestonesOf?: MilestonesOf },
): ScopeLists {
  const parentLacks = lacksMilestone(milestonesOf)
  const lines: ScopeLine[] = todos.map((todo) => {
    const context = { events, heads: todo.heads ?? new Map(), ...(todo.first ? { first: todo.first } : {}), mayAnswer: isPerson, parentGone: (address: string) => parentGone(address, todo.team) }
    const read = suggestionsFor({ id: todo.d, team: todo.team }, { ...context, parentLacks })
    const all = read
      .map(({ suggestion, state }) => {
        const place = todoPlaceOf(suggestion.answer)
        if (!place) return undefined
        // Lapsed only because its milestone is off the list: it would wait were the milestone there (story 9).
        const removed =
          state.state === 'lapsed' && place.to === 'issue' && !!place.milestone && parentLacks(place.project, ISSUE_MILESTONE_FIELD, place.milestone) && suggestionState(suggestion, context).state === 'waiting'
        return { id: suggestion.id, place, reason: suggestion.reason, by: suggestion.by, at: suggestion.at, waiting: state.state === 'waiting', ...(removed ? { milestoneRemoved: true } : {}) }
      })
      .filter((s): s is ScopeSuggestion => s !== undefined)
      .sort((a, b) => b.at - a.at)
    // Several may wait (from several signers): the newest groups the line (SCO-5 kickoff; only Claude suggests today).
    // One whose milestone was removed since groups it next, so the line says why it has no Accept.
    const suggestion = all.find((s) => s.waiting) ?? all.find((s) => s.milestoneRemoved) ?? all[0]
    return { todo, place: placeOf(todo, isPerson), ...(suggestion ? { suggestion } : {}) }
  })
  const newest = (a: ScopeLine, b: ScopeLine) => b.todo.createdAt - a.todo.createdAt || a.todo.address.localeCompare(b.todo.address)
  const groups = new Map<string, ScopeGroup>()
  for (const line of lines.filter((l) => l.place === 'decide').sort(newest)) {
    const key = groupOf(line.suggestion, project)
    const id = idOf(key)
    const group = groups.get(id) ?? { key, id, lines: [] }
    group.lines.push(line)
    groups.set(id, group)
  }
  // Into one of this project's milestones: before every other group, in the plan's order.
  const planned = (key: GroupKey) => (key.to === 'here' && key.milestone ? milestonesOf(project)?.find((m) => m.id === key.milestone)?.number : undefined)
  const rank = (key: GroupKey) => {
    const number = planned(key)
    return number !== undefined ? number / 1000 : RANK[key.to]
  }
  return {
    decide: [...groups.values()].sort((a, b) => rank(a.key) - rank(b.key) || a.id.localeCompare(b.id)),
    later: lines.filter((l) => l.place === 'later').sort(newest),
    not: lines.filter((l) => l.place === 'not').sort(newest),
  }
}

/**
 * Whether a project a suggestion names cannot take a To-do of `team`, among the projects this reader holds: not held
 * (deleted, or not readable here), archived, deleted, or in another team than the To-do's. It is measured against the
 * To-do's own team, as interop reads it (a convert never changes the team), not against the project being looked at.
 */
export const cannotTakeIn =
  (projects: readonly { addr: string; archived?: boolean; deleted?: unknown; contentFolder: string }[]) =>
  (address: string, team: string): boolean => {
    const other = projects.find((p) => p.addr === address)
    return !other || !!other.archived || !!other.deleted || other.contentFolder !== team
  }

/** `idle`: the Journal is still read, so whether the project has To-dos at all is not known yet; nothing is drawn. */
export type ScopeRead = { state: 'idle' } | { state: 'loading' } | { state: 'error' } | { state: 'ready'; lists: ScopeLists }

const NONE: ScopeLists = { decide: [], later: [], not: [] }

/**
 * Scope to decide for one project, from its Journal read: the suggestions are read once its To-dos are, and again
 * whenever the Journal's next read changes one of them. A project with no To-dos reads nothing more.
 */
export function useScope(
  journal: JournalRead & { retry: () => void },
  options: {
    project: string | undefined
    isPerson: (key: string) => boolean
    parentGone: (address: string, team: string) => boolean
    /** Each held project's milestones now (ISSU-6): a suggestion into one it no longer lists has no Accept. */
    milestonesOf?: MilestonesOf
    /** false while Ship holds only this project: the lines wait, loading, rather than lapse a suggestion to another. */
    projectsKnown?: boolean
  },
): ScopeRead & { retry: () => void } {
  const todos = useMemo(() => (journal.state === 'ready' ? (journal.todos ?? []) : []), [journal])
  // Read again when a To-do or one of its fields changed: a status or a form answers a suggestion.
  const key = todos.map((t) => `${t.d}:${[...(t.heads?.values() ?? [])].sort().join('.')}`).join(',')
  // A read keeps the To-dos it was made for: a new To-do waits for its suggestions before it is placed, not under No suggestion.
  const [read, setRead] = useState<{ key: string; events: SignedEvent[]; todos: JournalEntry[] } | { key: string; failed: true }>()
  const latest = useRef(0)
  const held = useRef(todos)
  useEffect(() => {
    held.current = todos
  }, [todos])
  const load = useCallback(() => {
    if (journal.state !== 'ready') return
    const n = ++latest.current
    const asked = held.current
    readSuggestions(asked)
      .then((events) => {
        if (n === latest.current) setRead({ key, events, todos: asked })
      })
      .catch((error: unknown) => {
        console.warn('[scope] could not read the suggestions', error)
        // A failed re-read keeps what the last one showed.
        if (n === latest.current) setRead((before) => (before && 'events' in before ? before : { key, failed: true }))
      })
  }, [journal.state, key])
  useEffect(() => load(), [load])
  // A suggestion recorded, or turned down, while the page is open changes no To-do: read again on Ship's refresh too.
  useRefresh(() => {
    if (held.current.length > 0) load()
  })
  const { project, isPerson, parentGone, milestonesOf } = options
  const retry = load
  // Placed by the Journal's To-dos now, among those the last read covered: an answer moves its line as soon as the
  // Journal reads it back, not after the suggestions are read again (SCO-6), while a new To-do still waits for its own.
  const lists = useMemo(() => {
    if (!read || !('events' in read) || !project) return undefined
    const covered = new Set(read.todos.map((t) => t.d))
    return scopeLists(
      todos.filter((t) => covered.has(t.d)),
      read.events,
      { project, isPerson, parentGone, ...(milestonesOf ? { milestonesOf } : {}) },
    )
  }, [read, todos, project, isPerson, parentGone, milestonesOf])
  // Until the Journal is read, whether the project has To-dos at all is unknown, and most have none: nothing is drawn,
  // neither a loading list nor, when that read failed, an error (the Journal tab says so, with its Try again). The error
  // here is for the suggestions, once there are To-dos to place.
  if (journal.state !== 'ready') return { state: 'idle', retry }
  if (!todos.length) return { state: 'ready', lists: NONE, retry }
  if (!read) return { state: 'loading', retry }
  if ('failed' in read && read.key === key) return { state: 'error', retry }
  // Only this project is held while Ship's whole read runs: a suggestion to another one would lapse, then come back.
  if (options.projectsKnown === false) return { state: 'loading', retry }
  return lists ? { state: 'ready', lists, retry } : { state: 'loading', retry }
}
