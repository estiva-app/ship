import type { DirectoryView, FolderState } from '@/api'
import { MEMBER_FIELD_PREFIX, memberOfField } from '@estiva-app/conversation'
import type { HistoryEntry } from '@/components/History'
import { ISSUE_STATUSES, lookupStatus, type VocabEntry } from '@/nostr/kinds'
import { ago } from '@/lib/time'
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

export function historyFor(addr: string, state: FolderState, directory: DirectoryView, statuses: VocabEntry[] = ISSUE_STATUSES): HistoryEntry[] {
  const before = new Map<string, string>()
  // A change setting several fields is several lines with one note: it goes on the first, which reads last, under them all.
  const noted = new Set<string>()
  const own = state.activity.filter((change) => change.target === addr)
  const converts = new Set(own.filter((change) => change.field === 'form').map((change) => change.id))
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
      const text = changeInWords(change.field, change.value, previous, state, directory, change.author, statuses)
      return [{ id: change.id, by, at: change.createdAt, text, ...(note ? { note } : {}) }]
    })
    .reverse()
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
