import type { Embed, Imeta, NostrTag, PublishResult } from '@estiva-app/protocol'
import { BLOCK_DOCUMENT_FORMAT, serializeBlockDocument, textAsksOf, toRenderTree } from '@estiva-app/protocol'
import { MAX_MENTIONED_PEOPLE, refusalReason, boxLinksOf, embedsToEdit, embedsToSend, namedBefore, withoutCard } from '@estiva-app/conversation'
import { combineChanges, planAddMilestone, planMilestoneNote, planMoveMilestone, planRemoveMilestone, planRenameMilestone, planRestoreMilestone } from '@estiva-app/interop'
import { fieldsSetBy, ISSUE_MILESTONE_FIELD, linksIn, listedBeneath, MAX_LINKS_ASKED, openFile, textOf, within, type OwnPlace } from '@estiva-app/interop'
import type { FileText } from '@estiva-app/conversation'
import type { DocumentAsks } from '@estiva-app/ui/editor'
import { failureReason } from './failureReason'
export { failureReason }
import { readState } from '../nostr/read'
import { type Conversation } from '../nostr/conversations'
import { type Issue, type Project } from '../nostr/files'
import { KIND } from '../nostr/kinds'
import type { CreateFileResult } from '@estiva-app/interop'
import { clashes, explicitKey, keyOfRef, nextRef, projectKeys, suggestKey, takenKeys } from '../nostr/keys'
import { clockProblem } from './clock'
import { loadQuery, readFolderListing } from './foreign'
import { links } from './linkCards'
import { linkResolverFor } from '../lib/linksNamingCards'
import { isRelayBusy } from '../lib/relayBudget'
import { listsFile } from '../lib/placement'
import { SignerTokenExpired } from '../nostr/signer'
import { relay, signer, store } from './store'
import { nip44 } from './nip44'
import { mutedFilter, parseMutedBlob, serializeMutedBlob, type Following } from '@estiva-app/conversation'
import type { SignedEvent } from '@estiva-app/protocol'
import type { ReadTopic } from '@estiva-app/interop'
import type { SuggestedSignal } from './useSuggestedSignals'

/**
 * The writes (REW-5). Every one changes exactly one object, by design —
 * there is deliberately no way to express "close everything matching X":
 * every relay channel is open, so Folder membership bounds nothing, and the
 * shape of these commands is the containment. No bulk actions, no
 * multi-select, no "apply to all".
 *
 * Every publish goes through `publish()`: HTTP 200 does not mean accepted —
 * the relay answers `200 {"accepted": false}` for a rejection and the
 * `accepted` field is authoritative; `Relay` turns it into `ok`, and only
 * `ok` is read here. The clock is checked before anything is signed.
 *
 * Nothing here is reversible in the way a UI implies: no draft, no undo,
 * and a deletion is a request. The pages confirm before a deletion and
 * never say "saved" before the relay has said so — after an `ok` they
 * re-read the workspace, and what they show is what the relay holds.
 *
 * Which Folder an event carries is the one thing easy to get wrong:
 * - an issue's events go to the issue's own Folder (`issue.folder`), which
 *   is not necessarily its project's;
 * - a project's record changes go to the Folder the record names
 *   (`project.contentFolder`);
 * - its new comments and new issues go to its own Folder too (`workFolder`),
 *   never the one that lists it, which differs once a project is moved.
 *
 * Getting it wrong does **not** fail. Measured against production on
 * 2026-08-29, when a re-pointed project's content Folder could differ from its
 * record's: a project change published against the content Folder instead
 * of the record's is accepted by the relay, `ok: true`, no reason given. The
 * fold keys changes by target address, so `readState` over the whole
 * workspace applies it and the app looks correct — but `loadFolder` and
 * `loadFolders` filter by `#h`, so anything reading the record's own Folder
 * never sees it. The edit exists for one reader and not for another,
 * permanently, with nothing anywhere reporting a problem.
 *
 * The rules above are load-bearing for that reason, not because
 * something downstream would catch a mistake. It would not.
 */
export type WriteResult = { ok: true } | { ok: false; reason: string }
/** `elsewhere`: Create again picked another project or team than the one the unfinished file was created in; `reason` says so to the person. */
export type CreateResult = { ok: true; addr: string } | { ok: false; reason: string; unfinished?: Unfinished; elsewhere?: true }

const refused = (reason?: string): WriteResult => ({ ok: false, reason: reason ?? 'no reason given' })

/**
 * A team's name is unique among teams, private ones included (BUZ-3); the
 * relay refuses a taken one with `invalid: an open channel named "X" already
 * exists`. Say that in the words a person sees; any other reason stays as sent.
 * Peek says the same (`teamNameRefusal` in its `nostr/foreign.ts`).
 */
export function teamNameRefusal(reason: string | undefined): string | undefined {
  const taken = reason?.match(/named "(.+)" already exists/)
  return taken ? `Another team is called ${taken[1]}. Try another name.` : reason
}

/** One publish, with the clock checked first and `accepted` read. */
async function publish(action: () => Promise<PublishResult>): Promise<WriteResult> {
  const clock = await clockProblem()
  if (clock) return refused(clock)
  try {
    const result = await action()
    return result.ok ? { ok: true } : refused(result.reason)
  } catch (error) {
    return refused(failureReason(error))
  }
}

// ── Projects ────────────────────────────────────────────────────────────────

/**
 * Newly suggested (HIGH-6): Add lists the signal on the project, accepting Claude's suggestion; ✕ turns it down for
 * this project, and Undo deletes that no, so it waits again. The signal itself is never changed.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-that-uses-a-signal-lists-it-on-its-own-file-and-the-add-counts-for-that-files-readers.md
 */
export const signalSuggestionWrites = {
  /** The add's signed entry on success, for Undo. A signal found on the tab has no suggestion: the add names none. */
  async add(project: Project, signal: Pick<SuggestedSignal, 'd' | 'markedBy'> & { suggestion?: { id: string } }): Promise<WriteResult & { added?: SignedEvent }> {
    let added: SignedEvent | undefined
    const written = await publish(async () => {
      const result = await store.addSuggestedSignal({
        project: { address: project.addr, folder: project.contentFolder },
        signal: signal.d,
        ...(signal.suggestion ? { suggestion: signal.suggestion.id } : {}),
        marker: signal.markedBy,
      })
      added = result.added
      return result
    })
    return written.ok && added ? { ok: true, added } : written
  },
  undoAdd: (added: SignedEvent) => publish(() => store.undoAdd(added)),
  /** The decline's id on success, for Undo. */
  async decline(signal: SuggestedSignal): Promise<WriteResult & { id?: string }> {
    let id: string | undefined
    const written = await publish(async () => {
      const result = await store.declineSuggestion(signal.suggestion)
      id = result.id
      return result
    })
    return written.ok && id ? { ok: true, id } : written
  },
  undoDecline: (declineId: string, team: string) => publish(() => store.undoDecline(declineId, team)),
}

/** The status and stage of each answer to a To-do a project added (TYPES `osnova.highlight`; SPEC §6.14). */
const ADDED_ANSWER: Record<string, { status: string; stage: string }> = {
  open: { status: 'open', stage: 'accepted' },
  rejected: { status: 'rejected', stage: 'dropped' },
  resolved: { status: 'resolved', stage: 'done' },
  proposed: { status: 'proposed', stage: 'proposed' },
}

/**
 * A To-do the project added from a page (HIGH-7): Later, Not doing, Done and Put back are the project's own answer,
 * kept beside its add; Make it an issue makes a new issue that lists it. The To-do itself is never changed.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-made-from-a-signal-lists-it-and-the-using-file-keeps-its-answer-beside-its-add.md
 */
export const addedTodoWrites = {
  answer(project: Project, todo: string, status: string): Promise<WriteResult> {
    const answer = ADDED_ANSWER[status]
    if (!answer) return Promise.resolve({ ok: false, reason: 'That answer is not one a To-do takes.' })
    return publish(() => store.answerAddedSignal({ project: { address: project.addr, folder: project.contentFolder }, signal: todo, ...answer }))
  },
  /**
   * A new issue in `project` listing the To-do: its first record with no title, then the entry, which the relay
   * checks for readers, then the To-do's title (§6.14). Refused, the issue it began is deleted and nothing else is
   * written, so the To-do's words never reach a team the relay would refuse them in.
   */
  async makeIssue(project: Project, visible: Visible, todo: { d: string; title: string; author?: string }, milestone?: string): Promise<WriteResult & { addr?: string }> {
    const clock = await clockProblem()
    if (clock) return { ok: false, reason: clock }
    try {
      const into = milestone && project.milestones?.some((m) => m.id === milestone) ? milestone : undefined
      const folder = workFolder(project)
      const numbering = await withDeleted(visible)
      const key = await keyFor(project, numbering)
      const created = await store.createIssueInOrder({ folder, title: '', description: '', projectAddr: project.addr, ref: nextRef(key, refsOf(numbering)), ...(into ? { milestone: into } : {}) })
      if (!created.ok) {
        if (!created.created) return { ok: false, reason: created.refused }
        // Begun but not finished: delete it, so trying again leaves no untitled issue behind.
        const removed = await store.writeField({ folder, target: created.address, field: 'deleted', value: 'true', note: 'Delete', prev: created.root.id }).catch(() => undefined)
        return removed?.ok
          ? { ok: false, reason: 'The issue couldn’t be made just now. Try again.' }
          : { ok: false, addr: created.address, reason: 'The issue was begun but not finished, and its untitled issue wasn’t deleted. Delete it from its page.' }
      }
      claimedHere.add(created.address)
      const after = (field: string) => created.heads[field] ?? created.root.id
      const listed = await store.setListedInTopic({ topic: { address: created.address, folder }, file: todo.d, listed: true, ...(todo.author ? { marker: todo.author } : {}) })
      if (!listed.ok) {
        const removed = await store.writeField({ folder, target: created.address, field: 'deleted', value: 'true', note: 'Delete', prev: after('deleted') }).catch(() => undefined)
        // A begun issue left behind is said, so the person can delete it: it holds none of the To-do's words.
        if (!removed?.ok) return { ok: false, addr: created.address, reason: `The issue couldn’t list this To-do, and the untitled issue it began wasn’t deleted. Delete it from its page. ${listed.reason ?? ''}`.trim() }
        return { ok: false, reason: `The issue couldn’t list this To-do, so it was not made. ${listed.reason ?? ''}`.trim() }
      }
      const titled = await store.writeField({ folder, target: created.address, field: 'title', value: todo.title, note: 'Rename', prev: after('title') })
      if (!titled.ok) return { ok: false, addr: created.address, reason: 'The issue was made and lists the To-do, but its title wasn’t saved. Rename it on its page.' }
      return { ok: true, addr: created.address }
    } catch (error) {
      return { ok: false, reason: failureReason(error) }
    }
  },
}

/**
 * Join or leave an issue or a project yourself, or add somebody to it (SHI-31,
 * SPEC §11.8). It is a change to the object's record, so it goes to the
 * record's Folder: an issue's own, a project's `contentFolder`.
 */
export function setMembership(target: { kind: 'issue'; issue: Issue } | { kind: 'project'; project: Project }, person: string, member: boolean): Promise<WriteResult> {
  const [file, folder] = target.kind === 'issue' ? [target.issue.addr, target.issue.folder] : [target.project.addr, target.project.contentFolder]
  return publish(() => store.setMembership({ folder, file, person, member }))
}

/**
 * Add this issue or project to a topic, or take it off (TOP-5): an entry on
 * the topic's list, by the file's id, filed in the topic's Folder. Refused by
 * the relay for someone outside that Folder.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-topic-keeps-its-own-list-of-files.md
 */
export function setListedInTopic(topic: { address: string; folder: string }, file: string, listed: boolean): Promise<WriteResult> {
  return publish(() => store.setListedInTopic({ topic: { address: topic.address, folder: topic.folder }, file, listed }))
}

/**
 * What Join did: joined, at the level that now lights for you; joined while the mute stays (Join again takes it out);
 * or nothing, with why. Leaf's Join says the same.
 */
export type JoinResult = { ok: true; level: 'important' | 'all'; stillMuted?: true } | { ok: false; reason: string }

/**
 * Join an initiative (a topic, in the code) from Explore initiatives or its page's Members (TOPI-9): what Peek's Join
 * on its Explore writes, a `member:<you>` = true change on the initiative (SPEC §11.8), with no level, so it lights at
 * Important, the level of anyone in it who chose none (Katerina, 18 November: "let's make it to important") — unless
 * you chose a level before: that level stays, and the result says which, as Leaf's Join does. Until then Ship wrote
 * `follow:<you>` = `all`. A mute you kept on it is taken out (§11.8 *Muting*), so it is yours in every app.
 * The mute list is read just before and never written over when it cannot be read.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-team-has-members-and-followers-and-a-place-is-followed-at-a-level.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-persons-level-on-a-place-is-theirs-alone.md
 */
export async function joinTopic(topic: ReadTopic): Promise<JoinResult> {
  const clock = await clockProblem()
  if (clock) return { ok: false, reason: clock }
  // What lights once in: a level you chose before stays (you can only have one and still be outside it while muted);
  // otherwise the member change's Important.
  const level = topic.following.in && topic.following.level === 'all' ? 'all' : 'important'
  let followed = false
  try {
    const me = signer.pubkey
    const joined = await store.setMembership({ folder: topic.folder, file: topic.address, person: me, member: true })
    if (!joined.ok) return { ok: false, reason: 'The server did not take it. Try again.' }
    followed = true
    const events = await relay.query([mutedFilter(me)] as never)
    const newest = [...events].sort((a, b) => b.created_at - a.created_at)[0]
    if (!newest) return { ok: true, level }
    const plaintext = await nip44.decrypt(newest.content)
    const list = plaintext === undefined ? undefined : parseMutedBlob(plaintext)
    // Joined, but the mute stays: said as that, not as a failure (Join again takes it out).
    if (!list) return { ok: true, level, stillMuted: true }
    if (!list.keys.includes(topic.address)) return { ok: true, level }
    const ciphertext = await nip44.encrypt(serializeMutedBlob(list.keys.filter((key) => key !== topic.address), Date.now()))
    const unmuted = await store.publishMuted(ciphertext)
    return unmuted.ok ? { ok: true, level } : { ok: true, level, stillMuted: true }
  } catch (error) {
    console.warn('[topics] join:', error)
    return followed ? { ok: true, level, stillMuted: true } : { ok: false, reason: 'Try again.' }
  }
}

/** Leave a topic from its page's Members (TOPI-8): Not following, as Peek's switch writes it. */
export function leaveTopic(topic: { address: string; folder: string; following: Following }): Promise<WriteResult> {
  return publish(() => store.leavePlace({ place: { address: topic.address, team: topic.folder }, following: topic.following }))
}

/**
 * Add someone to a topic from its page's Members (TOPI-8): someone adding you puts you in it. `events` are the
 * topic's own, from `readTopicPlace`, so an Add follows the person's leave.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-team-holds-three-kinds-of-place-and-add-puts-you-in-one.md
 */
export function addToTopic(topic: { address: string; folder: string }, person: string, events: readonly SignedEvent[]): Promise<WriteResult> {
  return publish(() => store.addToPlace({ place: { address: topic.address, team: topic.folder }, person, events }))
}

/**
 * Add the people a description save names anew, as the Add button does (SPEC
 * §11.8): one Add each, never for yourself, at most `MAX_MENTIONED_PEOPLE`.
 * Answers the ones the relay refused, for the next save that still names them.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-mention-in-a-files-text-adds-the-person-with-no-unread.md
 */
export async function addMentioned(target: { kind: 'issue'; issue: Issue } | { kind: 'project'; project: Project }, people: readonly string[], me: string | undefined): Promise<string[]> {
  const added = people.filter((person) => person !== me).slice(0, MAX_MENTIONED_PEOPLE)
  const answers = await Promise.all(added.map((person) => setMembership(target, person, true)))
  return added.filter((_, i) => {
    const answer = answers[i]
    if (answer.ok) return false
    console.warn('[relay] mention add refused', answer.reason)
    return true
  })
}

/**
 * Create a project in a team (FOL-2): the record, then its listing in the
 * team. A refused listing is still a created project — Ship shows it under
 * the team — so it comes back `ok` with `unlisted` saying why Peek will not.
 * Where projects are kept in order its text is its first change (SPEC §6.1):
 * one that did not land comes back `unfinished`, for Create again.
 */
export async function createProject(draft: { title: string; description: string; summary?: string; key: string; team: { folder: string; hasState: boolean } }, unfinished?: Unfinished): Promise<CreateResult & { unlisted?: string }> {
  const clock = await clockProblem()
  if (clock) return { ok: false, reason: clock }
  try {
    if (unfinished) return await finish(unfinished, draft, draft.team.folder, 'team')
    // Filed in its team's Folder by `h` (SPEC §6.13, D5), as Leaf and the agent file theirs.
    const { result, placed, addr, created } = await store.createProject({ title: draft.title, description: draft.description, summary: draft.summary, key: draft.key, team: draft.team, filedIn: true })
    if (result.ok) claimedHere.add(addr)
    if (!result.ok) return { ok: false, reason: result.reason ?? 'no reason given' }
    if (created && !created.ok) return createdOf(created, draft.team.folder, draft.title, draft.team.folder)
    if (placed && !placed.ok) return { ok: true, addr, unlisted: placed.reason ?? 'no reason given' }
    return { ok: true, addr }
  } catch (error) {
    return { ok: false, reason: failureReason(error) }
  }
}

/**
 * Per project or issue, each text this page has shown or saved, and the change
 * holding it (ALO-5, ISS-5): a save edited from that text follows that change,
 * and the merge with a newer one starts from it (§13.3). A text edited from one
 * nobody here holds would merge against the wrong base, so it is not saved.
 */
const textChanges = new Map<string, Map<string, string>>()

const noteText = (file: string, content: string, id: string): void => {
  const held = textChanges.get(file) ?? new Map<string, string>()
  held.set(content, id)
  textChanges.set(file, held)
}

/**
 * A project or an issue as a write in order needs it (SPEC §6.2): its address,
 * the team its changes go to, its fields as read with each change's id, and
 * its first record's id, the `prev` of a field's first change.
 */
interface OrderedFile {
  addr: string
  folder: string
  fields: Project['fields']
  rootId?: string
  description: string
  descriptionFormat: Project['descriptionFormat']
}

const asOrdered = (file: Project | Issue): OrderedFile => ('contentFolder' in file ? { ...file, folder: file.contentFolder } : file)

/** The text the page shows, and the change it is: its first record's seed until one is written. Call as it is shown. */
export function noteFileText(file: Project | Issue): void {
  const id = file.fields.description?.id ?? file.rootId
  if (id) noteText(file.addr, file.description, id)
}

/** What a field save answers where projects are kept in order: a description save may ask instead (ALO-5). */
export type FieldWriteResult = WriteResult | { ok: false; reason: string; asks: DocumentAsks }

/**
 * One field after the change it follows (SPEC §6.2), where the file's type is
 * kept in order: `prev` is the field's change as read, or the record's id for
 * its first; a description's is the change holding the text it was edited
 * from. `tries: 1` stops at the first refusal, for a change that must not be
 * set again over someone's newer one (an automatic ref claim, §6.1).
 */
async function writeInOrder(file: OrderedFile, field: string, value: string, note: string, contentFormat?: string, from?: FileText, tries?: number): Promise<FieldWriteResult> {
  const clock = await clockProblem()
  if (clock) return refused(clock)
  const text = field === 'description'
  const edited = from && (typeof from.content === 'string' ? from.content : serializeBlockDocument(from.content))
  const prev = text && edited !== undefined ? textChanges.get(file.addr)?.get(edited) : (file.fields[field]?.id ?? file.rootId)
  if (!prev) return refused(text ? 'someone changed it while you were editing. Copy your text, then reload' : 'reload the page and try again')
  try {
    const result = await store.writeField({ folder: file.folder, target: file.addr, field, value, note, contentFormat, prev, tries })
    if (result.ok) {
      if (text) {
        const saved = 'event' in result ? result.event : result.mergedOnto
        noteText(file.addr, textOf(saved)?.value ?? value, result.id)
      }
      return { ok: true }
    }
    if ('refused' in result) return refused(result.refused)
    const theirs = textOf(result.theirs)
    noteText(file.addr, theirs?.value ?? '', result.theirs.id)
    const base = { value: edited ?? '', ...(from?.format ? { format: from.format } : {}) }
    return { ok: false, reason: 'asks', asks: textAsksOf(base, theirs ?? { value: '' }, { value, ...(contentFormat ? { format: contentFormat } : {}) }, result.asks) }
  } catch (error) {
    return refused(failureReason(error))
  }
}

/** One field of a project record: title, description, status, lead. The record's own Folder. */
export async function setProjectField(project: Project, field: 'title' | 'description' | 'summary' | 'status' | 'lead' | 'key', value: string, note: string, contentFormat?: string, from?: FileText): Promise<FieldWriteResult> {
  // A description goes as the block document the editor built, its format beside it (SPEC §13.4, RIC-14).
  return writeInOrder(asOrdered(project), field, value, note, field === 'description' ? contentFormat : undefined, from)
}

/**
 * A project's milestones, from its Milestones section (ISSU-4): each one change by interop's planners, on the project
 * as the relay has it when it is sent, carrying the project's team as `h` as every change to it does. A person's
 * change from Ship says no why (an agent's must). Added last, unless it is placed after; moved to just after
 * `after` (`null`: first); removed by its listing alone, so its issues read as in No milestone and none is rewritten.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-milestone-is-a-property-of-its-project-and-an-issue-names-the-one-it-is-in.md
 */
export const milestoneWrites = {
  add: (project: Project, name: string, note: string) =>
    milestoneChange(project, (file, ms, pubkey) => planAddMilestone(pubkey, ms, { project: file, folder: project.contentFolder, name, note }).change),
  edit: (project: Project, id: string, name: string, note: string) =>
    milestoneChange(project, (file, ms, pubkey) => {
      // Name and note together, as the dialog saves them: one change, or none when neither changed.
      const parts = [planRenameMilestone(pubkey, ms, { project: file, folder: project.contentFolder, id, name }), planMilestoneNote(pubkey, ms, { project: file, folder: project.contentFolder, id, note })].filter((c) => c !== null)
      if (parts.length < 2) return parts[0] ?? null
      const combined = combineChanges(parts)
      if (typeof combined === 'string') throw new Error(combined)
      return combined
    }),
  move: (project: Project, id: string, after: string | null) =>
    milestoneChange(project, (file, ms, pubkey) => planMoveMilestone(pubkey, ms, { project: file, folder: project.contentFolder, id, after })),
  remove: (project: Project, id: string) => milestoneChange(project, (file, ms, pubkey) => planRemoveMilestone(pubkey, ms, { project: file, folder: project.contentFolder, id })),
  /** Put a removed one back where it was (the toast's Undo, ISSU-9): its listing and its place, one change. */
  restore: (project: Project, id: string) => milestoneChange(project, (file, ms, pubkey) => planRestoreMilestone(pubkey, ms, { project: file, folder: project.contentFolder, id })),
}

async function milestoneChange(project: Project, plan: Parameters<typeof store.writeMilestones>[0]['plan']): Promise<WriteResult> {
  const clock = await clockProblem()
  if (clock) return refused(clock)
  try {
    const result = await store.writeMilestones({ target: project.addr, plan })
    return result.ok ? { ok: true } : refused(result.reason)
  } catch (error) {
    return refused(failureReason(error))
  }
}

/**
 * Archive hides the project, and its issues with it, from the lists,
 * reversibly, by a change anyone in the Folder can make. `resolution` is shown
 * first when it is opened (FOL-46).
 */
export async function archiveProject(project: Project, archived: boolean, resolution?: string): Promise<WriteResult> {
  return writeInOrder(asOrdered(project), 'archived', archived ? 'true' : '', archived ? (resolution ?? '') : '')
}

/**
 * Delete or restore a project where projects are kept in order (SPEC §6.5): a
 * change setting `deleted` to `true`, or to the empty value, after the one it
 * follows, by anyone in its Folder. It leaves every list and search and keeps
 * its id, record and changes, so Restore brings it back whole; nothing is
 * unlisted and no `kind:5` is sent. The agent's `setDeleted` writes the same.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-is-its-fields-each-kept-in-order-by-the-relay.md
 */
export function setProjectDeleted(project: Project, deleted: boolean): Promise<WriteResult> {
  return writeInOrder(asOrdered(project), 'deleted', deleted ? 'true' : '', deleted ? 'Delete' : 'Restore')
}

/**
 * Delete or restore an issue where issues are kept in order (SPEC §6.5), as a
 * project: a `deleted` change by anyone who may edit it. It keeps its ref, so
 * Restore brings back the same name (§6.1).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-is-its-fields-each-kept-in-order-by-the-relay.md
 */
export async function setIssueDeleted(issue: Issue, deleted: boolean): Promise<WriteResult> {
  const result = await writeInOrder(asOrdered(issue), 'deleted', deleted ? 'true' : '', deleted ? 'Delete' : 'Restore')
  // The deleted issues this tab read are out of date now.
  if (result.ok) numberingRead = undefined
  return result
}

/** Archive one issue, or restore it — the project's rule, one level down (FOL-46). */
export async function archiveIssue(issue: Issue, archived: boolean, resolution?: string): Promise<WriteResult> {
  return writeInOrder(asOrdered(issue), 'archived', archived ? 'true' : '', archived ? (resolution ?? '') : '')
}

/**
 * Archive a Folder, or restore it (FOL-46): a change on its address, so its
 * projects stay where they are and come back with it. `channel` is the
 * listing's `FolderSummary.channel`.
 */
export async function archiveFolder(folder: { id: string; channel: string }, archived: boolean, resolution?: string): Promise<WriteResult> {
  const clock = await clockProblem()
  if (clock) return refused(clock)
  try {
    const result = await store.archiveFolder({ folder: folder.id, channel: folder.channel, archived, resolution })
    return result.ok ? { ok: true } : refused(result.reason)
  } catch (error) {
    return refused(failureReason(error))
  }
}

/**
 * Delete a project: the `deleted` change, whether or not the relay announces
 * the switch, because Ship's manifest declares Delete as that change and every
 * app writing it must be restorable by anyone who may edit (ALO-6). It used to
 * be a `kind:5` and an unlist from every team listing it (FOL-48) with the
 * switch off, which only its author could send and nobody could undo, while
 * Peek's and Claude's Delete of the same project could be restored.
 *
 * Everyone is offered it and the relay adjudicates, as with archiving (SHI-14).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/every-file-is-an-artifact-the-relay-keeps-in-order.md
 */
export function deleteProject(project: Project): Promise<WriteResult> {
  return setProjectDeleted(project, true)
}

/** What a move says when it stopped: nothing moved (a sentence, and `changed` when the Folders must be read again), or half moved. */
export type MoveResult =
  /** `retry: false`: refused with a reason code Ship has no words for, so it never says to try again (TEA-9). */
  | { ok: true; stillIn?: { folder: string; why?: string; retry?: false } }
  | { ok: false; reason: string; changed?: true }

/**
 * Why a move stopped where this side failed rather than the relay judging the
 * move: said as that failure, on any command (TEA-3). A wait is the relay's
 * quota (HTTP 429) or busy answer; an `accepted: false` is its judgement, read
 * by `readMoveRefusal` whatever its words.
 */
function ownFailure(stopped: { reason?: string; httpStatus?: number; threw?: unknown }): string | undefined {
  if (stopped.threw instanceof SignerTokenExpired) return 'your sign-in has ended. Sign in again.'
  // The relay's limiter failing (`rate-limited: shared admission unavailable`) comes as a 429 too: the words decide.
  if (stopped.httpStatus === 429) return `${refusalReason({ reason: stopped.reason, httpStatus: 429 })}.`
  if (isRelayBusy(stopped.reason ?? '') || isRelayBusy(stopped.threw)) return 'server busy, try again in a moment.'
  if ('threw' in stopped) return 'the move could not be sent. Try again.'
  return undefined
}

/**
 * Move a project to another top-level Folder (FOL-7): one move into `to` from
 * each Folder in `from` — the ones it is under now, each with `hasState` and
 * `addresses` from the caller's read. Its record, its issues and its
 * conversation are not touched (`Store.moveProject`).
 *
 * **Only a Folder that holds some of it is moved from.** Each source's listing
 * is read at the move; one whose state names the project, or lists it or a
 * file beneath it, is a source, and the project is named in it so the two go
 * together. One that holds none of it — the project's own Folder, where the
 * sidebar places a project no Folder lists (`placedIn`) — is not: the relay
 * refuses a move whose source lists none of its files, and the planner, seeing
 * no source, places the project in `to` instead.
 *
 * A refusal after an earlier move is still a move — the project is in `to` —
 * so it comes back `ok` with `stillIn`: the Folder whose move was refused and
 * why, which moving again fixes. Why is said in Ship's words, never the
 * relay's text, and a refusal as one sentence the person reads as it is.
 */
export async function moveProject(
  project: Project,
  /** With `addresses` and `ids`, what each one's state lists. */
  from: readonly { id: string; hasState: boolean; addresses?: readonly string[]; ids?: readonly string[] }[],
  to: { id: string; hasState: boolean; private?: boolean },
): Promise<MoveResult> {
  const clock = await clockProblem()
  if (clock) return refused(clock)
  const nothing = (why?: string) => (why ? `Nothing was moved: ${why}` : 'Nothing was moved. Try again.')
  try {
    // What each source lists beneath the project moves with it (SPEC §3.3): one read per source, at the moment of the move.
    // Unread, a move would leave what is under the project behind, so nothing is sent.
    const read = from.filter((folder) => folder.id !== to.id && folder.hasState)
    // One load across the sources: a file listed in two of them has its changes asked for once (APP-2).
    const load = loadQuery()
    const files = await Promise.all(read.map((folder) => readFolderListing(folder.id, load).catch(() => null)))
    if (files.some((listed) => listed === null)) return refused(nothing('the team it is in could not be read. Try again.'))
    const listings = new Map(read.map((folder, i) => [folder.id, files[i]!] as const))
    const holds = (folder: (typeof from)[number]) => {
      const listing = listings.get(folder.id)
      if (!listing) return true
      return listsFile(folder, project.addr) || listing.some((file) => file.address === project.addr) || listedBeneath(listing, { ref: project.addr }).length > 0
    }
    const sources = from.filter(holds).map((folder) => (listings.has(folder.id) ? { ...folder, addresses: [project.addr] } : folder))
    const { refused: unsafe, moveRefused } = await store.moveProject({ project: project.addr, from: sources, to, listings })
    // `target-is-not-home` is a topic's rule: a project has no home, so it is never planned.
    if (unsafe === 'source-has-no-state') return refused(nothing('the team it is in has no list of its own, so taking it out would empty that team.'))
    if (unsafe === 'target-is-private') return refused(nothing('that team is private, and this project would stay readable by the whole workspace.'))
    if (unsafe) return refused(nothing('that team has no list of its own, so adding to it would hide what is already there.'))
    if (!moveRefused) return { ok: true }
    // Ship's words for why, never the relay's text (TEA-3).
    const why =
      ownFailure(moveRefused) ??
      (moveRefused.why === 'team-archived'
        ? 'one of the teams is archived.'
        : moveRefused.why === 'not-a-member'
          ? 'you need to be a member of both teams to move this.'
          : moveRefused.why === 'changed-meanwhile'
            ? 'the teams changed since you opened this. Try again.'
            : moveRefused.why === 'not-home'
              ? 'it is in no team yet, so it can go only to the team it was started in, or to the Company team.'
              : undefined)
    // A code Ship does not know (and `leaves-by-moving`: Ship never removes a live topic) says only that nothing moved, never "Try again".
    const unexplained = !why && moveRefused.why !== 'refused'
    if (moveRefused.nothingMoved && unexplained) return { ok: false, reason: 'Nothing was moved.' }
    // A list changed since it was read: the caller reads the Folders again, so moving again can succeed.
    if (moveRefused.nothingMoved) return { ok: false, reason: nothing(why), ...(moveRefused.why === 'changed-meanwhile' ? { changed: true as const } : {}) }
    // The earlier moves arrived. Only the refused command's Folder was asked; the ones after it were never sent to.
    return { ok: true, stillIn: { folder: moveRefused.notMovedFrom[0], ...(why ? { why } : {}), ...(unexplained ? { retry: false as const } : {}) } }
  } catch (error) {
    return refused(nothing(ownFailure({ threw: error })))
  }
}

/**
 * Create a top-level Folder (FOL-8): the channel, then its state
 * (`Store.createFolder`). Resolves the new id, which the caller opens.
 *
 * **A refused command after an accepted channel is still a Folder** — one
 * that exists by its id and has no state, so no sidebar lists it. It comes
 * back `ok` with the id and `unlisted`, as `createProject`'s does, so the
 * caller opens it: reporting it as a failure would leave the dialog open, and
 * Create again would mint a second channel beside an orphan nobody can reach.
 */
export async function createFolder(name: string, visibility?: 'open' | 'private'): Promise<{ ok: true; id: string; unlisted?: string } | { ok: false; reason: string }> {
  const clock = await clockProblem()
  if (clock) return { ok: false, reason: clock }
  try {
    const { id, refusedAt, result } = await store.createFolder(name, visibility)
    if (refusedAt === undefined) return { ok: true, id }
    if (refusedAt === 0) return { ok: false, reason: teamNameRefusal(result.reason) ?? 'no reason given' }
    return { ok: true, id, unlisted: result.reason ?? 'no reason given' }
  } catch (error) {
    return { ok: false, reason: failureReason(error) }
  }
}

/**
 * Rename a Folder (FOL-8): its channel's name, the title's only home
 * (`Store.renameFolder`, SPEC §3.2).
 */
export async function renameFolder(folder: { id: string }, name: string): Promise<WriteResult> {
  const clock = await clockProblem()
  if (clock) return refused(clock)
  try {
    const result = await store.renameFolder({ folder: folder.id, name })
    return result.ok ? { ok: true } : refused(teamNameRefusal(result.reason))
  } catch (error) {
    return refused(failureReason(error))
  }
}

/**
 * Delete an issue: `setIssueDeleted`, a change anyone who may edit it makes
 * and Restore undoes (SPEC §6.5).
 *
 * The conversations about it are separate events in the same Folder and are
 * not touched — SHI-3 is explicit that "delete the issue" must not read as
 * "delete the discussion", so the dialog says so.
 */
export async function deleteIssue(issue: Issue): Promise<WriteResult> {
  return setIssueDeleted(issue, true)
}

// ── Issues ──────────────────────────────────────────────────────────────────

/**
 * Where a project's new issues and new comments go: the project's own Folder
 * (`contentFolder`, its `h` or `buzz-channel`), never the Folder whose listing
 * it was opened from, so they have the project's readers once a Folder can be
 * private. Either way the write is found again by its parent or anchor, not by
 * its Folder. A record that names no Folder is refused rather than written
 * with no `h`, or into a Folder that lists it (0 of 76 projects, 19 Oct).
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/what-belongs-to-a-file-is-stored-with-it.md
 */
export function workFolder(project: Project): string {
  if (!project.contentFolder) throw new Error('This project names no team of its own')
  return project.contentFolder
}

/** What numbering reads: every project and issue this reader can see. */
export interface Visible {
  projects: Project[]
  issues: Issue[]
  /** The deleted issues the page already holds: ones it heard deleted while open. */
  deletedIssues?: Issue[]
}

/**
 * Projects and issues whose key or ref this tab claimed, so `settleClaims` can
 * tell its own claims from everybody else's (SPEC §6.1: only the later claim's
 * client moves it). A reload forgets them, which is fine: a race is settled
 * in the seconds after the claim, by the page that made it.
 */
const claimedHere = new Set<string>()

/**
 * The project's key, writing it first when the project has none of its own on
 * the wire (SHI-4).
 *
 * A project made before keys, or by an app that set none, gets the key
 * `projectKeys` derives — the prefix it holds most refs under, or the shortest
 * free one from its title — the first time Ship numbers an issue in it. From
 * then on the key is a fact on the relay rather than a derivation, so a later
 * project or a moved issue cannot change it.
 */
async function keyFor(project: Project, visible: Visible): Promise<string> {
  // A value another client wrote that is not a key is shown, never numbered from (SPEC §6.1).
  const own = explicitKey(project)
  if (own) return own
  const key = projectKeys(visible.projects, visible.issues).get(project.addr) ?? suggestKey(project.title, takenKeys(visible.projects, visible.issues))
  const pinned = await setProjectField(project, 'key', key, `Key → ${key}`)
  if (pinned.ok) claimedHere.add(project.addr)
  return key
}

/**
 * Create an issue in its project's own Folder (`workFolder`), with
 * the next ref under the project's key (SHI-4). The ref counts every issue
 * this reader can see, in any project, so it is unique among them; a race is
 * `settleClaims`'s. The address is still the identity — a ref is never
 * resolved by. Says which Folder it went into, for the page to re-read.
 */
export async function createIssue(project: Project, visible: Visible, draft: { title: string; description: string; summary?: string }, unfinished?: Unfinished, milestone?: string): Promise<CreateResult & { folder?: string }> {
  const clock = await clockProblem()
  if (clock) return { ok: false, reason: clock }
  try {
    // "+" on a milestone (ISSU-3) files into it, while the project still lists it; else under No milestone.
    const into = milestone && project.milestones?.some((m) => m.id === milestone) ? milestone : undefined
    // Create again after the text did not land: the rest is sent, never a second first record (SPEC §6.1).
    if (unfinished) return { ...(await finish(unfinished, draft, project.addr, 'project', into ? [{ field: ISSUE_MILESTONE_FIELD, value: into }] : [])), folder: unfinished.folder }
    const folder = workFolder(project)
    // A deleted issue keeps its number, so a new one never takes it (SPEC §6.1).
    const numbering = await withDeleted(visible)
    const key = await keyFor(project, numbering)
    const issue = { folder, title: draft.title, description: draft.description, summary: draft.summary, projectAddr: project.addr, ref: nextRef(key, refsOf(numbering)), ...(into ? { milestone: into } : {}) }
    const created = await store.createIssueInOrder(issue)
    if (created.ok || created.created) claimedHere.add(created.address)
    return { ...createdOf(created, folder, draft.title, project.addr), folder }
  } catch (error) {
    return { ok: false, reason: failureReason(error) }
  }
}

/**
 * The ref an issue gets in `project`, numbered as {@link createIssue} numbers a new one (SHI-4), deleted issues
 * counted. A ref it already holds under the project's key is kept: a ref stays taken (SPEC §6.15), so a To-do made an
 * issue again, or turned back and made one again, keeps its number.
 */
export async function refForIssueIn(project: Project, visible: Visible, held?: string): Promise<string> {
  const numbering = await withDeleted(visible)
  const key = await keyFor(project, numbering)
  if (held && keyOfRef(held) === key) return held
  return nextRef(key, refsOf(numbering))
}

/**
 * A creation whose first record landed and whose text did not (SPEC §6.1):
 * the file exists without its words. The page keeps the person's words and
 * this, and Create again sends the rest with `finish`, never the record.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-new-files-text-is-its-first-change.md
 */
export interface Unfinished {
  root: SignedEvent
  addr: string
  folder: string
  title: string
  /** Where it was created: the issue's project, or the project's team. */
  place: string
}

/** What `createFile` answered, as a page reads a creation: created, nothing created, or created without its text. */
function createdOf(created: CreateFileResult, folder: string, title: string, place: string): CreateResult {
  if (created.ok) return { ok: true, addr: created.address }
  if (!created.created) return { ok: false, reason: created.refused }
  const why = 'refused' in created.failed ? created.failed.refused : 'someone wrote its text first'
  return { ok: false, reason: why, unfinished: { root: created.root, addr: created.address, folder, title, place } }
}

/**
 * The rest of an unfinished creation: its text as written now, and its title
 * when the person changed it since. Its text goes where it was created, so a
 * project or team picked since is refused, never written to the first one.
 */
async function finish(unfinished: Unfinished, draft: { title: string; description: string }, place: string, what: 'project' | 'team', rest: readonly { field: string; value: string }[] = []): Promise<CreateResult> {
  if (place !== unfinished.place) return { ok: false, reason: `It was created in another ${what}. Choose that one again to send its description.`, unfinished, elsewhere: true }
  const created = await store.finishCreating(unfinished.root, unfinished.folder, draft.description, draft.title !== unfinished.title ? draft.title : undefined, rest)
  return createdOf(created, unfinished.folder, unfinished.title, unfinished.place)
}

/** What numbering counts: the issues, and the refs held by files that are not issues now (SPEC §6.15). */
interface Numbering extends Visible {
  held: string[]
}

/**
 * Every ref this tab has seen on an issue. The kept read of deleted and turned-back issues can be older than a removal
 * somebody else makes while a dialog is open, and an issue turned back leaves the workspace unheard; its number was
 * seen here, so it stays taken (SPEC §6.1, §6.15). A ref changed since stays counted too, which only leaves a gap.
 */
const seenRefs = new Set<string>()
/** When the workspace's issues were created: where the numbering read's pages roughly fall. */
let heldSince: readonly number[] = []

/** The workspace drew these issues: their refs are never given again by this tab. */
export function noteRefs(issues: readonly Pick<Issue, 'ref' | 'createdAt'>[]): void {
  for (const issue of issues) if (issue.ref) seenRefs.add(issue.ref)
  heldSince = issues.map((issue) => issue.createdAt)
}

/** Every ref a new number must pass: the issues', the held ones, and any this tab has seen. */
function refsOf(numbering: Numbering): (string | undefined)[] {
  return [...numbering.issues.map((one) => one.ref), ...numbering.held, ...seenRefs]
}

/**
 * What numbering counts where issues are kept in order: every issue it can
 * see, every deleted one, and every ref a file that changed type holds, read
 * for it (SPEC §6.1, §6.5 "Finding a team's deleted files", §6.15 "A ref stays
 * taken"). A read that fails stops the numbering, rather than give a deleted
 * issue's or a turned-back To-do's number again.
 */
async function withDeleted(visible: Visible): Promise<Numbering> {
  const read = await readNumbering()
  const deleted = [...(visible.deletedIssues ?? []), ...read.deleted]
  const held = new Set(visible.issues.map((issue) => issue.addr))
  const extra: Issue[] = []
  for (const issue of deleted) {
    if (held.has(issue.addr)) continue
    held.add(issue.addr)
    extra.push(issue)
  }
  return { projects: visible.projects, issues: [...visible.issues, ...extra], held: read.held }
}

/**
 * The deleted issues and the held refs, read once per tab. The read is every
 * issue's times (about 700 KB on a workspace of 1,000 issues, 19 Nov), too
 * much to pay on every new issue or every project page that numbers one.
 * Numbering adds the ones the page heard deleted since
 * (`Visible.deletedIssues`), and this tab's own Delete, Restore and turn-back
 * drop it, so the next read is fresh.
 */
let numberingRead: Promise<{ deleted: Issue[]; held: string[] }> | undefined

/**
 * Every ref the changes of a file that changed type set, in any of its forms
 * (§6.15): a To-do made an issue and turned back holds the ref it had. A ref
 * changed since also stays counted, which only leaves a gap.
 */
function heldRefs(changes: readonly SignedEvent[]): string[] {
  // Both shapes a change takes (§6.2): one `field`/`value`, or one `set` per field.
  return changes.flatMap((change) => fieldsSetBy(change).filter((set) => set.field === 'ref' && !!set.value).map((set) => set.value))
}

function readNumbering(fresh = false): Promise<{ deleted: Issue[]; held: string[] }> {
  if (fresh || !numberingRead) {
    const read = store.deletedIssueEvents(heldSince).then(({ deleted, converted }) => ({
      deleted: readState(deleted).issues.filter((issue) => issue.deleted),
      held: heldRefs(converted),
    }))
    // A failed read is not kept: the next one tries again.
    read.catch(() => {
      if (numberingRead === read) numberingRead = undefined
    })
    numberingRead = read
  }
  return numberingRead
}

/** This tab turned a file back from an issue: the refs it read are out of date. */
export function forgetNumbering(): void {
  numberingRead = undefined
}

/** Every deleted issue this reader can read, folded, with who deleted it (SPEC §6.5): for the Archived tab and numbering. `fresh` reads again. */
export function readDeletedIssues(fresh = false): Promise<Issue[]> {
  return readNumbering(fresh).then((read) => read.deleted)
}

/** An issue by the `d` of its link, folded with every change, a deleted one with who deleted it (SPEC §6.5); undefined when there is none this reader can read. */
export async function readIssueByLink(d: string): Promise<{ issue?: Issue; now?: string }> {
  const events = await store.issueByLink(d)
  const issue = readState(events).issues.find((found) => found.id === d)
  if (issue) return { issue }
  /*
    The fold leaves out an issue whose file was turned into something else since (§6.15, ATO-4). Its URL opens what
    the file is now, as its link does: the file is opened by its id across the form kinds.
  */
  const root = events.find((event) => event.kind === KIND.ISSUE)
  if (!root) return {}
  const file = await openFile(loadQuery(), { kind: KIND.ISSUE, pubkey: root.pubkey, d }, { text: false })
  return file && !file.address.startsWith(`${KIND.ISSUE}:`) ? { now: file.address } : {}
}

/**
 * One field of an issue: title, description, summary, status, assignee,
 * project, ref. The issue's own Folder. Where issues are kept in order (ISS-5)
 * it follows the change it was edited from, as a project's does: two fields
 * both land, the later of one field stands, and a text merges or asks.
 */
export async function setIssueField(issue: Issue, field: 'title' | 'description' | 'summary' | 'status' | 'assignee' | 'project' | 'ref' | typeof ISSUE_MILESTONE_FIELD, value: string, note: string, contentFormat?: string, from?: FileText): Promise<FieldWriteResult> {
  return writeInOrder(asOrdered(issue), field, value, note, field === 'description' ? contentFormat : undefined, from)
}

/**
 * An issue moved into another project, or out of every one (ISSU-5): an issue
 * in a milestone has it emptied in the same change, so the old project's
 * milestone never comes back, as `ship edit-issue --project` writes it. One in
 * none is the one `project` change it always was.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-milestone-is-a-property-of-its-project-and-an-issue-names-the-one-it-is-in.md
 */
export async function moveIssue(issue: Issue, project: string, note: string): Promise<FieldWriteResult> {
  const milestone = issue.fields[ISSUE_MILESTONE_FIELD]
  if (!milestone?.value || project === (issue.projectAddr ?? '')) return setIssueField(issue, 'project', project, note)
  const clock = await clockProblem()
  if (clock) return refused(clock)
  const prev = issue.fields.project?.id ?? issue.rootId
  if (!prev) return refused('reload the page and try again')
  try {
    const result = await store.writeFields({
      folder: issue.folder,
      target: issue.addr,
      note,
      fields: [
        { field: 'project', value: project, prev },
        { field: ISSUE_MILESTONE_FIELD, value: '', prev: milestone.id },
      ],
    })
    return result.ok ? { ok: true } : refused('refused' in result ? result.refused : 'someone changed it at the same time. Try again')
  } catch (error) {
    return refused(failureReason(error))
  }
}

/**
 * An issue's ref, given by this tab rather than typed by a person. Where
 * issues are kept in order it is sent once: refused because someone set the
 * ref since, it takes theirs and never claims again (SPEC §6.1).
 */
async function claimRef(issue: Issue, ref: string, note: string): Promise<WriteResult> {
  return writeInOrder(asOrdered(issue), 'ref', ref, note, undefined, undefined, 1)
}

// ── Conversations ───────────────────────────────────────────────────────────

/**
 * The card a new message sends when the box did not say: its one file's
 * default (SPEC §13.6.2), read from the links its send has just asked about, so
 * readers count the same links. The shared box says (COMM-7): the card it
 * showed under itself, unless ✕ took it off, comes in as `embeds`.
 */
function cardToSend(body: string, here: string | undefined): Embed[] {
  return embedsToSend(boxLinksOf(body, { resolveLink: linkResolverFor(body, links.known), blockOf: links.knownBlock, here }), new Set())
}

/**
 * The `a`, `q` and `part` tags a message's words earn (SPEC §13.1, §13.6.1):
 * every file and message it names, by a `nostr:` reference or an app link the
 * reader answers, never the file it is on nor the message it answers. A URL in
 * code names nothing, and `[A](B)` names B only. An edit asks with `edit` and
 * gets the `a`/`q` its new words earn, never a `part` (nor a `p` or `urgent`,
 * which are not read from here).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-edit-says-what-the-message-links-now.md
 */
async function tagsEarnedBy(body: string, own: OwnPlace, edit = false): Promise<NostrTag[]> {
  // A file of a type the relay keeps in order is named by its id too: an `o` beside its `a`, a `part` by its id (ALO-8).
  return links.tagsFor(toRenderTree(body, 'marker'), own, { edit })
}

/**
 * Start a conversation about an object, in its Folder. The comment names the
 * object in its tags only: until ONE-11 an issue comment's words also ended
 * with a `nostr:naddr` of the issue, which every reader now draws as nothing.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-comment-draws-no-line-for-the-file-it-is-on.md
 */
export function startConversation(args: { folder: string; about: string; body: string; blockId?: string; files?: readonly Imeta[]; urgent?: readonly string[]; embeds?: readonly Embed[] }): Promise<WriteResult> {
  return publish(async () => {
    // A pasted block link shows that block (SPEC §13.6.1, COM-2); a pasted app link is a mention, as a `nostr:`
    // reference is (SPEC §13.1, OPT-19).
    const linkTags = await tagsEarnedBy(args.body, { file: args.about })
    return store.postMessage({
      folder: args.folder,
      body: args.body,
      about: args.about,
      linkTags,
      embeds: args.embeds ? [...args.embeds] : cardToSend(args.body, args.about),
      // SPEC §13.6 — present only when the author was commenting on one block.
      blockId: args.blockId,
      // Already on the relay by the time this runs — `uploadAttachment` had to
      // resolve before the composer would submit, because ingest refuses a
      // message naming a blob it does not hold.
      files: args.files,
      urgent: args.urgent,
    })
  })
}

/**
 * Reply into a conversation — the thread's own Folder, anchored to its root.
 *
 * A thread whose root is a comment gets a flat `kind:1111` naming that comment
 * (SHI-28); a chat thread gets a `kind:9`. The root's `anchor` is what tells
 * them apart — only a NIP-22 comment carries one.
 */
export function reply(conversation: Conversation, fallbackFolder: string, body: string, files?: readonly Imeta[], urgent?: readonly string[], embeds?: readonly Embed[]): Promise<WriteResult> {
  const { root } = conversation
  return publish(async () => {
    // A pasted block link shows that block (SPEC §13.6.1, COM-2); a comment's own file keeps its one `a`, and the
    // message it answers is its `e`, not a `q`.
    const linkTags = await tagsEarnedBy(body, { file: root.anchor, parent: conversation.id })
    return store.postMessage({
      folder: root.folder || fallbackFolder,
      body,
      linkTags,
      // The box's card, but never the thread's own file: a reply under "Mentioned in" is read on another page than its own.
      embeds: embeds ? embeds.filter((embed) => embed.value !== (root.anchor ?? conversation.about[0])) : cardToSend(body, root.anchor ?? conversation.about[0]),
      ...(root.anchor
        ? {
            replyToComment: {
              id: conversation.id,
              anchor: root.anchor,
              // A reply standing in for a root outside the read is not its author.
              author: root.id === conversation.id ? root.author : undefined,
            },
          }
        : { replyTo: { rootId: conversation.id, parentId: conversation.id } }),
      files,
      urgent,
    })
  })
}

/**
 * Give display keys to a project's issues that arrived without one.
 *
 * Only Ship mints a ref: it is the project's key and one past the highest number
 * under that key in the workspace (SHI-4), so a consumer creating an issue
 * through the manifest — Peek, the agent — files it without one. And Ship cannot put
 * it on the root, because a NIP-33 address is `(kind, pubkey, d)` and the root
 * belongs to whoever signed it. A change event is the only move available,
 * which is why `ref` is folded now (`fold.ts`).
 *
 * **Ship does this itself rather than asking.** A key is the app's own
 * bookkeeping, and an empty column with a button in it hands a person a chore
 * that exists only because two apps disagree about who fills a field. Nobody
 * would decline it, so nobody should be asked.
 *
 * The whole batch is numbered in one pass rather than a call per issue: each
 * `nextRef` reads the refs assigned so far, so issuing them one at a time
 * against unrefreshed state would give every one of them the same number.
 *
 * It numbers against **every** visible issue, not the project's own: until
 * SHI-4 it counted only the siblings, so two agent-filed issues in two new
 * projects both became `SHI-1` beside the real one.
 *
 * Two tabs filling the same issue write the same number, and last-write-wins
 * settles it. Two tabs giving one number to two different issues is a clash,
 * which `settleClaims` moves.
 */
export async function assignMissingRefs(project: Project, visible: Visible): Promise<WriteResult[]> {
  const mine = visible.issues.filter((issue) => issue.projectAddr === project.addr)
  // Oldest first, so the numbers run in the order the issues were filed.
  const missing = mine.filter((issue) => !issue.ref).sort((a, b) => a.createdAt - b.createdAt)
  if (missing.length === 0) return []
  // Deleted issues and turned-back To-dos count (SPEC §6.1, §6.15); a read that fails numbers nothing.
  let numbering: Numbering
  try {
    numbering = await withDeleted(visible)
  } catch (error) {
    return [refused(failureReason(error))]
  }
  const key = await keyFor(project, numbering)
  const assigned = refsOf(numbering)
  const results: WriteResult[] = []
  for (const issue of missing) {
    const ref = nextRef(key, assigned)
    assigned.push(ref)
    const result = await claimRef(issue, ref, `Ref → ${ref}`)
    if (result.ok) claimedHere.add(issue.addr)
    results.push(result)
  }
  return results
}

/**
 * Move this tab's own claims that lost a race — SPEC §6.1's later-claim rule.
 *
 * Run after a refresh that follows a claim. Where this tab gave a project a
 * key, or an issue a ref, that an earlier claim already holds, it takes the
 * next free one. Nobody else's claim is touched, so a duplicate from before
 * keys stays as it is (Miky, 2026-10-09).
 */
export async function settleClaims(visible: Visible): Promise<WriteResult[]> {
  if (claimedHere.size === 0 || settling) return []
  settling = true
  try {
    const results: WriteResult[] = []
    // Each losing claim is moved once. A move that failed, or that the next read
    // has not caught up with yet, is not retried on every refresh — that would
    // publish the same change in a loop (a 429 answered by another 429).
    const once = (addr: string, value: string) => {
      const attempt = `${addr}=${value}`
      if (settled.has(attempt)) return false
      settled.add(attempt)
      return true
    }
    for (const project of clashes(visible.projects, (project) => explicitKey(project), 'key', claimedHere)) {
      if (!once(project.addr, project.key ?? '')) continue
      const key = suggestKey(project.title, takenKeys(visible.projects, visible.issues))
      results.push(await setProjectField(project, 'key', key, `Key → ${key}, ${project.key} was taken`))
    }
    const unsettled = (issue: Issue) => !settled.has(`${issue.addr}=${issue.ref ?? ''}`)
    const losing = clashes(visible.issues, (issue) => issue.ref, 'ref', claimedHere).filter((issue) => keyOfRef(issue.ref) && unsettled(issue))
    if (losing.length === 0) return results
    // The next free number counts deleted issues too, read only when a claim has to move (SPEC §6.1).
    // A read that fails moves nothing yet: the claim is tried again on the next refresh, not marked as moved.
    const numbering = await withDeleted(visible).catch(() => undefined)
    if (!numbering) return results
    const assigned = refsOf(numbering)
    for (const issue of losing.filter((one) => once(one.addr, one.ref ?? ''))) {
      const ref = nextRef(keyOfRef(issue.ref)!, assigned)
      assigned.push(ref)
      results.push(await claimRef(issue, ref, `Ref → ${ref}, ${issue.ref} was taken`))
    }
    return results
  } finally {
    settling = false
  }
}

/** Moves `settleClaims` has made, as `addr=value`, and whether one is running. */
const settled = new Set<string>()
let settling = false

// ── Reactions ───────────────────────────────────────────────────────────────

/**
 * React to a message — CON-2.
 *
 * **This needs a grant Ship did not have until 2026-09-07.** `estiva-ship`'s
 * `allowedKinds` had no `7`, so every call here would have failed at `/sign`
 * after the control was already on screen — AGE-2's shape, where the cost is
 * paid twice. estiva-id#59 added it; the row was re-seeded and verified.
 *
 * No `h` tag, and no Folder argument: Buzz derives a reaction's channel from
 * the target's `e` tag and ignores a client-supplied `h`. That makes this the
 * one write in this file that does not have to know which Folder it is in — and
 * the reason `postMessage` and the change events all do.
 *
 * `target` is the message's own event, as read: its `p` names whose message it
 * is (ACT-6), so a caller that does not hold the event refuses rather than
 * sending a reaction that names nobody (`reactTo` on the pages).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-reaction-names-whose-message-it-reacts-to.md
 */
export function react(target: Pick<SignedEvent, 'id' | 'pubkey' | 'tags'>, emoji: string): Promise<WriteResult> {
  return publish(() => store.react({ target: { id: target.id, pubkey: target.pubkey, tags: target.tags }, emoji }))
}

/**
 * Resolve a thread, with an optional note, or reopen it (SPEC §6.4, ONE-8).
 *
 * Filed in the comment's own Folder (`folder`, its `h`), never the page's: a
 * resolve in another team is ignored by every reader. Anyone who may comment
 * may resolve, and the newest counts, so nothing is checked here; a refusal
 * comes back as the relay or Estiva ID gave it.
 */
export function resolveThread(args: { folder: string; threadId: string; resolved: boolean; note?: string }): Promise<WriteResult> {
  const note = args.note?.trim()
  return publish(() => store.resolve({ folder: args.folder, targetEventId: args.threadId, action: args.resolved ? 'resolved' : 'reopened', note: args.resolved ? note : undefined }))
}

/**
 * Take a reaction back.
 *
 * Targets **the reaction's own event**, never the message — a `kind:5` naming
 * the message would ask the relay to delete somebody's comment, and it would
 * refuse only because the author differs. The id comes off the fold's `mine`,
 * which exists for exactly this.
 *
 * A request, like every deletion here: the relay honours it from the reaction's
 * author or that author's NIP-OA owner (SPEC §6.5), and a refusal is reported
 * rather than assumed away.
 */
export function unreact(reactionEventId: string): Promise<WriteResult> {
  return publish(() => store.unreact({ reactionEventId }))
}

// ── Deleting a comment ──────────────────────────────────────────────────────

/**
 * Take a comment back — CON-3.
 *
 * **Offered to everyone, gated by nobody here.** The relay honours a `kind:5`
 * from the target's effective author or from the NIP-OA owner of an authoring
 * agent, and no client can evaluate the second half: ownership is written from
 * the attestation and read server-side only, and the attestation runs
 * agent→owner, never the reverse. An app that hides the control behind its own
 * `author === me` therefore hides it from the one *other* party the relay would
 * accept — and on this workspace that is most of the conversation: 425 of 583
 * messages on 2026-09-06 were authored by a single agent identity.
 *
 * So the answer comes from the relay. `must be event author` is what a refusal
 * reads as, and the caller shows it rather than pretending the write did not
 * happen. SHI-14 reached the same conclusion for projects and issues; this is
 * the comment surface catching up.
 *
 * The same shape as `unreact` — a regular event named by `e`, no Folder, no
 * `h`. What differs is only what is being taken back.
 */
export function deleteMessage(messageEventId: string): Promise<WriteResult> {
  return publish(() => store.deleteMessage({ messageEventId }))
}

// ── Editing a comment ───────────────────────────────────────────────────────

/**
 * Change what a comment says — CON-4.
 *
 * A `kind:40003` naming the target, never a rewrite: the original event is
 * immutable and stays on the relay, and `foldEdits` picks the latest edit on
 * the way back.
 *
 * **This is the only write here that needs both a Folder and an event id.** A
 * reaction and a deletion carry no `h` because the relay derives the channel
 * from the target; an edit is in `requires_h_channel_scope`, so one without an
 * `h` is refused while the kind is granted and the signature is fine.
 *
 * Offered to everyone, gated by nobody here — the relay takes an edit from the
 * target's effective author or the NIP-OA owner of an authoring agent, and no
 * client can evaluate the second half. Same reasoning as `deleteMessage`.
 */
export function editMessage(folder: string, messageEventId: string, body: string, card?: CardEdit, changedFiles?: readonly Imeta[]): Promise<WriteResult> {
  // Files left as they were still ride the edit: an edit is the whole new message, and one with none takes them off.
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-edit-is-the-whole-new-message.md
  const files = changedFiles ?? card?.files
  // With the message not in hand, its file and the message it answers are unknown: the edit could `q` its own parent
  // or tag its own file, and with no files listed it would take them off. Every message a page draws is in hand,
  // Activity's rows read from elsewhere included, so this is a message the page never read.
  if (!card) return Promise.resolve(refused('The message could not be read, so the edit was not sent. Try again.'))
  return publish(async () => {
    if (card.remove) {
      // ✕ on a sent card: the text as it was, byte for byte, so the message is not marked edited (§7.2.1).
      const linkTags = await tagsEarnedBy(card.before, card.own, true)
      return store.editMessage({ folder, messageEventId, body: card.before, embeds: withoutCard(card.embeds, card.remove), files, linkTags })
    }
    // An edit says what the message links now: the whole `a`/`q` set its new words earn (asked first, as at send).
    // The old words are asked about too, as long as the new ones at most, so the card rule reads what they named.
    const [linkTags] = await Promise.all([
      tagsEarnedBy(body, card.own, true),
      within(links.ask(linksIn(toRenderTree(card.before, 'marker')).slice(0, MAX_LINKS_ASKED)), 5000),
    ])
    const [after, before] = [linkResolverFor(body, links.known), linkResolverFor(card.before, links.known)]
    const read = { resolveLink: (url: string) => after(url) ?? before(url), blockOf: links.knownBlock, here: card.here }
    // The card the edit box read: the message's own while the edit names its file, else a file named first; one taken
    // off before never again (`folded`, Katerina, 30 Oct, widget review 36). Its ✕ in the box: the own card set none,
    // a first-named one not added (items 36, 37).
    const named = boxLinksOf(body, { ...read, previous: namedBefore(card.before, read), folded: card.embeds ?? [] })
    const embeds = embedsToEdit(named, new Set(card.dropped ? [card.dropped] : []), card.embeds)
    // The files ride the same edit as the text and the cards, so neither can race the other.
    return store.editMessage({ folder, messageEventId, body, embeds, files, linkTags })
  })
}

/**
 * What an edit needs to keep a message's cards right (SPEC §13.6.2): the text
 * it replaces, as sent, and the message's folded cards and parts. With
 * `remove`, the edit is ✕ on that file's card and leaves the text as it is.
 */
export interface CardEdit {
  /** The message's text before this edit, whole: its own reference included. */
  before: string
  /** Its `embed` set, folded over earlier edits. */
  embeds?: readonly Embed[]
  /** The file whose conversation it is in: it never gets a card there. */
  here?: string
  /** The file it is a comment on and the message it answers: an edit's `a`/`q` never name either. */
  own: OwnPlace
  /** The file whose sent card ✕ removes. */
  remove?: string
  /** The card the edit box's ✕ took off: the message's own is set none, a file named first gets none. */
  dropped?: string
  /** Its files, folded over earlier edits: what an edit that does not change them lists again. */
  files?: readonly Imeta[]
}
