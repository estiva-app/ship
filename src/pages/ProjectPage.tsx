import { newestDrawn, useMarkRead, useShownThreads } from '@/lib/useMarkRead'
import { authorOf } from '@/lib/authorShown'
import { useNewSince } from '@/lib/useNewSince'
import { ownConversations, recordChannel } from '@/lib/ownConversation'
import { resolveBlockAnchor, toRenderTree, type ContentFormat, type Embed, type LinkResolver, type PartPointer, type SignedEvent } from '@estiva-app/protocol'
import { fileUrlOf, linksIn, mentionedInOf, planOf } from '@estiva-app/interop'
import { isInside } from '@/lib/insideLinks'
import { fileUrl, heldLinkWords } from '@/api/fileLinks'
import { knownLinkValue, links, useAskLinks } from '@/api/linkCards'
import { MAX_LINKS_PER_MESSAGE } from '@/lib/linksNamingCards'
import type { AttachmentIndex, EditIndex } from '@/api'
import { signedIn } from '@/auth/estivaId'
import { useHeldChoice, useReopenHeld } from '@/auth/heldTyping'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { DrawnFromCopy, TeamsYouAreIn, useHeldPick } from './useHeldPick'
import { useUnfinished } from './creating'
import { useFormHere } from '@/launcher/forms'
import {
  issueStatuses,
  projectStatuses,
  progressOf,
  projectStatus,
  unlistedFirst,
  archiveProject,
  createIssue,
  deleteMessage,
  editMessage,
  deleteProject,
  me,
  peopleIn,
  peopleOnly,
  react,

  reply,

  unreact,
  resolveThread,
  assignMissingRefs,
  addMentioned,
  setProjectField,
  setProjectDeleted,
  noteFileText,
  startConversation,
  workFolder,
  channelContext,
  fileContext,
  threadContext,
  useMergedReadState,
  useFeedJudges,
  unreadByThread,
  commentsOn,
  attachmentOf,
  commentsOnAny,
  foldWorkspace,
  useMentionsElsewhere,
  eventOf,
  type CardEdit,
  type DirectoryView,
  type FolderState,
  type WorkspaceState,
} from '@/api'
import { useRelated, withoutTopics } from '@/api/useRelated'
import { useDeletedIssues } from '@/api/useDeletedIssues'
import { useHistoryFold } from '@/api/useFileChanges'
import { useChangedAt } from '@/api/useChangedAt'
import { useFileTopics } from '@/api/useFileTopics'
import { useThreads } from '@/api/useThreads'
import { editTargetOf, MEMBER_FIELD_PREFIX, refusalReason } from '@estiva-app/conversation'
import { Members } from '@/components/Members'
import { membershipActions } from './membership'
import { useReferencePage } from '@/api/references'
import type { ThreadData } from '@/components/ConversationThread'
import type { ActivityItem } from '@/components/Activity'
import type { IssuesTableRow } from '@/components/IssuesTable'
import { NewIssueDialog } from '@/components/NewIssueDialog'
import { PageSkeleton } from '@/components/PageSkeleton'
import type { WorkspacePerson } from '@/components/PageFields'
import { placedIn } from '@/lib/placement'
import { outsideOf, privateRoomOf, readsLabel } from '@/lib/privateTeams'
import { BoxReadersContext, useBoxReaders } from '@/components/conversations/readers'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { SkeletonList } from '@/components/ui/Skeleton'
import { ProjectView } from '@/views/ProjectView'
import { go, href, type ProjectTab, type ProjectView as ProjectViewName } from '../router'
import { act, actInField, answerOf, deleteAnswer, sayOnceLeft, type Say } from './act'
import { editedFor, historyFor, withChangesOf } from './history'
import { useSideColumn } from './sideColumn'
import { useJournal, useJournalNew, useTodo } from '@/api/useJournal'
import { ProjectJournal } from '@/components/JournalList'
import { LazyJournalBox } from '@/components/LazyJournalBox'
import { useJournalActions } from './journalActions'
import { useFoundSignalAdd, useSuggestionActions } from './suggestionActions'
import { AddSignal } from '@/components/AddSignal'
import { searchSignals } from '@/api/signalSearch'
import { useSuggestedSignals, type SuggestedSignal } from '@/api/useSuggestedSignals'
import type { JournalEntry } from '@/api/useJournal'
import { addedTodos, entryOfAdded, entryOfSuggested, useAddedSignals, type AddedSignal } from '@/api/useAddedSignals'
import { AddedSignals } from '@/components/AddedSignals'

/** No added signals, one array, so what is built from it keeps its identity. */
const NO_ADDED: AddedSignal[] = []
import { NewlySuggested, SuggestedRow } from '@/components/NewlySuggested'
import type { WaitingRow } from '@/components/JournalList'
import { JournalEntryColumn, TodoMadeAnIssue, TodoNotPlaced } from '@/components/JournalEntryColumn'
import { issueAnswerOf, moveOf, ScopeToDecide, todoStanding, type TodoAnswers } from '@/components/ScopeToDecide'
import { cannotTakeIn, placeOf as scopePlaceOf, useScope, type ScopeLine } from '@/api/useScope'
import { makeTodoAnIssue, turnBackIntoTodo } from '@/api/journalWrites'
import { acceptSuggestions } from '@/api/acceptTodos'
import { addedTodoWrites, createProject, deleteIssue, milestoneWrites } from '@/api/writes'
import { NewProjectDialog } from '@/components/NewProjectDialog'
import { keyProblem, suggestKey, takenKeys } from '@/nostr/keys'
import type { Project } from '@/nostr/files'
import { FileTopicsOf } from '@/components/FileTopicsOf'
import { MilestonesSection } from '@/components/MilestonesSection'
import { hrefForIssue, rowFor } from './IssuesPage'
import { MoveProject } from '@/components/MoveProject'
import { ArchiveDialog, ArchivedNotice, DeletedNotice, NoAccessNotice } from '@estiva-app/ui'
import type { DocumentAsks } from '@estiva-app/ui/editor'
import { day } from '@/lib/time'
import { ARCHIVE_WORDS, archivedLine, archivedNoticeOf, lockedReason, ownArchive, type Archives } from '@/lib/archive'
import { KIND } from '@/nostr/kinds'

export type { Say } from './act'

/** A conversation from the fold as the thread card draws it: names and faces for keys, the fold's order kept. */
export function threadFor(
  conversation: FolderState['conversations'][number],
  directory: DirectoryView,
  /*
    The body a comment's anchor is resolved against — SPEC §13.6. Passed in
    because only the page knows which object's description these comments are
    about, and because the anchor has to be resolved against the description as
    it is *now*: that is what makes a deleted block show as deleted rather than
    as no anchor at all. Omitted where there is no single object, and every
    anchor is then reported unaddressable rather than silently dropped.
  */
  body?: { value: string; format: ContentFormat },
  /** The object this surface is. No longer read: a comment's line linking its own file is left out by the shared line rule (ONE-11). */
  self?: string,
  /*
    Edits, applied here rather than in the fold — CON-4.

    `readState` is a two-repo contract whose conformance test walks the union
    of keys, so the edit cannot be a field on `Message`; the package folds it
    beside the fold and this is where the two meet. A message with no edit is
    untouched, so the omitted case is exactly today's behaviour.
  */
  edits?: EditIndex,
  /*
    Attachments, beside the fold for the same reason as `edits` — CON-12.

    Passed rather than read here because `threadFor` is pure over one
    conversation and the index is folded once per workspace read.
  */
  attachments?: AttachmentIndex,
  /** Whom each message names urgently, beside the fold for the same reason (CON-24). */
  urgent?: Record<string, string[]>,
  /** The blocks each message shows, beside the fold for the same reason (COM-2). */
  parts?: Record<string, PartPointer[]>,
  /** The cards each message asks for, folded over its edits (SPEC §13.6.2, OPT-16). */
  embeds?: Record<string, Embed[]>,
): ThreadData {
  const message = (m: FolderState['conversations'][number]['root']) => {
    const edit = edits?.[m.id]
    return {
      id: m.id,
      // Read again by the shared fold with the page's reactions and resolutions (ONE-9).
      event: eventOf(m),
      // A NIP-22 comment, or a reply to one, carries an `A`; chat does not (conversations.ts).
      kind: m.anchor ? 1111 : 9,
      author: authorOf(directory, m.author),
      at: m.createdAt,
      // The edited text, if there is one — an edit changes the body and its
      // attachments (RFC 0.4 §7.2.1, amended 2026-09-23). As written: the line linking the comment's own file is the shared line rule's to leave out (ONE-11, `MessageText`).
      body: edit?.body ?? m.body,
      // Milliseconds from the fold, seconds everywhere else on this shape.
      // Only a body change marks it: an edit that re-attaches files under the
      // same text is not "edited" (§7.2.1, CON-5).
      editedAt: edit?.editedAt !== undefined ? Math.floor(edit.editedAt / 1000) : undefined,
      anchor: resolveBlockAnchor(m.blockId, body?.value ?? '', body?.format ?? 'marker'),
      // Carried for the unread rule only: your own writing is never new to you.
      by: m.author,
      // Files, read off `imeta` beside the fold — CON-12. Undefined for the
      // messages that carry none, which is nearly all of them.
      files: attachments?.[m.id],
      // The urgent keys of the message as sent: an edit carries none, so an edited message keeps them (CON-24).
      urgent: urgent?.[m.id],
      // Its `part` tags as sent: an edit carries none, so an edited message keeps them (COM-2).
      parts: parts?.[m.id],
      // Its `embed` set, folded like `files`: an edit can change or remove a card (OPT-16).
      embeds: embeds?.[m.id],
      // The anchored block, read live from its object like any part (COM-2).
      anchorPart: m.blockId && m.anchor ? { address: m.anchor, block: m.blockId } : undefined,
      // The words it quotes, written on a selection in Leaf (LEAF-7).
      ...(m.quote ? { quote: m.quote } : {}),
    }
  }
  return {
    id: conversation.id,
    root: message(conversation.root),
    replies: conversation.replies.map(message),
    // Its comment was not read (deleted, or not readable here): `root` is the earliest reply standing in for it (SPEC §6.5).
    ...(conversation.rootMissing ? { rootMissing: true as const } : {}),
  }
}

/**
 * The Folder a message was posted in — CON-4.
 *
 * An edit is the one conversation write that is channel-scoped, so it needs
 * this, and it must be the **message's** Folder rather than the page's: a
 * message reached through Activity belongs to another file. `Message.folder` is
 * carried by the fold for exactly this reason ("needed to reply into the same
 * container"), and this is its second caller.
 *
 * `undefined` for a message this reader cannot place — a root that carried no
 * `h`. Refusing is the honest answer there; guessing would publish an edit into
 * a channel the message is not in.
 */
export function folderOfMessage(state: FolderState, messageId: string): string | undefined {
  for (const conversation of state.conversations) {
    for (const message of [conversation.root, ...conversation.replies]) {
      if (message.id === messageId) return message.folder || undefined
    }
  }
  return undefined
}

/**
 * Add or take back a reaction on a message on this page — CON-2, ACT-6.
 *
 * `mine` is the viewer's own reaction, when they have one: taking it back
 * targets that reaction, never the message. A new one names whose message it is
 * on (its `p`), read from the message's own event as the page holds it; a
 * message the page no longer holds is refused rather than sent naming nobody.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-reaction-names-whose-message-it-reacts-to.md
 */
export function reactTo(state: FolderState, messageId: string, emoji: string, mine: string | undefined): Promise<true | string> {
  if (mine) return answerOf(() => unreact(mine))
  const target = heldEventOf(state, messageId)
  if (!target) return Promise.resolve('That message is no longer on this page.')
  return answerOf(() => react(target, emoji))
}

/** The event a message on this page was read from, when the page holds it. */
function heldEventOf(state: FolderState, messageId: string) {
  for (const conversation of state.conversations) {
    for (const message of [conversation.root, ...conversation.replies]) {
      if (message.id === messageId) return eventOf(message)
    }
  }
  return undefined
}

/**
 * Resolve or reopen a thread on this page (ONE-8), filed in its comment's own Folder (SPEC §6.4). A resolve's refusal
 * goes back to its dialog; a reopen has none, so the page says it.
 */
export function resolveAnswer(state: FolderState, threadId: string, resolved: boolean, note: string | undefined, say: Say): Promise<true | string> {
  const folder = folderOfMessage(state, threadId)
  if (!folder) return Promise.resolve('That conversation is no longer on this page.')
  return answerOf(() => resolveThread({ folder, threadId, resolved, note })).then((answer) => {
    if (answer !== true && !resolved) say(`Not reopened: ${refusalReason(answer)}.`, 'error', 'not-saved')
    return answer
  })
}

/**
 * What an edit of one message needs to keep its cards right (SPEC §13.6.2): its
 * whole text as it stands, its own reference included (the drawn body leaves
 * that out), its folded cards, parts and files, and the file its conversation
 * is on. With `remove`, the edit is ✕ on that file's card; with `dropped`, the
 * card the edit box's ✕ took off.
 */
export function cardEditOf(state: WorkspaceState, messageId: string, remove?: string, dropped?: string): CardEdit | undefined {
  for (const conversation of state.conversations) {
    for (const message of [conversation.root, ...conversation.replies]) {
      if (message.id !== messageId) continue
      return {
        before: state.edits[messageId]?.body ?? message.body,
        embeds: state.embeds[messageId],
        here: message.anchor ?? conversation.root.anchor ?? conversation.about[0],
        own: { file: message.anchor ?? conversation.root.anchor, parent: message.parentId },
        remove,
        ...(dropped ? { dropped } : {}),
        files: state.attachments[messageId.toLowerCase()],
      }
    }
  }
  return undefined
}

/**
 * Where a thread lives, in words a reader recognises — CON-9's Activity rows.
 *
 * A thread in Activity belongs to a *different* file from the page around it,
 * and the row has to say which, because replying goes there rather than here.
 *
 * Resolved from the Folder, which is the only containment an event carries. A
 * project names its content Folder; an issue names its own. Both are checked
 * because a mention may have been written in either.
 *
 * **`undefined` is a real answer and is drawn as nothing.** A Folder that is no
 * project's — a top-level Folder's own chat, an old Peek topic channel — is a
 * Folder and nothing else to Ship: it has no name for it, and
 * inventing one ("Folder 4f3a…") would be a worse row than a quiet one. The
 * same goes for a Folder this reader cannot see into: the thread reached them
 * some other way and its home did not.
 */
export function whereThreadLives(folder: string, state: FolderState): string | undefined {
  return placeOf(folder, state).where
}

/**
 * The same answer, whether it named a project or an issue — so the place can carry that one's icon — and its page,
 * where a mention opens (ONE-6, step 4d).
 */
export function placeOf(folder: string, state: FolderState): { where?: string; whereKind?: 'project' | 'issue'; href?: string } {
  if (!folder) return {}
  const project = state.projects.find((candidate) => candidate.contentFolder === folder)
  if (project) return { where: project.title, whereKind: 'project', href: href({ name: 'project', d: project.id, slug: project.title, view: 'table' }) }
  const issue = state.issues.find((candidate) => candidate.folder === folder)
  if (issue) return { where: issue.ref ? `${issue.ref} · ${issue.title}` : issue.title, whereKind: 'issue', href: href({ name: 'issue', d: issue.id, slug: issue.title }) }
  return {}
}

/**
 * The Activity list for one object: where else it was mentioned (CON-7,
 * RIC-12), and nothing else.
 *
 * **Sub-file conversations are not Activity (PEE-26).** CON-9 rolled a
 * project's issue threads up into this list as a second relation. It was an
 * experiment and was undone: a comment on an issue is that issue's
 * conversation, read on the issue. It shows on neither the project's
 * Activity nor its stream (`subFileThreads` keeps it out of the stream).
 *
 * **Which threads: the shared rule (PEEKM-7).** A thread is listed while one
 * of its messages' latest words link this file — by a `nostr:` reference or
 * an app link the link reader answers, an edit's words counting — as Peek's
 * Mentioned in reads it (interop's `mentionedInOf`). A link not answered yet
 * keeps a message whose latest version points at the file by `a` listed until
 * it is. `resolveLink` and `unanswered` are the reader's, unless a test says.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-edit-says-what-the-message-links-now.md
 *
 * Ordered by last activity, which is the order `foldConversations` already
 * leaves them in.
 *
 * **The anchor body is deliberately not passed to `threadFor`.** A block anchor
 * resolves against *the object the comment is about*, and these comments are
 * about other objects — resolving them against this page's description would
 * report a block that has nothing to do with them. Passing nothing reports
 * every anchor as unaddressable, which is honest rather than wrong.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/activity-lists-only-mentions-from-elsewhere.md
 */
export function activityFor(
  addr: string,
  workspace: WorkspaceState,
  directory: DirectoryView,
  archives?: Archives,
  resolveLink: LinkResolver = knownLinkValue,
  unanswered: (url: string) => boolean = (url) => !links.answered(url),
  elsewhere: readonly SignedEvent[] = [],
): { items: ActivityItem[]; truncated: number } {
  // A mention written in a Folder Ship does not load — a Peek topic, a Leaf document — is read across the relay (PEEKM-7).
  const state = withElsewhere(workspace, elsewhere)
  // A thread on an archived file takes no reply or reaction here either (Decided 2026-10-17: none, in every app).
  const closedOn = (file: string | undefined) => {
    if (!file || !archives) return undefined
    return archivedLine(file.startsWith(`${KIND.PROJECT}:`) ? archives.ofProject(file) : archives.ofIssue({ addr: file }))
  }
  const listed = mentionedIn(addr, state, resolveLink, unanswered)
  // A thread is listed for a message in it the shared rule lists, but never the file's own discussion.
  const threads = state.conversations.filter(
    (conversation) => attachmentOf(conversation, addr, state.anchors) !== 'comment' && [conversation.root, ...conversation.replies].some((message) => listed.has(message.id)),
  )
  const mentions: ActivityItem[] = threads.map((conversation) => {
    const file = conversation.root.anchor ?? conversation.about[0]
    const closed = closedOn(file)
    return {
      thread: threadFor(conversation, directory, undefined, addr, state.edits, state.attachments, state.urgent, state.parts, state.embeds),
      relation: 'mention' as const,
      ...placeOf(conversation.root.folder, state),
      ...(closed ? { closed } : {}),
      ...(file ? { file } : {}),
    }
  })
  return { items: mentions.slice(0, ACTIVITY_HORIZON), truncated: Math.max(0, mentions.length - ACTIVITY_HORIZON) }
}

/**
 * The ids of the messages that list under a file's Mentioned in, by the shared
 * rule (interop's `mentionedInOf`), over every event the workspace read. A
 * comment on the file itself is its conversation, not a mention: Ship's
 * comments are `kind:1111` only (CON-20 migrated the `kind:9` ones, and the
 * manifest declares no `alsoRead`).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/activity-lists-only-mentions-from-elsewhere.md
 */
function mentionedIn(addr: string, state: WorkspaceState, resolveLink: LinkResolver, unanswered: (url: string) => boolean): Set<string> {
  return new Set(mentionedInOf(pointingAt(state.events, addr), addr, resolveLink, [KIND.COMMENT], unanswered).map(({ event }) => event.id))
}

let pointed: { events: readonly SignedEvent[]; addr: string; out: SignedEvent[] } | undefined

/**
 * The few events `mentionedInOf` reads for one file, out of the whole
 * workspace: what points at it by `a`, the messages its edits edit, and every
 * edit of each. Kept for the last workspace read, so a link's answer coming
 * back reads a handful of events again, not every one the workspace holds.
 */
function pointingAt(events: readonly SignedEvent[], addr: string): SignedEvent[] {
  if (pointed?.events === events && pointed.addr === addr) return pointed.out
  const at = new Set(events.filter((event) => event.tags.some((t) => t[0] === 'a' && t[1] === addr)))
  // An edit naming no target points at nothing: kept out, or every other target-less edit would match it.
  const ids = new Set([...at].flatMap((event) => (event.kind === KIND.MESSAGE_EDIT ? (editTargetOf(event) ?? []) : [event.id.toLowerCase()])))
  const out = events.filter((event) => at.has(event) || ids.has(event.id.toLowerCase()) || (event.kind === KIND.MESSAGE_EDIT && ids.has(editTargetOf(event) ?? '')))
  pointed ={ events, addr, out }
  return out
}

/**
 * The read to run after an edit, a delete or a reply: the message's Folder
 * when the workspace loads it, else Activity's read from elsewhere
 * (`useMentionsElsewhere`). Refreshing a Folder the workspace does not hold
 * would load all of it into the workspace — a Peek topic's whole history in
 * the sidebar, the live socket and every page — for one message.
 */
export function refreshAfter(workspace: WorkspaceState, folder: string | undefined, refresh: (folders?: string[]) => Promise<void>, rereadElsewhere: () => void): Promise<void> {
  if (folder && !workspace.folders.includes(folder)) {
    rereadElsewhere()
    return Promise.resolve()
  }
  return refresh(folder ? [folder] : undefined)
}

let merged: { workspace: WorkspaceState; elsewhere: readonly SignedEvent[]; state: WorkspaceState } | undefined

/**
 * The workspace with the mentions read across the relay folded in, for
 * Activity only (PEEKM-7). An event the workspace already holds is its own;
 * nothing new means the workspace as it is. Kept for the last pair, so the
 * page folds once per read rather than once per draw.
 *
 * Only the new events are folded: they are whole threads in Folders the
 * workspace does not hold (`Store.mentionThreads`), so nothing in them edits
 * or answers a message the workspace folded, and every index beside the fold
 * is by message id. Folding the whole workspace again cost ~150 ms a refresh
 * at 11K events.
 *
 * What the read brought that names a workspace message is the workspace's to
 * fold, so it is left out: an edit of one (the workspace's own read holds its
 * edits, and a partial set would put back what a later edit removed), and a
 * message whose `e` names one — a reply counts only in its root's own Folder,
 * and folded here it would be a second conversation with the workspace one's id.
 */
export function withElsewhere(workspace: WorkspaceState, elsewhere: readonly SignedEvent[]): WorkspaceState {
  if (!elsewhere.length) return workspace
  if (merged?.workspace === workspace && merged.elsewhere === elsewhere) return merged.state
  const held = new Set(workspace.events.map((event) => event.id.toLowerCase()))
  const extra = elsewhere.filter(
    (event) => !held.has(event.id.toLowerCase()) && !(event.kind === KIND.MESSAGE_EDIT && held.has(editTargetOf(event) ?? '')),
  )
  const more = extra.length ? foldWorkspace({ events: extra, folders: [] }) : undefined
  const state: WorkspaceState = more
    ? {
        ...workspace,
        conversations: [...workspace.conversations, ...more.conversations.filter((conversation) => !held.has(conversation.id.toLowerCase()))].sort(
          (a, b) => b.lastAt - a.lastAt,
        ),
        anchors: { ...workspace.anchors, ...more.anchors },
        edits: { ...workspace.edits, ...more.edits },
        attachments: { ...workspace.attachments, ...more.attachments },
        urgent: { ...workspace.urgent, ...more.urgent },
        parts: { ...workspace.parts, ...more.parts },
        embeds: { ...workspace.embeds, ...more.embeds },
        events: [...workspace.events, ...extra],
      }
    : workspace
  merged = { workspace, elsewhere, state }
  return state
}

/**
 * Ask the link reader about every link in the latest words of a message that
 * could list under `addr`, and draw again as the answers come back: what the
 * links name decides whether it lists. Returns the reader's version, for a
 * memo of `activityFor` to depend on.
 */
export function useMentionLinks(addr: string | undefined, state: WorkspaceState, elsewhere: readonly SignedEvent[] = []): number {
  const urls = useMemo(() => {
    if (!addr) return []
    // Read as if every link named the file, so each candidate holding one is kept to ask about.
    const candidates = mentionedInOf(pointingAt(withElsewhere(state, elsewhere).events, addr), addr, () => addr, [KIND.COMMENT])
    // The first links of each message, as a drawn message asks, newest messages first, and a ceiling over all:
    // each answer can cost a relay read. A link past either stays unasked, and keeps its message listed by its `a`.
    const asked = new Set(candidates.flatMap(({ body }) => linksIn(toRenderTree(body, 'marker')).slice(0, MAX_LINKS_PER_MESSAGE)))
    return [...asked].slice(0, MAX_MENTION_LINKS_ASKED)
  }, [addr, state, elsewhere])
  // Asked again when the reader says a failed one may be (`useAskLinks`).
  return useAskLinks(urls)
}

/** How many links one file's Mentioned in asks about in all: six messages' worth, its newest. */
const MAX_MENTION_LINKS_ASKED = 6 * MAX_LINKS_PER_MESSAGE

/**
 * The ids of the threads rooted at one of these files: a project's issue
 * comments, which sit in the project's Folder but are not its conversation
 * (CON-9). Every one of them, not only the most recent `ACTIVITY_HORIZON`:
 * when this set came from the capped Activity list, threads past the cap
 * leaked back into the project's stream.
 */
export function subFileThreads(state: WorkspaceState, subFiles: ReadonlySet<string>): Set<string> {
  return new Set(commentsOnAny(state.conversations, subFiles, state.anchors).map(({ conversation }) => conversation.id))
}

/**
 * How much Activity shows — the horizon, decided rather than inherited (CON-9,
 * on CON-1's precedent). It was chosen when Activity still held a project's
 * issue threads (the measurement below); since PEE-26 it caps mentions only.
 *
 * A project with 200 issues had an unbounded roll-up, and an unbounded list is
 * not a list a person reads. CON-1 is the precedent for what to do about that:
 * choose N deliberately, name the constant after the decision, and **say it
 * where a reader can see it** — because *"an undocumented cap is
 * indistinguishable from nobody reacted"*, and here it would be
 * indistinguishable from "nothing else happened".
 *
 * 50, cut off the **most recent** end. Not a time window: a quiet project would
 * show nothing under one, and "nothing in 30 days" is exactly the reading a cap
 * must not produce. Not a per-issue quota either, which would let one busy issue
 * be silently rationed while the list had room.
 *
 * **Measured before it was chosen, not after.** On production (2026-09-06, 18
 * projects, 229 issues, 496 conversations) the largest roll-up is 60 threads
 * over 12 issues, and 50 is the only value in the region that is exercised
 * without being obtrusive: it cuts exactly one project of eighteen, by ten. A
 * cap nothing ever reaches is a cap nobody has reviewed, and the line that
 * reports it would never have been seen before the demo.
 *
 * Computing it for all eighteen costs 2 ms once the fold is in hand, so the
 * horizon is about what a person can read rather than about what it costs.
 *
 * The surface says how many it left out; the rest are on the issues themselves,
 * one click away.
 */
export const ACTIVITY_HORIZON = 50

/** Everyone in the workspace as a picker option, ordered by name — by key would be ordered by nothing a person can see. */
export function pickerPeople(state: FolderState, directory: DirectoryView): WorkspacePerson[] {
  return peopleIn(state, me)
    .map((pubkey) => ({ value: pubkey, name: directory.nameOf(pubkey), picture: directory.personOf(pubkey).picture, ...(directory.personOf(pubkey).bot ? { bot: true } : {}) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * A file's Copy link (LIN-4): the shared writer's link, `/<word>/<slug>-<d>` on
 * this host, which opens the same file on every app's host. A file whose id no
 * file can have (the relay refuses one) has none, and says so.
 */
export async function copyFileLink(address: string, title: string | undefined, say: Say) {
  // Written in the click itself when the words are held (App reads them once the workspace is drawn): a browser may
  // refuse a clipboard write that waits on the network after the click.
  const held = heldLinkWords()
  // Inside a private team, no title (PRI-5, SPEC §7.7), as `fileUrl` writes it.
  const url = held ? fileUrlOf(address, held, window.location.origin, title, { inside: isInside(address) }) : await fileUrl(address, title)
  if (url) return copyText(url, 'Link copied', 'Copy this link:', say)
  say('This file has no link.', 'error')
}

/** Put text on the clipboard, or show it when the clipboard is not available — the old app's fallback. */
export async function copyText(text: string, done: string, prompt: string, say: Say) {
  try {
    await navigator.clipboard.writeText(text)
    say(done)
  } catch {
    window.prompt(prompt, text)
  }
}

/**
 * One project from the fold, as the old app's projectView: its issues as a
 * table (Updated = the last change to that issue, or when it was opened)
 * or a board, the conversation in its Folder, its issues' conversations under
 * Activity, and its fields. Every control writes one change
 * to one object and then re-reads the relay (`act`). Delete is offered
 * only to the author (NIP-09 honours nobody else) and asks first. A
 * project the fold does not have gets the old app's words, not a blank
 * page.
 */
export function ProjectPage({
  state,
  partial = false,
  directory,
  teams,
  archives,
  d,
  view,
  tab,
  entry: entryId,
  say,
  refresh,
}: {
  state: WorkspaceState
  /** `state` is only this project while the whole read runs (APP-4): nothing that judges other projects reads it yet. */
  partial?: boolean
  directory: DirectoryView
  /** What is archived, and what with — FOL-46. */
  archives: Archives
  /**
   * The top-level Folders, so a project filed into one is not given that
   * Folder's chat (`recordChannel`), and so Related and Move to Folder… know the
   * one it is in (`placedIn`). `undefined` while they are read.
   */
  teams: readonly { id: string; name?: string; hasState: boolean; addresses?: readonly string[]; ids?: readonly string[]; private?: true; front?: string }[] | undefined
  /** The object's `d`, which is all a §7.2 URL carries. */
  d: string
  view: ProjectViewName
  /** The open tab — Overview, Activity, Issues. */
  tab: ProjectTab
  /** The Journal entry open beside the list, by its `d` (THE-28): in the URL, so its link opens it. */
  entry?: string
  say: Say
  /** Folders given: only they are re-read (PER-17). Omitted: everything, for a write outside them. */
  refresh: (folders?: string[]) => Promise<void>
}) {
  const project = state.projects.find((candidate) => candidate.id === d)
  // A status or assignee picked while the page is drawn from the copy waits for the relay's read (SPD-5).
  const fromCopy = useContext(DrawnFromCopy)
  const yours = useContext(TeamsYouAreIn)
  // Inside a private team, its boxes warn of a mention of someone outside it (PRI-12).
  const readers = useBoxReaders(teams, project?.contentFolder)
  const picks = useHeldPick(
    fromCopy,
    (field) => (field === 'status' ? projectStatus(project?.status ?? '').value : (project?.lead ?? '')),
    (field, value) => (field === 'status' ? projectStatus(value).label : value ? directory.nameOf(value) : 'Unassigned'),
    (field, value) => {
      if (!project) return
      const note = field === 'status' ? `Status → ${value}` : value ? 'Assign project' : 'Unassign project'
      void act(note, () => setProjectField(project, field as 'status' | 'lead', value, note), say, refresh)
    },
    () => {
      if (!project) return undefined
      if (project.deleted) return 'deleted meanwhile.'
      const reason = lockedReason(archives.ofProject(project.addr))
      return reason ? `archived meanwhile. ${reason}.` : undefined
    },
  )
  const [dialog, setDialog] = useState<'issue' | 'delete' | 'move' | 'archive' | null>(null)
  // The numbering read starts as the dialog opens, so it runs while the title is typed, not after Create issue (SHI-101).
  useDeletedIssues(dialog === 'issue')
  // Which milestone "+" files the next new issue into (ISSU-3); '' for none, as Add issue does. Held through an
  // ending beside the form's words, so the form put back after the passkey tap still files there.
  const newIn = useHeldChoice(project && `new-issue-in:${project.addr}`, dialog === 'issue')
  const setNewInRef = newIn.set
  const unfinished = useUnfinished('Issue')
  const newIssueHold = project && `new-issue:${project.addr}`
  useReopenHeld(newIssueHold, () => {
    newIn.restore()
    setDialog('issue')
  })
  // ⌘K's Add issue here (KIN-6): this project's own Add issue, while it takes one (not archived, not deleted).
  const takesIssues = !!project && !project.deleted && !archives.ofProject(project.addr)
  useFormHere('issue', useMemo(() => (takesIssues ? () => (setNewInRef(''), setDialog('issue')) : undefined), [takesIssues]))
  const record = recordChannel(project?.contentFolder, teams)
  /*
    The conversations this page draws, read for it (APP-5): its own Folders,
    and every Folder holding a comment on it or a mention of it, for its
    conversation, Activity and the Activity tab's mark. Its board and table
    draw no counts, so no other Folder's.
  */
  const held = useThreads(state, project ? [project.contentFolder, ...(record ? [record] : [])] : [], project ? [project.addr] : [])
  // Each text shown is one a save may be edited from (ALO-5): the change it follows.
  useEffect(() => {
    if (project) noteFileText(project)
  }, [project])

  // An issue archived on its own is out of the list (FOL-46); one archived
  // only with this project is the project's, and on its page.
  const listed = useMemo(
    () =>
      project
        ? state.issues.filter((issue) => {
            const archive = archives.ofIssue(issue)
            return issue.projectAddr === project.addr && (!archive || !!archive.with)
          })
        : [],
    [project, state.issues, archives],
  )
  // Where issues are read by their fields the load holds no text save (ISS-4): when each last changed comes from the relay.
  const changedAt = useChangedAt(
    useMemo(() => listed.map((issue) => issue.addr), [listed]),
    state.issueTexts !== undefined,
  )
  const issues = useMemo<IssuesTableRow[]>(
    () =>
      listed.map((issue) => {
        // Who follows an issue is not an update to it (SHI-31): a Join or an Add does not move it up the table.
        const touched = state.activity.filter((change) => change.target === issue.addr && !change.field.startsWith(MEMBER_FIELD_PREFIX)).at(-1)
        return { ...rowFor(issue, state, directory), openedBy: authorOf(directory, issue.author), at: Math.max(touched?.createdAt ?? issue.createdAt, changedAt[issue.addr] ?? 0) }
      }),
    [listed, state, directory, changedAt],
  )
  // The list view as the project's plan (ISSU-3): its issues under its milestones, as interop's `planOf` groups them
  // for every app. Undefined for a project with none, which lists flat. `listed` and `issues` are the same issues, in order.
  const plan = useMemo(
    () =>
      project?.milestones &&
      planOf(project.milestones, issues, (row) => {
        const issue = listed[issues.indexOf(row)]
        const into = issue?.fields.milestone
        return { milestone: into?.value || undefined, since: into?.at ?? 0, closed: issue?.stage === 'done' || issue?.stage === 'dropped' }
      }),
    [project, listed, issues],
  )

  const { events: elsewhere, reread: rereadElsewhere } = useMentionsElsewhere(project?.addr, state)
  const linksAnswered = useMentionLinks(project?.addr, state, elsewhere)
  const activity = useMemo(
    () => (project ? activityFor(project.addr, state, directory, archives, undefined, undefined, elsewhere) : { items: [], truncated: 0 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a link's answer coming back reads the list again
    [project, state, directory, archives, linksAnswered, elsewhere],
  )
  // A row Activity read from elsewhere is edited, deleted and replied to in its own Folder, as any other.
  const acting = withElsewhere(state, elsewhere)

  /*
    The project's OWN conversation — CON-9, and this line changed with it.

    It used to be every thread in the content Folder, *deliberately including the
    ones about an issue*. Those are the issues' own conversations, read on each
    issue's page, so they are not here and, since PEE-26, not in Activity either.

    **Since FOL-1 the filter is the anchor, not the Folder.** A project's
    content Folder may be its team's, shared with every other project in the
    team and with the team's own chat, so "every thread in the Folder" is no
    longer the project's. `ownConversations` keeps the threads whose root is a
    comment on the project, across every Folder it has pointed at, and keeps the
    Folder rule ("names nothing is the project's") only for the record channel,
    the one Folder that was the project's alone. A thread rooted at another file
    — a bare-file topic, an issue — is that file's (RFC 0.5 §10.7).
  */
  const rolledUp = useMemo(
    () => (project ? subFileThreads(state, new Set(state.issues.filter((issue) => issue.projectAddr === project.addr).map((issue) => issue.addr))) : new Set<string>()),
    [project, state],
  )
  const conversations = useMemo(
    () =>
      project
        ? ownConversations(state.conversations, { addr: project.addr, recordFolder: record ?? '' }, state.anchors).filter((c) => !rolledUp.has(c.id))
        : [],
    [project, state, rolledUp, record],
  )
  /* This feed is two streams drawn as one — SPEC §11.1 (FOL-16): the record
     channel's chat, which answers to its bare channel uuid, and the project's
     own comments, which answer to the project's address. Showing the
     comments column advances both, because both are in it — §11.2, "exactly
     the streams you are showing" — and hiding it reads neither. Its
     issues' comments are other files' streams and are untouched;
     before FOL-16 their roots answered to the channel marker, so this line
     silently read every issue in the project.

     The channel is the **record** channel (FOL-1): the only Folder whose chat
     this page draws. A project filed into a team (FOL-2) has no record
     channel, only a team, and marking the team would advance the team's chat,
     which is not on this page.

     A thread in the feed whose replies are drawn, in the column, advances
     its `thread:` context too (CON-34, Miky 2026-10-05): under
     §11.3's thread rule reading the streams no longer reads their replies. The
     issues' threads rolled up above are not drawn here and are not marked. */
  // The column beside the page: the comments, on both tabs until the person hides them or shows the Overview (ONE-6,
  // steps 4c and 4d; Katerina, 2 November).
  const side = useSideColumn()
  // The Journal (THE-28): the entries about this project and its issues, read once the page has drawn; the tab's dot
  // and each entry's are what is new to you since your first look at it. Every issue of the project, archived ones
  // included: a done issue is archived after two weeks, and what was decided about it stays in the Journal.
  const journalAbouts = useMemo(
    () => (project ? [project.id, ...state.issues.filter((issue) => issue.projectAddr === project.addr).map((issue) => issue.id)] : null),
    [project, state.issues],
  )
  const journalRead = useJournal(journalAbouts)
  // A key with no profile yet is a person here: an agent's profile names its person (NIP-OA), so only a known agent
  // is not. Otherwise a person without a profile could not say no, and their signal would fade (review, HIGH-6).
  const notAgent = useCallback((key: string) => directory.personOf(key).bot !== true, [directory])
  // The signals this project added (HIGH-7): a Decision or an Update in the Journal with the project's own entries,
  // decided by whoever pressed Add; the others on Insights and Risks & questions.
  const added = useAddedSignals(project ? { address: project.addr } : undefined, notAgent)
  const addedSignalsHere = added.state === 'ready' ? added.signals : NO_ADDED
  // An added To-do waits in Scope to decide, answered beside its add, and leaves it while an issue lists it (HIGH-7).
  const journal = useMemo(() => {
    const extra = project ? addedSignalsHere.filter((s) => s.tab === 'journal').map((s) => entryOfAdded(s, project.id)) : []
    const todos = project ? addedTodos(addedSignalsHere, state.issues, project.id) : []
    if (journalRead.state !== 'ready' || (!extra.length && !todos.length)) return journalRead
    const own = new Set(journalRead.entries.map((e) => e.address))
    const ownTodos = new Set((journalRead.todos ?? []).map((e) => e.address))
    const byNewest = (a: JournalEntry, b: JournalEntry) => b.createdAt - a.createdAt || a.address.localeCompare(b.address)
    return {
      ...journalRead,
      entries: [...journalRead.entries, ...extra.filter((e) => !own.has(e.address))].sort(byNewest),
      ...(todos.length || journalRead.todos ? { todos: [...(journalRead.todos ?? []), ...todos.filter((e) => !ownTodos.has(e.address))].sort(byNewest) } : {}),
    }
  }, [journalRead, addedSignalsHere, project, state.issues])
  const isNewEntry = useJournalNew(project?.id, tab === 'journal' && journal.state === 'ready')
  // The open entry is the URL's (Miky, 29 Nov: an entry's link opens it here), so it can be copied, reloaded and linked.
  const listedEntry = journal.state === 'ready' && entryId ? journal.entries.find((e) => e.d === entryId) : undefined
  // A To-do opens beside the Issues tab, where Scope to decide lists it (SCO-5); by its link, beside its project (ATO-4).
  const listedTodo = journal.state === 'ready' && entryId ? journal.todos?.find((e) => e.d === entryId) : undefined
  // Only where a To-do opens: a signal opened beside Insights or Risks & questions is no To-do to look up (HIGH-7).
  const lookup = useTodo(journal.state === 'ready' && entryId && (tab === 'journal' || tab === 'issues') && !listedEntry && !listedTodo ? entryId : undefined, journalAbouts, journal.state === 'ready' ? journal.todos?.map((t) => t.address).join() : undefined)
  const todo = listedTodo ?? (lookup?.state === 'found' ? lookup.entry : undefined)
  const entry = listedEntry ?? (journal.state === 'ready' ? todo : undefined)
  // Scope to decide (SCO-5): the To-dos the Journal's read holds, and the suggestions waiting on them. A person is a key
  // whose profile does not say bot; one whose profile has not arrived yet counts as one, since an agent never answers
  // a To-do here and a person's Later should not flicker back into Scope to decide while the names load.
  // A person is a key whose profile was read and does not say bot; an unknown key answers nothing, as in the agent's reader
  // (record a-suggestion-is-a-signed-statement…: "only a person answers").
  const isPerson = useCallback((key: string) => directory.personOf(key).bot === false, [directory])
  const parentGone = useMemo(() => cannotTakeIn(state.projects), [state.projects])
  // Whether a suggested project can take a To-do needs the other projects: placed once the whole read has landed.
  // Each held project's milestones (ISSU-6): Claude's suggestion into one groups as "Into 3. …", and has no Accept
  // while its project no longer lists it. A held project with none has an empty list; one not held is undefined.
  const milestonesOf = useCallback((address: string) => {
    const held = state.projects.find((p) => p.addr === address)
    return held ? (held.milestones ?? []) : undefined
  }, [state.projects])
  const scope = useScope(journal, { project: project?.addr, isPerson, parentGone, milestonesOf, projectsKnown: !partial })
  const suggested = useSuggestedSignals(project ? { id: project.id, team: project.contentFolder, address: project.addr } : undefined, notAgent)
  // An answer re-reads both: an Add moves a signal from the suggestions onto its tab.
  const rereadSignals = useCallback(async () => void (await Promise.all([suggested.reread(), added.reread()])), [suggested.reread, added.reread])
  const suggestionActions = useSuggestionActions(project, say, rereadSignals)
  const addFound = useFoundSignalAdd(project, say, rereadSignals)
  const [findingSignal, setFindingSignal] = useState(false)
  // What the project has already, found again: added from a page, or its own Journal entry or To-do.
  const signalsHere = useMemo(
    () => new Set([...addedSignalsHere.map((s) => s.d), ...(journal.state === 'ready' ? [...journal.entries.map((e) => e.d), ...(journal.todos ?? []).map((t) => t.d)] : [])]),
    [addedSignalsHere, journal],
  )
  const projectTitle = useCallback((address: string) => state.projects.find((p) => p.addr === address)?.title, [state.projects])
  const foundIn = useCallback(
    (about: string) => {
      const issue = state.issues.find((i) => i.id === about)
      return issue ? { ref: issue.ref ?? issue.id.slice(0, 8), title: issue.title, href: href({ name: 'issue', d: issue.id, slug: issue.title }) } : undefined
    },
    [state.issues],
  )
  // The project a To-do about another file waits in, where this reader holds it: its own Issues tab, the To-do beside it.
  const elsewhereProject = (about: string): { project?: { title: string; href: string } } => {
    const projectAddr = state.issues.find((i) => i.id === about)?.projectAddr
    const other = state.projects.find((p) => p.id === about) ?? state.projects.find((p) => p.addr === projectAddr)
    return other && entryId ? { project: { title: other.title, href: href({ name: 'project', d: other.id, slug: other.title, view: 'table', tab: 'issues', entry: entryId }) } } : {}
  }
  const scopeLine = scope.state === 'ready' && todo ? [...scope.lists.decide.flatMap((g) => g.lines), ...scope.lists.later, ...scope.lists.not].find((l) => l.todo.d === todo.d) : undefined
  const todoPlace = todo ? (scopeLine?.place ?? scopePlaceOf(todo, isPerson)) : undefined
  const openEntry = (next: string | undefined) => project && go({ name: 'project', d: project.id, slug: project.title, view, tab: 'journal', ...(next ? { entry: next } : {}) })
  // A signal on Insights or Risks & questions opens beside the list by its link, as a Journal entry does; again closes it.
  const openSignal = (on: ProjectTab, d: string | undefined) =>
    project && go({ name: 'project', d: project.id, slug: project.title, view, tab: on, ...(d && d !== entryId ? { entry: d } : {}) })
  // Accept, ✕, a status, a replacement, an entry written by hand (THE-27): each read back by the Journal's next read.
  const journalActions = useJournalActions(say, journal.retry, journal)
  // A person's answer to a To-do (SCO-6), signed as them and read back by the Journal's next read; none on a deleted
  // or archived project, where nothing is written. In our workspace only a person answers, and Ship is a person's app.
  // Make it an issue (SCO-7): a To-do converts in place, signed as you, and the panel then says where it went. A To-do
  // being converted, or turned back, waits as an answered one does, until the reads that show it have landed.
  const [converting, setConverting] = useState<ReadonlySet<string>>(new Set())
  const holdConvert = (address: string, on: boolean) =>
    setConverting((held) => {
      const next = new Set(held)
      if (on) next.add(address)
      else next.delete(address)
      return next
    })
  // The To-do a New project… was opened for: the project is made, then the To-do becomes its first issue (story 7b).
  const [newProjectFor, setNewProjectFor] = useState<{ line: ScopeLine; title?: string } | null>(null)
  // The project made for a To-do here, so the panel says it is new ("…, a new project", story 7b).
  const [madeProject, setMadeProject] = useState<string>()
  const unfinishedProject = useUnfinished('Project')
  // Later, Not doing, Done or Put back on a To-do added from a page: the project's answer beside its add (§6.14).
  const answerAdded = async (line: ScopeLine, status: string) => {
    if (!project) return
    holdConvert(line.todo.address, true)
    try {
      const written = await addedTodoWrites.answer(project, line.todo.d, status)
      if (!written.ok) return say(written.reason, 'error')
      await added.reread()
    } finally {
      holdConvert(line.todo.address, false)
    }
  }
  const convert = async (line: ScopeLine, target: Project, milestone = ''): Promise<boolean> => {
    holdConvert(line.todo.address, true)
    try {
      // A To-do added from a page is never converted: a new issue lists it, and the To-do stays as it was (HIGH-7).
      const fromPage = !!line.todo.source?.added
      const made = fromPage
        ? await addedTodoWrites.makeIssue(target, state, { d: line.todo.d, title: line.todo.title, author: line.todo.author }, milestone)
        : await makeTodoAnIssue(line.todo, target, state, issueAnswerOf(line, target, milestone), milestone)
      if (!made.ok) {
        say(made.reason, 'error')
        // An issue was made but not finished: read it now, so the page shows it and Make it an issue is not offered twice.
        if (fromPage && 'addr' in made && made.addr) await Promise.all([refresh([target.contentFolder]), added.reread()])
        return false
      }
      if (fromPage) {
        say(`Made it an issue in ${target.title}.`)
        await refresh([target.contentFolder])
        await added.reread()
        return true
      }
      // The issue lists under its project at once, and Scope to decide drops it: both reads land before the buttons free.
      await refresh([line.todo.team])
      journal.retry()
      return true
    } finally {
      holdConvert(line.todo.address, false)
    }
  }
  // The team's projects an issue may go to (the issue page's Project picker, limited to the team: a convert never
  // changes a file's team): none archived or deleted, and no "No project".
  const teamProjects = useMemo(
    () =>
      project
        ? state.projects.filter((p) => p.contentFolder === project.contentFolder && !p.deleted && !archives?.ofProject(p.addr)).map((p) => ({ value: p.addr, label: p.title }))
        : [],
    [project, state.projects, archives],
  )
  // A project's milestones as its plan numbers them (ISSU-6): the Make it an issue picker's options, and the names
  // Scope to decide gives a suggestion into one ("Into 3. …").
  const milestoneOptions = useCallback(
    (address: string) => (state.projects.find((p) => p.addr === address)?.milestones ?? []).map((m) => ({ value: m.id, label: `${m.number}. ${m.name}` })),
    [state.projects],
  )
  const milestoneLabel = useCallback(
    // A project not read yet says nothing of its milestones: "one of its milestones", never "removed since" (ISSU-6).
    (address: string, id: string) =>
      state.projects.some((p) => p.addr === address) ? milestoneOptions(address).find((m) => m.value === id)?.label : 'one of its milestones',
    [milestoneOptions, state.projects],
  )
  // Accept and Accept all (SCO-8): each line where its suggestion says, one signed answer per To-do, in turn; the lines
  // wait until Ship and the Journal have read them back, once, after the last. A line that fails is said, with how many
  // landed before it.
  // One Accept at a time, and what earlier ones made (refs, follow-up projects) counted until Ship reads it back, so a
  // second Accept pressed before then never numbers the same ref or makes a second project of one name.
  const acceptQueue = useRef<Promise<void>>(Promise.resolve())
  const acceptEarlier = useRef<{ refs: string[]; projects: Project[] }>({ refs: [], projects: [] })
  const latestState = useRef(state)
  latestState.current = state
  const accept = (lines: ScopeLine[]) => {
    for (const line of lines) holdConvert(line.todo.address, true)
    acceptQueue.current = acceptQueue.current.then(() => acceptNow(lines)).catch(() => undefined)
  }
  const acceptNow = async (lines: ScopeLine[]) => {
    if (!project) return
    try {
      const team = project.contentFolder
      // A team this reader has not read is not guessed: a follow-up project waits for it.
      const hasState = teams?.find((t) => t.id === team)?.hasState
      const run = await acceptSuggestions(lines, {
        team: { folder: team, ...(hasState !== undefined ? { hasState } : {}) },
        visible: latestState.current,
        me,
        answered: (line) => journalActions.wrote(line.todo.address),
        earlier: acceptEarlier.current,
      })
      if (run.made.length) setMadeProject(run.made.at(-1))
      if (run.failed) {
        const title = run.failed.line.todo.title || 'Untitled To-do'
        // A group says how far it got: the reason's own "nothing was changed" is about that To-do and the ones after it.
        say(lines.length > 1 ? `${run.accepted} of ${lines.length} accepted; “${title}” and the ones after it weren’t. ${run.failed.reason.replace(', so nothing was changed', '')}` : run.failed.reason, 'error')
      }
      if (run.accepted || run.made.length) {
        await refresh([...new Set([team, ...lines.map((l) => l.todo.team)])])
        journal.retry()
      }
    } finally {
      for (const line of lines) holdConvert(line.todo.address, false)
    }
  }
  // Someone outside a private team answers no To-do on its front: answering one is the members' (PRI-7).
  const todoAnswers: TodoAnswers | undefined =
    project && !project.deleted && !archives?.ofProject(project.addr) && !outsideOf(teams, yours, project.contentFolder)
      ? {
          answer: (line, move) => {
            const { status, answers } = moveOf(line, move)
            // A To-do added from a page is answered on this project, beside its add; the To-do is not changed (HIGH-7).
            if (line.todo.source?.added) return void answerAdded(line, status)
            void journalActions.setStatus(line.todo, status, undefined, answers)
          },
          accept: (lines) => void accept(lines),
          busy: (address) => journalActions.answering.has(address) || converting.has(address),
          issue: {
            here: { addr: project.addr, title: project.title },
            projects: teamProjects,
            milestones: milestoneOptions,
            make: (line, addr, milestone) => {
              const target = state.projects.find((p) => p.addr === addr)
              if (target) void convert(line, target, milestone)
            },
            makeInNew: (line, title) => setNewProjectFor({ line, ...(title ? { title } : {}) }),
          },
        }
      : undefined
  // A To-do made an issue since (SCO-7, story 7): where it went, with Undo, which turns it back with the status it had.
  const madeAnIssue =
    lookup?.state === 'converted'
      ? {
          title: lookup.title,
          ...(lookup.ref ? { ref: lookup.ref } : {}),
          ...(lookup.project ? { project: projectTitle(lookup.project) ?? 'a project you can’t see' } : {}),
          ...(lookup.project && lookup.project === madeProject ? { newProject: true } : {}),
          issueHref: href({ name: 'issue', d: lookup.d, slug: lookup.title }),
          ...(lookup.by && lookup.at ? { by: lookup.by === me ? 'you' : directory.nameOf(lookup.by), at: lookup.at } : {}),
        }
      : undefined
  const undoConvert =
    lookup?.state === 'converted' && todoAnswers
      ? async () => {
          holdConvert(lookup.issue, true)
          try {
            const back = await turnBackIntoTodo({ d: lookup.d, team: lookup.team, issue: lookup.issue })
            if (!back.ok) return say(back.reason, 'error')
            await refresh([lookup.team])
            journal.retry()
          } finally {
            holdConvert(lookup.issue, false)
          }
        }
      : undefined
  // An added To-do made an issue (HIGH-7): where it went, as for Ship's own (story 7). Undo deletes the issue that lists
  // it, which brings the To-do back to Scope to decide; the To-do itself was never changed.
  const madeFromPage = (() => {
    if (tab !== 'issues' || !entryId || todo) return undefined
    const signal = addedSignalsHere.find((s) => s.d === entryId && s.tab === 'issues')
    const issue = signal && state.issues.find((i) => !i.deleted && signal.usedBy.some((use) => use.issue === i.addr && use.team === i.folder))
    if (!signal || !issue) return undefined
    const into = state.projects.find((p) => p.addr === issue.projectAddr)
    return {
      issue,
      made: {
        title: signal.title,
        ...(issue.ref ? { ref: issue.ref } : {}),
        ...(into ? { project: into.title } : {}),
        issueHref: href({ name: 'issue', d: issue.id, slug: issue.title }),
      },
    }
  })()
  const undoMadeFromPage = madeFromPage
    ? async () => {
        holdConvert(madeFromPage.issue.addr, true)
        try {
          const gone = await deleteIssue(madeFromPage.issue)
          if (!gone.ok) return say(gone.reason, 'error')
          await Promise.all([refresh([madeFromPage.issue.folder]), added.reread()])
        } finally {
          holdConvert(madeFromPage.issue.addr, false)
        }
      }
    : undefined
  // Where the opened To-do stands, with its answers: a person's Done reads Done, with Undo (story 5).
  const todoShown =
    todo && todoPlace
      ? todoStanding(scopeLine ?? { todo, place: todoPlace }, {
          project: project?.addr ?? '',
          projectTitle,
          milestoneLabel,
          foundIn,
          nameOf: directory.nameOf,
          pending: scope.state !== 'ready',
          ...(todoAnswers ? { answers: todoAnswers } : {}),
        })
      : undefined
  // An entry opened beside the Journal takes the comments' place: while it is open they are not on screen, so not seen.
  // So does a signal opened beside its tab, added or waiting (HIGH-7).
  const signalOpen =
    !!entryId &&
    (tab === 'insights' || tab === 'risks' || (tab === 'journal' && !entry)) &&
    (addedSignalsHere.some((s) => s.d === entryId && s.tab === tab) || (suggested.state === 'ready' && suggested.signals.some((s) => s.d === entryId && s.tab === tab)))
  const commentsShown = side.comments.shown && !signalOpen && !(entry && tab === 'journal') && !(entryId && tab === 'issues' && (todo || lookup?.state === 'elsewhere' || lookup?.state === 'unreadable' || lookup?.state === 'converted'))
  const [shownThreads, onThreadShown] = useShownThreads()
  const drawn = useMemo(() => newestDrawn(conversations, shownThreads), [conversations, shownThreads])
  // Only while the column is shown, where the feed is drawn: hidden, nothing is read (66b31c4b, Miky 2026-10-06).
  // Nor while its conversations are on the way (APP-5): with none drawn, the mark would be the clock's.
  const streams = useMemo(() => (commentsShown && held.all ? [channelContext(record), fileContext(project?.addr)] : []), [record, project, commentsShown, held.all])
  useMarkRead(streams, drawn.rootsAt)
  useMarkRead(commentsShown ? shownThreads.map(threadContext) : [], drawn.repliesAt)
  const threads = useMemo(
    () => conversations.map((c) => threadFor(c, directory, project ? { value: project.description, format: project.descriptionFormat } : undefined, project?.addr, state.edits, state.attachments, state.urgent, state.parts, state.embeds)),
    [conversations, directory, project],
  )
  /* The divider in the feed (CRO-13). A root about the project — its own `a`
     tag names it — answers to the project's marker; a root with no `a` is the
     record channel's chat and answers to that channel's. `ownConversations`
     already dropped roots about any other file, so those are the only two
     cases. */
  const merged = useMergedReadState()
  const judges = useFeedJudges(project ? { addr: project.addr, createdAt: project.createdAt } : undefined, channelContext(record))
  // History, folded on every visit and read only while open (Miky, 2026-11-10): the open itself reads no older change.
  const history = useHistoryFold(project?.addr)
  const everyChange = history.changes
  const verdictAt = useMemo(() => {
    if (!judges.file) return () => undefined
    const aboutProject = new Set(conversations.filter((c) => project && (state.anchors[c.root.id] ?? []).includes(project.addr)).map((c) => c.id))
    return (frontier: Readonly<Record<string, number>>) => unreadByThread(conversations, frontier, (conversation) => (aboutProject.has(conversation.id) ? judges.file : judges.channel))
  }, [judges, project, conversations, state.anchors])
  // Judged against the frontier this visit opened on, so the divider outlives the page's own marks (99557309).
  const { unread, stillUnread } = useNewSince(project?.addr, merged, verdictAt)
  const people = useMemo(() => pickerPeople(state, directory), [state, directory])
  /*
    What somebody placed under this project from another app — RFC 0.5 §10.7.

    Read from the project's content Folder, which is where a file placed
    "under" it lives: Peek starts a topic under a project inside the Folder the
    person is looking at, and that Folder lists the project. Not the fold — the
    fold is Ship's kinds, and these are by definition not.
  */
  // The Folder that lists the project, which is not its record's for a project
  // a retired `folder` change once pointed at a team (MAN-5) or one moved since
  // (FOL-7). The record's own Folder until the listings are read.
  const team = project && teams ? placedIn({ addr: project.addr, folder: project.contentFolder }, teams)[0] : undefined
  const listedIn = team?.id
  const related = useRelated(listedIn ?? project?.contentFolder, project?.addr)
  const topics = useFileTopics(project?.id)
  const shownRelated = useMemo(() => withoutTopics(related, topics.state), [related, topics.state])
  /* What `[` offers here (PEE-21): this project's messages; the Folder that
     lists it, then the files you read recently. The project is never offered. */
  useReferencePage({ address: project?.addr, folder: typeof related === 'object' ? related.all : undefined, readState: merged })

  /*
    Number the issues Ship has not numbered yet.

    An issue created through the manifest by another app arrives with no display
    key, because only Ship can compute one — it is the project title plus a count
    of the siblings, which a consumer cannot see. Ship is the only participant
    that can, so Ship does it, here, where the siblings are known. The issues
    list spans projects and has no answer.

    Signed in only: a change event has to be signed by somebody, and the
    anonymous reader key would be publishing under an identity that is not a
    person. A reader without an account sees the dash, which is honest.

    `attempted` stops the five-second poll from re-firing while the writes are in
    flight — the state it reads has not refreshed yet, so without it every tick
    would queue the same batch again.
  */
  const attempted = useRef(new Set<string>())
  useEffect(() => {
    if (!project || !signedIn()) return
    const missing = issues.filter((row) => !row.ref && !attempted.current.has(row.addr))
    if (missing.length === 0) return
    for (const row of missing) attempted.current.add(row.addr)
    void assignMissingRefs(project, state).then(() => refresh())
  }, [project, issues, state, refresh])

  // Its History from every change to it once History is open (where projects are read by their fields); until then,
  // and for "Edited", the load's current ones. A History read that failed (`null`) shows what the load holds rather
  // than stay pending. Folded once per read, not on every render.
  const ownChanges = useMemo(
    () => (project && state.texts !== undefined ? withChangesOf(project, state, everyChange ?? undefined) : state),
    [project, state, everyChange],
  )

  // After every hook: a link followed before its project is held draws this, then the page, with the same hooks.
  // A project you cannot read and one that is not there read the same, so the link says neither which nor its title (ALO-5).
  if (!project) return <NoAccessNotice what="project" />
  // A deleted project reached by navigating is held by its newest change only (ALO-5): its first title would show until the rest lands.
  if (project.deleted && state.texts && !state.texts.includes(project.addr)) return <PageSkeleton shape="project" />

  /*
    In a private team (PRI-7): the header says who sees it, "Everyone" on the front or "Leadership only" inside. Someone
    outside, on the front, files issues and comments; the project's title, text, fields, milestones, Journal and ⋯ are
    its members'.

    why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/on-a-private-teams-front-anyone-adds-and-only-its-members-change.md
  */
  const room = privateRoomOf(teams, project.contentFolder)
  const outsideTeam = outsideOf(teams, yours, project.contentFolder)
  const outsideReason = outsideTeam && `Only ${outsideTeam.name ?? 'its team'} changes this project`
  const suggestedProps = {
    nameOf: directory.nameOf,
    pictureOf: (key: string) => directory.personOf(key)?.picture,
    isBot: (key: string) => directory.personOf(key)?.bot === true,
    busy: suggestionActions.busy,
    onAdd: suggestionActions.add,
    onDecline: suggestionActions.decline,
    ...(outsideReason ? { readOnlyReason: outsideReason } : {}),
  }
  // A suggested Decision or Update waits in place in the Journal, a To-do in Scope to decide (Miky, 10 Dec).
  // Nothing waits on an archived or deleted project: nothing is written to it (Decided 2026-10-17).
  // What waits, less what was answered here and its read has not caught up with yet.
  const waitingSignals = suggested.state === 'ready' ? suggested.signals.filter((s) => !suggestionActions.gone.has(s.suggestion.id)) : []
  // The signal open beside Insights or Risks & questions: an added one, else one still waiting there.
  // On the Journal, an added one is among its entries; a suggested Decision or Update opens here.
  const openedSignal = ((): { entry: JournalEntry; waiting?: SuggestedSignal } | undefined => {
    if (!entryId || (tab !== 'insights' && tab !== 'risks' && tab !== 'journal')) return undefined
    const addedOne = addedSignalsHere.find((s) => s.d === entryId && s.tab === tab)
    if (addedOne) return { entry: entryOfAdded(addedOne, project.id) }
    const waiting = waitingSignals.find((s) => s.d === entryId && s.tab === tab)
    return waiting ? { entry: entryOfSuggested(waiting, project.id), waiting } : undefined
  })()
  const waitingRows = (on: 'journal' | 'issues'): WaitingRow[] =>
    !(deleted || archive)
      ? waitingSignals
          .filter((s) => s.tab === on)
          .map((s) => ({
            key: s.suggestion.id,
            at: Math.floor(s.at / 1000),
            row: <SuggestedRow signal={s} {...suggestedProps} {...(on === 'journal' ? { onOpen: () => openSignal('journal', s.d), selected: s.d === entryId } : {})} />,
          }))
      : []

  const progress = progressOf(issues)
  const set = (field: 'title' | 'description' | 'status' | 'lead', value: string, note: string, contentFormat?: string) => act(note, () => setProjectField(project, field, value, note, contentFormat), say, refresh)
  // Its own archive, which the ⋯ toggles; and the one the page shows, which may be its team's (FOL-46).
  const own = ownArchive(project, state.activity)
  const archive = archives.ofProject(project.addr)
  // The notice's Unarchive waits for the answer.
  const unarchive = () =>
    act('Unarchive', () => archiveProject(project, false), say, refresh).then((ok) => {
      if (ok) say('Project restored')
    })
  // Where projects are read by their fields (ALO-5): saves merge, and the text waits until it is read.
  const byFields = state.texts !== undefined
  // Drawn from the copy, the copy's text shows and waits for the relay's before it can be edited (SPD-5).
  const textPending = fromCopy || (byFields && !state.texts!.includes(project.addr))
  const deleted = project.deleted
  // Where the load already holds every change (no fields read), History needs no read of its own and stays open.
  const historyFold = byFields
    ? { open: history.open, onOpenChange: history.setOpen, pending: history.open && everyChange === undefined }
    : undefined

  return (
    <BoxReadersContext.Provider value={readers}>
      <ProjectView
        // When it last changed, over the page (ONE-6, step 4a).
        edited={editedFor(project.addr, ownChanges, directory, { at: project.createdAt, by: project.author })}
        archivedNotice={
          deleted ? (
            // A link to a deleted project still opens it: who deleted it, and Restore (SPEC §6.5).
            <DeletedNotice
              by={deleted.by === me ? 'You' : directory.nameOf(deleted.by)}
              when={day(deleted.at)}
              onRestore={() =>
                act('Restore', () => setProjectDeleted(project, false), say, refresh).then((ok) => {
                  if (ok) say('Project restored')
                })
              }
            />
          ) : (
            archive && (
              <ArchivedNotice
                {...archivedNoticeOf(archive, directory.nameOf)}
                onUnarchive={unarchive}
                {...(archive.with?.id ? { onOpenParent: () => go({ name: 'folder', id: archive.with!.id! }) } : {})}
              />
            )
          )
        }
        // Archived, its own fields stay shut until it is unarchived (SHI-36), and it takes no comment or reaction (Decided 2026-10-17).
        // Deleted, the same until it is restored.
        lockedReason={deleted ? 'Restore to edit' : (lockedReason(archive) ?? outsideReason)}
        {...(room ? { readers: readsLabel(room.team.name, room.front) } : {})}
        commentsClosed={deleted ? 'This project is deleted.' : archivedLine(archive)}
        members={
          <Members
            key={project.addr}
            members={judges.members}
            me={me}
            people={people}
            nameOf={directory.nameOf}
            personOf={directory.personOf}
            standing={directory.standing}
            roles={[{ pubkey: project.author, role: 'Author' }, ...(project.lead ? [{ pubkey: project.lead, role: 'Lead' }] : [])]}
            // Membership is per file: leaving the project leaves its issues as they are (Miky, 2026-10-06).
            note="Your issues here still notify you."
            // Someone outside a private team joins nothing on its front: its membership is the members' (PRI-7).
            {...(outsideReason ? { readOnlyReason: outsideReason } : {})}
            {...membershipActions({ kind: 'project', project }, project.title, directory.nameOf, say, async () => {
              await Promise.all([judges.reload(), refresh([project.contentFolder])])
              history.again()
            })}
          />
        }
        crumbs={{ projectsHref: href({ name: 'projects' }), title: project.title }}
        // Its team, the one chip after the trail (Katerina, 18 November, D7), named as the sidebar names it.
        // In a private team, the team whose room holds it, front or inside: its chip says who reads it and opens the team (PRI-17).
        {...(room ? { team: { id: room.team.id, name: room.team.name ?? room.team.id } } : team ? { team: { id: team.id, name: team.name ?? team.id } } : {})}
        header={{
          title: project.title,
          description: project.description,
          descriptionFormat: project.descriptionFormat,
          nameOf: directory.nameOf,
          archived: !!archive,
          onRename: (value) => set('title', value, 'Rename'),
          summary: project.summary,
          // A refusal is said under the field, with your text still in it — not in a toast (SUM-4).
          onSummarize: (value) => actInField('Summary', () => setProjectField(project, 'summary', value, 'Summary'), refresh),
          onDescribe: async (value, contentFormat, left, from) => {
            // A block both of you changed asks, nothing saved (§13.3): the editor holds it, with their words.
            let asks: DocumentAsks | undefined
            const ok = await act(
              'Description',
              async () => {
                const result = await setProjectField(project, 'description', value, 'Description', contentFormat, from)
                if ('asks' in result) asks = result.asks
                return asks ? { ok: true } : result
              },
              sayOnceLeft(say, project.title || 'Untitled project', left),
              refresh,
            )
            return asks ?? ok
          },
          merges: byFields,
          textPending,
          // Whoever a save names anew is added to the project, as the Add button does (WBD-7).
          onMention: (people) => addMentioned({ kind: 'project', project }, people, me),
          // The profile's name only: with none the line says "Someone", as Leaf's does, never a shortened key.
          descriptionBy: project.fields.description && project.fields.description.by !== me ? (directory.profileOf(project.fields.description.by)?.name ?? null) : null,
        }}
        // Nothing new under an archived project, its team's archive included, until it is unarchived (Decided 2026-10-23).
        {...(archive ? {} : { onAddIssue: () => (newIn.set(''), setDialog('issue')) })}
        tab={tab}
        onTab={(next) => go({ name: 'project', d: project.id, slug: project.title, view, tab: next })}
        comments={side.comments}
        overview={side.overview}
        journal={
          <ProjectJournal
            read={journal}
            onRetry={journal.retry}
            isNew={isNewEntry}
            openAddress={entry?.address}
            onOpen={(e) => openEntry(e.d === entryId ? undefined : e.d)}
            nameOf={directory.nameOf}
            pictureOf={(key) => directory.personOf(key)?.picture}
            isBot={(key) => directory.personOf(key)?.bot === true}
            authorOf={(key) => authorOf(directory, key)}
            waiting={waitingRows('journal')}
            // The Decisions and Updates added from Leaf pages are read apart: a failed read says so, never reads as none.
            {...(added.state === 'error' ? { notice: <EmptyState scope="section" message="Couldn’t load what was added from Leaf." action={{ label: 'Try again', onClick: () => void added.reread() }} /> } : {})}
            // Archived or deleted, nothing is written to its Journal, as nothing is commented (Decided 2026-10-17).
            {...(deleted || archive || outsideReason
              ? {}
              : {
                  onAnswer: journalActions.onAnswer,
                  answering: journalActions.answering,
                  box: <LazyJournalBox onWrite={(written) => journalActions.write({ ...written, team: project.contentFolder, about: project.id })} />,
                })}
          />
        }
        journalNew={tab !== 'journal' && journal.state === 'ready' && journal.entries.some(isNewEntry)}
        {...(!(deleted || archive)
          ? {
              suggestedOn: (on: ProjectTab) => waitingSignals.some((s) => s.tab === on),
              // Only where this reader may change the project, as Add on a suggestion is.
              ...(outsideReason ? {} : { onAddSignal: () => setFindingSignal(true) }),
              suggested: (on: ProjectTab) =>
                suggested.state === 'loading' ? (
                  <SkeletonList rows={2} />
                ) : suggested.state === 'error' ? (
                  <EmptyState scope="section" message="Couldn’t load the suggestions." action={{ label: 'Try again', onClick: () => void suggested.reread() }} />
                ) : waitingSignals.some((s) => s.tab === on) || addedSignalsHere.some((s) => s.tab === on) ? (
                  // Waiting first, then what was added, grouped by word (HIGH-7); each opens beside the list.
                  <>
                    <NewlySuggested signals={waitingSignals.filter((s) => s.tab === on)} {...suggestedProps} onOpen={(s) => openSignal(on, s.d)} openId={entryId} />
                    {(on === 'insights' || on === 'risks') && added.state === 'error' && (
                      <EmptyState scope="section" message="Couldn’t load what was added." action={{ label: 'Try again', onClick: () => void added.reread() }} />
                    )}
                    {(on === 'insights' || on === 'risks') && (
                      <AddedSignals tab={on} signals={addedSignalsHere.filter((s) => s.tab === on)} {...(entryId ? { openId: entryId } : {})} onOpen={(s) => openSignal(on, s.d)} nameOf={suggestedProps.nameOf} pictureOf={suggestedProps.pictureOf} isBot={suggestedProps.isBot} />
                    )}
                  </>
                ) : added.state === 'loading' ? (
                  <SkeletonList rows={2} />
                ) : added.state === 'error' ? (
                  <EmptyState scope="section" message={on === 'insights' ? 'Couldn’t load the insights.' : 'Couldn’t load the risks and questions.'} action={{ label: 'Try again', onClick: () => void added.reread() }} />
                ) : (
                  // Both tabs stay on every project, with this line when nothing is there (Miky, 10 Dec, HIGH-7 kickoff).
                  <EmptyState scope="section" message={on === 'insights' ? 'No insights yet.' : 'No risks or questions yet.'} />
                ),
            }
          : {})}
        scope={
          <ScopeToDecide
            read={scope}
            suggestedCount={waitingRows('issues').length}
            suggested={waitingRows('issues').map((w) => (
              <div key={w.key}>{w.row}</div>
            ))}
            {...(entryId ? { openId: entryId } : {})}
            hrefOf={(d) => href({ name: 'project', d: project.id, slug: project.title, view, tab: 'issues', entry: d })}
            foundIn={foundIn}
            projectTitle={projectTitle}
            milestoneLabel={milestoneLabel}
            {...(todoAnswers ? { answers: todoAnswers } : {})}
          />
        }
        entryColumn={
          tab === 'issues' && entryId ? (
            todo ? (
              // A To-do opened beside Scope to decide (SCO-5): where it stands in place of a status, with its answers (SCO-6).
              <JournalEntryColumn
                entry={todo}
                state={state}
                directory={directory}
                say={say}
                refresh={refresh}
                onClose={() => go({ name: 'project', d: project.id, slug: project.title, view, tab: 'issues' })}
                {...(todoShown ? { todo: todoShown } : {})}
              />
            ) : madeFromPage ? (
              <TodoMadeAnIssue
                made={madeFromPage.made}
                busy={converting.has(madeFromPage.issue.addr)}
                onClose={() => go({ name: 'project', d: project.id, slug: project.title, view, tab: 'issues' })}
                {...(undoMadeFromPage && !(deleted || archive) ? { onUndo: () => void undoMadeFromPage() } : {})}
              />
            ) : madeAnIssue && lookup?.state === 'converted' ? (
              <TodoMadeAnIssue
                made={madeAnIssue}
                busy={converting.has(lookup.issue)}
                onClose={() => go({ name: 'project', d: project.id, slug: project.title, view, tab: 'issues' })}
                {...(undoConvert ? { onUndo: () => void undoConvert() } : {})}
              />
            ) : lookup?.state === 'elsewhere' || lookup?.state === 'unreadable' ? (
              <TodoNotPlaced
                nameOf={directory.nameOf}
                onClose={() => go({ name: 'project', d: project.id, slug: project.title, view, tab: 'issues' })}
                {...(lookup.state === 'elsewhere' ? { elsewhere: { ...lookup, ...elsewhereProject(lookup.about) } } : {})}
              />
            ) : undefined
          ) : (tab === 'insights' || tab === 'risks' || (tab === 'journal' && !entry)) && openedSignal ? (
            // An added or suggested signal beside its tab (HIGH-7): its words, its page, and Add and ✕ while it waits.
            <JournalEntryColumn
              entry={openedSignal.entry}
              state={state}
              directory={directory}
              say={say}
              refresh={refresh}
              onClose={() => openSignal(tab, undefined)}
              {...(openedSignal.waiting && !(deleted || archive)
                ? {
                    signalAnswer: {
                      busy: suggestionActions.busy.has(openedSignal.waiting.suggestion.id),
                      ...(outsideReason ? { readOnlyReason: outsideReason } : {}),
                      onAdd: () => suggestionActions.add(openedSignal.waiting!),
                      onDecline: () => suggestionActions.decline(openedSignal.waiting!),
                    },
                  }
                : {})}
            />
          ) : entry && tab === 'journal' ? (
            <JournalEntryColumn
              entry={entry}
              entries={journal.state === 'ready' ? journal.entries : []}
              hrefOf={(other) => href({ name: 'project', d: project.id, slug: project.title, view, tab: 'journal', entry: other.d })}
              {...(deleted || archive || outsideReason || entry.word === 'todo' ? {} : { actions: journalActions })}
              // A To-do reached on the Journal tab reads as it does beside Scope to decide: its notice, never a status word.
              {...(entry.word === 'todo' && todoShown ? { todo: todoShown } : {})}
              state={state}
              directory={directory}
              say={say}
              refresh={refresh}
              onClose={() => openEntry(undefined)}
              people={people}
            />
          ) : undefined
        }
        view={view}
        onView={(next) => go({ name: 'project', d: project.id, slug: project.title, view: next, tab })}
        issues={issues}
        {...(plan ? { plan } : {})}
        {...(archive || outsideReason ? {} : { onAddIssueIn: (milestone: string) => (newIn.set(milestone), setDialog('issue')) })}
        issueStatuses={issueStatuses()}
        hrefFor={hrefForIssue}
        related={shownRelated}
        topics={<FileTopicsOf topics={topics} say={say} />}
        milestones={
          <MilestonesSection
            milestones={project.milestones ?? []}
            plan={plan || undefined}
            // Nothing is written under an archived or deleted project, as "+" on its Issues tab is not (Decided 2026-10-23).
            {...(archive || deleted || outsideReason
              ? {}
              : {
                  edits: {
                    onAdd: (name, note) => act('Add milestone', () => milestoneWrites.add(project, name, note), say, refresh),
                    onEdit: (id, name, note) => act('Edit milestone', () => milestoneWrites.edit(project, id, name, note), say, refresh),
                    onMove: (id, after) => act('Move milestone', () => milestoneWrites.move(project, id, after), say, refresh),
                    onRemove: (id) => act('Remove milestone', () => milestoneWrites.remove(project, id), say, refresh),
                    onRestore: (id) =>
                      act('Undo remove milestone', () => milestoneWrites.restore(project, id), say, refresh, () => 'Couldn’t put the milestone back. Its issues are under No milestone.'),
                  },
                })}
          />
        }
        threads={threads}
        conversationsLoading={!held.folders}
        mentionsLoading={!held.all}
        unread={unread}
        stillUnread={stillUnread}
        onThreadShown={onThreadShown}
        onStartConversation={async (body, files, picks, blockId) => {
          // The project's own Folder (workFolder), written into and then re-read.
          let folder: string
          try {
            folder = workFolder(project)
          } catch (error) {
            return error instanceof Error ? error.message : String(error)
          }
          // Each conversation write answers the relay's refusal as it came; the kit says it in the shared words (ONE-4).
          return answerOf(() => startConversation({ folder, about: project.addr, body, blockId, files, urgent: picks?.urgent, embeds: picks?.embeds }), () => refresh([folder]))
        }}
        onCopyBlockLink={(link) => void copyText(link, 'Link copied', 'Copy this link:', say)}
        onReply={(threadId, body, files, picks) => {
          const conversation = conversations.find((c) => c.id === threadId)
          if (!conversation) return Promise.resolve('That conversation is no longer on this page.')
          // The reply goes to the thread's own Folder, which need not be the project's.
          return answerOf(() => reply(conversation, project.contentFolder, body, files, picks?.urgent, picks?.embeds), () => refresh([conversation.root.folder || project.contentFolder]))
        }}
        activity={activity.items}
        activityTruncated={activity.truncated}
        // Its own changes, as an issue's, in the project's words (pages/history.ts).
        history={historyFor(project.addr, ownChanges, directory, projectStatuses())}
        historyFold={historyFold}
        /* A reply in Activity goes to the thread's own Folder, never this
           project's — CON-9. Refused when the thread's root carries no `h`,
           because filing somebody else's reply here is the wrong guess. */
        about={project.addr}
        /*
          A reaction, published then re-read — CON-2.

          `mine` is the id of the viewer's own reaction when they have one, so
          the same gesture adds or retracts. The retraction targets the
          reaction's own event, never the message: a kind:5 naming the message
          would be asking the relay to delete somebody's comment.
        */
        /*
          No `refresh`: a reaction is a kind:7 and is not in the fold, so a
          workspace re-read would spend 38 bridge requests to learn nothing.
          The reaction surface re-reads its own query instead — one request.
        */
        onReact={(messageId, emoji, mine) => reactTo(acting, messageId, emoji, mine)}
        // A resolve is a kind:9101, re-read with the reactions, so no workspace re-read either (ONE-8).
        onResolve={(threadId, resolved, note) => resolveAnswer(acting, threadId, resolved, note, say)}
        /*
          Deleting a comment — CON-3.

          `refresh` here, unlike `onReact`: a comment IS in the fold, so the
          workspace has to be re-read for it to leave the page. The relay stops
          returning a deleted event, so the next read simply does not contain
          it and nothing folds a tombstone.

          No author check. The relay accepts a kind:5 from the target's author
          or from the NIP-OA owner of an authoring agent, and no client can
          evaluate the second half — so the control is offered and the refusal
          is reported (SPEC §6.5, corrected 2026-09-06), in the shared words.
          A refusal answers false, which keeps the confirm dialog open behind
          the banner.
        */
        onDeleteMessage={(messageId) => {
          const folder = folderOfMessage(acting, messageId)
          return deleteAnswer(() => deleteMessage(messageId), say, () => refreshAfter(state, folder, refresh, rereadElsewhere))
        }}
        /*
          Editing a comment — CON-4.

          **The message's OWN Folder, never this page's.** An edit is
          channel-scoped (40003 is in `requires_h_channel_scope`), and a message
          read from elsewhere belongs to a different file — publishing it under
          this surface's Folder would be refused, or worse, accepted into the
          wrong channel. So the Folder is looked up from the message, the same
          rule a reply keeps.

          `refresh` because an edit IS in the read: `edits.ts` folds it beside
          the fold, so the new text arrives on the next workspace read rather
          than being patched in locally.

          No author check. The relay takes an edit from the target's effective
          author or the NIP-OA owner of an authoring agent, and no client can
          evaluate the second half — same reasoning as the deletion above.
        */
        onEditMessage={(messageId, body, removeCard, files, dropped) => {
          const folder = folderOfMessage(acting, messageId)
          if (!folder) {
            return Promise.resolve('That message has no team to publish an edit into.')
          }
          return answerOf(() => editMessage(folder, messageId, body, cardEditOf(acting, messageId, removeCard, dropped), files), () => refreshAfter(state, folder, refresh, rereadElsewhere))
        }}
        fields={{
          // An older writer's `active` or `done` reads as the status it meant, as on Projects (SHIPS-7).
          status: picks.valueOf('status', projectStatus(project.status).value),
          // Each with its colour, so the picker draws the status's shape (ONE-6, step 4b).
          statuses: unlistedFirst(picks.valueOf('status', projectStatus(project.status).value), projectStatuses()),
          onStatusChange: (value) => picks.pick('status', value, projectStatus(project.status).value),
          lead: picks.valueOf('lead', project.lead ?? ''),
          // A lead is a person, never an agent (NOA-6); one already set as lead is still drawn, and not offered again.
          people: peopleOnly(people, directory.standing, picks.valueOf('lead', project.lead ?? '')),
          // PEEK-22 calls this "assignee"; the spec's tag is `lead`. Same field.
          onLeadChange: (value) => picks.pick('lead', value, project.lead ?? ''),
          note: picks.note,
          done: progress.done,
          total: progress.total,
        }}
        menu={{
          // The page never names its Folder (Katerina, 1 November); Move to Folder… is the ⋯'s first row, once there
          // are Folders to move between (FOL-7).
          ...(teams?.length ? { onMove: () => setDialog('move') } : {}),
          ...(outsideReason ? { outsideReason } : {}),
          // Archiving asks first — it hides the issues too; restoring does not need to (FOL-46).
          // The ⋯ says the project's own state: archived with its team, there is nothing here to unarchive.
          archive: own ? 'own' : archive ? 'with' : 'none',
          onArchive: () => (own ? unarchive() : setDialog('archive')),
          onDelete: () => setDialog('delete'),
          // The file's link, without the open tab or the board.
          onCopyLink: () => void copyFileLink(project.addr, project.title, say),
        }}
      />

      {findingSignal && tab !== 'overview' && !(deleted || archive) && (
        <AddSignal
          tab={tab}
          here={signalsHere}
          search={searchSignals}
          onAdd={addFound}
          // Opened, never toggled shut: the row says Added, so it shows the signal even when it is open already.
          onOpenHere={(s) => (setFindingSignal(false), go({ name: 'project', d: project.id, slug: project.title, view, tab, entry: s.d }))}
          onClose={() => setFindingSignal(false)}
        />
      )}

      {dialog === 'issue' && !archive && (
        <NewIssueDialog
          projects={[{ value: project.addr, label: project.title }]}
          project={{ addr: project.addr, title: project.title }}
          holdKey={newIssueHold}
          {...(outsideTeam ? { note: `${outsideTeam.name ?? 'Its team'} sets its status and owner.` } : {})}
          onClose={() => {
            unfinished.forget()
            newIn.set('')
            setDialog(null)
          }}
          onCreate={async (draft) => {
            const result = await createIssue(project, state, draft, unfinished.held(), newIn.value || undefined)
            if (!unfinished.landed(result, say)) return false
            await refresh([result.folder ?? project.contentFolder])
            say('Issue created')
            return true
          }}
        />
      )}

      {newProjectFor && (
        // New project… from a To-do (SCO-7, story 7b): Ship's own dialog, in this project's team only (a convert never
        // changes a file's team); made, it is Planned, and the To-do becomes its first issue. In a private team it stays
        // in the room the To-do is in, front or inside, with no "Who can see it" (PRI-7): a thing is made in one room and
        // stays there until Publish has its record.
        // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-team-has-a-front-room-and-an-inside-room.md
        <NewProjectDialog
          teams={teams
            ?.filter((t) => t.id === project.contentFolder || (!!t.front && t.front === project.contentFolder))
            .map((t) => ({ id: project.contentFolder!, name: t.name ?? 'Untitled team', hasState: t.hasState }))}
          {...(project.contentFolder ? { team: project.contentFolder } : {})}
          {...(newProjectFor.title ? { title: newProjectFor.title } : {})}
          suggestKey={(title) => suggestKey(title, takenKeys(state.projects, state.issues))}
          keyProblem={(key) => keyProblem(key, state.projects, state.issues)}
          onClose={() => {
            unfinishedProject.forget()
            setNewProjectFor(null)
          }}
          onCreate={async (draft) => {
            const result = await createProject(draft, unfinishedProject.held())
            if (!unfinishedProject.landed(result, say)) return false
            const { line } = newProjectFor
            setNewProjectFor(null)
            // The new project as numbering needs it: its address, its team and the key just written with it.
            const made = { addr: result.addr, id: result.addr.split(':')[2] ?? '', title: draft.title, key: draft.key, contentFolder: draft.team.folder, fields: {} } as unknown as Project
            setMadeProject(result.addr)
            // The panel then says where it went, "…, a new project": no second message for the same thing.
            await convert(line, made)
            return true
          }}
        />
      )}

      {dialog === 'move' && teams && <MoveProject project={project} teams={teams} say={say} onClose={() => setDialog(null)} />}

      {dialog === 'archive' && (
        <ArchiveDialog
          {...ARCHIVE_WORDS}
          title={project.title}
          what="project"
          hides={issues.length ? [`its ${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}`] : []}
          onClose={() => setDialog(null)}
          onArchive={async (resolution) => {
            const ok = await act('Archive', () => archiveProject(project, true, resolution || undefined), say, refresh)
            if (ok) say('Project archived')
            return ok
          }}
        />
      )}

      {dialog === 'delete' && (
        <ConfirmDialog
          title={`Delete “${project.title}”?`}
          confirmLabel="Delete project"
          destructive
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const result = await deleteProject(project)
            if (!result.ok) {
              say(`Delete rejected — ${result.reason}`, 'error', 'not-deleted')
              return false
            }
            say('Project deleted')
            // Nothing left to render here.
            go({ name: 'projects' })
            await refresh()
            return true
          }}
        >
          {/* Restorable, so archiving is no safer: nothing steers away from it (ALO-5, ALO-6). */}
          <p>It leaves every list and search. Its link still opens it, with Restore.</p>
        </ConfirmDialog>
      )}
    </BoxReadersContext.Provider>
  )
}
