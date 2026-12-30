import type { DirectoryView, FolderState } from '@/api'
import { MEMBER_FIELD_PREFIX, memberOfField } from '@estiva-app/conversation'
import type { HistoryEntry } from '@/components/History'
import { lookupStatus, type VocabEntry } from '@/nostr/kinds'
import { issueStatuses } from '@/nostr/statusWords'
import { ago } from '@/lib/time'
import { authorOf } from '@/lib/authorShown'
import type { SignedEvent } from '@estiva-app/protocol'
import { historyOfFile, recordOf, type Issue, type Project } from '@/nostr/files'
import { PLACEHOLDER_NOTE } from '@/lib/archive'

/**
 * An issue's or a project's slice of the change stream, in words, newest
 * first — the old app's `activity`, in the design's verbs (fixtures/projects.ts
 * `ACTIVITY`). Read off the fold's list in the fold's order, then reversed for
 * reading. A project's is read the same way, with its own statuses (ONE-6:
 * its History, and "Edited … ago" over its page).
 *
 * A description is the exception: its value is a whole document (a block
 * tree since RIC-8, marker text before), written by other people and other
 * apps, and the body is already on the page. So every description change
 * reads "edited the description", whatever its format or value (RIC-15).
 *
 * No row prints a wire value (564ee489, History.tsx's contract): a status by
 * its label, a move by the project's current title — "a project you can't
 * see" when it is not in your state, never its address — an archive as a
 * verb, a person by name. An unassign and a rename name what came before only
 * when an earlier change in this stream says it; the root's own values are
 * not here (Miky, 2026-10-06).
 */
/**
 * `state` with the opened project's every change in its activity, from the
 * page's own read of them once History is open (`useFileChanges`), where projects are
 * read by their fields (ALO-5) and the load holds only each field's current
 * change. That history is the shared read's (`historyOf`, MOV-4), from the
 * file's first record and every change read for it: the changes Peek, Leaf and
 * the agent list for it, in the same order. Until that read has come back,
 * `state` as it is.
 */
export function withChangesOf<S extends FolderState>(file: Project | Issue, state: S, changes: readonly SignedEvent[] | undefined): S {
  const record = recordOf(file)
  if (!changes || !record) return state
  const own = historyOfFile(record, changes).filter((change) => change.target === file.addr)
  return { ...state, activity: [...state.activity.filter((change) => change.target !== file.addr), ...own] }
}

/** The labels Ship and the agent wrote as a note before a note was a why: they say the line again ("Status → done"). */
const ECHO = /^(?:(?:Status|Ref|Key) → .*|Move to .*|Rename|Summary|Description|Assign|Unassign)$/

/**
 * The values a convert maps for the form it makes current (SPEC §6.15: the writer sets every value the target shows).
 * They are what the file already was, said in the other type's words, so the convert's one line, "made it an issue",
 * says them: never "renamed it from X to X" or "set status to Proposed" beside it (SCO-7; seen on 2 Dec, ship#481).
 * A move to another project, or an assignee, is a choice the person made, and keeps its line.
 */
const MAPPED_BY_A_CONVERT = new Set(['title', 'summary', 'status', 'ref'])

export function historyFor(addr: string, state: FolderState, directory: DirectoryView, statuses: VocabEntry[] = issueStatuses()): HistoryEntry[] {
  const before = new Map<string, string>()
  // A change setting several fields is several lines with one note: it goes on the first, which reads last, under them all.
  const noted = new Set<string>()
  const own = state.activity.filter((change) => change.target === addr)
  const converts = new Set(own.filter((change) => change.field === 'form').map((change) => change.id))
  const milestones = milestoneLines(own)
  return own
    // Somebody else's "false" on your membership is not a leave (§11.8): the fold ignores it, and so does the history.
    .filter((change) => { const member = memberOfField(change.field); return member === undefined || change.value !== 'false' || change.author === member })
    .flatMap((change) => {
      const previous = before.get(change.field)
      before.set(change.field, change.value)
      // Still what the field was, for the line of the next change to it; no line of its own.
      // A title or summary only when it says what the file already said: one changed inside a convert keeps its line.
      // A status and a ref are always the other type's (each type has its own vocabulary and numbering).
      const restated = change.field === 'status' || change.field === 'ref' || previous === undefined || previous === change.value
      if (converts.has(change.id) && MAPPED_BY_A_CONVERT.has(change.field) && restated) return []
      // Who asked and why, beside the change (record an-agents-change-says-why-in-its-note): "Miky asked to make it an issue: …".
      // An agent's change must say why, and an archive's resolution is its why; a person's change from Ship carries
      // only the action's label ("Rename", "Status → done"), which the line already says, so it is left out.
      const by = directory.personOf(change.author)
      const said = by.bot === true || change.field === 'archived' ? change.note?.trim() : undefined
      const why = said && said !== PLACEHOLDER_NOTE && !ECHO.test(said) ? said : undefined
      const note = why && !noted.has(change.id) ? why : undefined
      if (why) noted.add(change.id)
      // A move into another project empties its milestone in the same change (ISSU-5): the move's line says it all.
      if (change.field === 'milestone' && !change.value && own.some((other) => other.id === change.id && other.field === 'project')) return []
      // A project's milestones (ISSU-4): one line per change, not one per field it sets, or none.
      const text = MILESTONE_FIELD.test(change.field) ? milestones(change, previous) : changeInWords(change.field, change.value, previous, state, directory, change.author, statuses)
      if (text === undefined) return []
      // Drawn as its person when a person's agent made it (WHA-6); `by.bot` above is the agent's own flag, as the note rule reads it.
      return [{ id: change.id, by: authorOf(directory, change.author), at: change.createdAt, text, ...(note ? { note } : {}) }]
    })
    .reverse()
}

/** A project's milestone fields (interop's milestones.ts): `milestones:<id>`, `milestone-name:<id>`, `milestone-note:<id>`, `milestone-order:<id>`. */
const MILESTONE_FIELD = /^(milestones|milestone-name|milestone-note|milestone-order):(.+)$/

type Change = FolderState['activity'][number]

/**
 * A project's milestone changes in words, one line per change (ISSU-4): an add sets its listing, name, note and maybe
 * a place in one change, and reads "added milestone …"; a move may place the milestones it passes too, and reads as
 * the one moved. A milestone is named by its name as this stream has it, never by its id. Read in the fold's order,
 * as `historyFor` reads: each field's change is handed with the value that field had before it.
 */
function milestoneLines(own: readonly Change[]): (change: Change, previous: string | undefined) => string | undefined {
  const parse = (field: string) => {
    const [, kind, id] = MILESTONE_FIELD.exec(field) ?? []
    return kind && id ? { kind, id } : undefined
  }
  const byChange = new Map<string, Change[]>()
  for (const change of own) if (MILESTONE_FIELD.test(change.field)) byChange.set(change.id, [...(byChange.get(change.id) ?? []), change])
  const names = new Map<string, string>()
  // Each milestone's listing and place as this stream has them, with when each was set (its index in the stream).
  const held = new Map<string, { listed?: number; out?: boolean; key?: string; keyAt?: number }>()
  const said = new Set<string>()
  let seen = 0
  const of = (id: string) => held.get(id) ?? (held.set(id, {}), held.get(id)!)
  // The plan's order (interop's milestonesOf, §6.14): placed ones by key, then the rest by when they were listed; a
  // place set before the milestone's newest listing does not count.
  const orderOf = (state: Map<string, { listed?: number; out?: boolean; key?: string; keyAt?: number }>) => {
    const listed = [...state].filter(([, m]) => m.listed !== undefined && !m.out)
    const placedNow = (m: { listed?: number; key?: string; keyAt?: number }) => m.key !== undefined && m.keyAt! >= m.listed!
    const bytes = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
    const placed = listed.filter(([, m]) => placedNow(m)).sort(([a, x], [b, y]) => bytes(x.key!, y.key!) || bytes(a, b))
    const rest = listed.filter(([, m]) => !placedNow(m)).sort(([a, x], [b, y]) => x.listed! - y.listed! || bytes(a, b))
    return [...placed, ...rest].map(([id]) => id)
  }
  return (change, previous) => {
    const at = parse(change.field)!
    const same = byChange.get(change.id) ?? []
    const nameIn = (id: string) => same.find((c) => c.field === `milestone-name:${id}`)?.value
    const name = (id: string) => `“${nameIn(id) ?? names.get(id) ?? 'a milestone'}”`
    // Added in this change: its name, note and place are the add's, not lines of their own.
    const added = (id: string) => same.some((c) => c.field === `milestones:${id}` && c.value === 'true')
    const before = { name: names.get(at.id), order: at.kind === 'milestone-order' ? orderOf(held) : [] }
    const step = seen++
    if (at.kind === 'milestone-name') names.set(at.id, change.value)
    if (at.kind === 'milestones') Object.assign(of(at.id), change.value === 'true' ? { listed: step, out: false } : { out: true })
    if (at.kind === 'milestone-order') Object.assign(of(at.id), { key: change.value, keyAt: step })
    switch (at.kind) {
      case 'milestones':
        if (change.value === 'false') return `removed milestone ${name(at.id)}`
        if (change.value !== 'true' || previous === 'true') return undefined
        return previous === 'false' ? `put back milestone ${name(at.id)}` : `added milestone ${name(at.id)}`
      case 'milestone-name':
        if (added(at.id)) return undefined
        return before.name ? `renamed milestone “${before.name}” to “${change.value}”` : `named a milestone “${change.value}”`
      case 'milestone-note':
        if (added(at.id)) return undefined
        return change.value ? `changed the note of milestone ${name(at.id)}` : `removed the note of milestone ${name(at.id)}`
      default: {
        if (added(at.id) || said.has(change.id)) return undefined
        said.add(change.id)
        // The one moved: a move places it and, in the same change, the unplaced ones it passed (placesForMove), which
        // keep their order. So it is the milestone whose order, left out, is the same before the change and after. When
        // two are (two neighbours swapped), the last one placed, as placesForMove places the moved one last.
        const ids = same.filter((c) => c.field.startsWith('milestone-order:')).map((c) => parse(c.field)!.id)
        const after = new Map([...held].map(([id, m]) => [id, { ...m }]))
        for (const c of same.filter((x) => x.field.startsWith('milestone-order:'))) Object.assign(after.get(parse(c.field)!.id) ?? {}, { key: c.value, keyAt: step })
        const now = orderOf(after)
        const without = (list: string[], id: string) => list.filter((x) => x !== id).join()
        // A removal writes places that keep the others' order (ISSU-9, so a put-back lands where it was): its own
        // line says it all. Places that change the order beside a removal still read as a move.
        const removed = same.filter((c) => MILESTONE_FIELD.exec(c.field)?.[1] === 'milestones' && c.value === 'false').map((c) => parse(c.field)!.id)
        const kept = (list: string[]) => list.filter((x) => !removed.includes(x)).join()
        if (removed.length && kept(now) === kept(before.order)) return undefined
        const moved = [...ids].reverse().find((id) => now.join() !== before.order.join() && without(now, id) === without(before.order, id))
        return moved ? `moved milestone ${name(moved)}` : 'reordered the milestones'
      }
    }
  }
}

function changeInWords(field: string, value: string, previous: string | undefined, state: FolderState, directory: DirectoryView, author: string, statuses: VocabEntry[]): string {
  const person = (pubkey: string) => (/^[0-9a-f]{64}$/.test(pubkey) ? directory.nameOf(pubkey) : pubkey)
  // A membership change (SHI-31): the person is in the field, `member:<key>`.
  const member = memberOfField(field)
  if (member !== undefined) {
    if (member === author) return value === 'true' ? 'joined' : 'left'
    return `added ${person(member)}`
  }
  // A `member:` field naming no valid key is still about who follows it — never print it raw.
  if (field.startsWith(MEMBER_FIELD_PREFIX)) return 'changed who follows it'
  switch (field) {
    case 'description':
      return 'edited the description'
    case 'summary':
      // Never the text itself: it is up to ~240 characters, and blank is a clear.
      return value.trim() ? 'edited the summary' : 'removed the summary'
    case 'status':
      return `set status to ${lookupStatus(statuses, value).label}`
    case 'assignee':
      if (value) return `assigned ${person(value)}`
      return previous ? `unassigned ${person(previous)}` : 'removed the assignee'
    // A project's lead, as its picker says it: the person, or none.
    case 'lead':
      if (value) return `made ${person(value)} the lead`
      return previous ? `removed ${person(previous)} as the lead` : 'removed the lead'
    case 'title':
      return previous ? `renamed it from "${previous}" to "${value}"` : `renamed it to "${value}"`
    case 'project': {
      if (!value) return 'removed it from its project'
      const project = state.projects.find((candidate) => candidate.addr === value)
      return project ? `moved it to ${project.title}` : "moved it to a project you can't see"
    }
    // The milestone an issue is in (ISSU-5), by its name as the plan numbers it now; never its id.
    case 'milestone': {
      const named = (id: string | undefined) => state.projects.flatMap((project) => project.milestones ?? []).find((candidate) => candidate.id === id)
      if (!value) {
        const left = named(previous)
        return left ? `took it out of milestone ${left.number}. ${left.name}` : 'took it out of its milestone'
      }
      const milestone = named(value)
      return milestone ? `moved it to milestone ${milestone.number}. ${milestone.name}` : 'moved it to a milestone since removed'
    }
    case 'archived':
      return value ? 'archived it' : 'restored it'
    case 'ref':
      return value ? `gave it the reference ${value}` : 'removed its reference'
    // What a highlight is about (THE-28), kept by the file it became (ATO-4): a project by its id or its address.
    case 'about': {
      if (!value) return 'removed what it is about'
      // An entry is about a project or an issue (THE-28).
      const under = [...state.projects, ...state.issues].find((candidate) => candidate.id === value || candidate.addr === value)
      return under ? `put it under ${under.title}` : 'put it under a file you can’t see'
    }
    // A convert (§6.15, ATO-4): its value is the form the file became.
    case 'form':
      return value.startsWith('30851:') ? 'made it an issue' : value.startsWith('30852:') ? 'made it a To-do' : 'changed what kind of file it is'
    default:
      return value ? `set ${field} to ${person(value)}` : `cleared ${field}`
  }
}

/**
 * When a file last changed, as its page's header says it (the kit's `PageHeader` `time`): "Edited 5m ago", and who
 * and exactly when under the pointer. Its newest change, leaving out who follows it, as the issues table's Updated
 * does (SHI-31); a file not changed since it was made says when it was made, and by whom.
 */
export function editedFor(addr: string, state: FolderState, directory: DirectoryView, created: { at: number; by: string }): { label: string; exact: string } {
  const touched = state.activity.filter((change) => change.target === addr && !change.field.startsWith(MEMBER_FIELD_PREFIX)).at(-1)
  const verb = touched ? 'Edited' : 'Created'
  const at = touched?.createdAt ?? created.at
  const by = directory.nameOf(touched?.author ?? created.by)
  return { label: `${verb} ${ago(at)}`, exact: `${verb} by ${by} · ${new Date(at * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` }
}
