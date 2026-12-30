/**
 * The data seam.
 *
 * Everything the UI knows about the workspace comes through here, and this is
 * the ONLY module allowed to import from ../nostr. That directory is Ship's
 * data layer — the fold, the store, the wire format — and it is vendored by
 * copy into estiva-agent, so it is never edited from the UI. If a screen needs
 * the data shaped differently, the adapter goes here, not there.
 *
 * Components import from '@/api'. A component importing '@/nostr/...' is a
 * boundary violation, whatever it does.
 */
import type { ThreadsWanted, WorkspaceEvents } from '../nostr/store'
import type { Directory } from '../nostr/profiles'
import type { ForeignObject } from '@estiva-app/interop'
import { ARTIFACT_TYPE, FILE_KINDS, RelayBusyError, addrToNaddr, naddrToAddr } from '@estiva-app/protocol'

export type { Change, Issue, Project } from '../nostr/files'
export type { Conversation, Message } from '../nostr/conversations'
export type { FolderState } from '../nostr/read'
export type { ThreadsWanted, WorkspaceEvents, WorkspaceState } from '../nostr/store'
import { holdsThreads, type ThreadsWanted as Wanted } from '../nostr/store'
export { holdsThreads }
import { foldWorkspace as foldEvents } from '../nostr/store'
import { rememberFileTeams } from '@/lib/insideLinks'
import { failedOnTheWay } from '@/lib/relayBudget'
/**
 * The workspace folded from its events, each project's and issue's team remembered before anything draws it, so a link
 * to one inside a private team carries no title (PRI-5, SPEC §7.7).
 */
export function foldWorkspace(...args: Parameters<typeof foldEvents>): ReturnType<typeof foldEvents> {
  const state = foldEvents(...args)
  rememberFileTeams([
    ...state.projects.map((project) => ({ address: project.addr, team: project.contentFolder })),
    ...[...state.issues, ...(state.deletedIssues ?? [])].map((issue) => ({ address: issue.addr, team: issue.folder })),
  ])
  return state
}
export { rememberScreen, screenAt } from '../nostr/deviceCopy'
export { useMentionsElsewhere } from './mentionsElsewhere'
export type { Directory, Profile } from '../nostr/profiles'
export { initials } from '../nostr/profiles'
export { issueStage, lookupStatus, progressOf, unlistedFirst, type VocabEntry } from '../nostr/kinds'
export { issueStatuses, projectStatus, projectStatuses } from '../nostr/statusWords'
export { conversationsAbout, eventOf } from '../nostr/conversations'
export { keyProblem, projectKeys, suggestKey, takenKeys } from '../nostr/keys'
/*
  The two lists, and the rule that separates them — SPEC §6.4, CON-7.

  `conversationsAbout` is the *union* and stays exported, because "everything
  attached to this object" is still the right question for a count of activity.
  It is the wrong question for a comment feed: it merges a thread that declared
  itself to be about the object with one that named it in passing, and the
  second attaches permanently and by accident.
*/
export { commentsOn, commentsOnForms, commentsOnAny, attachmentOf, type Attachment, type AnchorIndex } from '../nostr/references'
/* Edits, attachments and reactions — SPEC §6.6, §6.8. The folds and the
   horizon are `@estiva-app/conversation`'s (CON-5); the hook that calls them
   is the app's. */
export type EditIndex = Record<string, EditFold>
export type AttachmentIndex = Record<string, Imeta[]>
/** Target event id → its reactions, most reacted first. */
export type ReactionsByTarget = Record<string, Reaction[]>
export { REACTION_HORIZON, REACTION_EMOJI, type Reaction, type Resolution } from '@estiva-app/conversation'
export { useReactions } from './useReactions'
export { useWorkspace } from './useWorkspace'
export { useDirectory, type DirectoryView, type Person } from './useDirectory'
export { peopleIn, peopleOnly, short } from './people'
/* Read state on the relay (CRO-8). The context grammar is exported so a page
   builds ids through it rather than inventing one — the mapping is the part the
   ticket says to get right, and a wrong id is permanent in a grow-only blob.
   They are `@estiva-app/conversation`'s, as Peek's are (CON-19). */
export { channelContext, fileContext, threadContext, messageContext } from '@estiva-app/conversation'
export { markRead, flushReadState, installReadStateFlush, useMergedReadState, useOpeningReadState, READ_DWELL_MS } from './readStateSync'
import { installReadStateDiagnostic } from './readStateSync'
/* `window.__readState()` — see readStateSync.ts. Installed at module scope so it
   is there before anything asks, including on a page loaded straight from a URL. */
installReadStateDiagnostic()
export { unreadByThread } from './unreadFeed'
export { useFeedJudges, type FeedFile } from './useFeedJudges'
export {
  addMentioned,
  archiveProject,
  archiveIssue,
  archiveFolder,
  createIssue,
  createProject,
  deleteIssue,
  deleteMessage,
  editMessage,
  deleteProject,
  moveProject,
  createFolder,
  renameFolder,
  react,
  unreact,
  resolveThread,
  reply,
  assignMissingRefs,
  settleClaims,
  noteRefs,
  setIssueField,
  moveIssue,
  setMembership,
  setProjectField,
  setProjectDeleted,
  setIssueDeleted,
  readDeletedIssues,
  noteFileText,
  startConversation,
  workFolder,
  type CardEdit,
  type CreateResult,
  type Unfinished,
  type MoveResult,
  type WriteResult,
} from './writes'
export { clockProblem } from './clock'
import { copyStore, signer, store } from './store'
import { NotInCopy } from '../nostr/copyRelay'
import { artifactInLeaf, firstLoad, highlightOnItsPage, loadQuery, resolveForeign } from './foreign'
import { openFile } from '@estiva-app/interop'
import { HIGHLIGHT_KIND, HIGHLIGHT_TYPE } from './useJournal'
import { KIND } from '../nostr/kinds'
import { foldThreads, personOfFrom, type EditFold, type PersonOf, type Reaction, type Resolution, type RootState } from '@estiva-app/conversation'
import type { Imeta, SignedEvent } from '@estiva-app/protocol'

/** A busy relay, or a read that failed on the way: neither says anything of the link being opened. */
const notJudged = (error: unknown): boolean => error instanceof RelayBusyError || failedOnTheWay(error)


/**
 * Everything the reader can see: projects, issues, their changes, and the
 * conversations of the Folders `threads` names (APP-5) — unfolded, so a later
 * read can replace one Folder's part of it. Fold it with `foldWorkspace`.
 */
export function loadAllEvents(threads: (folder: string) => boolean): Promise<WorkspaceEvents> {
  return store.loadAllEvents(firstLoad('workspace'), threads)
}

/** Whether this tab keeps a copy on the device (SPD-5): signed in with Estiva ID. Without one, the relay is asked at once. */
export const keepsCopy: boolean = signer.kind === 'estiva-id'

/**
 * The workspace as the copy on the device last saw it, with the opened project or issue's own reads (SPD-5), or
 * `null` when the copy cannot answer every read the screen needs: then nothing is drawn from it.
 */
export async function loadFromCopy(
  opened: { kind: 'project' | 'issue'; d: string } | undefined,
  threads: (folder: string) => boolean,
  /** The conversations this screen asked for when last opened here (`screenAt`): read with the rest, so it is folded once (SPD-6). */
  screen?: Wanted,
): Promise<WorkspaceEvents | null> {
  if (!copyStore) return null
  performance.mark('ship-copy-read')
  let whole: WorkspaceEvents
  try {
    if (opened) await copyStore.loadOpened(opened)
    performance.mark('ship-copy-opened')
    whole = await copyStore.loadAllEvents(undefined, threads)
  } catch (reason) {
    if (reason instanceof NotInCopy) return null
    throw reason
  }
  // Without them, for whatever reason, the screen draws and asks for them as before: never lose the whole for them.
  const withScreen = screen && !holdsThreads(whole, screen) ? await readThreadsFromCopy(whole, screen).catch(() => null) : null
  performance.mark('ship-copy-ready')
  return withScreen ?? whole
}

/** `previous` with the conversations a screen draws, from the copy on the device, or `null` when it does not hold them (SPD-5). */
export async function readThreadsFromCopy(previous: WorkspaceEvents, wanted: ThreadsWanted): Promise<WorkspaceEvents | null> {
  if (!copyStore) return null
  try {
    return await copyStore.readThreads(previous, wanted)
  } catch (reason) {
    if (reason instanceof NotInCopy) return null
    throw reason
  }
}

/** `previous` with the conversations a screen draws — APP-5, see `Store.readThreads`. */
export function readThreads(previous: WorkspaceEvents, wanted: ThreadsWanted): Promise<WorkspaceEvents> {
  return store.readThreads(previous, wanted)
}

/** The opened project or issue and its own Folder, before the whole workspace — APP-4, see `Store.loadOpened`. */
export function loadOpened(opened: { kind: 'project' | 'issue'; d: string }): Promise<WorkspaceEvents> {
  return store.loadOpened(opened)
}

/** Re-read only `folders`, keeping the rest of `previous` — PER-17, see `Store.reloadFolders`. */
export function reloadFolders(previous: WorkspaceEvents, folders: string[]): Promise<WorkspaceEvents> {
  return store.reloadFolders(previous, folders)
}

/** A thread of a page, as `threadsOn` reads it: its messages' events, and whether its comment was not in the read. */
export interface ThreadToRead {
  id: string
  /** Its messages, the comment first when it is there: their ids and `created_at`, and the events themselves. */
  messages: readonly { id: string; at: number; event?: SignedEvent }[]
  /** Its comment was not in the workspace read (`Conversation.rootMissing`). */
  gone: boolean
}

/**
 * A page's threads, folded by the one shared fold (`foldThreads`, SPEC
 * §6.4–§6.6, ONE-9) with what is read about them by target — CON-2, PEEK-128.
 *
 * Addressed by target because a `kind:7` carries no `h` (SPEC §6.6), through
 * the package's `decorationsOf`: the newest 100 targets by `created_at`, one
 * per `(target, pubkey, emoji)`, and both cuts reported. Reactions come keyed
 * by person, as Peek and Leaf count them; sorted most reacted first here,
 * which §6.6 leaves to the app.
 *
 * The same read brings each thread's resolutions (`kind:9101`): the one that
 * counts by §6.4 is the thread's state, whoever wrote it, also under a comment
 * that is gone. Ship writes them too since ONE-8 (`resolveThread`). And a thread whose
 * comment was not returned asks for its `kind:5`: deleted by its author, or
 * `missing`, one this reader cannot read (§6.5).
 */
export async function threadsOn(threads: readonly ThreadToRead[]): Promise<{
  reactions: ReactionsByTarget
  /** Targets past the horizon, not asked about. */
  omitted: number
  /** Whether the relay may hold reactions this read did not bring back. */
  cut: boolean
  /** By thread id, the resolution of each thread that stands resolved; a reopened one is absent. */
  resolved: Record<string, Resolution>
  /** By thread id, each thread whose comment is gone: deleted by its author, or not readable here. */
  gone: Record<string, Exclude<RootState, 'present'>>
}> {
  // A gone comment is a target too, for its thread's resolution: dated by its earliest reply.
  const goneIds = threads.filter((thread) => thread.gone).map((thread) => thread.id)
  const targets = [
    ...threads.flatMap((thread) => thread.messages.map(({ id, at }) => ({ id, at }))),
    ...threads.filter((thread) => thread.gone).map((thread) => ({ id: thread.id, at: thread.messages[0]?.at ?? 0 })),
  ]
  const { decorations, events, deletionsRead } = await store.threadEvents(targets, goneIds)
  const folded = foldThreads([...threads.flatMap((thread) => thread.messages.flatMap((m) => m.event ?? [])), ...events], { viewer: signer.pubkey })
  const reactions: ReactionsByTarget = {}
  const resolved: Record<string, Resolution> = {}
  const gone: Record<string, Exclude<RootState, 'present'>> = {}
  for (const thread of folded) {
    for (const message of [...(thread.root ? [thread.root] : []), ...thread.replies]) {
      if (message.reactions.length) reactions[message.id] = [...message.reactions].sort((a, b) => b.count - a.count)
    }
    if (thread.resolution?.action === 'resolved') resolved[thread.id] = thread.resolution
    // With the deletion read failed, "missing" is unproven: leave it out, and the thread keeps reading as deleted.
    if (thread.state === 'deleted' || (thread.state === 'missing' && deletionsRead)) gone[thread.id] = thread.state
  }
  return { reactions, omitted: decorations.reactionTargetsOmitted, cut: decorations.reactionEventsCut, resolved, gone }
}

/** kind:0 profiles for a set of pubkeys — names and faces, never keys. */
export function profiles(pubkeys: string[]): Promise<Directory> {
  return store.profiles(pubkeys)
}

/**
 * Whom each of these keys stands for, read from their profiles (CLAU-7): a
 * person's agent its person, an agent nobody owns nobody, any other key itself.
 * A read that fails reads every key as a person: the relay then refuses an
 * agent's Add, and the next save that names it tries again.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/naming-a-persons-agent-places-its-person.md
 */
export async function personOfKeys(pubkeys: readonly string[]): Promise<PersonOf> {
  try {
    return personOfFrom((await store.profiles([...pubkeys])).values())
  } catch {
    return (key) => key
  }
}

/** The names and pictures the copy on the device holds for `pubkeys`, or `null` when it cannot say (SPD-5). */
export async function profilesFromCopy(pubkeys: string[]): Promise<Directory | null> {
  if (!copyStore) return null
  try {
    return await copyStore.profiles(pubkeys)
  } catch (reason) {
    if (reason instanceof NotInCopy) return null
    throw reason
  }
}

/** The viewer's own key — what "assigned to me" and "you" mean. */
export const me: string = signer.pubkey

/**
 * Land an inbound `#/o/<naddr>` on the right surface. Resolves the pointer
 * against the relay — the only way to learn which Folder it is in, and the
 * honest access check — and returns the address and kind, or `null` when the
 * object is unreadable from here. A malformed pointer throws.
 *
 * `plain` is a file no app the workspace added opens (fb6e45f8): its page here
 * shows its title and type and says so. `claimed` is one another app opens.
 */
export async function resolveInbound(
  naddr: string,
): Promise<
  | { addr: string; kind: 'project' | 'issue' }
  | { addr: string; kind: 'entry'; about: string; todo?: true }
  | { addr: string; kind: 'elsewhere'; url?: string }
  | { addr: string; kind: 'plain' | 'claimed'; file: ForeignObject }
  | null
> {
  const linked = naddrToAddr(naddr)
  const found = await store.resolveObject(linked)
  if (!found) return null
  if (linked.startsWith('30850:')) return { addr: linked, kind: 'project' }
  const type = found.event.tags.find((t) => t[0] === 'k')?.[1]
  if (!linked.startsWith(`${KIND.ISSUE}:`) && type !== HIGHLIGHT_TYPE && type !== ARTIFACT_TYPE) {
    // A read that failed throws, and is asked again; it is never "no app opens it".
    const file = await resolveForeign(linked, { full: true })
    // Readable, and no reading of it: the list of apps was not heard, which is asked again as a busy server is.
    if (!file && FILE_KINDS.includes(Number(linked.split(':')[0]))) throw new RelayBusyError(503)
    if (!file || file.unreachable) return null
    return { addr: linked, kind: file.unclaimed ? 'plain' : 'claimed', file }
  }
  /*
    A link names any form the file has had and opens what it is now (§6.15, ATO-4): a To-do's link, once it became
    an issue, opens the issue; the issue's, once it was turned back, the To-do. One read of its id across the form
    kinds, which is also how the To-do's Journal side panel learns its project.
  */
  const [kind, pubkey, ...d] = linked.split(':')
  const file = await openFile(loadQuery(), { kind: Number(kind), pubkey: pubkey!, d: d.join(':') }, { text: false })
  const addr = file?.address ?? linked
  // A highlight (a Journal entry, a To-do) opens beside its project's Journal (THE-28; Miky, 29 Nov): what it is about
  // names that project.
  if (addr.startsWith(`${HIGHLIGHT_KIND}:`)) {
    // An Artifact opens in Leaf, which draws its whole page; Ship lists it but never opens it (6d75ae75). Readable
    // here, so never "you may not have access": with no link to it, the app says it cannot open it.
    if (file?.root.tags.find((t) => t[0] === 'k')?.[1] === ARTIFACT_TYPE) {
      const url = await artifactInLeaf(addr).catch((error: unknown) => {
        if (notJudged(error)) throw error
        return undefined
      })
      return { addr, kind: 'elsewhere', ...(url ? { url } : {}) }
    }
    const about = file?.fields.about?.value
    // A To-do opens beside the Issues tab, in Scope to decide (SCO-5); an entry beside the Journal.
    const word = file?.fields.word?.value ?? file?.root.tags.find((t) => t[0] === 'set' && t[1] === 'word')?.[2]
    if (about) return { addr, kind: 'entry', about, ...(word === 'todo' ? { todo: true } : {}) }
    // Marked on a page and added to no project: it opens on its page, in the app that draws it (HIGH-4).
    const page = file?.root.tags.find((t) => t[0] === 'o')?.[1]
    if (!page) return null
    // Readable here, so never "you may not have access": with no page or no link to it, the app says so (HIGH-4).
    const url = await highlightOnItsPage(addrToNaddr(linked), page).catch((error: unknown) => {
      if (notJudged(error)) throw error
      return undefined
    })
    return { addr, kind: 'elsewhere', ...(url ? { url } : {}) }
  }
  return addr.startsWith(`${KIND.ISSUE}:`) ? { addr, kind: 'issue' } : null
}
