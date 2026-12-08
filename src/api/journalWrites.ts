import { answering, ISSUE_MILESTONE_FIELD, openFile, readHistory, suggestionsFor, writeChange, writeChanges, type FieldWrite, type FileChange, type SuggestionMarker } from '@estiva-app/interop'
import type { SignedEvent, UnsignedEvent } from '@estiva-app/protocol'
import type { Project } from '../nostr/files'
import { clockProblem } from './clock'
import { failureReason } from './failureReason'
import { loadQuery } from './foreign'
import { relay, signer } from './store'
import { forgetNumbering, refForIssueIn, type Visible } from './writes'
import { HIGHLIGHT_KIND, HIGHLIGHT_TYPE, type JournalEntry } from './useJournal'

/**
 * What a person does to the Journal from Ship (THE-27): accept or reject an entry, mark a decision replaced, and write
 * an update or a decision by hand. Each is signed as you; who may do it is our own rule, kept here, not the
 * protocol's: a person accepts, and Ship is always a person's session.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/who-accepts-an-item-is-each-companys-own-rule-and-the-protocol-carries-its-status.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-replaced-decision-names-the-one-that-replaced-it.md
 */

const FILE_CHANGE = 1851

/** Each status's stage, from TYPES.md's table: a reader counts by the stage, so `rejected` is written at `dropped`. */
export const STAGE_OF: Record<string, string> = { proposed: 'proposed', accepted: 'accepted', open: 'accepted', resolved: 'done', rejected: 'dropped', superseded: 'superseded' }

export type JournalWrite = { ok: true } | { ok: false; reason: string }

const publish = async (event: SignedEvent) => {
  const result = await relay.publish(event)
  return { ok: result.ok, reason: result.reason, eventId: event.id }
}
const sign = (event: UnsignedEvent) => signer.sign(event)
/** A relay's refusal in the words a person reads: no access says so, anything else is a plain try-again. */
export const plainReason = (reason: string | undefined) =>
  /^(restricted|blocked|auth-required)\b|not a member|may not|forbidden/i.test(reason ?? '') ? 'You can’t write in this team’s Journal.' : 'Couldn’t save. Try again.'
const refusedOf = (written: { ok: boolean; refused?: string }) =>
  'refused' in written && written.refused ? plainReason(written.refused) : 'Someone changed this at the same time. Try again.'

/**
 * A change to one highlight's field: filed in the entry's own team (its `h`), with its type in `K` so readers find it.
 * A convert's change is written on the form it leaves (§6.15), so its `K` is that form's type, and it may say why.
 */
function changeOf(
  file: { address: string; d: string; team: string },
  input: { createdAtMs: number; field: string; value: string; prev: string; format?: string },
  more: string[][] = [],
  type: string = HIGHLIGHT_TYPE,
  note = '',
): UnsignedEvent {
  return {
    kind: FILE_CHANGE,
    pubkey: signer.pubkey,
    created_at: Math.floor(input.createdAtMs / 1000),
    content: note,
    tags: [
      ['a', file.address],
      ['O', file.d],
      ['K', type],
      ['field', input.field],
      ['value', input.value],
      ['h', file.team],
      ...(input.format ? [['content-format', input.format]] : []),
      ['ts', String(input.createdAtMs)],
      ['prev', input.prev],
      ...more,
    ],
  } as UnsignedEvent
}

/** The tags a field's change carries beside it: the stage of a status, the file a replacement names. */
function extraOf(field: string, value: string): string[][] {
  if (field === 'status') return STAGE_OF[value] ? [['stage', 'status', STAGE_OF[value]]] : []
  if (field === 'replacement') return value ? [['o', value]] : []
  // A person field places who it names (SPEC §11.8): the decider becomes a member of the entry, as an assignee does.
  if (field === 'decider') return value ? [['p', value]] : []
  return []
}

/**
 * Say who decided a Decision (THE-26). The person named becomes a member of the entry by the change's `p`; whoever
 * it named before stays one until they leave, as with a reassigned issue.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-journal-entrys-decider-becomes-a-member-of-it-as-an-assignee-does.md
 */
export async function setJournalDecider(entry: Pick<JournalEntry, 'address' | 'd' | 'team' | 'author'>, decider: string): Promise<JournalWrite> {
  const query = loadQuery()
  const at = { kind: HIGHLIGHT_KIND, pubkey: entry.author, d: entry.d }
  const opened = await openFile(query, at, { text: false }).catch(() => undefined)
  if (!opened) return { ok: false, reason: 'That entry could not be read just now, so nothing was changed. Reload and try again.' }
  const current = async (field: string) => (await openFile(query, at, { text: false }))?.fields[field]?.event
  const written = await writeChange({
    field: 'decider',
    value: decider,
    prev: opened.fields.decider?.id ?? opened.root.id,
    build: (input) => changeOf(entry, { ...input, field: 'decider' }, extraOf('decider', input.value)),
    sign,
    publish,
    query,
    current,
  }).catch((error: unknown) => ({ ok: false as const, refused: failureReason(error) }))
  return written.ok ? { ok: true } : { ok: false, reason: refusedOf(written as { ok: boolean; refused?: string }) }
}

/**
 * A suggestion an answer settles, and how: its yes, or a different answer that passes it over (SPEC §6.16). `only`
 * (Accept, SCO-8): the answer is the suggestion itself, so it is written only while the suggestion still waits; one
 * answered or lapsed since the screen was read is no longer offered, and acting on it would undo that answer.
 */
export type SuggestionAnswer = { suggestion: string; marker: SuggestionMarker; only?: boolean }

/** Accept on a suggestion someone answered since the screen was read: nothing is written. */
export const ANSWERED_SINCE = 'Someone answered this To-do since the page was read, so nothing was changed. Reload to see it.'

const KIND_SUGGESTION_EVENT = 1853
const KIND_ASSERTION = 9101

/**
 * Whether a suggestion still waits on the file as the relay has it now: read with what answers it and the file's own
 * heads, by interop's reader, so an answer or a later change anyone made since the screen was read is seen.
 */
async function stillWaiting(
  query: ReturnType<typeof loadQuery>,
  entry: Pick<JournalEntry, 'd' | 'team'>,
  opened: { root: { id: string }; fields: Record<string, { id: string } | undefined> },
  id: string,
): Promise<boolean> {
  try {
    const suggestions = ((await query([{ kinds: [KIND_SUGGESTION_EVENT], '#O': [entry.d] }] as never)) as SignedEvent[]).filter((e) => e.kind === KIND_SUGGESTION_EVENT)
    if (!suggestions.some((e) => e.id === id)) return false
    const answers = (await query([{ kinds: [FILE_CHANGE, KIND_ASSERTION], '#e': suggestions.map((e) => e.id) }] as never)) as SignedEvent[]
    const heads = new Map(Object.entries(opened.fields).flatMap(([field, held]) => (held ? [[field, held.id] as [string, string]] : [])))
    const read = suggestionsFor({ id: entry.d, team: entry.team }, { events: [...suggestions, ...answers], heads, first: opened.root.id })
    return read.find((r) => r.suggestion.id === id)?.state.state === 'waiting'
  } catch {
    // Not known to wait: the answer is still written, naming nothing, and the suggestion lapses.
    return false
  }
}

/**
 * Set an entry's status, and while doing so its replacement: Superseded names the decision that replaced it, and any
 * other status clears a replacement it had, in the same change, so the link and the status are never apart.
 */
export async function setJournalStatus(
  entry: Pick<JournalEntry, 'address' | 'd' | 'team' | 'author'>,
  status: string,
  replacement = '',
  /**
   * The suggestion this answer settles (SCO-6): accepted when the move is the one it proposes, declined when it is
   * another. The change names it, so it reads answered by you rather than lapsed (SPEC §6.16). It is named only while
   * it still waits as the relay has it now: a screen read before someone else answered it never overwrites that answer.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-suggestion-is-a-signed-statement-beside-the-item-and-an-accept-is-one-change-that-names-it.md
   */
  answers?: SuggestionAnswer,
): Promise<JournalWrite> {
  const query = loadQuery()
  const at = { kind: HIGHLIGHT_KIND, pubkey: entry.author, d: entry.d }
  const opened = await openFile(query, at, { text: false }).catch(() => undefined)
  if (!opened) return { ok: false, reason: 'That entry could not be read just now, so nothing was changed. Reload and try again.' }
  const prevOf = (field: string) => opened.fields[field]?.id ?? opened.root.id
  const fields: FieldWrite[] = [{ field: 'status', value: status, prev: prevOf('status') }]
  const hadReplacement = Boolean(opened.fields.replacement?.value)
  if (status === 'superseded' || hadReplacement) fields.push({ field: 'replacement', value: status === 'superseded' ? replacement : '', prev: prevOf('replacement') })
  const current = async (field: string) => (await openFile(query, at, { text: false }))?.fields[field]?.event
  const named = answers && (await stillWaiting(query, entry, opened, answers.suggestion)) ? answers : undefined
  if (answers?.only && !named) return { ok: false, reason: ANSWERED_SINCE }
  const build = (input: FieldWrite & { createdAtMs: number }) => {
    const change = changeOf(entry, input, extraOf(input.field, input.value))
    return named && input.field === 'status' ? answering(change, named.suggestion, named.marker) : change
  }
  const only = fields[0]
  const written =
    fields.length === 1
      ? await writeChange({ ...only, build: (input) => build({ ...input, field: only.field }), sign, publish, query, current }).catch((error: unknown) => ({ ok: false as const, refused: failureReason(error) }))
      : await writeChanges({ fields, build, sign, publish, query, current }).catch((error: unknown) => ({ ok: false as const, refused: failureReason(error) }))
  return written.ok ? { ok: true } : { ok: false, reason: refusedOf(written as { ok: boolean; refused?: string }) }
}

/**
 * Write an update or a decision by hand (THE-27; Decided 16 Nov: a hand-written entry lands accepted). It is filed in
 * `team` and is about `about` (a project's id). A Decision names you as who decided; an Update names nobody.
 * The first line is its title, the rest its text.
 */
export async function writeJournalEntry(args: { word: 'update' | 'decision'; title: string; text: string; team: string; about: string }): Promise<JournalWrite> {
  const me = signer.pubkey
  const d = crypto.randomUUID()
  const file = { address: `${HIGHLIGHT_KIND}:${me}:${d}`, d, team: args.team }
  const root = await sign({
    kind: HIGHLIGHT_KIND,
    pubkey: me,
    created_at: Math.floor(Date.now() / 1000),
    content: '',
    tags: [['d', d], ['k', HIGHLIGHT_TYPE], ['h', args.team], ['set', 'title', args.title], ['set', 'word', args.word]],
  } as UnsignedEvent).catch(() => undefined)
  if (!root) return { ok: false, reason: 'It could not be signed just now, so nothing was written.' }
  const first = await relay.publish(root)
  if (!first.ok) return { ok: false, reason: plainReason(first.reason) }
  const query = loadQuery()
  const none = async () => undefined
  // Half-written, it would stand in the team about nothing: deleted again, as the agent does (SPEC §6.5).
  const undo = async (reason: string): Promise<JournalWrite> => {
    await writeChange({ field: 'deleted', value: 'true', prev: root.id, build: (input) => changeOf(file, { ...input, field: 'deleted' }), sign, publish, query, current: none }).catch(() => undefined)
    return { ok: false, reason }
  }
  if (args.text.trim()) {
    const text = await writeChange({ field: 'description', value: args.text, prev: root.id, build: (input) => changeOf(file, { ...input, field: 'description' }), sign, publish, query, current: none }).catch(
      (error: unknown) => ({ ok: false as const, refused: failureReason(error) }),
    )
    if (!text.ok) return undo(refusedOf(text as { ok: boolean; refused?: string }))
  }
  const fields: FieldWrite[] = [
    { field: 'about', value: args.about, prev: root.id },
    ...(args.word === 'decision' ? [{ field: 'decider', value: me, prev: root.id }] : []),
    { field: 'status', value: 'accepted', prev: root.id },
  ]
  const more = (input: FieldWrite) => (input.field === 'about' ? [['o', input.value]] : input.field === 'decider' ? [['p', input.value]] : extraOf(input.field, input.value))
  const rest = await writeChanges({ fields, build: (input) => changeOf(file, input, more(input)), sign, publish, query, current: none }).catch((error: unknown) => ({
    ok: false as const,
    refused: failureReason(error),
  }))
  return rest.ok ? { ok: true } : undo(refusedOf(rest as { ok: boolean; refused?: string }))
}

const ISSUE_KIND = 30851
const ISSUE_TYPE = 'osnova.issue'
/** What an issue is when it first becomes current: To do (record a-to-do-is-a-word-of-a-highlight…: an issue has no Proposed). */
const ISSUE_FIRST = { value: 'todo', stage: 'open' }
/** What a To-do is when nothing earlier says: Proposed (TYPES `osnova.highlight`). */
const TODO_FIRST = { value: 'proposed', stage: 'proposed' }
const ISSUE_STAGE_OF: Record<string, string> = { todo: 'open', in_progress: 'started', done: 'done', cancelled: 'dropped' }

type Status = { value: string; stage?: string }
const tagValue = (event: { tags: string[][] }, name: string) => event.tags.find((t) => t[0] === name)?.[1]
const formAddress = (form: SignedEvent) => `${form.kind}:${form.pubkey}:${tagValue(form, 'd') ?? ''}`

/**
 * The status a form last had while it was current, from the file's whole history (SPEC §6.15: a turn-back sets a
 * status the target's vocabulary has, the one it had then). A convert's status belongs to the form it names; any other
 * change's to the form current when it was written. As the agent's `ship convert` reads it.
 */
export function lastStatusOf(history: readonly FileChange[], firstForm: string, target: string): Status | undefined {
  let current = firstForm
  let last: Status | undefined
  const byChange = new Map<string, FileChange[]>()
  for (const line of history) byChange.set(line.id, [...(byChange.get(line.id) ?? []), line])
  for (const lines of byChange.values()) {
    const after = lines.find((line) => line.field === 'form')?.value ?? current
    const status = lines.find((line) => line.field === 'status')
    if (status && after === target) last = { value: status.value, ...(status.stage ? { stage: String(status.stage) } : {}) }
    current = after
  }
  return last
}

/** What a convert answers: the issue's address, or why nothing was written. */
/** A convert's answer; made, it names the issue and the ref it was numbered, which Accept all counts as taken (SCO-8). */
export type ConvertWrite = { ok: true; issue: string; ref?: string } | { ok: false; reason: string }

const UNREAD = 'It could not be read just now, so nothing was changed. Reload and try again.'
/** A convert's refusal in the words a person reads: someone converted it first, no access, or a plain try-again. */
function convertRefused(reason: string | undefined): string {
  if (/^conflict: form/.test(reason ?? '')) return 'Someone changed it at the same time. Reload to see where it is now.'
  return /^(restricted|blocked|auth-required)\b|not a member|may not|forbidden/i.test(reason ?? '') ? 'You can’t change files in this team.' : 'Couldn’t save. Try again.'
}

/** Every form the file holds by its id, in its team, first form first (§6.15: a read by `#d` returns them all). */
async function formsById(query: ReturnType<typeof loadQuery>, d: string, team: string): Promise<SignedEvent[]> {
  const held = (await query([{ kinds: [ISSUE_KIND, HIGHLIGHT_KIND], '#d': [d] }] as never)) as SignedEvent[]
  // Only a To-do becomes an issue, so on a tie (both made in one second) the To-do is the first form.
  return held
    .filter((form) => (form.kind === ISSUE_KIND || form.kind === HIGHLIGHT_KIND) && tagValue(form, 'h') === team)
    .sort((a, b) => a.created_at - b.created_at || Number(b.kind === HIGHLIGHT_KIND) - Number(a.kind === HIGHLIGHT_KIND))
}

/**
 * Make a To-do an issue of `project` (SCO-7), signed as you: the same file converts in place (SPEC §6.15), so its link,
 * its conversation and its history stay. One change on the To-do sets `form` to the issue form and every value an
 * issue shows: its title, To do (or the status it had as an issue before), the project, and the next ref under the
 * project's key. A form the file never had gets its empty first record just before, signed as you; who wrote the file
 * stays the To-do's writer (§6.15, "Who created a file"). The relay checks the rest: the same team, a member signing,
 * and the change following the current `form`, so a convert someone else made first is refused, never written over.
 *
 * `answers` names the suggestion waiting on it, as a Later or Not doing does (SCO-6): its yes when it proposed this.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-converts-in-place-keeps-every-form-it-has-had-and-can-be-turned-back.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-to-do-is-a-word-of-a-highlight-and-becomes-an-issue-by-converting.md
 */
export async function makeTodoAnIssue(
  todo: Pick<JournalEntry, 'address' | 'd' | 'team' | 'author'>,
  project: Project,
  visible: Visible,
  answers?: SuggestionAnswer,
  /** The id of one of `project`'s milestones it goes into, `''` for none (ISSU-6). */
  milestone = '',
): Promise<ConvertWrite> {
  const clock = await clockProblem()
  if (clock) return { ok: false, reason: clock }
  const query = loadQuery()
  const at = { kind: HIGHLIGHT_KIND, pubkey: todo.author, d: todo.d }
  const opened = await openFile(query, at, { text: false }).catch(() => undefined)
  const forms = await formsById(query, todo.d, todo.team).catch(() => undefined)
  if (!opened || !forms) return { ok: false, reason: UNREAD }
  if (!opened.address.startsWith(`${HIGHLIGHT_KIND}:`)) return { ok: false, reason: 'It is an issue already. Reload to see it.' }
  // Accept acts on the suggestion only while it waits: checked before anything is written, the issue form included.
  if (answers?.only && !(await stillWaiting(query, todo, { root: opened.root, fields: opened.fields }, answers.suggestion))) return { ok: false, reason: ANSWERED_SINCE }
  const first = forms[0] ?? opened.root
  // The issue form it had, else a new one signed as you: the relay keeps one form of a type per file.
  const held = forms.find((form) => form.kind === ISSUE_KIND)
  const target = held ? formAddress(held) : `${ISSUE_KIND}:${signer.pubkey}:${todo.d}`
  const history = held ? await readHistory(query, at).catch(() => undefined) : []
  if (!history) return { ok: false, reason: UNREAD }
  const status = lastStatusOf(history, formAddress(first), target) ?? ISSUE_FIRST
  const ref = await refForIssueIn(project, visible, opened.fields.ref?.value).catch(() => undefined)
  if (!ref) return { ok: false, reason: 'The issues could not be counted for its number just now, so nothing was changed. Try again.' }
  const prevOf = (field: string) => opened.fields[field]?.id ?? opened.root.id
  const title = opened.fields.title?.value ?? opened.root.tags.find((t) => t[0] === 'set' && t[1] === 'title')?.[2] ?? ''
  const fields: FieldWrite[] = [
    { field: 'form', value: target, prev: prevOf('form') },
    { field: 'title', value: title, prev: prevOf('title') },
    { field: 'status', value: status.value, prev: prevOf('status') },
    ...(opened.fields.project?.value !== project.addr ? [{ field: 'project', value: project.addr, prev: prevOf('project') }] : []),
    ...(opened.fields.ref?.value !== ref ? [{ field: 'ref', value: ref, prev: prevOf('ref') }] : []),
    // The milestone named, else empty whenever the file has held one, so one from an earlier time as an issue does
    // not come back (TYPES, the convert's `milestone` row); a file that never held one writes it only when named.
    ...(milestone || opened.fields[ISSUE_MILESTONE_FIELD] !== undefined ? [{ field: ISSUE_MILESTONE_FIELD, value: milestone, prev: prevOf(ISSUE_MILESTONE_FIELD) }] : []),
  ]
  if (!held) {
    const writers = first.tags.find((t) => t[0] === 'writers')
    const form = await sign({
      kind: ISSUE_KIND,
      pubkey: signer.pubkey,
      created_at: Math.floor(Date.now() / 1000),
      content: '',
      tags: [['d', todo.d], ['h', todo.team], ...(writers ? [writers] : [])],
    } as UnsignedEvent).catch(() => undefined)
    if (!form) return { ok: false, reason: 'It could not be signed just now, so nothing was changed.' }
    const written = await relay.publish(form)
    if (!written.ok) return { ok: false, reason: convertRefused(written.reason) }
  }
  const named = answers && (await stillWaiting(query, todo, { root: opened.root, fields: opened.fields }, answers.suggestion)) ? answers : undefined
  const more = (input: FieldWrite): string[][] =>
    input.field === 'status' ? [['stage', 'status', status.stage ?? ISSUE_STAGE_OF[status.value] ?? 'open']] : input.field === 'project' ? [['A', input.value]] : []
  const build = (input: FieldWrite & { createdAtMs: number }) => {
    const change = changeOf(todo, input, more(input), HIGHLIGHT_TYPE, 'Make it an issue')
    return named && input.field === 'form' ? answering(change, named.suggestion, named.marker) : change
  }
  const current = async (field: string) => (await openFile(query, at, { text: false }))?.fields[field]?.event
  // Sent once: a convert someone made since is theirs to keep, never written over (§6.15, "Two converts at once").
  const written = await writeChanges({ fields, build, sign, publish, query, current, tries: 1 }).catch((error: unknown) => ({ ok: false as const, refused: failureReason(error) }))
  return written.ok ? { ok: true, issue: target, ref } : { ok: false, reason: convertRefused('refused' in written ? written.refused : undefined) }
}

/**
 * Turn an issue made from a To-do back into that To-do (Undo, SCO-7), signed as you: the same change the other way
 * (§6.15), with the status it last had as a To-do — Proposed, Later's Open or Not doing's Rejected — so it goes back to
 * the list it came from. Its ref stays taken, and a project made for it stays (Miky, 6 Dec, SCO-7 kickoff).
 */
export async function turnBackIntoTodo(file: { d: string; team: string; issue: string }): Promise<ConvertWrite> {
  const clock = await clockProblem()
  if (clock) return { ok: false, reason: clock }
  const query = loadQuery()
  const at = { kind: ISSUE_KIND, pubkey: file.issue.split(':')[1] ?? '', d: file.d }
  const opened = await openFile(query, at, { text: false }).catch(() => undefined)
  const forms = await formsById(query, file.d, file.team).catch(() => undefined)
  const history = await readHistory(query, at).catch(() => undefined)
  if (!opened || !forms?.length || !history) return { ok: false, reason: UNREAD }
  if (opened.address !== file.issue) return { ok: false, reason: 'It is not that issue any more. Reload to see where it is now.' }
  const todoForm = forms.find((form) => form.kind === HIGHLIGHT_KIND)
  if (!todoForm) return { ok: false, reason: 'It was never a To-do, so there is nothing to turn it back into.' }
  const target = formAddress(todoForm)
  const status = lastStatusOf(history, formAddress(forms[0]!), target) ?? TODO_FIRST
  const prevOf = (field: string) => opened.fields[field]?.id ?? opened.root.id
  const fields: FieldWrite[] = [
    { field: 'form', value: target, prev: prevOf('form') },
    { field: 'title', value: opened.fields.title?.value ?? '', prev: prevOf('title') },
    { field: 'status', value: status.value, prev: prevOf('status') },
  ]
  const issue = { address: file.issue, d: file.d, team: file.team }
  const build = (input: FieldWrite & { createdAtMs: number }) =>
    changeOf(issue, input, input.field === 'status' ? [['stage', 'status', status.stage ?? STAGE_OF[status.value] ?? 'proposed']] : [], ISSUE_TYPE, 'Undo')
  const current = async (field: string) => (await openFile(query, at, { text: false }))?.fields[field]?.event
  const written = await writeChanges({ fields, build, sign, publish, query, current, tries: 1 }).catch((error: unknown) => ({ ok: false as const, refused: failureReason(error) }))
  // Its ref stays taken (§6.15), and the next number this tab gives must count it.
  if (written.ok) forgetNumbering()
  return written.ok ? { ok: true, issue: file.issue } : { ok: false, reason: convertRefused('refused' in written ? written.refused : undefined) }
}
