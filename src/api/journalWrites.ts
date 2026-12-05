import { answering, openFile, suggestionsFor, writeChange, writeChanges, type FieldWrite, type SuggestionMarker } from '@estiva-app/interop'
import type { SignedEvent, UnsignedEvent } from '@estiva-app/protocol'
import { failureReason } from './failureReason'
import { loadQuery } from './foreign'
import { relay, signer } from './store'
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

/** A change to one highlight's field: filed in the entry's own team (its `h`), with its type in `K` so readers find it. */
function changeOf(
  file: { address: string; d: string; team: string },
  input: { createdAtMs: number; field: string; value: string; prev: string; format?: string },
  more: string[][] = [],
): UnsignedEvent {
  return {
    kind: FILE_CHANGE,
    pubkey: signer.pubkey,
    created_at: Math.floor(input.createdAtMs / 1000),
    content: '',
    tags: [
      ['a', file.address],
      ['O', file.d],
      ['K', HIGHLIGHT_TYPE],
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

/** A suggestion an answer settles, and how: its yes, or a different answer that passes it over (SPEC §6.16). */
export type SuggestionAnswer = { suggestion: string; marker: SuggestionMarker }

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
