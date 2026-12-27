/**
 * Estiva Ship's data layer: publish and read, over `lib/nostr/relay.ts`.
 *
 * There is no database here and no cache. Every read is a query against the
 * relay and a fresh fold — which is slower than it could be and is the honest
 * shape for the claim being made. If Ship kept its own materialised copy
 * of the state, "two apps agree on the data" would be measuring Ship's
 * cache rather than the shared record.
 */
import { askClock } from '@estiva-app/platform'
import type { Embed, FileTimes, Imeta, NostrTag, PartPointer, PublishResult, Relay } from '@estiva-app/protocol'
import { MAX_FILTERS_PER_QUERY, RELAY_PAGE_CEILING, partsOf } from '@estiva-app/protocol'
import type { Signer } from './signer'
import { failureReason } from '../api/failureReason'
import {
  buildCreateChannel,
  type SignedEvent,
  type ThreadRef,
  type UnsignedEvent,
} from '@estiva-app/protocol'
import {
  assertFolderId,
  buildChange,
  buildConversationMessage,
  buildIssue,
  buildProject,
  projectAddr,
  type CommentRef,
} from './events'
import { findNaddrs, naddrToAddr, buildReaction, buildResolution, buildEdit, buildDeletion as buildEventDeletion, imetaTag, needsRelayKey, RELAY_KEY_FILTER, type Authored } from '@estiva-app/protocol'
import { answering, buildDecline, buildUndoAdd, buildUndoDecline, type Suggestion } from '@estiva-app/interop'
import { DELETED_FIELD, FORM_FIELD, ISSUE_MILESTONE_FIELD, createFile, finishCreating, listFiles, listsField, openFile, writeChange, writeChanges, writeMilestoneChange, TEXT_FIELD, type CreateFileArgs, type CreateFileResult, type FieldWrite, type FileFields, type WriteChangeResult } from '@estiva-app/interop'
import { createLoadQuery, withTimes, type TimesFn, planArchiveFolder, planCreateFolder, planDeleteFolder, planListInTopic, planMoveFromFolders, planPlaceFile, planRemoveFromTopic, planRenameFolder, readMentionedIn, readMoveRefusal, type ListHolder, type FolderRef, type MovableFile, type MoveRefusal } from '@estiva-app/interop'
import { readState, type FolderState } from './read'
import { type Issue } from './files'
import { buildMembershipChange, buildMutedEvent, buildPlaceAdd, personOfFrom, switchWrites, type Following, type Place, decorationsOf, foldAttachments, foldEdits, foldEmbeds, URGENT_TAG, type Decorations, type EditFold, type QueryFn } from '@estiva-app/conversation'
import { anchorIndex, type AnchorIndex } from './references'
import { directoryFrom, type Directory } from './profiles'
import { KIND } from './kinds'
import { buildRecommendation } from './manifest'
import { MANIFEST_ADDRESS } from './manifest-address'

/**
 * Kinds the reader pulls for a Folder.
 *
 * `kind:9` is Peek's topic message, and it is here because a project is that
 * Folder — the topic's conversations *are* the project's, read in one round
 * trip alongside everything else.
 */
const FOLDER_KINDS = [
  KIND.PROJECT,
  KIND.ISSUE,
  KIND.CHANGE,
  KIND.MESSAGE,
  KIND.COMMENT,
  // An edit rides with the messages it edits: 40003 carries an `h`, unlike a
  // reaction or a deletion, so it comes back on the Folder read rather than
  // needing a second query addressed by target (CON-4).
  KIND.MESSAGE_EDIT,
]

/**
 * A Folder's conversation: its messages, comments and their edits. The app
 * reads them only for a Folder a screen shows (APP-5) — see `readThreads`.
 */
const THREAD_KINDS: readonly number[] = [KIND.MESSAGE, KIND.COMMENT, KIND.MESSAGE_EDIT]

/** A Folder's kinds without its conversation. */
const FOLDER_KINDS_BUT_THREADS = FOLDER_KINDS.filter((kind) => !THREAD_KINDS.includes(kind))

/** Which kinds to ask one Folder for, by the Folder: its conversation only where it is wanted (APP-5). */
type KindsOf = readonly number[] | ((folder: string) => readonly number[])

const kindsFor = (kinds: KindsOf, folder: string) => (typeof kinds === 'function' ? kinds(folder) : kinds)

/** A Folder's kinds in a load, whose changes come from one read of the whole kind — see `loadAllEvents`. */
const loadKinds = (threads: (folder: string) => boolean) => (folder: string) =>
  FOLDER_KINDS.filter((kind) => kind !== KIND.CHANGE && (threads(folder) || !THREAD_KINDS.includes(kind)))

/**
 * Turn `nostr:naddr…` in a message body into addresses.
 *
 * This is what makes a Peek conversation land under the issue it mentions: a
 * person typing in Peek writes a reference, not an `a` tag, and that reference
 * is the only thing saying what the thread is about. Undecodable pointers are
 * dropped rather than thrown — a message is free text and may contain anything.
 */
function referencedAddresses(body: string): string[] {
  const out: string[] = []
  for (const naddr of findNaddrs(body)) {
    try {
      out.push(naddrToAddr(naddr))
    } catch {
      // Not a pointer we can read. Nothing to attach it to.
    }
  }
  return out
}

/**
 * The fold, plus the one thing it deliberately does not record — CON-7.
 *
 * A superset of `FolderState`, never a replacement for it. `readState` is a
 * contract between this repository and `estiva-agent`, held to a recorded state
 * by `scripts/conformance.test.ts`, and adding a field to it is a change to
 * what the workspace *means* that has to land in both repos at once. Attachment
 * strength is not that: the same events fold to the same state, and `anchors` is
 * a second reading of the same input, taken here because this is the only place
 * that still has the events in hand.
 *
 * See `references.ts` for why the distinction cannot be recovered downstream:
 * `Conversation.about` is a union of tags and body text, unioned again across
 * every message in the thread, and `startConversation` writes the same address
 * into both — so no amount of subtracting one from the other separates them.
 */
export interface WorkspaceState extends FolderState {
  /**
   * The deleted issues this read holds (SPEC §6.5): one opened by its link, or
   * read for the Archived tab. Never in `issues`, so no list, count or picker
   * shows one; its page and the Deleted filter read them here.
   */
  deletedIssues?: Issue[]
  /** Message id → the addresses it is a comment on, by §6.4's per-tag rule. `references.ts` reads it. */
  anchors: AnchorIndex
  /**
   * Message id → its current text, where it was edited (CON-4).
   *
   * Beside the fold rather than inside it. `readState` is a contract with
   * `estiva-agent` and its conformance test walks the union of keys, so an
   * `edited` field on `Message` would turn both repos red. The fold is
   * `@estiva-app/conversation`'s (SPEC §6.8, CON-5).
   */
  edits: Record<string, EditFold>
  /**
   * Message id → the files it carries: its own `imeta`, replaced by the
   * latest edit's, an edit with none taking them all off (CON-12, §6.8).
   *
   * Beside the fold for the same reason as `edits`: a `files` field on
   * `Message` would walk into the conformance test's union of keys and turn
   * both repos red.
   */
  attachments: Record<string, Imeta[]>
  /**
   * Message id → whom it names urgently: its `["urgent", <pubkey>]` tags
   * (SPEC §13.1, CON-24). The text holds the same `nostr:npub…` for an urgent
   * mention as for an ordinary one, so the chip's tone can come only from here.
   * Absent for a message with none, which is nearly all of them.
   *
   * Beside the fold for the same reason as `edits` and `attachments`.
   */
  urgent: Record<string, string[]>
  /**
   * Message id → the blocks of other objects it shows: its `part` tags (SPEC
   * §13.6.1, COM-2). An edit carries none, so an edited message keeps the
   * original's. Absent for a message with none.
   *
   * Beside the fold for the same reason as `edits`, `attachments` and `urgent`.
   */
  parts: Record<string, PartPointer[]>
  /**
   * Message id → the cards it asks for: its `embed` tags, replaced by the
   * latest edit carrying any (SPEC §13.6.2, OPT-16) — folded like
   * `attachments`, not kept like `parts`. Absent for a message with none.
   */
  embeds: Record<string, Embed[]>
  /**
   * Every Folder this read actually fetched (PER-3).
   *
   * Beside the fold, like the three above, and for the same reason: `readState`
   * is a contract with `estiva-agent` whose conformance test walks the union of
   * its keys, so a `folders` field on `FolderState` would turn both repos red.
   *
   * It exists because the live socket needs the set and `loadAll` was the only
   * thing that knew it — discovery *derives* the Folder list while reading, so
   * there is no index to consult and nothing else can compute it. Which also
   * means the subscription cannot be opened until a read has landed; see
   * `useLiveWorkspace`.
   */
  folders: string[]
  /** The Folders whose conversations were read, and the files whose mentions were (APP-5): see `WorkspaceEvents`. */
  threadsAt?: Readonly<Record<string, number>>
  mentionsOf?: readonly string[]
  /** The files whose own conversation this holds, and the Folders kept live from then on (ALO-27): see `WorkspaceEvents`. */
  ownOf?: readonly string[]
  liveAt?: Readonly<Record<string, number>>
  /** The projects whose current text this holds, where projects are read by their fields: see `WorkspaceEvents`. */
  texts?: readonly string[]
  /** The issues whose current text this holds, where issues are read by their fields: see `WorkspaceEvents`. */
  issueTexts?: readonly string[]
  /**
   * The events this was folded from, as the relay answered them: what the
   * shared "Mentioned in" reader (interop's `mentionedInOf`) reads, since it
   * needs each message's edits and tags, which the fold does not keep.
   */
  events: readonly SignedEvent[]
}

/**
 * Fold a set of events, and read off the same set the two things `readState`
 * deliberately does not carry: tag-vs-body provenance, edits, and attachments.
 */
/** `WorkspaceState.urgent`: every event's `urgent` tag keys, by event id. An edit carries none (§6.6), so none is read off one. */
export function urgentIndex(events: readonly SignedEvent[]): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const event of events) {
    const keys = [...new Set(event.tags.filter((t) => t[0] === URGENT_TAG && t[1]).map((t) => t[1]))]
    if (keys.length > 0) out[event.id] = keys
  }
  return out
}

/** `WorkspaceState.parts`: every event's `part` tags, by event id (SPEC §13.6.1). */
export function partsIndex(events: readonly SignedEvent[]): Record<string, PartPointer[]> {
  const out: Record<string, PartPointer[]> = {}
  for (const event of events) {
    const parts = partsOf(event)
    if (parts.length > 0) out[event.id] = parts
  }
  return out
}

function read(
  events: SignedEvent[],
  folders: string[],
  threads: Required<Pick<WorkspaceState, 'threadsAt' | 'mentionsOf'>> & Pick<WorkspaceState, 'texts' | 'issueTexts' | 'ownOf' | 'liveAt'> = { threadsAt: {}, mentionsOf: [] },
): WorkspaceState {
  const folded = readState(events, referencedAddresses)
  return {
    ...threads,
    ...folded,
    // A deleted issue leaves every list (SPEC §6.5); its page and the Deleted filter find it in `deletedIssues`.
    issues: folded.issues.filter((issue) => !issue.deleted),
    deletedIssues: folded.issues.filter((issue) => issue.deleted),
    anchors: anchorIndex(events),
    edits: foldEdits(events),
    attachments: foldAttachments(events),
    urgent: urgentIndex(events),
    parts: partsIndex(events),
    embeds: foldEmbeds(events),
    // A parameter rather than derived from the events: the set that was
    // *asked for* is not the set that came back. A Folder holding nothing this
    // reader may see yields no events and would vanish from a derived list,
    // and then nothing would ever subscribe to it — so it would stay empty and
    // silent, which is indistinguishable from working.
    folders: [...new Set(folders)],
    events,
  }
}

/**
 * The events a workspace read returned, before the fold — PER-17.
 *
 * Not a materialised state: every event in it is exactly what the relay
 * answered, and it is folded fresh each time, so the header's claim still
 * holds. What it buys is that a read scoped to the Folders that changed can
 * replace just their slice and leave the rest as last answered, rather than
 * re-asking for the whole workspace — 3,483 events, 32 times in one minute,
 * when a person deleted issues with a few Ship tabs open.
 */
export interface WorkspaceEvents {
  events: SignedEvent[]
  /** Every Folder the read fetched. See `WorkspaceState.folders`. */
  folders: string[]
  /**
   * When each Folder was last read, in milliseconds on this computer's clock —
   * so a re-read asks only for what came after (APP-4). A Folder missing here
   * is read whole.
   */
  readAt: Record<string, number>
  /**
   * The Folders whose conversations this holds — messages, comments, edits —
   * and when each was asked for, as `readAt` (APP-5). The app asks only for
   * the Folders the screen shows; a Folder missing here holds none, which is
   * not the same as a quiet one. Every Folder asked for is noted, answer or no.
   */
  threadsAt: Record<string, number>
  /**
   * The files whose mentions in other Folders this holds (APP-5): every Folder
   * where a message names one by `a` has its conversation read — see
   * `readThreads`. Asked for again on every whole read.
   */
  mentionsOf: string[]
  /**
   * The files whose own conversation this holds, read by what it is about and
   * not as their Folders' whole conversation (ALO-27): every comment and reply
   * naming one by `A`, every message naming one by `a`, and the replies and
   * edits naming those by `e`. Asked for again on every whole read.
   */
  ownOf?: string[]
  /**
   * The Folders whose new messages, comments and edits a re-read carries from
   * a time on (ms, as `readAt`), without holding their whole conversation
   * (ALO-27): a file's own conversation keeps taking replies live. Not in
   * `threadsAt`, so a screen drawing the Folder's conversation still reads it.
   */
  liveAt?: Record<string, number>
  /**
   * Where projects are read by their fields (ALO-5): the projects whose
   * current text this holds. A list read carries none (§6.13), and a project
   * missing here folds its first record's seed in place of its text, so nothing
   * may be saved on it. Absent where every change is read: every text is held.
   */
  texts?: string[]
  /**
   * `texts` for issues, which switch on their own (ISS-4): the issues whose
   * current text this holds where issues are read by their fields. Absent where
   * every issue change is read.
   */
  issueTexts?: string[]
}

/** The Folders and files a screen draws conversations for (APP-5) — see `Store.readThreads`. */
export interface ThreadsWanted {
  /** Every Folder whose conversations the screen draws. */
  folders: readonly string[]
  /** Files whose Mentioned in the screen draws: the Folders mentioning one are read too. */
  about: readonly string[]
  /**
   * Projects whose every change the screen draws, and no conversation of them:
   * the Archived tab's deleted ones, which the load holds by their newest change
   * only (ALO-5). Held once `texts` holds them.
   */
  changes?: readonly string[]
  /** Files whose own conversation the screen draws, read by what it is about, not by its Folder (ALO-27). */
  own?: readonly string[]
  /** Folders whose new conversation the screen draws from now on, without the rest of it: an `own` file's (ALO-27). */
  live?: readonly string[]
}

/** Whether `events` holds every conversation `wanted` asks for, and every project's changes. */
export function holdsThreads(events: Pick<WorkspaceState, 'threadsAt' | 'mentionsOf' | 'texts' | 'ownOf' | 'liveAt'>, wanted: ThreadsWanted): boolean {
  return (
    wanted.folders.every((folder) => events.threadsAt?.[folder] !== undefined) &&
    wanted.about.every((addr) => events.mentionsOf?.includes(addr)) &&
    (wanted.own ?? []).every((addr) => events.ownOf?.includes(addr)) &&
    (wanted.live ?? []).every((folder) => events.threadsAt?.[folder] !== undefined || events.liveAt?.[folder] !== undefined) &&
    (!events.texts || (wanted.changes ?? []).every((addr) => events.texts!.includes(addr)))
  )
}

/**
 * How far before the relay's own clock an event it accepts can be dated, in
 * seconds. The relay refuses to commit an event whose `created_at` is older
 * than its commit time minus this (buzz `replica_fence.rs`,
 * `DEFAULT_CREATED_AT_FLOOR_SECS`; the ingest envelope is ±900 s), so a read
 * with `since` this far before the last read's start misses nothing committed
 * after it.
 */
const COMMIT_FLOOR_SECS = 960

/**
 * How far this computer's clock may be from the relay's while the relay still
 * takes its writes (buzz `max_timestamp_drift_secs`, ±900 s). A re-read whose
 * relay clock is unknown looks back this much further. In a browser it is
 * always unknown today: the relay does not expose its `date` header.
 */
const RELAY_DRIFT_SECS = 900

/** The Folders these events are in. */
function foldersOf(events: readonly SignedEvent[]): Set<string> {
  const folders = new Set<string>()
  for (const event of events) {
    const folder = folderOfEvent(event)
    if (folder) folders.add(folder)
  }
  return folders
}

/** `kind:pubkey:d` for an addressable event, which a newer version replaces. */
function addressOf(event: SignedEvent): string | undefined {
  if (event.kind < 30000 || event.kind >= 40000) return undefined
  return `${event.kind}:${event.pubkey}:${event.tags.find((t) => t[0] === 'd')?.[1] ?? ''}`
}

/**
 * Kept events and a re-read's answer as one read: each event once, and only
 * the newest version of a record — what the relay answers for a whole Folder.
 * A tie keeps the lower id, as NIP-01 does.
 */
function mergeRead(kept: readonly SignedEvent[], fresh: readonly SignedEvent[]): SignedEvent[] {
  const byId = new Map<string, SignedEvent>()
  for (const event of [...kept, ...fresh]) byId.set(event.id, event)
  const newest = new Map<string, SignedEvent>()
  for (const event of byId.values()) {
    const address = addressOf(event)
    if (!address) continue
    const held = newest.get(address)
    if (!held || event.created_at > held.created_at || (event.created_at === held.created_at && event.id < held.id)) {
      newest.set(address, event)
    }
  }
  return [...byId.values()].filter((event) => {
    const address = addressOf(event)
    return !address || newest.get(address) === event
  })
}

/**
 * The `kind:5`s this tab published or a re-read returned, by target (NIP-09:
 * an id, or an address up to the deletion's time). A re-read since a time
 * returns what is new, never what is gone, so these are dropped from what it
 * keeps. The relay files a deletion under its target's Folder, `h` tag or not,
 * and takes one only from whoever may delete it, so a re-read asks each Folder
 * for its `kind:5`s too: someone else's deletion shows on the next re-read of
 * that Folder, as it did when the re-read was whole.
 */
class Deletions {
  private readonly ids = new Set<string>()
  private readonly addresses = new Map<string, number>()

  note(deletion: SignedEvent) {
    for (const [name, value] of deletion.tags) {
      if (name === 'e' && value) this.ids.add(value)
      if (name === 'a' && value) this.addresses.set(value, Math.max(this.addresses.get(value) ?? 0, deletion.created_at))
    }
  }

  drop(events: SignedEvent[]): SignedEvent[] {
    if (!this.ids.size && !this.addresses.size) return events
    return events.filter((event) => {
      if (this.ids.has(event.id)) return false
      const address = addressOf(event)
      return !address || (this.addresses.get(address) ?? -1) < event.created_at
    })
  }
}

/** Fold a workspace read. `loadAll` is `foldWorkspace(await loadAllEvents())`. */
export function foldWorkspace(snapshot: Pick<WorkspaceEvents, 'events' | 'folders'> & Partial<Pick<WorkspaceEvents, 'threadsAt' | 'mentionsOf' | 'texts' | 'issueTexts' | 'ownOf' | 'liveAt'>>): WorkspaceState {
  return read(snapshot.events, snapshot.folders, {
    threadsAt: snapshot.threadsAt ?? {},
    mentionsOf: snapshot.mentionsOf ?? [],
    ...(snapshot.texts ? { texts: snapshot.texts } : {}),
    ...(snapshot.issueTexts ? { issueTexts: snapshot.issueTexts } : {}),
    ...(snapshot.ownOf ? { ownOf: snapshot.ownOf } : {}),
    ...(snapshot.liveAt ? { liveAt: snapshot.liveAt } : {}),
  })
}

function folderOfEvent(event: SignedEvent): string | undefined {
  return event.tags.find((t) => t[0] === 'h')?.[1]
}

/**
 * Mentioned in's read across the relay (PEEKM-7) draws the threads of at most
 * this many messages from Folders Ship does not load, the newest first, and
 * reads one page of each thread's replies and of their edits.
 */
export const MAX_MENTION_THREADS = 24
const MENTION_THREAD_PAGE = 500

/** Ids per `#e` filter in a file's own conversation (`ownThreads`), as interop's readers ask: all of them go in one request. */
const IDS_PER_FILTER = 100

/** The opened page's records by `d`, one request (`loadOpened`): one per author, so far fewer than this. */
const OPENED_RECORDS_LIMIT = 100

/** Issue addresses per `#a` filter: about 900 issues are a handful of filters in one request. */
const ISSUES_PER_FILTER = 200

/** At most this many pages of a list read: 100,000 files, far past any workspace, so a relay that ignores `until` cannot loop. */
const MAX_LIST_PAGES = 100

/** `values` in runs of `size`. */
function chunk<T>(values: readonly T[], size: number): T[][] {
  const runs: T[][] = []
  for (let at = 0; at < values.length; at += size) runs.push(values.slice(at, at + size))
  return runs
}

/** Whether a times row is a file that changed type at some time (§6.15). */
const changedType = (row: FileTimes): boolean => row.changes.some((change) => change.fields.includes(FORM_FIELD))

/** A lane's page, and the issues the app holds per lane: half a page, since deleted ones it does not hold fall between them. */
const LANE_PAGE = 500
const HELD_PER_LANE = 250
const MAX_LANES = 10

/** Where to start reading each stretch of issues at once, newest first, from when the held ones were created. */
function laneStarts(known: readonly number[]): number[] {
  const newest = [...known].sort((a, b) => b - a)
  const step = Math.max(HELD_PER_LANE, Math.ceil(newest.length / MAX_LANES))
  const starts: number[] = []
  for (let at = step; at < newest.length; at += step) if (newest[at] !== starts.at(-1)) starts.push(newest[at]!)
  return starts
}

/** The id (`d`) an address `<kind>:<author>:<d>` names. */
const idOf = (addr: string): string => addr.split(':').slice(2).join(':')

/** Every change to `addrs`, by `#a` (§6.2), {@link ISSUES_PER_FILTER} addresses per filter. */
function changeFilters(addrs: readonly string[]): Record<string, unknown>[] {
  const filters: Record<string, unknown>[] = []
  for (let at = 0; at < addrs.length; at += ISSUES_PER_FILTER) filters.push({ kinds: [KIND.CHANGE], '#a': addrs.slice(at, at + ISSUES_PER_FILTER) })
  return filters
}

/**
 * The switch on (ALO-5, `api/fileReads.ts`): projects are read by the relay's
 * list read and each change names the one it follows. `text`: the relay opens a
 * file with its current text (`file_list.text`); `search`: it finds projects by
 * the words of their current fields (`file_search.types`).
 */
export interface ProjectFields {
  text: boolean
  search?: true
}

/** Every type, since ALL-8: read by the list read, opened with its text. */
const IN_ORDER: ProjectFields = { text: true }

/** The file types, each kept in order by the relay (SPEC §6.13): topic, page, project, issue, named file. */
const FILE_KINDS_IN_ORDER: readonly number[] = [30840, 30842, 30850, 30851, 30852]

export class Store {
  /** What this tab deleted, which a re-read since a time cannot learn — see `reloadFolders`. */
  private readonly deleted = new Deletions()
  /** Every filter paged to its end, outside any load: a re-read must see what changed since one. */
  // The same reader's times read rides on every query handed to interop: a file the list read leaves out, a deleted one,
  // is read by its current changes and still says who deleted it, never by every change it ever had (aa0ddf0c).
  private readonly times: TimesFn = (filters) => this.relay.queryTimes(filters as never)
  private readonly read: QueryFn = withTimes((filters) => this.relay.query(filters as never), this.times)
  private readonly queryAll: QueryFn = withTimes((filters) => this.relay.queryAll(filters as never), this.times)

  constructor(
    private readonly relay: Relay,
    readonly signer: Signer,
    /**
     * This computer's clock minus the relay's, in milliseconds, or `null` when
     * unknown — see `RELAY_DRIFT_SECS`.
     */
    private readonly clockSkewMs: () => Promise<number | null> = () => Promise.resolve(null),
    /**
     * Where a whole list of files goes (SPD-5). `whole` is told each list `listEvery` paged to its end, so the copy on
     * the device holds it as one; `inOne` reads each list as one answer, never paged — the copy, which holds it so.
     * `caughtUp` brings a whole list the copy holds up to date with one comparison (SPD-6), `null` to page it.
     */
    private readonly lists: {
      whole?: (filter: Record<string, unknown>, events: SignedEvent[], askedAt?: number) => void
      inOne?: boolean
      caughtUp?: (filter: Record<string, unknown>) => Promise<SignedEvent[] | null>
    } = {},
  ) {}

  /** Projects opened on this page: each whole load reads its current text too, which a list never carries (§6.13). */
  private readonly openedProjects = new Set<string>()
  /** Issues opened on this page, as `openedProjects`, where issues are read by their fields (ISS-4). */
  private readonly openedIssues = new Set<string>()

  /**
   * The current fields of the projects `addrs` names, read by the list read —
   * and for each one in `opened`, its current text as well (§6.13: one text,
   * however long its history). A deleted project is in no read by its fields,
   * `#d` included (§6.13), but stays readable by its id. Only its `deleted`
   * change is read, found by the times read and read by its id
   * (`currentDeletes`): who signed it, for the Archived view's deleted filter
   * and count. Every change of it is read only where it is shown — its page
   * (`opened`) here, the Archived tab by `openTexts`. On production 24 Nov the
   * old way was 77 one-change reads and every change of 4 projects (281).
   *
   * Issues the same way once they switch (ISS-4), `kind` saying which. A whole
   * load's issues come already `listed` (`listEvery`): their roots are the
   * list's own, so nothing is unlisted and only the opened ones' texts are read.
   */
  private async fileEvents(
    kind: number,
    read: QueryFn,
    fields: ProjectFields,
    roots: readonly SignedEvent[],
    opened: Set<string>,
    scope: 'all' | 'these' = 'all',
    listedAlready?: readonly FileFields[],
  ): Promise<{ events: SignedEvent[]; texts: string[] }> {
    const own = roots.filter((root) => root.kind === kind)
    const dOf = (root: SignedEvent) => root.tags.find((t) => t[0] === 'd')?.[1] ?? ''
    const addrOf = (root: SignedEvent) => `${kind}:${root.pubkey}:${dOf(root)}`
    if (scope === 'these' && !own.length) return { events: [], texts: [] }
    const open = (addr: string) => {
      const [, pubkey, ...d] = addr.split(':')
      return openFile(read, { kind, pubkey: pubkey!, d: d.join(':') }, { text: true })
    }
    const addrs = [...new Set(own.map(addrOf))]
    // The texts beside the list, not after it: a deleted one answers no text either (§6.13), and is dropped below.
    const asked = fields.text ? [...opened].filter((addr) => scope === 'all' || addrs.includes(addr)) : []
    // A file opened with its text comes back with its fields too, so it is not list-read beside it (ISS-9): one read for an opened issue, not two.
    const withTextAsked = new Set(asked)
    const ds = [...new Set(own.filter((root) => !withTextAsked.has(addrOf(root))).map(dOf))]
    const [listed, opens] = await Promise.all([
      listedAlready ??
        (scope === 'these'
          ? Promise.all(chunk(ds, ISSUES_PER_FILTER).map((part) => listFiles(read, { kinds: [kind], '#d': part }))).then((parts) => parts.flat())
          : listFiles(read, { kinds: [kind] })),
      Promise.all(asked.map(open)),
    ])
    const held = new Set([...listed, ...opens.flatMap((file) => (file ? [file] : []))].map((file) => file.address))
    const unlisted = addrs.filter((addr) => !held.has(addr))
    const withText = asked.filter((addr, i) => held.has(addr) && opens[i])
    const texts = opens.filter((file, i) => file && held.has(asked[i]!))
    const shown = unlisted.filter((addr) => opened.has(addr))
    const rest = unlisted.filter((addr) => !opened.has(addr))
    // Read whole this once, not kept: its page, while it shows, asks for it again by `readThreads`.
    for (const addr of shown) opened.delete(addr)
    const [whole, current] = await Promise.all([this.changesOf(read, shown), this.currentDeletes(kind, rest)])
    return {
      events: [...(listedAlready ? [] : listed), ...texts.flatMap((file) => (file ? [file] : []))].flatMap((file) => file.events).concat(whole, current.events),
      // Every change of a deleted one read whole is held, its text with them; so is every current change of one in no list though not deleted.
      texts: [...shown, ...current.whole, ...withText],
    }
  }

  /**
   * The change that deletes each of `addrs` — files in no list read (§6.13) —
   * by the times read and one read by id: its `deleted` change and who signed
   * it, for the Archived view, never every change it ever had. One the times
   * read answers with no `deleted` change is in no list though not deleted:
   * each of its current changes is read by id, and it is `whole`. One the times
   * read does not answer adds nothing.
   */
  private async currentDeletes(kind: number, addrs: readonly string[]): Promise<{ events: SignedEvent[]; whole: string[] }> {
    if (!addrs.length) return { events: [], whole: [] }
    const ds = [...new Set(addrs.map((addr) => addr.split(':').slice(2).join(':')))]
    const filters = chunk(ds, ISSUES_PER_FILTER).map((part) => ({ fields: 'times', kinds: [kind], '#d': part }))
    const rows = (await Promise.all(chunk(filters, MAX_FILTERS_PER_QUERY).map((part) => this.relay.queryTimes(part as never)))).flat()
    const wanted = new Set(addrs)
    const ids: string[] = []
    const whole: string[] = []
    for (const row of rows) {
      if (!wanted.has(row.a)) continue
      const deletes = row.changes.filter((change) => change.fields.includes(DELETED_FIELD))
      if (!deletes.length) whole.push(row.a)
      ids.push(...(deletes.length ? deletes : row.changes).map((change) => change.id))
    }
    const unique = [...new Set(ids)]
    if (!unique.length) return { events: [], whole }
    const events = (await Promise.all(chunk(unique, IDS_PER_FILTER).map((part) => this.relay.query([{ ids: part }] as never)))).flat()
    return { events, whole }
  }

  /**
   * Every file of `kind` by the list read (§6.13): its first record and each
   * field's newest change, never its text (ISS-4). The relay answers at most
   * `RELAY_PAGE_CEILING` first records a filter, with their changes beside
   * them, so this pages on the first records' times, not on the answer's
   * length, which the changes make longer than any page.
   */
  private async listEvery(kind: number): Promise<FileFields[]> {
    const query: QueryFn = this.read
    if (this.lists.inOne) return listFiles(query, { kinds: [kind] })
    // A reopen: the whole list from the copy, brought up to date with one comparison instead of every page again
    // (Miky's issues are two pages, 5.8 MB; 3 Dec). The catch-up keeps it whole in the copy itself.
    const caughtUp = await this.lists.caughtUp?.({ kinds: [kind], fields: 'newest' })
    if (caughtUp) return listFiles(async () => caughtUp as never, { kinds: [kind] })
    // As old as its first page: what an answer since then said of a file stands (LEAFO-11).
    const askedAt = askClock()
    const files: FileFields[] = []
    const seen = new Set<string>()
    let until: number | undefined
    for (let page = 0; page < MAX_LIST_PAGES; page++) {
      const answer = await listFiles(query, { kinds: [kind], limit: RELAY_PAGE_CEILING, ...(until === undefined ? {} : { until }) })
      for (const file of answer) {
        if (seen.has(file.address)) continue
        seen.add(file.address)
        files.push(file)
      }
      // A short page is not the end: the relay takes its first records up to
      // the limit and then leaves the deleted ones out, so any page holding a
      // deleted file comes back short (buzz `with_newest_changes`). The list
      // ends where the `until` cursor stops moving, as the protocol's
      // `queryAll` pages, at one more read; a full page whose cursor cannot
      // move means more first records share one second than a page holds — a
      // throw, never a quietly shorter list.
      if (!answer.length) break
      const oldest = Math.min(...answer.map((file) => file.root.created_at))
      if (until !== undefined && oldest >= until) {
        if (answer.length >= RELAY_PAGE_CEILING) throw new Error(`listEvery: more than ${RELAY_PAGE_CEILING} first records share created_at=${until}`)
        break
      }
      until = oldest
    }
    // Walked to its end: the pages together are the whole list, which one page of them may never say (SPD-5).
    this.lists.whole?.({ kinds: [kind], fields: 'newest' }, files.flatMap((file) => file.events), askedAt)
    return files
  }

  /**
   * The current text of each project in `addrs` not yet in `held`, read by its
   * id (§6.13 "Opening a file reads its current text too"), and kept so every
   * whole load reads it again: a project opened by navigating, not by the
   * tab's first route. A deleted one answers no text (§6.13): every change of it
   * is read instead, for its page, and only while it is shown — kept, every
   * whole load would read it whole again. `changes` (the Archived tab's deleted
   * ones) is read that way alone, with no text asked for. Nothing where
   * projects are not read by their fields. Issues the same, by `issueTexts`
   * (ISS-4).
   */
  private async openTexts(
    addrs: readonly string[],
    changes: readonly string[],
    held: Pick<WorkspaceEvents, 'texts' | 'issueTexts'>,
  ): Promise<{ events: SignedEvent[]; texts: string[]; issueTexts: string[] }> {
    const [projects, issues] = await Promise.all([
      this.openTextsOf(KIND.PROJECT, addrs, changes, held.texts, this.openedProjects),
      this.openTextsOf(KIND.ISSUE, addrs, [], held.issueTexts, this.openedIssues),
    ])
    return { events: [...projects.events, ...issues.events], texts: projects.texts, issueTexts: issues.texts }
  }

  /** `openTexts` for one kind: `held` is absent where that kind is not read by its fields. */
  private async openTextsOf(kind: number, addrs: readonly string[], changes: readonly string[], held: readonly string[] | undefined, opened: Set<string>): Promise<{ events: SignedEvent[]; texts: string[] }> {
    const unheld = (addr: string) => addr.startsWith(`${kind}:`) && !held?.includes(addr)
    const wanted = addrs.filter(unheld)
    const whole = changes.filter((addr) => unheld(addr) && !wanted.includes(addr))
    if (!held || !(wanted.length || whole.length)) return { events: [], texts: [] }
    const query: QueryFn = this.read
    const files = await Promise.all(
      wanted.map((addr) => {
        const [, pubkey, ...d] = addr.split(':')
        return openFile(query, { kind, pubkey: pubkey!, d: d.join(':') }, { text: true })
      }),
    )
    for (const addr of wanted.filter((_, i) => files[i])) opened.add(addr)
    const read = await this.changesOf(this.queryAll, [...wanted.filter((_, i) => !files[i]), ...whole])
    return { events: [...files.flatMap((file) => file?.events ?? []), ...read], texts: [...wanted, ...whole] }
  }

  /** Every change to `addrs`, by `#a` (§6.2), a few hundred addresses per filter. */
  private changesOf(read: QueryFn, addrs: readonly string[]): Promise<SignedEvent[]> {
    if (!addrs.length) return Promise.resolve([])
    return read(changeFilters(addrs))
  }

  /**
   * Sign and publish.
   *
   * The store does not know how signing happens — a local key, the identity
   * service, or a browser extension all look the same from here (PEEK-44). That
   * is the point: this app works for anyone with a signer, not only for people
   * with an Estiva account.
   */
  private async publish(unsigned: UnsignedEvent): Promise<PublishResult> {
    const signed = await this.signer.sign(unsigned)
    const result = await this.relay.publish(signed)
    if (result.ok && signed.kind === KIND.DELETION) this.deleted.note(signed)
    return result
  }

  /**
   * Make sure the Folder exists, and that we can write into it.
   *
   * FRICTION.md A4: ordering is enforced. Publishing into a channel the relay
   * has never heard of comes back `restricted: not a channel member` — which
   * reads as a permission problem and is actually a missing container. Creating
   * it first is cheap, and a duplicate create is reported as
   * `accepted:false, "duplicate: channel already exists"`, which `relay.ts`
   * already maps to success (FRICTION.md A2).
   *
   * **Open, not private.** A private Folder is invisible to every other app: a
   * non-member's query returns zero rows rather than an error, so a Ship
   * issue in one silently fails to render anywhere else (FRICTION.md A7). Buzz
   * treats `open` as accessible to everyone — `get_accessible_channel_ids`
   * unions members with all open channels — which is what makes a Folder a
   * *shared* container rather than this app's private storage. Peek creates its
   * own topics open for the same reason.
   *
   * The trade-off is real and belongs in the UI rather than buried here: on this
   * relay `open` also bypasses the write gate, so anyone on the relay can write
   * into the Folder, not just read it.
   *
   * No project is created this way any more: a project is filed into its
   * team's Folder (`createProject`, FOL-2).
   */
  async ensureFolder(folder: string, name: string): Promise<PublishResult> {
    assertFolderId(folder)
    return this.publish(
      buildCreateChannel(this.signer.pubkey, Date.now(), {
        channelUuid: folder,
        name,
        visibility: 'open',
        channelType: 'forum',
        // Event content no screen reads, kept as published since FOL-8 (TEA-8 review).
        about: 'Ship Folder',
      }),
    )
  }

  /**
   * Create a top-level Folder — FOL-8, RFC 0.4 §4.1: `kind:9007`, then
   * `kind:1852 add + name` listing nothing, planned by `planCreateFolder`.
   *
   * **Peek's `createFolderAsViewer`, event for event**, so a Folder made here
   * and one made there are the same wire object: no visibility for an open
   * team (the relay's default), `visibility private` for a private one, and no
   * channel type. The command gives it state from birth,
   * which is what makes it a top-level Folder in both apps' navigation — the
   * listings show only Folders with state that nothing lists.
   *
   * Published in order, stopping at the first refusal; `refusedAt` is its
   * index. 0 is no Folder at all; 1 is a channel that exists by its id and is
   * listed nowhere.
   */
  async createFolder(name: string, visibility?: 'open' | 'private'): Promise<{ id: string; refusedAt?: number; result: PublishResult }> {
    const id = crypto.randomUUID()
    // A private team says so on its 9007 (PRI-5, SPEC §3.3), and the relay mints its front; an open one stays the default.
    const plan = planCreateFolder(this.signer.pubkey, Date.now(), { folder: id, name, ...(visibility === 'private' ? { visibility } : {}) })
    const { refusedAt, result } = await this.publishInOrder(plan)
    return { id, ...(refusedAt === undefined ? {} : { refusedAt }), result }
  }

  /**
   * Rename a Folder — FOL-8: the `kind:9002` alone, planned by
   * `planRenameFolder` as Peek's `renameFolderAsViewer` does. The title is the
   * channel's name and only that (SPEC §3.2); the relay refuses it to anybody
   * but the channel's owners and admins.
   */
  async renameFolder(args: { folder: string; name: string }): Promise<PublishResult> {
    assertFolderId(args.folder)
    const [rename] = planRenameFolder(this.signer.pubkey, Date.now(), args)
    return this.publish(rename)
  }

  /** Publish a Folder plan in order, stopping at the first refusal — each later event assumes the earlier ones were accepted. */
  private async publishInOrder(events: UnsignedEvent[]): Promise<{ refusedAt?: number; result: PublishResult }> {
    let result: PublishResult = { ok: true }
    for (const [index, event] of events.entries()) {
      result = await this.publish(event)
      if (!result.ok) return { refusedAt: index, result }
    }
    return { result }
  }

  /**
   * Create a project in a team — SPEC §6.7, RFC 0.5 §10.5 (FOL-2).
   *
   * **No Folder of its own.** It used to be paired with one: a fresh
   * `project-…` channel (`ensureFolder`) or a pasted Peek topic. A project
   * belongs to a team now, and its issues, changes and conversation carry the
   * team's `h` — the record's `buzz-channel` names the team, so `contentFolder`
   * folds to it and nothing downstream changes meaning.
   *
   * **Then it is listed in the team**, which the record alone never does. A
   * Folder with state lists only what its `kind:30890` names, and filing by `h`
   * never updates it, so without the `kind:1852` Peek does not place the
   * project — which is how 6 of 17 active projects came to be in no team.
   * Record first: `planPlaceFile` lists a file that was just published, and a
   * listing that names a record the relay refused would point at nothing.
   *
   * `placed` is reported separately rather than folded into `result`, because
   * the two failures differ: a refused record is no project at all, a refused
   * listing is a project Ship shows under its team and Peek does not.
   */
  async createProject(args: {
    title: string
    description?: string
    lead?: string
    /** The prefix of its issues' refs — SHI-4. */
    key?: string
    /** The one-line summary beside its name — SPEC §6.12. */
    summary?: string
    /** The team's Folder, and whether it has state — from a read, never a guess. */
    team: { folder: string; hasState: boolean }
    /** Filed in the team's Folder by `h`, where the relay keeps projects in order: see `buildProject`. */
    filedIn?: boolean
  }): Promise<{ result: PublishResult; placed?: PublishResult; addr: string; id: string; folder: string; created?: CreateFileResult }> {
    assertFolderId(args.team.folder)
    const id = crypto.randomUUID()
    const folder = args.team.folder
    const addr = projectAddr(this.signer.pubkey, id)
    const record = (description?: string) =>
      buildProject(this.signer.pubkey, Date.now(), {
        projectId: id,
        title: args.title,
        description,
        lead: args.lead,
        key: args.key,
        summary: args.summary,
        folder,
        filedIn: args.filedIn,
      })

    /*
      Where projects are kept in order, a new project's text is its first
      change and never in its first record (SPEC §6.1; Miky, 18 Nov, ISS-1's
      kickoff): the relay refuses the old shape from the issues switch. A
      project whose text did not land is still listed, and `created` says so.
      why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-new-files-text-is-its-first-change.md
    */
    let created: CreateFileResult | undefined
    let result: PublishResult
    if (args.filedIn) {
      created = await this.createInOrder(record(), folder, args.description)
      result = created.ok || created.created ? { ok: true } : { ok: false, reason: created.refused }
    } else {
      result = await this.publish(record(args.description))
    }
    if (!result.ok) return { result, addr, id, folder }

    const { result: placed } = await this.publishInOrder(planPlaceFile(this.signer.pubkey, Date.now(), { folder, address: addr, hasState: args.team.hasState }))
    return { result, placed, addr, id, folder, ...(created ? { created } : {}) }
  }

  /**
   * Move a project to another top-level Folder — FOL-7, RFC 0.4 §2.
   *
   * **Only the listings change.** One `kind:1852 move` into `to` from each
   * Folder in `from`, planned by interop's `planMoveFromFolders` — the planner
   * Peek and the agent move by too.
   * No `kind:1851` and no `buzz-channel` change: what is already written stays
   * where it is, and new comments and issues stay in the project's own Folder
   * (`workFolder`; record what-belongs-to-a-file-is-stored-with-it);
   * both apps find a project's threads by anchor, not by Folder. The old "Pair with another Folder…" wrote the
   * record's Folder instead, and that is how Ship and Peek came to read one
   * project's conversation from two channels (PRO-21).
   *
   * `from` is every Folder that lists it now, not only one: a project a move
   * left in two (below) is taken out of both by moving it again. Empty for a
   * project no Folder lists, which is then only added.
   *
   * **What is listed beneath it moves with it** (SPEC §3.3): `listings` holds
   * each source Folder's files, archived ones included, and the one `add`
   * names the project and every file under it in that source — a topic
   * started under the project. Each move changes both lists or neither, so it
   * lands whole or not at all (SHI-37, TEA-3). A source with no listing moves
   * the project alone.
   *
   * **In order, stopping at the first refusal, and nothing at all if either
   * side has no state** — the planner's rules. `moveRefused` reads where it
   * stopped (`readMoveRefusal`): nothing moved, or which Folders still list
   * it, which moving again fixes — with the relay's `reason`, or what this
   * side `threw` (the signer, the network) on any command, not only the
   * first. `refused` is a move planned as unsafe, before anything was sent —
   * `target-is-private` included: a project's root carries no `h`, so it is
   * readable by the whole workspace wherever it is listed.
   */
  async moveProject(args: {
    project: string
    /** The Folders that list it now, each with `hasState` and `addresses` from a read. The target, if among them, is ignored. */
    from: readonly FolderRef[]
    to: FolderRef
    /** Each source Folder's files (`FolderContents.files`, archived included), by Folder id. */
    listings?: ReadonlyMap<string, readonly MovableFile[]>
  }): Promise<{ refused?: MoveRefusal; moveRefused?: ReturnType<typeof readMoveRefusal> & { reason?: string; httpStatus?: number; threw?: unknown } }> {
    assertFolderId(args.to.id)
    // One move from each source, naming what it lists beneath the project (SHI-37, TEA-3).
    const plan = planMoveFromFolders(this.signer.pubkey, Date.now(), {
      file: { ref: args.project, address: args.project },
      from: args.from,
      to: args.to,
      listings: args.listings ?? new Map(),
    })
    if (!plan.ok) return { refused: plan.reason }
    for (const [index, event] of plan.events.entries()) {
      let result: PublishResult
      try {
        result = await this.publish(event)
      } catch (threw) {
        // The earlier moves stand: a signer or a network failing on a later one is still a half move.
        return { moveRefused: { ...readMoveRefusal(plan.events, index, undefined), threw } }
      }
      if (!result.ok) return { moveRefused: { ...readMoveRefusal(plan.events, index, result.reason), reason: result.reason, httpStatus: result.httpStatus } }
    }
    return {}
  }

  /**
   * Hide a project from the lists, or bring it back.
   *
   * A change event, so it is reversible, attributable and available to anyone
   * in the Folder rather than only the project's author. This is the operation
   * that should be reached for. `deleteProject` below is the permanent `kind:5`,
   * which the app no longer sends (ALO-6: Delete is the restorable `deleted`
   * change, `setProjectDeleted`); only scripts clearing their own fixtures use it.
   *
   * `resolution` is what the person archiving said about it (FOL-46), carried
   * as the change's `content` — one event, so it cannot land without the
   * archive. It replaces the `archived` / `unarchived` placeholder notes, which
   * nothing ever displayed. The project's issues are archived with it when
   * read; nothing is written to them.
   */
  archiveProject(args: {
    recordFolder: string
    project: string
    archived: boolean
    resolution?: string
  }): Promise<PublishResult> {
    return this.setField({
      folder: args.recordFolder,
      target: args.project,
      field: 'archived',
      value: args.archived ? 'true' : '',
      note: args.archived ? (args.resolution ?? '') : '',
    })
  }

  /**
   * Hide one issue from the lists, or bring it back — FOL-46. The same field
   * and shape as a project's, written into the issue's own Folder where its
   * status lives.
   */
  archiveIssue(args: { folder: string; issue: string; archived: boolean; resolution?: string }): Promise<PublishResult> {
    return this.setField({
      folder: args.folder,
      target: args.issue,
      field: 'archived',
      value: args.archived ? 'true' : '',
      note: args.archived ? (args.resolution ?? '') : '',
    })
  }

  /**
   * Archive a Folder, or restore it — FOL-46. A change on the Folder's own
   * address (`FolderSummary.channel`), published into it; never a `kind:9008`,
   * which hides everything under its `h` for good.
   */
  async archiveFolder(args: { folder: string; channel: string; archived: boolean; resolution?: string }): Promise<PublishResult> {
    assertFolderId(args.folder)
    const [change] = planArchiveFolder(this.signer.pubkey, Date.now(), args)
    return this.publish(change)
  }

  /**
   * Delete a Folder for good — a `kind:9008`, SHI-27. Not a person's action:
   * people archive (above), because a 9008 hides everything under its `h` and
   * no app can undo it.
   *
   * For a Folder this key made and has emptied: the relay admits a 9008 only
   * from the channel's owner (its creator) or a community steward, and refuses
   * it while any file is still live under the `h` (buzz#16, #17) — so delete the
   * files first, and report a refusal rather than retry it.
   */
  async deleteFolder(folder: string): Promise<PublishResult> {
    assertFolderId(folder)
    const [remove] = planDeleteFolder(this.signer.pubkey, Date.now(), { folder })
    return this.publish(remove)
  }

  /**
   * Ask the relay to drop a comment — CON-3.
   *
   * ## Why this is the event form and not the address form
   *
   * A comment is a `kind:1111`: a regular event with an id and no address. So
   * the `kind:5` names it with an `e` tag, and carries **no `h`** — the relay
   * looks the target up and takes the channel from it (`ingest.rs`: *"kind:5
   * events don't carry an h-tag, so we look up the target event and use its
   * channel_id"*). Exactly one target is allowed, `e` or `a`, never both.
   *
   * That is the same shape `unreact` uses, and deliberately: a reaction and a
   * comment are both regular events, and the relay validates their deletions
   * through the same branch. The difference is only what is being taken back.
   *
   * ## Who may
   *
   * The relay's call, never this app's. `validate_standard_deletion_event`
   * accepts the target's effective author **or** that author's NIP-OA owner,
   * on both branches — so a human can retract a comment their agent wrote.
   * **No client can evaluate the second half**: `users.agent_owner_pubkey` is
   * written from the attestation and read server-side only, and the attestation
   * runs agent→owner rather than the reverse. So the control is offered and the
   * refusal is reported in the relay's own words (SPEC §6.5, corrected
   * 2026-09-06; SHI-14 found the same thing on objects).
   *
   * ## Still a request
   *
   * The relay stops returning the event, which is why nothing here has to fold
   * a tombstone: the next read simply does not contain it. A copy on another
   * relay, or in another app's cache, is untouched.
   */
  deleteMessage(args: { messageEventId: string }): Promise<PublishResult> {
    return this.publish(buildEventDeletion(this.signer.pubkey, Date.now(), { targetEventId: args.messageEventId }))
  }

  /**
   * Edit a comment — CON-4, RFC 0.4 §7.2.1.
   *
   * ## An edit is a new event
   *
   * `kind:9` and `kind:1111` are both non-replaceable, so nothing here
   * overwrites anything. This publishes a `kind:40003` naming the target, and
   * `edits.ts` folds the pair on the way back — latest edit wins.
   *
   * ## The one write in this file that needs BOTH a Folder and an event id
   *
   * A reaction and a deletion carry no `h`: the relay derives the channel from
   * the target. An edit is the exception — 40003 is in
   * `requires_h_channel_scope`, so an edit without an `h` is refused with
   * `accepted: false` while the kind is granted and the signature is fine. The
   * two shapes are not interchangeable and the wrong one fails in a way that
   * looks like a permissions problem.
   *
   * ## Who may
   *
   * The relay's call. `validate_edit_ownership` takes the target's effective
   * author **or** the NIP-OA owner of an authoring agent, and on the author
   * path re-checks channel membership — so somebody removed from a private
   * channel cannot go back and rewrite what they said while they were in it.
   * No client can evaluate that, so nothing here gates on authorship; the
   * control is offered and a refusal is reported, exactly as for deletion.
   */
  async editMessage(args: {
    folder: string
    messageEventId: string
    body: string
    /** The message's whole `embed` set after the edit, when it changes it (SPEC §13.6.2); omitted, the set stays. */
    embeds?: readonly Embed[]
    /**
     * The message's whole file set after the edit (§6.8): every file it keeps,
     * changed or not, since an edit is the whole new message. The callers list
     * it on every edit; omitted, the edit carries no `imeta`.
     */
    files?: readonly Imeta[]
    /**
     * The `a` and `q` tags the new words earn, already resolved (`links.tagsFor`
     * with `edit`): an edit says what the message links now (§6.8). Never a
     * `p`, an `urgent` or a `part`.
     * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-edit-says-what-the-message-links-now.md
     */
    linkTags?: readonly NostrTag[]
  }): Promise<PublishResult> {
    assertFolderId(args.folder)
    const edit = buildEdit(this.signer.pubkey, Date.now(), {
      channelUuid: args.folder,
      targetEventId: args.messageEventId,
      body: args.body,
      embeds: args.embeds,
      mediaTags: args.files?.map(imetaTag),
    })
    // A file the body names by its id as well keeps its `o` beside its `a` (ALO-8).
    const linkTags = (args.linkTags ?? []).filter((t) => t[0] === 'a' || t[0] === 'o' || t[0] === 'q').map((t) => [...t])
    return this.publish({ ...edit, tags: [...edit.tags, ...linkTags] })
  }

  async createIssue(args: {
    folder: string
    title: string
    description?: string
    summary?: string
    projectAddr?: string
    ref?: string
  }): Promise<{ result: PublishResult; addr: string; id: string }> {
    // In order, as every file is made (SPEC §6.1): its first record, then its text as its first change.
    const created = await this.createIssueInOrder(args)
    const addr = 'address' in created && created.address ? created.address : ''
    const result: PublishResult = created.ok ? { ok: true } : { ok: false, reason: 'refused' in created ? created.refused : 'its text did not land' }
    return { result, addr, id: addr.split(':').slice(2).join(':') }
  }

  /**
   * `createIssue` where issues are kept in order (ISS-5): its first record says
   * what it is (title, team, project, ref, summary) and carries no text; the
   * text is its first change (SPEC §6.1, `createInOrder`).
   */
  async createIssueInOrder(args: { folder: string; title: string; description?: string; summary?: string; projectAddr?: string; ref?: string; milestone?: string }): Promise<CreateFileResult> {
    const { description, milestone, ...record } = args
    // "+" on a milestone (ISSU-3): the issue's `milestone` is a first value after its text, as `ship create-issue --milestone` writes it.
    const others = milestone ? [{ field: ISSUE_MILESTONE_FIELD, value: milestone }] : []
    return this.createInOrder(buildIssue(this.signer.pubkey, Date.now(), { issueId: crypto.randomUUID(), ...record }), args.folder, description, others)
  }

  /**
   * Start a conversation, or reply in one.
   *
   * A comment about an object, and a reply to one, is a NIP-22 `kind:1111`;
   * a message in the Folder and a reply in its thread are a `kind:9`, the
   * shape Peek writes for chat (SPEC §6.4). Either lands in the Folder, so
   * anything posted here appears there without Peek changing.
   *
   * `about` names the Issue or Project the conversation concerns. When it is an
   * issue, its `nostr:naddr` is appended to the body as well — Peek renders that
   * as the issue's widget above the message, so a comment arriving in the topic
   * says what it is about instead of being a bare line of text.
   */
  async postMessage(args: {
    folder: string
    body: string
    replyTo?: ThreadRef
    /** A reply to a comment, instead of `replyTo` — SHI-28. */
    replyToComment?: CommentRef
    about?: string
    /** A block of that object, when the comment is about one part — §13.6. */
    blockId?: string
    /** Files already uploaded to the relay — SHI-2. See `buildConversationMessage`. */
    files?: readonly Imeta[]
    /** Who the composer's urgent picks name — CON-25. */
    urgent?: readonly string[]
    /** The `a`, `q` and `part` tags the body earns, already resolved — PEEKM-7. See `buildConversationMessage`. */
    linkTags?: readonly NostrTag[]
    /** The card it asks for under it (SPEC §13.6.2) — `embedsToSend`. */
    embeds?: readonly Embed[]
  }): Promise<PublishResult> {
    return this.publish(
      buildConversationMessage(this.signer.pubkey, Date.now(), {
        folder: args.folder,
        body: args.body,
        replyTo: args.replyTo,
        replyToComment: args.replyToComment,
        about: args.about,
        blockId: args.blockId,
        files: args.files,
        urgent: args.urgent,
        linkTags: args.linkTags,
        embeds: args.embeds,
      }),
    )
  }

  /**
   * Reactions on a set of messages — CON-2.
   *
   * **One filter with an `#e` array, and that is checked rather than assumed.**
   * One filter with an `#e` array, not one per message — which would be 588
   * round trips for this workspace. Measured against production 2026-09-06:
   * `#e` **does** OR, two targets asked for and two answered. `rawFolders` is
   * per-Folder for a reason that does not apply here: it is about `limit`
   * being shared across a filter's values, and this call bounds the events it
   * takes back explicitly through `REACTION_EVENT_LIMIT`.
   *
   * (The note that used to sit here said `#h` does not OR at all. It does —
   * see `rawFolders`, re-measured 2026-09-07.)
   *
   * The read is `@estiva-app/conversation`'s `decorationsOf` (CON-5): the
   * horizon is SPEC §6.6's newest 100 by `created_at`, and a read that comes
   * back at the relay's page ceiling is reported as cut — this used to take
   * 500 events and say nothing past them. It also brings edits, which this
   * app folds from the Folder read instead and ignores here.
   *
   * No `kind:5` query. The relay stops returning an event once it holds a
   * deletion for it, and this app caches nothing — so a retracted reaction is
   * absent from the next read rather than something to reconcile.
   */
  decorationsFor(targets: readonly { id: string; at: number }[]): Promise<Decorations> {
    const query: QueryFn = this.read
    return decorationsOf(targets, query)
  }

  /**
   * What the shared fold needs beside a page's messages (ONE-9): every event
   * `decorationsFor`'s reads return — reactions, resolutions, edits — and, only
   * for a thread whose comment the read did not return, the `kind:5`s naming it
   * by `#e`, so the fold can tell a comment its author deleted from one this
   * reader cannot read (SPEC §6.5). One read more, and only then: 3 such threads
   * across production on 6 November.
   */
  async threadEvents(targets: readonly { id: string; at: number }[], gone: readonly string[]): Promise<{ decorations: Decorations; events: SignedEvent[]; deletionsRead: boolean }> {
    const events: SignedEvent[] = []
    const recording: QueryFn = async (filters) => {
      const answer = (await this.relay.query(filters as never)) as SignedEvent[]
      events.push(...answer)
      return answer
    }
    // A failed deletion read says nothing about the comments it asked for: the caller must not read it as "none deleted".
    const [decorations, deletionsRead] = await Promise.all([
      decorationsOf(targets, recording),
      gone.length ? recording([{ kinds: [KIND.DELETION], '#e': [...gone], limit: 500 }]).then(() => true, () => false) : true,
    ])
    return { decorations, events, deletionsRead }
  }

  /**
   * React to a message.
   *
   * No `h`, deliberately — `buildReaction` mirrors Buzz's own builder, which
   * emits none, because the relay derives the channel from the target's `e` tag
   * and ignores a client-supplied one. Adding it would change the event id for
   * no benefit.
   *
   * Its `p` names whose message it is (ACT-6): the target's effective author,
   * worked out the one way every app does (`effectiveAuthor`). A message the
   * relay signed for someone names that person, so the relay's key is read, once
   * per session, and only for a target that could be relay-signed
   * (`needsRelayKey`): reacting to an ordinary message costs no read.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-reaction-names-whose-message-it-reacts-to.md
   */
  async react(args: { target: Authored & { id: string }; emoji: string }): Promise<PublishResult> {
    const relayKey = needsRelayKey(args.target) ? await this.relayKey() : undefined
    return this.publish(
      buildReaction(this.signer.pubkey, Date.now(), {
        target: args.target,
        emoji: args.emoji,
        ...(relayKey ? { relayKey } : {}),
      }),
    )
  }

  /**
   * The relay's own key, the signer of any team record, read once per session.
   * A failed read, or one that found no team record, answers `undefined`, so
   * the reaction names the message's signer (right for every message a person
   * signed), and is tried again on the next reaction.
   */
  private relayKeyRead?: Promise<string | undefined>
  private relayKey(): Promise<string | undefined> {
    this.relayKeyRead ??= (this.relay.query([RELAY_KEY_FILTER] as never) as Promise<SignedEvent[]>).then(
      (events) => events[0]?.pubkey,
      () => undefined,
    ).then((key) => {
      if (!key) this.relayKeyRead = undefined
      return key
    })
    return this.relayKeyRead
  }

  /** Each test starts a session that has not read the relay's key yet. */
  resetRelayKeyForTests(): void {
    this.relayKeyRead = undefined
  }

  /**
   * Resolve or reopen a thread (SPEC §6.4, ONE-8): a `kind:9101` about its
   * top-level comment, the same assertion Peek and Leaf write. `folder` is the
   * comment's own `h`: a reader ignores a resolve filed in any other team.
   */
  resolve(args: { folder: string; targetEventId: string; action: 'resolved' | 'reopened'; note?: string }): Promise<PublishResult> {
    return this.publish(
      buildResolution(this.signer.pubkey, Date.now(), {
        channelUuid: args.folder,
        targetEventId: args.targetEventId,
        action: args.action,
        ...(args.note ? { rationale: args.note } : {}),
      }),
    )
  }

  /**
   * Take a reaction back.
   *
   * A `kind:5` naming **the reaction's own event**, not the message — and with
   * no `h`, matching `build_remove_reaction`. That is a different shape from
   * this file's other deletions, which target an *address* and must carry the
   * record's Folder; the two are not interchangeable and the wrong one is
   * accepted-and-ignored rather than refused.
   *
   * Still a request. The relay honours it from the reaction's author or that
   * author's NIP-OA owner (SPEC §6.5, corrected 2026-09-06), and the caller
   * reports a refusal rather than assuming it worked.
   */
  unreact(args: { reactionEventId: string }): Promise<PublishResult> {
    return this.publish(buildEventDeletion(this.signer.pubkey, Date.now(), { targetEventId: args.reactionEventId }))
  }

  /**
   * **Ship does not publish `kind:0`. Estiva ID does, and it is the only
   * writer** (PEEK-48).
   *
   * There was a `publishProfile` here, and Peek had one too; each built a
   * profile from its own idea of a person, which is why one human could arrive
   * in the two apps as two different people. Two writers and no agreement is
   * the shape, not a bug in either publisher — one writer is the fix.
   *
   * Nothing could put it back by accident: `/sign` refuses `kind:0` for every
   * app, always, so an app cannot get a profile signed even if it asks. The
   * anonymous key could technically still sign one locally, and deliberately
   * does not — see `displayName` in `apps/ship/app.ts` for why an anonymous
   * participant has no profile rather than a made-up one.
   */

  /**
   * Who these pubkeys are.
   *
   * **Ship reads profiles and writes none** (PEEK-48). This is the half that
   * was always right: without it every author renders as 64 hex characters even
   * though Estiva ID has published a name for that key — the data was there,
   * nobody was asking for it.
   *
   * A key with no profile stays 64 hex characters, and that is correct rather
   * than missing: an anonymous participant is anonymous. See `displayName` in
   * `apps/ship/app.ts`.
   *
   * **One filter, `authors` as an array.** The `#h` OR-ing bug documented on
   * `rawFolders` is specific to *tag* filters; `authors` is a top-level NIP-01
   * field and the relay does OR it. Peek issues exactly this query shape
   * against the same bridge (`convex/nostr/sync.ts`), so this is proven rather
   * than assumed.
   *
   * Returns whatever came back — a key with no profile is simply absent, which
   * the caller renders as a truncated pubkey.
   */
  async profiles(pubkeys: string[]): Promise<Directory> {
    const authors = [...new Set(pubkeys)].filter((pubkey) => /^[0-9a-f]{64}$/.test(pubkey))
    if (!authors.length) return new Map()
    const events = await this.relay.query([
      { kinds: [KIND.PROFILE], authors, limit: authors.length },
    ])
    return directoryFrom(events)
  }

  /**
   * Tell the world which app handles Ship's kinds.
   *
   * Published from the *user's* key, not the app's. A `#k` query returns every
   * manifest claiming a kind and NIP-89 does not rank them; this is what lets a
   * consumer choose. Idempotent — kind:31989 is addressable by
   * `(pubkey, kind, d)`, so calling this on every load replaces rather than
   * accumulates.
   */
  async recommendHandler(relayHint?: string): Promise<PublishResult[]> {
    return Promise.all(
      [KIND.PROJECT, KIND.ISSUE].map((kind) =>
        this.publish(
          buildRecommendation(this.signer.pubkey, Date.now(), {
            kind,
            manifestAddr: MANIFEST_ADDRESS,
            relayHint,
          }),
        ),
      ),
    )
  }

  /**
   * Set one field on one object.
   *
   * Deliberately takes an *address*, not an object we loaded — the caller may
   * be acting on something another app created, and this path must not care.
   */
  async setField(args: {
    folder: string
    target: string
    field: string
    value: string
    note?: string
    /** SPEC §13.4, for a field that carries a body. See `buildChange`. */
    contentFormat?: string
  }): Promise<PublishResult> {
    /*
      A file's field follows the change it replaces (SPEC §6.2, the one way since ALL-8): its current change as the
      relay answers it now, or the file's first record for its first. Anything else (a Folder's own address) is a plain
      change.
      why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/the-old-way-goes-once-miky-has-looked.md
    */
    const [kind, pubkey, ...d] = args.target.split(':')
    if (!FILE_KINDS_IN_ORDER.includes(Number(kind))) return this.publish(buildChange(this.signer.pubkey, Date.now(), args))
    const opened = await openFile(this.read, { kind: Number(kind), pubkey: pubkey!, d: d.join(':') }, { text: args.field === TEXT_FIELD }).catch(() => undefined)
    if (!opened) return { ok: false, reason: 'The file could not be read just now, so nothing was changed. Try again.' }
    const written = await this.writeField({ ...args, prev: opened.fields[args.field]?.id ?? opened.root.id })
    if (written.ok) return { ok: true }
    return { ok: false, reason: 'refused' in written ? written.refused : 'Someone changed it at the same time. Try again.' }
  }

  /**
   * Set one field of a project or an issue after the change it follows (SPEC
   * §6.2), with its type's switch on: `prev` is the field's change as this page read it, or the
   * record's id for its first. interop's `writeChange` answers the relay's
   * `conflict:` — a field set again keeps the later without asking (Miky, 30
   * Oct), a text merges onto the newer one, and a block both changed asks with
   * nothing saved. A refused change is never written over.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/merging-two-changes-to-one-text-never-loses-words.md
   */
  writeField(args: {
    folder: string
    target: string
    field: string
    value: string
    note?: string
    contentFormat?: string
    prev: string
    /** The text the tab loaded, for a text written again after the switch (ALO-8): words saved since are merged, not written over. */
    base?: { value: string; format?: string }
    /** 1 for a change that must not be set again after someone's newer one: an automatic ref claim takes the current value (SPEC §6.1). */
    tries?: number
  }): Promise<WriteChangeResult> {
    return writeChange({
      ...(args.tries ? { tries: args.tries } : {}),
      field: args.field,
      value: args.value,
      ...(args.contentFormat ? { format: args.contentFormat } : {}),
      prev: args.prev,
      ...(args.base ? { base: args.base } : {}),
      build: (input) =>
        buildChange(this.signer.pubkey, input.createdAtMs, {
          folder: args.folder,
          target: args.target,
          field: args.field,
          value: input.value,
          note: args.note,
          contentFormat: input.format,
          prev: input.prev,
        }),
      sign: (event) => this.signer.sign(event),
      publish: async (event) => {
        const result = await this.relay.publish(event)
        return { ok: result.ok, reason: result.reason, eventId: event.id }
      },
      query: this.read,
      current: this.currentOf(args.target),
    })
  }

  /**
   * Several fields of a project or an issue as one change (SPEC §6.2), landed
   * or refused whole: an issue moved into another project with its milestone
   * emptied (ISSU-5). Each field follows its change as this page read it; a
   * `conflict:` reads them again and sets again each one someone changed since.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/one-change-may-set-several-fields-taken-whole-or-refused-whole.md
   */
  writeFields(args: { folder: string; target: string; fields: readonly FieldWrite[]; note?: string }): Promise<WriteChangeResult> {
    return writeChanges({
      fields: args.fields,
      build: (input) =>
        buildChange(this.signer.pubkey, input.createdAtMs, { folder: args.folder, target: args.target, field: input.field, value: input.value, note: args.note, prev: input.prev }),
      sign: (event) => this.signer.sign(event),
      publish: async (event) => {
        const result = await this.relay.publish(event)
        return { ok: result.ok, reason: result.reason, eventId: event.id }
      },
      query: this.read,
      // A field never changed follows the file's first form (§6.15), as its `prev` did: an issue filed in its project
      // has no `project` change, and a conflict on its milestone must still be answered.
      current: async (field) => {
        const [kind, pubkey, ...d] = args.target.split(':')
        const file = await openFile(this.read, { kind: Number(kind), pubkey: pubkey!, d: d.join(':') }, { text: field === TEXT_FIELD })
        return file ? (file.fields[field]?.event ?? file.forms[0] ?? file.root) : undefined
      },
    })
  }

  /**
   * One change to a project's milestones (ISSU-4), planned by interop on the
   * project as the relay answers it now, and planned again on what is there
   * after a `conflict:` (§6.14: never the same places sent again). `plan`
   * returns `null` when there is nothing to change.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-milestone-is-a-property-of-its-project-and-an-issue-names-the-one-it-is-in.md
   */
  async writeMilestones(args: { target: string; plan: (project: FileFields, createdAtMs: number, pubkey: string) => UnsignedEvent | null }): Promise<PublishResult> {
    const [kind, pubkey, ...d] = args.target.split(':')
    const unread = 'The project could not be read just now, so nothing was changed. Try again.'
    const read = async () => {
      const file = await openFile(this.read, { kind: Number(kind), pubkey: pubkey!, d: d.join(':') }, { text: false })
      if (!file) throw new Error(unread)
      return file
    }
    const file = await read().catch(() => undefined)
    if (!file) return { ok: false, reason: unread }
    const result = await writeMilestoneChange({
      file,
      read,
      plan: (project, createdAtMs) => args.plan(project, createdAtMs, this.signer.pubkey),
      sign: (event) => this.signer.sign(event),
      publish: async (event) => {
        const answer = await this.relay.publish(event)
        return { ok: answer.ok, ...(answer.reason ? { reason: answer.reason } : {}) }
      },
    }).catch((error: unknown) => ({ ok: false as const, refused: error instanceof Error ? error.message : String(error) }))
    return result.ok ? { ok: true } : { ok: false, reason: result.refused }
  }

  /**
   * A field's current change, read again, for `writeChange` and `createFile`:
   * of a project or an issue, its text where that type's switch reads it.
   */
  private currentOf(target: string): (field: string) => Promise<SignedEvent | undefined> {
    const [kind, pubkey, ...d] = target.split(':')
    return async (field) =>
      (await openFile(this.read, { kind: Number(kind), pubkey: pubkey!, d: d.join(':') }, { text: field === TEXT_FIELD }))?.fields[field]?.event
  }

  /**
   * Create a project or an issue where the relay keeps its type in order
   * (SPEC §6.1): its first record with no text, then the text as its first
   * change, `prev` the first record's id. An answer of `created: true` with
   * `ok: false` is a file that exists without its text: the caller keeps the
   * words and sends them again with `finishCreating`, never the record.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-new-files-text-is-its-first-change.md
   */
  async createInOrder(root: UnsignedEvent, folder: string, text: string | undefined, others: readonly { field: string; value: string }[] = []): Promise<CreateFileResult> {
    return createFile({ root, ...(await this.creating(root, folder, text)), ...(others.length ? { others } : {}) })
  }

  /** The rest of a creation whose text did not land: the text, a title the person changed since, and its other first values, after the first record. */
  async finishCreating(root: SignedEvent, folder: string, text: string | undefined, title?: string, rest: readonly { field: string; value: string }[] = []): Promise<CreateFileResult> {
    const others = [...(title !== undefined ? [{ field: 'title', value: title }] : []), ...rest]
    return finishCreating({ ...(await this.creating(root, folder, text)), others }, root)
  }

  private async creating(root: UnsignedEvent, folder: string, text: string | undefined): Promise<Omit<CreateFileArgs, 'root'>> {
    const d = root.tags.find((t) => t[0] === 'd')?.[1] ?? ''
    const target = `${root.kind}:${this.signer.pubkey}:${d}`
    return {
      ...(text ? { text: { value: text } } : {}),
      build: (input) =>
        buildChange(this.signer.pubkey, input.createdAtMs, { folder, target, field: input.field, value: input.value, contentFormat: input.format, prev: input.prev }),
      sign: (event) => this.signer.sign(event),
      publish: async (event) => {
        const result = await this.relay.publish(event)
        return { ok: result.ok, reason: result.reason, eventId: event.id }
      },
      query: this.read,
      current: this.currentOf(target),
    }
  }

  /**
   * An issue by the `d` its link carries, its first record and every change
   * (SPEC §6.5): a deleted issue opened by its link, which no load carries,
   * since the list read leaves deleted files out and teams are asked for no
   * issues (ISS-4). Every author's issue with that `d`; the page picks.
   */
  async issueByLink(d: string): Promise<SignedEvent[]> {
    const roots = await this.relay.query([{ kinds: [KIND.ISSUE], '#d': [d] }])
    if (!roots.length) return []
    return [...roots, ...(await this.changesOf(this.queryAll, roots.map((root) => `${KIND.ISSUE}:${root.pubkey}:${d}`)))]
  }

  /**
   * Every deleted issue this reader can read, with each one's changes (SPEC
   * §6.5, "Finding a team's deleted files"): the times read of issues, page by
   * page until its `until` cursor stops, and beside each next page a read by
   * `ids` of the changes of each row that names `deleted`, and their first
   * records. Decided on the
   * signed events, never on the rows. For the Archived tab and for numbering
   * (§6.1: deleted issues count), never on a load. From the same rows, every
   * change of each file that changed type (a row naming `form`), by its id:
   * the refs such a file holds stay taken (§6.15), so numbering counts them.
   *
   * `known`: when the issues the page already holds were created, in seconds.
   * They say where the pages roughly fall, so the pages are asked for at once
   * instead of each after the one before.
   */
  async deletedIssueEvents(known: readonly number[] = []): Promise<{ deleted: SignedEvent[]; converted: SignedEvent[] }> {
    const parts: Promise<{ deleted: SignedEvent[]; converted: SignedEvent[] }>[] = []
    const seen = new Set<string>()
    const starts = [undefined, ...laneStarts(known)]
    // One lane from each start down to the next, all asked at once: a wrong guess costs a page, never a row (SHI-101).
    const lane = async (from: number | undefined, down: number | undefined) => {
      // The newest stretch, where most deletes are, gets a full page, so it seldom waits for a second.
      const limit = from === undefined ? RELAY_PAGE_CEILING : LANE_PAGE
      let until = from
      for (;;) {
        const page = await this.relay.queryTimes([{ fields: 'times', kinds: [KIND.ISSUE], limit, ...(until !== undefined ? { until } : {}) }])
        // Each page's files are read while the next page is asked for, so the wait is the pages' alone (SHI-101).
        const part = this.goneOf(page.filter((row) => !seen.has(row.a)))
        // Its failure is thrown below; until then a later page may fail first.
        part.catch(() => undefined)
        parts.push(part)
        for (const row of page) seen.add(row.a)
        // How far down the page listed. Beside its own rows it carries every file that changed type, however old
        // (§6.15): counted here, one old To-do would move the cursor past issues the page never named.
        const oldest = Math.min(...page.filter((row) => !changedType(row)).map((row) => row.created_at))
        // `until` is inclusive, so the next lane answers its own start: this one is done once it reaches it.
        if (down !== undefined && oldest <= down) return
        if (oldest === Infinity || oldest === until) {
          // A full page that says nothing of what is below it: numbering stops, rather than miss a deleted issue.
          if (page.length >= limit) throw new Error('The deleted issues could not all be read')
          return
        }
        until = oldest
      }
    }
    await Promise.all(starts.map((from, i) => lane(from, starts[i + 1])))
    const read = await Promise.all(parts)
    return { deleted: read.flatMap((part) => part.deleted), converted: read.flatMap((part) => part.converted) }
  }

  /** `deletedIssueEvents` for one page of rows: its deleted issues' events, and every change of its files that changed type. */
  private async goneOf(rows: readonly FileTimes[]): Promise<{ deleted: SignedEvent[]; converted: SignedEvent[] }> {
    const named = new Map<string, FileTimes>()
    for (const row of rows) if (row.changes.some((change) => change.fields.includes(DELETED_FIELD))) named.set(row.a, row)
    // A file that changed type since (§6.15): its ref stays taken, though it may be a To-do now.
    const converted = rows.filter(changedType).map((row) => idOf(row.a))
    if (named.size === 0 && converted.length === 0) return { deleted: [], converted: [] }
    const ids = [...new Set([...named.values()].flatMap((row) => row.changes.map((change) => change.id)))]
    const ds = [...named.keys()].map(idOf)
    const [deleted, changed] = await Promise.all([
      Promise.all([
        ...chunk(ids, ISSUES_PER_FILTER).map((part) => this.relay.query([{ ids: part }])),
        ...chunk(ds, ISSUES_PER_FILTER).map((part) => this.relay.query([{ kinds: [KIND.ISSUE], '#d': part }])),
      ]),
      // Every form's changes, by the file's id: the convert that set the ref sits on the To-do's address, not the issue's.
      // Paged: each file brings every change of every form, its text's saves included.
      Promise.all(chunk([...new Set(converted)], ISSUES_PER_FILTER).map((part) => this.queryAll([{ kinds: [KIND.CHANGE], '#O': part }]))),
    ])
    return {
      // A row's address names its author: a first record by anyone else with the same `d` is another file.
      deleted: deleted.flat().filter((event) => event.kind !== KIND.ISSUE || named.has(`${KIND.ISSUE}:${event.pubkey}:${event.tags.find((t) => t[0] === 'd')?.[1] ?? ''}`)),
      converted: changed.flat().filter((event) => event.kind === KIND.CHANGE),
    }
  }

  /**
   * Join, leave, or add somebody to a file (SPEC §11.8 *The membership
   * change*): one `kind:1851` with `field: member:<person>`, the one Peek
   * publishes. A leave counts only when the person signs it, so `member: false`
   * is for oneself; `true` may name anyone. Signed only on a person's click.
   */
  setMembership(args: { folder: string; file: string; person: string; member: boolean }): Promise<PublishResult> {
    return this.publish(buildMembershipChange(this.signer.pubkey, Date.now(), args))
  }

  /**
   * Put a file on a topic's list, or take it off (TOP-5, SPEC §6.14): one
   * change on the topic, in the topic's Folder, signed by whoever clicked.
   * `file` is the listed file's id. The file is not touched: listing grants
   * nothing, so its own editors are not asked.
   */
  async setListedInTopic(args: { topic: ListHolder; file: string; listed: boolean; marker?: string }): Promise<PublishResult> {
    const plan = args.listed ? planListInTopic : planRemoveFromTopic
    // A signal listed on an issue made from it tells its marker (HIGH-8); a `false` entry names nobody, and nor does
    // a listing on anything but a project or an issue, whose readers the relay does not check against the signal's.
    const tells = args.listed && args.marker && /^3085[01]:/.test(args.topic.address)
    const told = tells ? await this.toldTags(args.marker!) : []
    /*
      Where topics are kept in order (SPEC §6.14, ALL-6): the entry follows the file's current entry on this topic, or
      the topic's first record for a file never listed, read now, as Peek's. Each file is its own field, so two people
      adding different files never clash, and an entry crossed by a newer one is written again after it.
      why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/every-file-type-is-kept-in-order-and-a-delete-only-marks-the-file.md
      A tab that did not know is told by the relay's refusal, and the entry is written again in order, once, as a card's.
    */
    {
      const [kind, pubkey, ...d] = args.topic.address.split(':')
      const pointer = { kind: Number(kind), pubkey: pubkey!, d: d.join(':') }
      const query = this.read
      const field = listsField(args.file)
      const opened = await openFile(query, pointer, { text: false }).catch(() => undefined)
      const prev = opened ? (opened.fields[field]?.id ?? opened.root.id) : undefined
      if (!prev) return { ok: false, reason: 'The topic could not be read just now, so nothing was changed. Try again.' }
      const written = await writeChange({
        field,
        value: args.listed ? 'true' : 'false',
        prev,
        build: (input) => {
          const entry = plan(this.signer.pubkey, input.createdAtMs, { topic: args.topic, file: args.file, prev: input.prev })[0]!
          return told.length ? { ...entry, tags: [...entry.tags, ...told] } : entry
        },
        sign: (event) => this.signer.sign(event),
        publish: async (event) => {
          const result = await this.relay.publish(event)
          return { ok: result.ok, reason: result.reason, eventId: event.id }
        },
        query,
        current: async (asked) => (await openFile(query, pointer, { text: false }))?.fields[asked]?.event,
      }).catch((error: unknown) => ({ ok: false as const, refused: failureReason(error) }))
      if (written.ok) return { ok: true }
      return { ok: false, reason: 'refused' in written ? written.refused : 'The topic changed at the same time. Try again.' }
    }
  }

  /**
   * The tags an entry listing someone else's signal carries to tell them (SPEC §6.14, HIGH-8): `["p", P]` and
   * `["t", "told"]`, `P` the signal's marker or, for one an agent marked, the owner its profile names. None when the
   * signer is `P` or `P`'s agent, when the marker is an agent nobody owns, or when the profiles read fails: the Add
   * still lands, telling nobody. A marker whose profile does not come back is read as a person (`personOfFrom`); an
   * agent's key named so tells nobody, since a reader shows the line only to whoever the `p` names. Only for a project
   * or an issue: the relay refuses an add there whose signal not every reader can read, so an add that lands may
   * always name `P` (§6.14); anywhere else the writer would have to check that itself.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-change-that-tells-someone-carries-the-word-told.md
   */
  private async toldTags(marker: string): Promise<string[][]> {
    if (marker === this.signer.pubkey) return []
    try {
      const personOf = personOfFrom((await this.profiles([marker, this.signer.pubkey])).values())
      const person = personOf(marker)
      if (!person || person === personOf(this.signer.pubkey)) return []
      return [
        ['p', person],
        ['t', 'told'],
      ]
    } catch {
      return []
    }
  }

  /**
   * Add a suggested signal to a project (HIGH-6): the project lists it, a `lists:<d>` = `true` change on the project
   * (SPEC §6.14) marked as accepting Claude's suggestion (§6.16), signed by the person who pressed Add. The signal
   * itself is not changed; the add keeps it for the project's readers. With no `suggestion`, a signal a person found on
   * the project's tab: the same change, accepting nothing.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-that-uses-a-signal-lists-it-on-its-own-file-and-the-add-counts-for-that-files-readers.md
   */
  async addSuggestedSignal(args: { project: ListHolder; signal: string; suggestion?: string; marker?: string }): Promise<PublishResult & { added?: SignedEvent }> {
    const told = args.marker ? await this.toldTags(args.marker) : []
    const [kind, pubkey, ...d] = args.project.address.split(':')
    const pointer = { kind: Number(kind), pubkey: pubkey!, d: d.join(':') }
    const query = this.read
    const field = listsField(args.signal)
    const opened = await openFile(query, pointer, { text: false }).catch(() => undefined)
    const prev = opened ? (opened.fields[field]?.id ?? opened.root.id) : undefined
    if (!prev) return { ok: false, reason: 'The project could not be read just now, so nothing was changed. Try again.' }
    let added: SignedEvent | undefined
    const written = await writeChange({
      field,
      value: 'true',
      prev,
      build: (input) => {
        const listed = planListInTopic(this.signer.pubkey, input.createdAtMs, { topic: args.project, file: args.signal, prev: input.prev })[0]!
        // Found on the tab, no suggestion behind it: the same add, naming none (Miky, 15 Dec).
        const entry = args.suggestion ? answering(listed, args.suggestion, 'accepts') : listed
        return told.length ? { ...entry, tags: [...entry.tags, ...told] } : entry
      },
      sign: (event) => this.signer.sign(event),
      publish: async (event) => {
        const result = await this.relay.publish(event)
        if (result.ok) added = event
        return { ok: result.ok, reason: result.reason, eventId: event.id }
      },
      query,
      current: async (asked) => (await openFile(query, pointer, { text: false }))?.fields[asked]?.event,
    }).catch((error: unknown) => ({ ok: false as const, refused: failureReason(error) }))
    if (written.ok) return { ok: true, ...(added ? { added } : {}) }
    return { ok: false, reason: 'refused' in written ? written.refused : 'The project changed at the same time. Try again.' }
  }

  /**
   * The project's own answer about a signal it added (HIGH-7): a `status:<d>` change on the project, beside its add,
   * in the signal type's statuses with their stage (SPEC §6.14). Later is `open`, Not doing `rejected`, Done `resolved`,
   * Put back `proposed`. The signal itself is never changed.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-made-from-a-signal-lists-it-and-the-using-file-keeps-its-answer-beside-its-add.md
   */
  async answerAddedSignal(args: { project: ListHolder; signal: string; status: string; stage: string }): Promise<PublishResult> {
    const [kind, pubkey, ...d] = args.project.address.split(':')
    const pointer = { kind: Number(kind), pubkey: pubkey!, d: d.join(':') }
    const query = this.read
    const field = `status:${args.signal}`
    const opened = await openFile(query, pointer, { text: false }).catch(() => undefined)
    const prev = opened ? (opened.fields[field]?.id ?? opened.root.id) : undefined
    if (!prev) return { ok: false, reason: 'The project could not be read just now, so nothing was changed. Try again.' }
    const written = await writeChange({
      field,
      value: args.status,
      prev,
      build: (input) => {
        // An entry's tags (§6.14), its field the answer's and its stage after them.
        const entry = planListInTopic(this.signer.pubkey, input.createdAtMs, { topic: args.project, file: args.signal, prev: input.prev })[0]!
        const tags = entry.tags.map((t) => (t[0] === 'field' ? ['field', field] : t[0] === 'value' ? ['value', args.status] : t))
        return { ...entry, tags: [...tags, ['stage', field, args.stage]] }
      },
      sign: (event) => this.signer.sign(event),
      publish: async (event) => {
        const result = await this.relay.publish(event)
        return { ok: result.ok, reason: result.reason, eventId: event.id }
      },
      query,
      current: async (asked) => (await openFile(query, pointer, { text: false }))?.fields[asked]?.event,
    }).catch((error: unknown) => ({ ok: false as const, refused: failureReason(error) }))
    if (written.ok) return { ok: true }
    return { ok: false, reason: 'refused' in written ? written.refused : 'The project changed at the same time. Try again.' }
  }

  /** "Not for this project" on a suggested signal (HIGH-6): a `kind:9101` declining it (§6.16). Answers its id, for Undo. */
  async declineSuggestion(suggestion: Suggestion): Promise<PublishResult & { id?: string }> {
    const event = await this.signer.sign(buildDecline({ pubkey: this.signer.pubkey, suggestion, createdAtMs: Date.now() }))
    const result = await this.relay.publish(event)
    return result.ok ? { ok: true, id: event.id } : result
  }

  /**
   * Undo an Add (HIGH-6; Miky 10 Dec): a second change on the project taking the signal off and naming the add
   * `undoes`, so the history keeps both and the suggestion waits again (§6.16).
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-keeps-every-change-for-good.md
   */
  async undoAdd(added: SignedEvent): Promise<PublishResult> {
    const built = buildUndoAdd({ pubkey: this.signer.pubkey, add: added, createdAtMs: Date.now() })
    if (typeof built === 'string') return { ok: false, reason: built }
    // A take-off names nobody (§6.14): the add's told `p` and word are not copied onto it.
    const untold = { ...built, tags: built.tags.filter((t) => t[0] !== 'p' && !(t[0] === 't' && t[1] === 'told')) }
    return this.relay.publish(await this.signer.sign(untold))
  }

  /** Undo a "Not for this project": the person deletes their own `9101` and the suggestion waits again (§6.16). */
  async undoDecline(declineId: string, team: string): Promise<PublishResult> {
    const pubkey = this.signer.pubkey
    const built = buildUndoDecline({ pubkey, decline: { id: declineId, pubkey }, team, createdAtMs: Date.now() })
    if (typeof built === 'string') return { ok: false, reason: built }
    return this.publish(built)
  }

  /**
   * Leave a topic from its page's Members (TOPI-8): the public changes `switchWrites` gives for Not following, the
   * ones Peek's switch signs for the same pick.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-persons-level-on-a-place-is-theirs-alone.md
   */
  async leavePlace(args: { place: Place; following: Following }): Promise<PublishResult> {
    const writes = switchWrites(this.signer.pubkey, Date.now(), { place: args.place, folder: args.place.team, choice: 'not-following', following: args.following })
    for (const change of writes.changes) {
      const result = await this.publish(change)
      if (!result.ok) return result
    }
    return { ok: true }
  }

  /**
   * Add someone to a topic from its page's Members (TOPI-8; §11.8): a `member:<P>` = `true`, after their leave when
   * they left. `events` are the topic's own, as `placeFilters` read them.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/anyone-may-add-a-person-to-a-file.md
   */
  addToPlace(args: { place: Place; person: string; events: readonly SignedEvent[] }): Promise<PublishResult> {
    return this.publish(buildPlaceAdd(this.signer.pubkey, Date.now(), { place: args.place, folder: args.place.team, person: args.person, events: args.events }))
  }

  /** Write your whole mute list (`estiva:muted:v1`, §11.8 *Muting*), already encrypted to you: last write wins, so read it just before. */
  publishMuted(ciphertext: string): Promise<PublishResult> {
    return this.publish(buildMutedEvent(this.signer.pubkey, Date.now(), ciphertext))
  }

  /**
   * Read a Folder's whole state.
   *
   * One query, three kinds, filtered by `#h`. `POST /query` takes a **bare
   * array** of filters — a single filter object gets
   * `invalid type: map, expected a sequence` (FRICTION.md A5).
   *
   * Paged rather than bounded by a generous literal. The fold needs the
   * *complete* change stream to be correct — a truncated stream produces a
   * stale status rather than an error — and `limit: 2000` stopped delivering
   * that when the relay's ceiling halved to 1000. `queryAll` pages on the
   * `until` cursor, so completeness no longer depends on a number this file
   * guesses about a relay it does not control.
   *
   * Note the relay clamps **per filter**, not per response
   * (`buzz-db/src/event.rs`: `q.limit.unwrap_or(100).min(clamp)`, called once
   * per filter). So a filter carrying no `limit` at all gets **100**, not the
   * ceiling — which is why the fix is `queryAll`, not deleting the limit.
   *
   * **This and `loadFolders` filter by `#h`, so they do not see a global project
   * record** — one carrying `buzz-channel` instead of `h`. Such a Folder reads
   * as issues with no project. That is correct rather than broken: a global
   * record is by definition in no Folder, and a second query to put it back
   * would undo REW-11. `loadAll` is the method that sees everything, and it is
   * what both the app and the agent use; these two are for scripts and for
   * reading one container in isolation.
   */
  async loadFolder(folder: string): Promise<WorkspaceState> {
    return this.loadFolders([folder])
  }

  /**
   * Read several Folders at once.
   *
   * One filter with an `#h` array rather than a query per Folder: the whole
   * point of loading a workspace is that it fans out over every project, and
   * doing that serially would make the issue list N round trips deep.
   */
  async loadFolders(folders: string[]): Promise<WorkspaceState> {
    const at = Date.now()
    return read(await this.rawFolders(folders), folders, { threadsAt: Object.fromEntries(folders.map((folder) => [folder, at])), mentionsOf: [] })
  }

  /**
   * Everything this identity can see: every project, and everything in it.
   *
   * **Discovery, not an index.** The first round trip asks the relay for
   * `kind:30850` and `kind:30851` with no `#h` at all, and access control
   * decides what comes back — an object in a Folder you are not a member of,
   * and which is not open, simply is not there. That is the whole reason there is no workspace object: Buzz already
   * scopes this by community, resolved from the relay host before the request is
   * even authenticated (`ARCHITECTURE.md` §3 Step 0). The relay URL *is* the
   * workspace, so a workspace Folder would be a worse copy of something the
   * substrate already guarantees.
   *
   * That unscoped first query is also why this method needs no change for
   * REW-11: a global project record comes back from exactly the same filter,
   * and `contentFolder` reads its `buzz-channel` where it used to read `h`.
   *
   * **Issues are discovered directly as well as through their projects** — see
   * SHI-7 and the note inside. Reaching them only through a parent loses every
   * issue whose parent was deleted, which was 12 of 13 unreachable issues on
   * production.
   *
   * At least two round trips, and they cannot be collapsed: the widening
   * query's `#h` list *is* the answer to the discovery one.
   *
   * Folded as a single stream at the end rather than per Folder. Not an
   * optimisation — a project's record and its older issues can sit in
   * different Folders, and folding those separately would drop changes.
   */
  async loadAll(): Promise<WorkspaceState> {
    return foldWorkspace(await this.loadAllEvents())
  }

  /**
   * `loadAll` without the fold, for a caller that will re-read part of it — see
   * `reloadFolders`.
   *
   * **Each change is read once** (APP-4). Every change this reader can see is
   * one read of the whole kind, beside discovery rather than inside it, and the
   * Folder reads leave changes out. On 28 Oct the Folder reads carried 37.9 MB
   * of changes in one 43 MB answer that held the page up for about 4 s, and
   * the sidebar's listing read 26.4 MB of the same changes again by `#a`.
   * `read` is a load query (`createLoadQuery`, paged): pass the one the listing
   * reads through and the listing's change reads are answered from this one.
   *
   * **Conversations only where `threads` says** (APP-5). On 28 Oct every
   * Folder's messages, comments and edits were 4.56 MB of 3,704 events, read
   * on each load for screens nobody had open. The app passes the Folders its
   * screen draws, asked as each Folder is read; `loadAll` reads every one.
   */
  async loadAllEvents(read: QueryFn = this.loadQuery(), threads: (folder: string) => boolean = () => true): Promise<WorkspaceEvents> {
    return this.loadByFields(read, threads, Date.now())
  }

  /**
   * `loadAllEvents` by the fields (ALO-5, ALL-8): no read of every change. Each
   * project is its first record and its fields' current changes, without the
   * text (§6.13) — about 3 KB however often it was edited, where every change
   * to every project was 25.7 MB of a cold load on 29 Oct. Issue changes are
   * read by the issues' `#a` once their roots are in: one more round trip.
   * Every other step is `loadAllEvents`'s.
   *
   * Issues switch on their own (ISS-4): with theirs on, each issue is its first
   * record and its fields' current changes from the list read, which is also
   * how they are found — about 5 MB for 958 issues where every change to every
   * issue was 25.6 MB on 16 Nov, and further edits add nothing. Which project
   * one is in is its newest `project` change, which the list carries. Each
   * switch off reads that kind's every change by `#a`, as before.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-is-its-fields-each-kept-in-order-by-the-relay.md
   */
  private async loadByFields(read: QueryFn, threads: (folder: string) => boolean, at: number): Promise<WorkspaceEvents> {
    const fetched = new Set<string>()
    const threadsAt: Record<string, number> = {}
    // With issues listed, a team's read asks for no issue first records: the list already holds every
    // issue there is, and leaves a deleted one out, which a team read would bring back with no changes
    // (a Todo nobody set) and 3.4 MB of first records a second time (ISS-4, measured 18 Nov).
    const kinds = (folder: string) => loadKinds(threads)(folder).filter((kind) => kind !== KIND.ISSUE)
    const listing = this.listEvery(KIND.ISSUE)
    listing.catch(() => undefined)
    const [plain, listed] = await Promise.all([read([{ kinds: [KIND.PROJECT] }]), listing])
    const found = [...plain, ...listed.flatMap((file) => file.events)]
    const projects = this.fileEvents(KIND.PROJECT, read, IN_ORDER, found, this.openedProjects)
    const issues = this.fileEvents(KIND.ISSUE, read, IN_ORDER, found, this.openedIssues, 'all', listed)
    const changes = Promise.all([projects, issues]).then((parts) => parts.flatMap((part) => part.events))
    changes.catch(() => undefined)
    const roots = await this.widen(found, fetched, {}, read, kinds, threadsAt)
    const all = await this.widen([...roots.events, ...(await changes)], fetched, {}, read, kinds, threadsAt)
    const [{ texts }, { texts: issueTexts }] = await Promise.all([projects, issues])
    const folders = new Set(all.folders)
    const events = all.events.filter((event) => event.kind !== KIND.CHANGE || folders.has(folderOfEvent(event) ?? ''))
    return {
      events,
      folders: all.folders,
      readAt: Object.fromEntries([...foldersOf(events)].filter((folder) => folders.has(folder)).map((folder) => [folder, at])),
      threadsAt,
      mentionsOf: [],
      texts,
      issueTexts,
    }
  }

  /**
   * The opened project or issue, read before the whole workspace (APP-4).
   *
   * Its record by `d`, which finds a global project record too, then its own
   * Folder whole — and for an issue its project's record and that project's
   * own Folder, which holds the project's archive and renames: an issue under
   * an archived project is read-only (an-archived-file-is-read-only-in-every-app).
   * Usually the issue's own Folder, so two round trips; an issue filed
   * elsewhere, or moved (the move is a change in the issue's Folder), takes
   * one or two more. The page draws from this while `loadAllEvents` runs. An
   * issue of the project filed in another Folder joins its list when that
   * lands (Miky, 28 Oct). On 28 Oct the whole read took 5–6 s and this 0.4–0.7 s.
   *
   * Not for a re-read: `readAt` is empty, so nothing here is kept as read. Its
   * Folders' conversations are read with it, and `threadsAt` says so (APP-5).
   *
   * A record by `d` is one request, not paged: the relay keeps one per author
   * and address, so the answer is a handful. Paged, the tab's first query
   * spent a second round trip confirming that (`queryAll` has seen no page
   * yet), about 0.2 s before the page could draw.
   */
  async loadOpened(opened: { kind: 'project' | 'issue'; d: string }): Promise<WorkspaceEvents> {
    const byD = (kind: number, ds: string[]): Promise<SignedEvent[]> =>
      this.relay.query([{ kinds: [kind], '#d': ds, limit: OPENED_RECORDS_LIMIT }])
    return this.openedByFields(opened, await byD(opened.kind === 'project' ? KIND.PROJECT : KIND.ISSUE, [opened.d]), byD)
  }

  /**
   * `loadOpened` by the fields (ALO-5, ALL-8): the Folders are read without their
   * changes, the projects by their fields — the opened one with its current
   * text, and kept so every whole load reads that text again — and the issues'
   * changes by `#a`. Opening a project reads none of its history; its Overview
   * reads them with the page's facts (`useFeedJudges`'s `changes`).
   */
  private async openedByFields(
    opened: { kind: 'project' | 'issue'; d: string },
    found: SignedEvent[],
    byD: (kind: number, ds: string[]) => Promise<SignedEvent[]>,
  ): Promise<WorkspaceEvents> {
    let events = found
    const read = new Set<string>()
    const threadsAt: Record<string, number> = {}
    // Each Folder's conversation is paged as every Folder read is; its projects and issues come at once, so their changes need not wait for it.
    const talk: Promise<SignedEvent[]>[] = []
    const query: QueryFn = this.read
    // An opened file's fields and text need only its record, so they are read beside its Folder, not after it — where its kind is read by its fields.
    const ownKind = opened.kind === 'project' ? KIND.PROJECT : KIND.ISSUE
    const ownOpened = opened.kind === 'project' ? this.openedProjects : this.openedIssues
    const isOwn = (event: SignedEvent) => event.kind === ownKind && event.tags.some((t) => t[0] === 'd' && t[1] === opened.d)
    const own = found.filter(isOwn)
    for (const root of own) ownOpened.add(`${ownKind}:${root.pubkey}:${opened.d}`)
    const first = this.fileEvents(ownKind, query, IN_ORDER, own, ownOpened, 'these')
    first.catch(() => undefined)
    for (let round = 0; round < 3; round++) {
      const state = readState(events, referencedAddresses)
      const issues = opened.kind === 'issue' ? state.issues.filter((issue) => issue.id === opened.d) : []
      const parents = new Set(issues.flatMap((issue) => (issue.projectAddr ? [issue.projectAddr] : [])))
      const projects = state.projects.filter((project) => (opened.kind === 'project' ? project.id === opened.d : parents.has(project.addr)))
      const folders = [...new Set([...projects.map((project) => project.contentFolder), ...issues.map((issue) => issue.folder)])].filter((folder) => folder && !read.has(folder))
      const missing = [...parents].filter((addr) => !projects.some((project) => project.addr === addr)).map((addr) => addr.split(':').slice(2).join(':'))
      if (!folders.length && !missing.length) break
      for (const folder of folders) assertFolderId(folder)
      for (const folder of folders) read.add(folder)
      const said =this.readFolderEvents(folders, {}, {}, this.queryAll, THREAD_KINDS, threadsAt)
      said.catch(() => undefined)
      talk.push(said)
      const [inFolders, records, current] = await Promise.all([
        this.openedRead(folders.map((folder) => ({ kinds: [KIND.PROJECT, KIND.ISSUE], '#h': [folder] }))),
        missing.length ? byD(KIND.PROJECT, missing) : Promise.resolve([]),
        // An opened issue's current fields, beside its own Folder: a moved one's project is its newest `project` change, so the next round reads that project.
        round === 0 && opened.kind === 'issue' ? first.then((file) => file.events) : Promise.resolve([]),
      ])
      events = mergeRead(events, [...inFolders, ...records, ...current])
    }
    const rest = events.filter((event) => !isOwn(event))
    const [early, projects, issues, conversations] = await Promise.all([
      first,
      this.fileEvents(KIND.PROJECT, query, IN_ORDER, rest, this.openedProjects, 'these'),
      this.fileEvents(KIND.ISSUE, query, IN_ORDER, rest, this.openedIssues, 'these'),
      Promise.all(talk),
    ])
    const ownTexts = (on: boolean) => (on ? early.texts : [])
    return {
      events: mergeRead(events, [...conversations.flat(), ...early.events, ...projects.events, ...issues.events]),
      folders: [...read],
      readAt: {},
      threadsAt,
      mentionsOf: [],
      texts: [...ownTexts(opened.kind === 'project'), ...projects.texts],
      issueTexts: [...ownTexts(opened.kind === 'issue'), ...issues.texts],
    }
  }

  /**
   * `filters` for the opened page, in one request where it can be. Paged, a
   * cold tab spends a second round trip confirming each page it has no bound
   * for yet, and with the switch on the issues' changes waited for the Folder's
   * confirmation and then their own: the project's title drew 0.6 s later
   * than with it off (3 Nov). Unpaged is enough here because this page is shown
   * only until the whole load lands, which reads all of it again paged; an
   * answer that may have been cut short at the relay's ceiling is paged here too.
   */
  private async openedRead(filters: Record<string, unknown>[]): Promise<SignedEvent[]> {
    if (!filters.length) return []
    if (filters.length <= MAX_FILTERS_PER_QUERY) {
      const events = await this.relay.query(filters.map((filter) => ({ ...filter, limit: RELAY_PAGE_CEILING })) as never)
      if (events.length < RELAY_PAGE_CEILING) return events
    }
    return this.queryAll(filters)
  }

  /**
   * `previous` with the conversations `wanted` asks for (APP-5): each wanted
   * Folder's messages, comments and edits it does not hold yet, and for each
   * file in `about`, every Folder of `previous` holding a message, comment or
   * edit that names it by `a`, or a comment on it by `A` — read whole, so a
   * mention draws as its thread and a file's comments filed in a Folder it
   * has since left are still its own, as when every Folder was read. A Folder outside `previous` is left to
   * Mentioned in's read across the relay (`mentionThreads`), as before.
   *
   * Ship's lists count an issue's conversations wherever they are, and its
   * Activity lists a mention from any Folder it loads; with conversations read
   * only for the screen, this is what keeps both as they were. A mention only
   * in a message's text, with no `a`, in a Folder the screen does not show, is
   * not found — on 28 Oct the only ones were test messages in a throwaway Folder.
   */
  async readThreads(previous: WorkspaceEvents, wanted: ThreadsWanted): Promise<WorkspaceEvents> {
    const about = wanted.about.filter((addr) => !previous.mentionsOf.includes(addr))
    const known = new Set(previous.folders)
    const mentioning = about.length
      ? foldersOf(await this.queryAll([{ kinds: [...THREAD_KINDS], '#a': about }, { kinds: [KIND.COMMENT], '#A': about }]))
      : new Set<string>()
    const folders = [...new Set([...wanted.folders, ...[...mentioning].filter((folder) => known.has(folder))])].filter((folder) => previous.threadsAt[folder] === undefined)
    const threadsAt = { ...previous.threadsAt }
    const own = (wanted.own ?? []).filter((addr) => !previous.ownOf?.includes(addr))
    // Stamped before the read, as `readAt`: a re-read of a live Folder from then misses nothing said meanwhile.
    const at = Date.now()
    const live = (wanted.live ?? []).filter((folder) => threadsAt[folder] === undefined && previous.liveAt?.[folder] === undefined)
    // A project the screen draws, opened by navigating: its current text, which no list read carries (ALO-5).
    const [fresh, owned, opened] = await Promise.all([
      this.readFolderEvents(folders, {}, {}, this.queryAll, THREAD_KINDS, threadsAt),
      this.ownThreads(own),
      this.openTexts(about, wanted.changes ?? [], previous),
    ])
    const ownOf = [...(previous.ownOf ?? []), ...own]
    const liveAt = { ...previous.liveAt, ...Object.fromEntries(live.map((folder) => [folder, at])) }
    return {
      ...previous,
      events: this.deleted.drop(mergeRead(previous.events, [...fresh, ...owned, ...opened.events])),
      threadsAt,
      mentionsOf: [...previous.mentionsOf, ...about],
      ...(ownOf.length ? { ownOf } : {}),
      ...(Object.keys(liveAt).length ? { liveAt } : {}),
      ...(previous.texts ? { texts: [...previous.texts, ...opened.texts] } : {}),
      ...(previous.issueTexts ? { issueTexts: [...previous.issueTexts, ...opened.issueTexts] } : {}),
    }
  }

  /**
   * The conversations about `files`, read by what they are about rather than as
   * the whole conversation of the Folder they sit in (ALO-27): a topic's page in
   * Ship read its team's whole chat, 0.38 MB on 13 Nov and growing with every
   * message anyone in the team wrote, to draw one topic's.
   *
   * A comment on a file and every reply under it name the file by `A` (§6.4: a
   * reply keeps its comment's `A`), and an older message about one names it by
   * `a`; so one read finds them, and one more by `#e` brings what names them
   * only by id: the edits, and a `kind:9` reply to a `kind:9` message. Only
   * when such replies came back, a third brings their edits. A reply counts
   * only in its root's own Folder, as in a Folder's read.
   */
  private async ownThreads(files: readonly string[]): Promise<SignedEvent[]> {
    if (!files.length) return []
    const about = await this.queryAll([
      { kinds: [...THREAD_KINDS], '#a': [...files] },
      { kinds: [KIND.COMMENT], '#A': [...files] },
    ])
    const held = new Map(about.map((event) => [event.id, event]))
    const named = async (ids: readonly string[], kinds: readonly number[]) => {
      if (!ids.length) return []
      const filters = []
      for (let at = 0; at < ids.length; at += IDS_PER_FILTER) filters.push({ kinds: [...kinds], '#e': ids.slice(at, at + IDS_PER_FILTER) })
      return (await this.queryAll(filters)).filter((event) => !held.has(event.id))
    }
    const messages = (events: Iterable<SignedEvent>) => [...events].filter((event) => event.kind !== KIND.MESSAGE_EDIT).map((event) => event.id)
    const byId = await named(messages(held.values()), [KIND.MESSAGE, KIND.MESSAGE_EDIT])
    const replies = byId.filter((event) => event.kind === KIND.MESSAGE)
    const inRootsFolder = replies.filter((reply) =>
      reply.tags.some((t) => t[0] === 'e' && held.get(t[1] ?? '') && folderOfEvent(held.get(t[1]!)!) === folderOfEvent(reply)),
    )
    for (const event of [...byId.filter((event) => event.kind === KIND.MESSAGE_EDIT), ...inRootsFolder]) held.set(event.id, event)
    for (const event of await named(messages(inRootsFolder), [KIND.MESSAGE_EDIT])) held.set(event.id, event)
    return [...held.values()]
  }

  /** A query for one load (`createLoadQuery`, paged): see `loadAllEvents`. */
  private loadQuery(): QueryFn {
    return createLoadQuery(this.queryAll, { paged: true })
  }

  /**
   * Re-read only `folders`, keeping the rest of a previous read as it was —
   * PER-17 — and from each only what is new since it was last read (APP-4).
   *
   * PER-17 dropped a Folder and read all of it again, which was about 577 ms
   * when it was written. By 28 Oct one live event re-read 15–39 MB, five times
   * in 20 s of a tab nobody touched. So a Folder read before is asked only for
   * events dated from its last read minus `COMMIT_FLOOR_SECS` on the relay's
   * clock, and the answer is merged into what was kept: an edit, a change or a
   * replaced record arrives as a new event either way. What this tab deleted,
   * and what a deletion the re-read returns names, is dropped (`Deletions`).
   * While the relay's clock is unknown it looks back `RELAY_DRIFT_SECS`
   * further on this computer's, and never later than the newest event read
   * allows: the relay took that within `RELAY_DRIFT_SECS` of its own clock, so
   * a computer clock far ahead still misses nothing. A Folder not read before
   * is read whole, as PER-17 did.
   *
   * Then the same widening pass runs, so a Folder this change introduced — an
   * issue filed into one not read before — is fetched rather than folded
   * without its changes.
   *
   * What it cannot see is anything *outside* those Folders: a global project
   * record (`buzz-channel`, no `h`) or a Folder the discovery query would newly
   * turn up. Those need `loadAll`, which is why the app still reads everything
   * on load and on focus.
   */
  async reloadFolders(previous: WorkspaceEvents, folders: string[]): Promise<WorkspaceEvents> {
    const scope = new Set(folders)
    if (!scope.size) return previous
    const skew = await this.clockSkewMs()
    // The relay dated nothing it took more than its drift after its own clock; a minute more for the read itself.
    const newest = previous.events.reduce((max, event) => Math.max(max, event.created_at), 0)
    const latest = newest - RELAY_DRIFT_SECS - COMMIT_FLOOR_SECS - 60
    const sinceOf = (at: number) => {
      const local = Math.floor((at - (skew ?? 0)) / 1000) - COMMIT_FLOOR_SECS - (skew === null ? RELAY_DRIFT_SECS : 0)
      return skew === null && newest ? Math.max(0, Math.min(local, latest)) : local
    }
    const since: Record<string, number> = {}
    for (const folder of scope) if (previous.readAt[folder] !== undefined) since[folder] = sinceOf(previous.readAt[folder])
    const readAt = { ...previous.readAt }
    const threadsAt = { ...previous.threadsAt }
    const liveAt = { ...previous.liveAt }
    // A live Folder's new conversation, from when it was last asked (ALO-27): its whole conversation is never read here.
    const live = new Set([...scope].filter((folder) => threadsAt[folder] === undefined && liveAt[folder] !== undefined))
    const kept = previous.events.filter((event) => {
      const folder = folderOfEvent(event)
      if (folder && live.has(folder) && THREAD_KINDS.includes(event.kind)) return true
      return !folder || !scope.has(folder) || since[folder] !== undefined
    })
    // A Folder's conversation only where it is held (APP-5): one a screen has not asked for stays unread.
    const kinds = (folder: string) => [...(threadsAt[folder] === undefined ? FOLDER_KINDS_BUT_THREADS : FOLDER_KINDS), KIND.DELETION]
    const liveSince = [...live].map((folder) => ({ kinds: [...THREAD_KINDS], '#h': [folder], since: sinceOf(liveAt[folder]!) }))
    const at = Date.now()
    const fresh = await this.readFolderEvents([...scope], readAt, since, this.queryAll, kinds, undefined, liveSince)
    for (const folder of live) liveAt[folder] = at
    for (const event of fresh) if (event.kind === KIND.DELETION) this.deleted.note(event)
    // A live Folder keeps its held conversation through a whole re-read, so it is checked for lost access as well.
    const lost = await this.lostFolders(this.deleted.drop(kept), [...new Set([...Object.keys(since), ...live])], foldersOf(fresh))
    if (lost.size) {
      // Read whole, as a Folder never read: what this reader may still see, and nothing if it may see nothing.
      for (const folder of lost) delete readAt[folder]
      fresh.push(...(await this.readFolderEvents([...lost], readAt, {}, this.queryAll, kinds)))
    }
    const stillHeld = lost.size ? kept.filter((event) => !lost.has(folderOfEvent(event) ?? '')) : kept
    const read = mergeRead(stillHeld, fresh.filter((event) => event.kind !== KIND.DELETION))
    const widened = await this.widen(this.deleted.drop(read), new Set([...previous.folders, ...scope]), readAt, this.queryAll, FOLDER_KINDS_BUT_THREADS, threadsAt, previous.mentionsOf)
    // A text read before stays held: a newer one is a change in its Folder, which this re-read brings. So does a
    // file's own conversation: what is new in it is in its live Folder's re-read.
    return {
      ...widened,
      ...(previous.texts ? { texts: previous.texts } : {}),
      ...(previous.issueTexts ? { issueTexts: previous.issueTexts } : {}),
      ...(previous.ownOf ? { ownOf: previous.ownOf } : {}),
      ...(Object.keys(liveAt).length ? { liveAt } : {}),
    }
  }

  /**
   * The Folders a re-read since a time answered nothing for and whose held
   * events the relay no longer gives this reader.
   *
   * The relay answers a reader removed from a Folder with nothing, the same
   * answer as a quiet Folder, so a re-read since a time cannot tell the two
   * apart. One event each held from it, asked for by id, can: still readable,
   * the Folder was quiet; gone, the reader lost it, and what it held goes too.
   * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
   */
  private async lostFolders(held: readonly SignedEvent[], reread: readonly string[], answered: Set<string>): Promise<Set<string>> {
    const quiet = new Set(reread.filter((folder) => !answered.has(folder)))
    const probe = new Map<string, string>()
    for (const event of held) {
      const folder = folderOfEvent(event)
      if (folder && quiet.has(folder) && !probe.has(folder)) probe.set(folder, event.id)
    }
    if (!probe.size) return new Set()
    const found = new Set((await this.queryAll([{ ids: [...probe.values()] }])).map((event) => event.id))
    return new Set([...probe].filter(([, id]) => !found.has(id)).map(([folder]) => folder))
  }

  private async widen(
    events: SignedEvent[],
    fetched: Set<string>,
    readAt: Record<string, number>,
    read: QueryFn = this.queryAll,
    kinds: KindsOf = FOLDER_KINDS,
    threadsAt: Record<string, number> = {},
    mentionsOf: string[] = [],
  ): Promise<WorkspaceEvents> {
    /**
     * Widen until no new Folder appears.
     *
     * Every project's own Folder and every issue's. A Folder read can turn up
     * an object the discovery query did not — one named by a reference, or a
     * project only a Folder's events reach — so it repeats until nothing new
     * appears. The bound is four, so a pathological chain degrades to a
     * partial read rather than an unbounded fan-out.
     *
     * Threads anchored at a project but filed elsewhere — in the Folder a
     * retired `folder` change used to point at (MAN-5) — are reached because
     * each such Folder holds that project's issues. Measured on production
     * on 2026-10-02: 0 of the 24 formerly re-pointed Folders would go unread.
     */
    for (let pass = 0; pass < 4; pass++) {
      const state = readState(events, referencedAddresses)
      const wanted = new Set<string>()
      for (const project of state.projects) {
        if (project.contentFolder && !fetched.has(project.contentFolder)) wanted.add(project.contentFolder)
      }
      /*
        An issue's own Folder, which is NOT reachable from its project when the
        project is gone — and skipping it is worse than not finding the issue
        at all.

        The issue root carries no status and no assignee by design; both are
        `kind:1851` changes living in the issue's Folder. Fold an issue without
        them and it renders with the *default* status, confidently.

        Measured on the thirteen by folding both ways and diffing: 14 change
        events target them, and they land on **2 distinct issues** — both of
        which are `done` and assigned, and both of which would have come back
        `todo` and unassigned. (The event count is not the issue count: six
        status changes were one ticket moved through its lifecycle several
        times.) Two wrong rows is a smaller number than thirteen missing ones
        and a worse outcome, because a missing row is noticed and a wrong
        status is believed.
      */
      for (const issue of state.issues) {
        if (issue.folder && !fetched.has(issue.folder)) wanted.add(issue.folder)
      }
      if (!wanted.size) break
      for (const folder of wanted) fetched.add(folder)
      events = [...events, ...(await this.readFolderEvents([...wanted], readAt, {}, read, kinds, threadsAt))]
    }

    return { events, folders: [...fetched], readAt, threadsAt, mentionsOf }
  }

  /**
   * Raw events for one or more Folders — for debugging and verification.
   *
   * **One filter per Folder, not one filter with an `#h` array — but not for
   * the reason this comment used to give.**
   *
   * It said Buzz does not OR the values of a tag filter, and that
   * `{'#h': [A, B]}` returns only A's events. Re-measured against production
   * 2026-09-07: **it returns both.** Two Folders holding 13 and 3 events came
   * back as 16; at `limit: 5` the answer was 5 drawn from both, which is
   * NIP-01 behaving exactly as written. Whatever was seen before, that is not
   * what the relay does now, and the belief had been reasoned from ever since
   * without being re-checked.
   *
   * The shape survives the correction because the real reason is the `limit`.
   * One filter over thirty-six Folders shares **one** limit, so a busy Folder
   * crowds the others out; NIP-01 has no truncation signal, so what a reader
   * gets is a short read with no error — a project whose issues have silently
   * vanished. One filter per Folder gets the relay's clamp *per Folder*,
   * measured: ten filters at `limit: 5` returned 48 events, not 5.
   *
   * And it is a single round trip again. `queryAll` batches every filter's
   * first page into one `POST /query` since protocol 0.15.0, so the per-Folder
   * shape no longer costs a request per Folder — this read went from 39
   * requests to 3 against production.
   */
  async rawFolders(folders: string[]): Promise<SignedEvent[]> {
    return this.readFolderEvents(folders, {})
  }

  /**
   * `rawFolders`, noting in `readAt` when each Folder was read, and asking a
   * Folder in `since` only for events from that time (seconds, relay clock).
   * Stamped before the request goes out, so the next `since` covers anything
   * committed while it was answered. A Folder that answered nothing keeps the
   * stamp it had: it may be one this reader cannot read yet, and once it can,
   * its first re-read must be whole.
   *
   * A Folder asked for its conversation is noted in `threadsAt` whatever it
   * answered (APP-5): a Folder with no messages holds all of them.
   */
  private async readFolderEvents(
    folders: string[],
    readAt: Record<string, number>,
    since: Record<string, number> = {},
    read: QueryFn = this.queryAll,
    kinds: KindsOf = FOLDER_KINDS,
    threadsAt?: Record<string, number>,
    /**
     * Filters sent in the same request: a live Folder's new conversation (ALO-27). They mark nothing as held; an
     * answer from one of `folders` stamps its `readAt` as any answer does, which is right, since it was asked too.
     */
    alongside: readonly Record<string, unknown>[] = [],
  ): Promise<SignedEvent[]> {
    for (const folder of folders) assertFolderId(folder)
    if (!folders.length) return []
    const at = Date.now()
    // Decided once, before the read: what is noted as held is what was asked, whatever the screen wants by the answer.
    const asked = new Map(folders.map((folder) => [folder, [...kindsFor(kinds, folder)]]))
    // One filter per Folder, and the relay clamps per filter — so this gets the
    // ceiling for each Folder rather than sharing one across all of them.
    const events = await read([
      ...folders.map((folder) => {
        const of = asked.get(folder) ?? []
        return since[folder] === undefined ? { kinds: of, '#h': [folder] } : { kinds: of, '#h': [folder], since: since[folder] }
      }),
      ...alongside,
    ])
    for (const folder of foldersOf(events)) if (folders.includes(folder)) readAt[folder] = at
    if (threadsAt) for (const [folder, of] of asked) if (of.includes(KIND.COMMENT)) threadsAt[folder] = at
    return events
  }

  /**
   * Every message that may list under `address`'s Mentioned in, wherever it was
   * written, and the thread it sits in — PEEKM-7.
   *
   * The workspace read holds only the Folders Ship loads, so a Peek topic
   * message or a Leaf comment on a document that links an issue never reaches
   * it. This is the shared reader's own read across the relay (interop's
   * `readMentionedIn`: the candidates by `#a`, the messages their edits edit,
   * every edit of each), and then, for a candidate in a Folder outside `known`,
   * its thread — the root, the messages under it and their edits — so the row
   * draws as a thread. Raw events, for a local fold beside the workspace's; the
   * links are asked by the page's reader, so none is asked here.
   *
   * Bounded, since anyone who can write where the viewer reads can tag the
   * address: the newest {@link MAX_MENTION_THREADS} threads, one page each of
   * replies and edits. A reply counts only in its root's own Folder — an `e`
   * naming a root from elsewhere does not put a message in that conversation.
   *
   * Throws when a read is refused: the caller keeps what it held.
   */
  async mentionThreads(address: string, known: readonly string[] = []): Promise<SignedEvent[]> {
    const read = new Map<string, SignedEvent>()
    const keep = (events: SignedEvent[]) => {
      for (const event of events) read.set(event.id, event)
      return events
    }
    const query: QueryFn = withTimes(async (filters) => keep(await this.relay.query(filters as never)), this.times)
    await readMentionedIn(query, address, { commentKinds: [KIND.COMMENT] })
    const loaded = new Set(known)
    const outside = readState([...read.values()], referencedAddresses)
      .conversations.filter((conversation) => !loaded.has(conversation.root.folder))
      .sort((a, b) => b.lastAt - a.lastAt)
      .slice(0, MAX_MENTION_THREADS)
    if (!outside.length) return [...read.values()]
    const folderOf = new Map(outside.map((conversation) => [conversation.id, conversation.root.folder]))
    const roots = [...folderOf.keys()]
    const messages = [KIND.MESSAGE, KIND.COMMENT]
    const answered = await this.relay.queryAll(
      [
        { ids: roots, kinds: messages, limit: roots.length },
        { kinds: messages, '#e': roots, limit: MENTION_THREAD_PAGE },
        { kinds: [KIND.COMMENT], '#E': roots, limit: MENTION_THREAD_PAGE },
      ],
      { maxPages: 1 },
    )
    const thread = keep(
      answered.filter(
        (event) =>
          folderOf.has(event.id) ||
          event.tags.some((tag) => (tag[0] === 'e' || tag[0] === 'E') && folderOf.has(tag[1]) && folderOf.get(tag[1]) === folderOfEvent(event)),
      ),
    )
    const ids = [...new Set(thread.map((event) => event.id))]
    if (ids.length) keep(await this.relay.queryAll([{ kinds: [KIND.MESSAGE_EDIT], '#e': ids, limit: MENTION_THREAD_PAGE }], { maxPages: 1 }))
    return [...read.values()]
  }

  /**
   * Resolve a single object by address, without knowing its Folder.
   *
   * This is what makes an inbound `nostr:naddr…` work: a pointer carries the
   * kind, author and `d`, but not the container, and asking the user which
   * Folder their link belongs to would defeat the point of the link.
   *
   * Peek already relies on this exact query shape working without an `#h`
   * filter (`projection.ts`), so the capability is proven rather than assumed —
   * access control still applies, it is the *scoping* that is not required.
   */
  async resolveObject(
    address: string,
  ): Promise<{ event: SignedEvent; folder: string } | null> {
    const [kind, pubkey, d] = address.split(':')
    if (!kind || !pubkey || d === undefined) return null
    const events = await this.relay.query([
      { kinds: [Number(kind)], authors: [pubkey], '#d': [d], limit: 1 },
    ])
    const event = events.find((e) => e.tags.find((t) => t[0] === 'd')?.[1] === d)
    if (!event) return null
    // `h` first, then `buzz-channel`: a REW-11 project record is global and has
    // no `h` at all, so keying only on `h` would resolve the event and then
    // throw it away — reported to the person as "you may not have access",
    // which would be a lie about the one record type most likely to be public.
    const folder =
      event.tags.find((t) => t[0] === 'h')?.[1] ??
      event.tags.find((t) => t[0] === 'buzz-channel')?.[1]
    return folder ? { event, folder } : null
  }

}
