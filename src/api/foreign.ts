/**
 * Rendering another app's objects — Ship's half of PRO-7.
 *
 * **Ship has been a producer and nothing else.** It publishes a manifest saying
 * how its projects and issues should be drawn elsewhere, and has never drawn
 * anyone else's. Peek has been the only consumer since the layer was built, so
 * every line of the runtime has had exactly one caller and no second opinion —
 * which is the bill SHA-7 exists to pay, and PRO-1 deliberately left this
 * ticket in front of publishing the package.
 *
 * This file is the second opinion. It is deliberately thin: everything that
 * knows what a manifest *is* lives in the vendored runtime, and everything here
 * is Ship supplying its environment. If this file ever needs to know what Peek
 * is, the layer has failed and that belongs on PRO-7 rather than being worked
 * around here.
 */
import { addrToNaddr, changeTypeOf, pointerToAddress, referenceToPointer, type SignedEvent, type UnsignedEvent } from '@estiva-app/protocol'
import type { CreatableKindRead, LauncherApplied, LauncherApply } from '@estiva-app/launcher'
import type { AddressPointer } from '@estiva-app/protocol'
import { failureReason } from './failureReason'
import {
  actionAppliesTo,
  buildActionEvents,
  createFile,
  KIND_CHANNEL_METADATA,
  TEXT_FIELD,
  resolveActingManifest,
  conversationCountsOf,
  archiveImpact,
  createLoadQuery,
  withTimes,
  createPeopleCache,
  createProjectionCache,
  peopleViaRelay,
  readAllManifests,
  ADDED_APPS_FILTER,
  fromAddedApps,
  listFolders,
  topLevelFolders,
  nestingOf,
  resolveFolderContents,
  resolveForeignEvent,
  resolveForeignObject,
  resolveForeignRoots,
  fileCandidates,
  folderOf,
  isArchived,
  openFile,
  writeChange,
  searchFileReferences,
  readTopics,
  readYourTopics,
  topicsOfFile,
  type ReadTopic,
  type TopicsRead,
  type YourTopicsRead,
  type FolderContents,
  type FolderSummary,
  type ForeignObject,
  type QueryFn,
  type TimesFn,
  resolveManifest as resolveFileManifest,
  ARTIFACT_TYPE as ARTIFACT,
} from '@estiva-app/interop'
import { copyRelay } from '../nostr/copyRelay'
import { copyWasKept } from '../nostr/deviceCopy'

/** Chain-walking, from the runtime — one implementation, not one per consumer. */
export { pickWidget } from '@estiva-app/interop'
import { KIND_CHANGE, placeFilters, placeListing, teamMembersOf, type Listed, type Place, type ReferenceCandidate, type TeamMember } from '@estiva-app/conversation'
import { relatedTo } from '@/lib/ownKinds'
import { safeLink } from '@/lib/handoff'
import { highlightLinkOn } from '@/lib/highlightLink'
import { rememberFileTeams, rememberPrivateTeams } from '@/lib/insideLinks'
import { KIND } from '../nostr/kinds'
import { DOCUMENT_TYPE, ISSUE_TYPE, PROJECT_TYPE, TOPIC_TYPE } from '@estiva-app/protocol'
import { relay, searchedTypes, signer, times } from './store'
import { profileKeys, standingOf } from './profileKeys'

export type { ForeignObject, ResolvedSlot, FolderContents, FolderSummary } from '@estiva-app/interop'

/**
 * The one environment touch the runtime takes: a filter query.
 *
 * ADR 0002 §10 constraint 2 in practice — the runtime reaches for nothing and
 * is handed everything. Ship's relay is authenticated the same way the rest of
 * the app's reads are, so a reference to a Folder the viewer cannot see comes
 * back `unreachable` rather than throwing.
 *
 * Each event once: the relay answers every filter on its own, so a file two filters match comes back twice — an
 * issue asked by its own card and as its project's (ALO-23) — and the project's card would list it twice.
 */
/*
  Signed in, a list asked again is caught up from the copy on the device (SPD-6), so a team's listing asks the
  workspace's project list, nearly free after the first open, and not `#buzz-channel`: a tag the copy cannot judge, which
  sent the team's whole read (820 KB on Miky's) to the relay on every reopen (3 Dec). Peek's reads do the same (THE-11).
*/
// Only on a reopen, whose copy holds the list: on a first open, or one that found the copy empty, the project list
// would be asked whole on every load, about 460 KB on Miky's, instead of a few KB a team (ship#487 review).
const caughtUp = (read: QueryFn): QueryFn => {
  if (signer.kind !== 'estiva-id') return read
  const asked = Object.assign((filters: Record<string, unknown>[]) => read(filters), read.times ? { times: read.times } : {}) as QueryFn
  return Object.defineProperty(asked, 'catchesUpLists', { get: () => (copyWasKept() ? true : undefined), enumerable: true })
}

/**
 * A card's list of what is in a file, a project's issues, asked by the manifest's `limit` (200 for Ship's). A list
 * with a limit that could cut it is never compared with the copy (SPEC §6.13), so each change in an open topic's
 * project, and each reopen, downloaded the project's whole list again: 75 KB on Miky's, 2 MB in two busy minutes
 * (e52a0229). Asked whole, as Ship asks its own issue list, it is compared, and only what changed comes down.
 */
function isChildList(filter: Record<string, unknown>): boolean {
  return filter.fields === 'newest' && Array.isArray(filter['#a']) && typeof filter.limit === 'number' && Object.keys(filter).every((key) => ['fields', 'kinds', '#a', 'limit'].includes(key))
}

/**
 * The most such lists compared in one read. Each is a question of its own on the socket, which takes 30 in six seconds
 * (`SHIP_PACING`), and a topic of many documents asks each one's pages at once: more than this go in one request.
 */
const COMPARED_CHILD_LISTS = 4

async function readChildLists(lists: Record<string, unknown>[]): Promise<SignedEvent[]> {
  const events: SignedEvent[] = await relay.queryAll(lists.map(({ limit: _limit, ...whole }) => whole) as never)
  // The newest `limit` files, as the relay would have cut each list, and none of the others' changes.
  const over = new Set<string>()
  for (const { kinds, '#a': parents, limit } of lists as { kinds?: number[]; '#a': string[]; limit: number }[]) {
    const files = events.filter((event) => (!kinds || kinds.includes(event.kind)) && event.tags.some(([name, value]) => name === 'a' && parents.includes(value)))
    if (files.length <= limit) continue
    for (const file of files.sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1)).slice(limit)) over.add(addressOf(file))
  }
  return over.size ? events.filter((event) => !over.has(addressOf(event)) && !event.tags.some(([name, value]) => name === 'a' && over.has(value))) : events
}

const addressOf = (event: SignedEvent): string => `${event.kind}:${event.pubkey}:${event.tags.find(([name]) => name === 'd')?.[1] ?? ''}`

const query = caughtUp(
  withTimes(
    async (filters: Record<string, unknown>[]): Promise<SignedEvent[]> => {
      const children = signer.kind === 'estiva-id' ? filters.filter(isChildList) : []
      const lists = children.length <= COMPARED_CHILD_LISTS ? children : []
      const rest = filters.filter((filter) => !lists.includes(filter))
      const [events, listed] = await Promise.all([rest.length ? relay.query(rest as never) : [], lists.length ? readChildLists(lists) : []])
      return [...new Map([...events, ...listed].map((event) => [event.id, event])).values()]
    },
    // The same reader's times read: a file the list read leaves out, a deleted one, is read by its current changes and
    // still says who deleted it, never by every change it ever had (aa0ddf0c).
    (filters) => times(filters),
  ),
)

/**
 * One load of Folder reads (APP-2): a Folder listing and the Folders' contents
 * read through the same one ask the relay for each file's changes once between
 * them, and join a read already in flight. Make one per load — an action's
 * read-back, a move's listings — and drop it, so the next load reads afresh.
 * Never held at module scope: it never sees a change made after its read.
 */
export function loadQuery(): QueryFn {
  return createLoadQuery(query)
}

/**
 * The page's first load, shared by the workspace's first read and the
 * sidebar's first listing, so a change is read once between them (APP-4): the
 * workspace reads every change, and the listing's change reads are answered
 * from that. Paged, as the workspace read must be. Each takes it once and every
 * later read makes its own, so it is dropped once both have it.
 *
 * The listing asks nothing until the workspace has taken it: the workspace
 * asks for every change the moment it starts, and a listing asking first reads
 * its changes itself — 27.6 MB more on 28 Oct, once the workspace read began
 * only after the opened page's own read. The sidebar waits for the whole read
 * anyway.
 */
const firstLoadFor = new Set(['workspace', 'listing'])
let firstLoadQuery: QueryFn | undefined
let workspaceTook: () => void = () => undefined
const workspaceStarted = new Promise<void>((resolve) => (workspaceTook = resolve))
export function firstLoad(reader: 'workspace' | 'listing'): QueryFn | undefined {
  if (!firstLoadFor.delete(reader)) return undefined
  const read = (firstLoadQuery ??= createLoadQuery(caughtUp(withTimes((filters) => relay.queryAll(filters as never), (filters) => times(filters))), { paged: true }))
  if (!firstLoadFor.size) firstLoadQuery = undefined
  if (reader === 'workspace') {
    workspaceTook()
    return read
  }
  return async (filters) => {
    await workspaceStarted
    return read(filters)
  }
}

/**
 * Resolve a `nostr:naddr…` (or a bare `kind:pubkey:d`) to a foreign object.
 *
 * Returns null when the reference is malformed or no app claims the kind — both
 * of which mean "there is nothing to draw", as distinct from an object that
 * resolved and cannot be read, which comes back with `unreachable` set. Those
 * are different sentences to a reader and the widget says so.
 */
/**
 * The NIP-89 discovery half of a resolve, remembered for this tab (SHI-13).
 *
 * Every reference widget re-resolves on Ship's poll — that is PRO-10's whole
 * claim, and dropping it would turn the widget back into a screenshot with a
 * timestamp nobody can see. But two of the four round trips it cost were
 * finding out *which app draws this kind*, and that answer does not change
 * between ticks. Measured against production: three references on one issue
 * cost 10 requests a tick, and 3 with this.
 *
 * The relay meters reads at 300 a minute for the whole tab, shared with the
 * workspace poll (SHI-12), so this is budget rather than latency.
 *
 * Module scope, so it lives as long as the tab and every widget shares it — the
 * same project referenced from three issues discovers its app once. Only the
 * manifest is held; the object, its changes, its comments and its children are
 * re-read on every tick, which is what keeps the widget live.
 */
const manifests = createProjectionCache()
/**
 * Manifests as the copy on the device holds them, for every read from the copy: never the relay's cache above. The copy
 * can still list an app the workspace removed since, and one cached above would count for every read after it (SPEC §2.1).
 */
const copyManifests = createProjectionCache()

/** The manifests of the apps the workspace added, from the sweep every card here already reads (SPEC §2.1). */
// why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-counts-only-once-the-workspace-adds-it.md
export const readManifests = () => readAllManifests(query, manifests)

/** Every cache a card's app is read through: emptied, and handed the new manifests, when an app changes (`followApps`). */
export const manifestCaches = [manifests, copyManifests]

/** Forgets the tab's manifests, for a test that publishes its own: the cache keeps a whole sweep (interop 0.118). */
export function forgetManifestsForTests(): void {
  manifests.clear()
}

/**
 * Who the people in a foreign object are, remembered for this tab (SHA-16).
 *
 * Ship passed nothing here, so the default lookup re-read `kind:0` for every
 * author of every child on every tick. A Ship object has few authors and never
 * noticed; a referenced **Peek topic** has one per message, and cost 2 requests
 * a tick where a Ship object cost 1 — the cross-app case PRO-7 exists for being
 * the dearest reference rather than the cheapest.
 *
 * A miss expires much sooner than a hit, which is the part worth not
 * reinventing: somebody with no profile yet is precisely the person whose name
 * is about to arrive, and caching that as long as a name makes them render as
 * `nostr:<8 chars>` until a reload. Peek found that (PEE-3) and the runtime now
 * owns it.
 *
 * Module scope, beside `manifests`, so every widget shares one answer.
 */
const profiles = createPeopleCache()

/**
 * Whether a reference names an event rather than an address.
 *
 * A message is an event: it has no `d` tag and is pointed at by id — an
 * `nevent`, a `note`, or the bare 64 hex characters an `e` tag gives you. The
 * two resolvers in the runtime are split the same way, and each throws on the
 * other's form.
 */
export function isEventReference(reference: string): boolean {
  const bare = reference.replace(/^nostr:/i, '')
  return /^(?:nevent|note)1/i.test(bare) || /^[0-9a-f]{64}$/i.test(bare)
}

/**
 * Where a link to a highlight marked on a page opens when no project has added it: the app that draws that page,
 * at that app's own link shape (its `web` template, as the page's `openUrl` shows it), naming the highlight in place
 * of the page. Leaf opens it on its page with the highlight beside its passage. Undefined when the page cannot be
 * read here or its app declares no link.
 * Miky, 9 Dec 2026 (HIGH-4 /land): "Open it in Leaf". Ship answers for a highlight only once a project adds it
 * (record a-highlight-is-made-on-one-side-and-used-on-the-other-and-only-the-using-app-answers-for-itself).
 */
export async function highlightOnItsPage(naddr: string, pageId: string): Promise<string | undefined> {
  // Only a Leaf page or an Artifact, which Leaf draws (CLAUD-7): a highlight marked from a message names a topic, whose
  // app does not open a highlight's link.
  const pages = await loadQuery()([{ kinds: [LEAF_DOCUMENT, NAMED_FILE], '#d': [pageId], limit: 2 }])
  const page = pages.find((e) => e.kind === LEAF_DOCUMENT || (e.kind === NAMED_FILE && e.tags.some((t) => t[0] === 'k' && t[1] === ARTIFACT)))
  if (!page) return undefined
  // Its card's link: since interop 0.146 a card read picks an Artifact's app by its type, so it opens in Leaf too.
  const object = await resolveForeign(`${page.kind}:${page.pubkey}:${pageId}`)
  const url = object?.openUrl ? safeLink(object.openUrl) : undefined
  return url ? highlightLinkOn(url, naddr) : undefined
}

/**
 * Where an Artifact opens: Leaf, the app that draws every file's whole page, never Ship, which lists it (6d75ae75).
 * `undefined` when there is no such app, or its link is not one Ship may follow.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-artifact-is-shared-like-a-signal-and-the-document-app-draws-the-whole-page.md
 */
export async function artifactInLeaf(address: string): Promise<string | undefined> {
  // Its app by its type: a card's read picks the app before it has read the file's type, so an Artifact read as a
  // card opens where a signal does, in Peek. Asked by type, the answer is the document app's link, the file's naddr
  // in it, with no read of the file (6d75ae75).
  const [kind, pubkey, ...d] = address.split(':')
  const pointer: AddressPointer = { kind: Number(kind), pubkey: pubkey!, identifier: d.join(':'), relays: [] }
  const opener = await resolveFileManifest(pointer, query, manifests, ARTIFACT)
  const url = opener?.webTemplate?.replace('<bech32>', addrToNaddr(address))
  return url ? safeLink(url) : undefined
}

export interface ResolveOptions {
  /**
   * A Folder's card: also read the files its `30890` lists that this reader
   * can open, as `children` (SPEC §3.2, interop 0.58). Costs a Folder page's
   * read, so only `useFolderFiles` asks, never the refresh tick; a chip never.
   */
  folderFiles?: boolean
  /**
   * The file's every change and comments, as interop's full read gives them: a page's text for a part of it
   * (`part.ts`), which a card never draws. Otherwise a file is read as a card draws it (ALO-23, below).
   */
  full?: boolean
  /** A card's read that no other component's answer stands in for: the file again, after a change made from it. */
  fresh?: boolean
}

/**
 * What a reference draws as: a message, or a file as a chip, row or card draws it. A file is read as it is now and
 * once for every component drawing it (`resolveCard`), unless `full` or `folderFiles` asks for more.
 */
export async function resolveForeign(reference: string, { folderFiles, full, fresh }: ResolveOptions = {}): Promise<ForeignObject | null> {
  const object = await (full || folderFiles ? readFull(reference, { folderFiles }) : resolveCard(reference, { fresh }))
  if (object) withFileTeams([object])
  return object
}

function readFull(reference: string, { folderFiles }: Pick<ResolveOptions, 'folderFiles'> = {}): Promise<ForeignObject | null> {
  /*
    A message mentioned from Peek arrives as `nostr:nevent…` (RIC-11), and
    everything went to `resolveForeignObject`, which decodes an `naddr` or an
    address and throws on anything else — so the mention resolved to null and
    drew as twelve characters of bech32. `resolveForeignEvent` is the other
    half of the runtime (PRO-11) and had no caller in either app.
  */
  if (isEventReference(reference)) {
    return resolveForeignEvent(reference, query, profiles.viaRelay(query), manifests)
  }
  // `0` is the list-depth budget, at the top. Positional because that is the
  // runtime's signature; naming them here would be inventing an adapter the
  // seam does not need.
  return resolveForeignObject(reference, query, profiles.viaRelay(query), 0, manifests, folderFiles ? { folderFiles } : undefined)
}

/**
 * The card reads in flight, by reference (ALO-23). Only while in flight: every component's refresh comes from one
 * scheduler (`useRefresh`), so they ask in the same moment and share the read that way, and an ask once it has landed
 * (a return to the tab, a page opened) reads the relay again.
 */
const cardAnswers = new Map<string, Promise<ForeignObject | null>>()
/** The references asked in this moment, and their one read. */
let cardBatch: { references: Set<string>; read: Promise<Map<string, Promise<ForeignObject | null>>> } | undefined

/**
 * What a card, a row or a chip draws for a reference: the file as it is now, read once for every component drawing it
 * (ALO-23).
 *
 * The full read gives a file's every change (up to 500) and its comments, and each component asked on its own, so a
 * topic's page read one project's 1.8 MB three or four times over. A card draws none of that: it draws the file's
 * current fields, and a project's issues with theirs (`linkedFrom` in the kit). So the references asked in the same
 * moment are read together, through the list read (SPEC §6.13) where the relay has it, as `readTopicDocuments` does,
 * and one in flight answers every component asking for it. The people the files name are then looked up once, from
 * the same profiles cache, because the list read names nobody. A message (an event reference) keeps its own read.
 */
/** An app changed: a card asked from now on is not answered by a read that went out before. */
export function dropCardReads(): void {
  cardAnswers.clear()
}

function resolveCard(reference: string, { fresh }: Pick<ResolveOptions, 'fresh'> = {}): Promise<ForeignObject | null> {
  const held = cardAnswers.get(reference)
  if (!fresh && held) return held
  const answer = isEventReference(reference) ? readFull(reference) : inCardBatch(reference)
  cardAnswers.set(reference, answer)
  const landed = () => {
    if (cardAnswers.get(reference) === answer) cardAnswers.delete(reference)
  }
  answer.then(landed, landed)
  return answer
}

/** `reference` in the read the components asking in this same moment send together. */
function inCardBatch(reference: string): Promise<ForeignObject | null> {
  if (!cardBatch) {
    const references = new Set<string>()
    // A macrotask, so every component a render mounts or a tick refreshes has asked before the read goes.
    const read = new Promise<void>((go) => setTimeout(go, 0)).then(() => {
      cardBatch = undefined
      return readCards([...references])
    })
    cardBatch = { references, read }
  }
  cardBatch.references.add(reference)
  return cardBatch.read.then((answers) => answers.get(reference) ?? null)
}

function addressOfReference(reference: string): string | undefined {
  try {
    // A bare `naddr1…` parses only as a NIP-27 reference.
    return pointerToAddress(referenceToPointer(/^(nostr:|\d+:)/.test(reference) ? reference : `nostr:${reference}`))
  } catch {
    return undefined
  }
}

/** Every key a file draws as a person, as interop's full read names them: its person fields, controls and deleter. */
function pubkeysOf(object: ForeignObject): string[] {
  const keys: string[] = []
  for (const slot of [...Object.values(object.slots), ...object.meta]) if (slot.isPubkey && slot.value) keys.push(slot.value)
  for (const action of object.actions) if (action.control === 'pubkey' && action.current) keys.push(action.current)
  if (object.deleted) keys.push(object.deleted.by)
  return keys
}

/**
 * Each reference's answer, settled on its own: one that cannot be read (a person's `npub`, a broken address) fails
 * alone, as it did when every component read for itself, and never the cards read beside it.
 */
async function readCards(references: readonly string[]): Promise<Map<string, Promise<ForeignObject | null>>> {
  const answers = new Map<string, Promise<ForeignObject | null>>()
  const addressed = references.flatMap((reference) => {
    const address = addressOfReference(reference)
    return address ? [[reference, address] as const] : []
  })
  // A reference that names no address, each its full read.
  for (const reference of references) if (!addressed.some(([r]) => r === reference)) answers.set(reference, readFull(reference))
  if (!addressed.length) return answers
  const listed = readListed(addressed.map(([, address]) => address))
  // A file the list read leaves out (deleted, or not readable here) is no answer, as the full read's `null`.
  const own = (address: string) => (byAddress: Map<string | undefined, ForeignObject>) => byAddress.get(address) ?? null
  for (const [reference, address] of addressed) {
    // When the one read fails, each file is asked on its own, so one the relay turns away fails alone.
    const alone = (failed: unknown) => (addressed.length > 1 ? readListed([address]).then(own(address)) : Promise.reject(failed))
    answers.set(reference, listed.then(own(address), alone))
  }
  return answers
}

/** Files by the list read, with the people they name; a failed people read leaves names to the next tick. */
async function readListed(addresses: readonly string[]): Promise<Map<string | undefined, ForeignObject>> {
  const objects = await resolveForeignRoots(addresses, query, manifests, { children: true })
  const keys = [...new Set(objects.flatMap((object) => [object, ...(object.children ?? [])].flatMap(pubkeysOf)))]
  const people = keys.length ? await profiles.viaRelay(query)(keys).catch(() => ({})) : {}
  return new Map(
    objects.map((object) => [object.address, { ...object, people, ...(object.children ? { children: object.children.map((child) => ({ ...child, people })) } : {}) }]),
  )
}

/**
 * The cards these references drew last time, from the copy on the device only (8f26f67d): a reopened conversation's
 * chips and cards draw with the rest of the screen, then the relay's answer replaces them, as every other part of a
 * reopened screen does (record ship-shows-a-reopened-screen-as-it-was-last-seen-while-the-sign-in-can-still-be-used).
 * An address-less reference, one the copy cannot answer and one it holds nothing for are left out: those wait for the
 * relay, and "nothing" is never said from the copy.
 */
export async function cardsFromCopy(references: readonly string[]): Promise<Map<string, ForeignObject>> {
  const addressed = references.flatMap((reference) => {
    const address = isEventReference(reference) ? undefined : addressOfReference(reference)
    return address ? [[reference, address] as const] : []
  })
  if (!addressed.length) return new Map()
  const read = withTimes(fromCopy.query, fromCopy.times)
  // Its own manifest cache and no people cache: what the copy says never stands in for a later relay answer.
  const objects = await resolveForeignRoots(
    addressed.map(([, address]) => address),
    read,
    copyManifests,
    { children: true },
  ).catch(() => [] as ForeignObject[])
  const keys = [...new Set(objects.flatMap((object) => [object, ...(object.children ?? [])].flatMap(pubkeysOf)))]
  const people = keys.length ? await peopleViaRelay(fromCopy.query)(keys).catch(() => ({})) : {}
  const byAddress = new Map(objects.map((object) => [object.address, object]))
  // Each card's team and each of its rows', the `h` on its event in the copy: a file in a team the person has left drops
  // once the screen is live (Miky, 7 Dec). A copy that cannot say leaves the team unknown, and such a file drops too.
  const addresses = [...new Set(objects.flatMap((object) => [object, ...(object.children ?? [])].flatMap((o) => (o.address ? [o.address] : []))))]
  const teams = await read(
    addresses.map((address) => {
      const [kind, author, ...d] = address.split(':')
      return { kinds: [Number(kind)], authors: [author], '#d': [d.join(':')] }
    }),
  )
    .then((events) => new Map(events.map((event) => [`${event.kind}:${event.pubkey}:${event.tags.find((t) => t[0] === 'd')?.[1] ?? ''}`, event.tags.find((t) => t[0] === 'h')?.[1] ?? null])))
    .catch(() => new Map<string, string | null>())
  const teamOf = (object: ForeignObject) => (object.address ? teams.get(object.address) : undefined)
  return new Map(
    addressed.flatMap(([reference, address]) => {
      const object = byAddress.get(address)
      if (!object || object.unreachable) return []
      const children = object.children?.map((child) => {
        const row = { ...child, people }
        copyCards.set(row, teamOf(child))
        return row
      })
      const card = { ...object, people, ...(children ? { children } : {}) }
      copyCards.set(card, teamOf(object))
      return [[reference, card] as const]
    }),
  )
}

/** A card or row drawn from the copy, by itself, and its team: `null` in none, `undefined` when the copy could not say. */
const copyCards = new WeakMap<ForeignObject, string | null | undefined>()

/** A card or row from the copy in a team the person is not in, by the relay's rosters, or in a team the copy could not name. */
const leftBehind = (object: ForeignObject, teamsYouAreIn: ReadonlySet<string> | undefined) => {
  if (!copyCards.has(object)) return false
  const team = copyCards.get(object)
  if (team === null) return false
  return team === undefined || !teamsYouAreIn?.has(team)
}

/**
 * A link's card from the copy as it may stay now the screen is live: `undefined` when it is in a team the person has
 * left (its link then waits for the relay), else the card without the rows that are. A card the relay answered, or one
 * in no team, comes back as it is.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/ship-shows-a-reopened-screen-as-it-was-last-seen-while-the-sign-in-can-still-be-used.md
 */
export function copyCardOnceLive(card: ForeignObject, teamsYouAreIn: ReadonlySet<string> | undefined): ForeignObject | undefined {
  if (!copyCards.has(card)) return card
  if (leftBehind(card, teamsYouAreIn)) return undefined
  const children = card.children?.filter((child) => !leftBehind(child, teamsYouAreIn))
  return children && children.length !== card.children?.length ? { ...card, children } : card
}

/**
 * A file's archive when it is archived with its parent (an issue in an archived
 * project, FOL-46), else `undefined`. One more read than `resolveForeign`, so a
 * card asks once, never the refresh tick (SHI-13).
 */
export async function parentArchiveOf(reference: string): Promise<ForeignObject['archived'] | undefined> {
  const file = await resolveForeignObject(reference, query, async () => ({}), 0, manifests, { archivedWith: true }).catch(() => null)
  return file?.archived?.with ? file.archived : undefined
}

/** What a card's failure calls the file, as Peek's card says it. */
const FILE_NOUN: Record<number, string> = { 30850: 'project', 30851: 'issue', 30840: 'topic', 30842: 'page' }

/** The fields a card never writes: a file's words, and its archive. */
const NOT_ON_A_CARD = new Set(['title', 'summary', 'description', 'archived'])

/**
 * The tags a §7.3 change carries: the file and its id, the field, its value, the Folder, the writer's clock, a person it
 * names, a staged option's stage, and the change it follows where its type is kept in order (§6.2).
 */
const CHANGE_TAGS = new Set(['a', 'O', 'K', 'field', 'value', 'h', 'ts', 'p', 'stage', 'prev'])

/** The type `address`'s kind has by name, or `undefined` for a kind with none or a named file (whose type the caller would pass). */
function baseTypeOf(address: string): string | undefined {
  try {
    return changeTypeOf(address)
  } catch {
    return undefined
  }
}

/** Whether what the runtime built is exactly one `kind:1851` change of `field` on `address`, a file of this `type`, in `folder`. */
function isFieldChange(built: readonly { kind: number; tags: string[][] }[], want: { address: string; folder: string; field: string; prev?: string; type?: string }): boolean {
  if (built.length !== 1 || built[0].kind !== KIND_CHANGE) return false
  const tags = built[0].tags
  const one = (name: string) => tags.filter((t) => t[0] === name)
  if (!tags.every((t) => CHANGE_TAGS.has(t[0]))) return false
  // The change it follows: exactly the one asked for, or none when none was.
  const prevs = one('prev')
  if (want.prev ? prevs.length !== 1 || prevs[0][1] !== want.prev : prevs.length > 0) return false
  // The file's id beside its address (interop 0.73, §6.2): at most one, and the address's own.
  const id = want.address.split(':').slice(2).join(':')
  if (one('O').length > 1 || (one('O').length === 1 && one('O')[0][1] !== id)) return false
  // The file's type (interop 0.110, §6.2): exactly one, the file's own; the relay refuses any other.
  if (want.type ? one('K').length !== 1 || one('K')[0][1] !== want.type : one('K').length > 0) return false
  // A staged option's stage (interop 0.73): at most one, about the field this change sets.
  if (one('stage').length > 1 || (one('stage').length === 1 && one('stage')[0][1] !== want.field)) return false
  return one('a').length === 1 && one('a')[0][1] === want.address && one('h').length === 1 && one('h')[0][1] === want.folder && one('field').length === 1 && one('field')[0][1] === want.field && one('value').length === 1
}

/**
 * Change a linked file from its card: a status, an owner — the manifest's own
 * action, built by the runtime (`buildActionEvents`) as Peek's `applyAction`
 * builds it, so a Ship card writes exactly what the file's own app would. Any
 * reader may (Decided 16 Oct); the relay is the authority on whether it may.
 *
 * Only a change of one field, which is all a card's pickers are: never a
 * creation, a deletion or a write a Folder command follows (`emits.listed`).
 */
export async function applyCardAction(args: { reference: string; actionId: string; value: string }): Promise<{ ok: true } | { ok: false; reason: string }> {
  let pointer
  try {
    pointer = referenceToPointer(args.reference)
  } catch {
    return { ok: false, reason: 'That link could not be read.' }
  }
  const address = pointerToAddress(pointer)
  // The file as its page reads it: its Folder, which the change is written into, its type, and whether it or its parent
  // is archived. No names are drawn from it, so no profiles are asked for.
  const file = await resolveForeignObject(address, query, async () => ({}), 0, manifests, { archivedWith: true }).catch(() => null)
  const folder = file && !file.unreachable ? file.folder : undefined
  if (!file || !folder) return { ok: false, reason: 'That file can’t be read from here.' }
  // A file of an app's own type: its first record says which, and the type picks the app and is said on the change (SPEC §6.1, §6.2).
  const type = file.namedType
  const resolved = await resolveActingManifest(pointer, undefined, query, manifests, type)
  if (!resolved) return { ok: false, reason: 'No app claims this file, so there is nothing to change.' }
  const declared = resolved.manifest.actions?.find((action) => action.id === args.actionId)
  if (!declared || declared.effect !== 'writes' || !declared.emits.field || declared.emits.listed || NOT_ON_A_CARD.has(declared.emits.field)) return { ok: false, reason: 'This can’t be changed from here.' }
  // A move is the tree's control, and an archived file is read-only (Leaf's `saveCardChoice` refuses the same).
  if (file.archived || declared.emits.field === file.parentField) return { ok: false, reason: 'This can’t be changed from here.' }
  const field = declared.emits.field
  /*
    The manifest is a stranger's text on a shared relay (anyone may publish a
    31990 and point a 31989 at it), and it names the kind and the tags the
    runtime builds. The reader signs only SPEC §7.3's change of one field on
    this file, in its Folder — never a handler recommendation, a rename, read
    state or a deletion dressed as a "status".
  */
  const build = (createdAtMs: number, prev?: string): UnsignedEvent | string => {
    const built = buildActionEvents({
      manifest: resolved.manifest,
      kind: pointer.kind,
      address,
      ...(type ? { type } : {}),
      objectAuthor: pointer.pubkey,
      folder,
      actionId: args.actionId,
      value: args.value,
      ...(prev ? { prev } : {}),
      pubkey: signer.pubkey,
      createdAtMs,
    })
    if (typeof built === 'string') return built
    return isFieldChange(built, { address, folder, field, prev, type: type ?? baseTypeOf(address) }) ? built[0] : 'This can’t be changed from here.'
  }
  /*
    Every file type is kept in order (SPEC §6.2): the change names the one it follows, the field's current change as
    the relay answers it now, or the file's first record for its first.
    why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/the-old-way-goes-once-miky-has-looked.md
  */
  const at = { kind: pointer.kind, pubkey: pointer.pubkey, d: pointer.identifier }
  const opened = await openFile(query, at, { text: false }).catch(() => undefined)
  const prev = opened ? (opened.fields[field]?.id ?? opened.root.id) : undefined
  if (!prev) return { ok: false, reason: `That ${FILE_NOUN[pointer.kind] ?? 'file'} could not be read just now, so nothing was changed. Reload and try again.` }
  const written = await writeChange({
    field,
    value: args.value,
    prev,
    build: (input) => build(input.createdAtMs, input.prev),
    sign: (event) => signer.sign(event),
    publish: async (event) => {
      const result = await relay.publish(event)
      return { ok: result.ok, reason: result.reason, eventId: event.id }
    },
    query,
    current: async (asked) => (await openFile(query, at, { text: false }))?.fields[asked]?.event,
  }).catch((error: unknown) => ({ ok: false as const, refused: failureReason(error) }))
  if (written.ok) return { ok: true }
  return { ok: false, reason: 'refused' in written ? written.refused : 'Someone changed this at the same time. Try again.' }
}

/**
 * Everything in one Folder, whichever app owns it.
 *
 * The same seam as `resolveForeign` one line up, pointed at a container rather
 * than a reference — and deliberately the same two caches, because a Folder is
 * where the cross-app case actually bites: a project and a topic in one list
 * are two apps' manifests and two apps' authors, and without the memo that is
 * the whole discovery cost on every tick.
 *
 * The *read* takes whatever comes back: it does not filter by kind, does not
 * sort by app, and has no list of kinds it expects. What the tree then lists is
 * a different question — navigation is by kind (RFC 0.5 §10.7), so the folder
 * view lists Ship's own files and counts the rest, and a project or issue page
 * shows the foreign files placed under it as Related. Both are filters over
 * this one read (`lib/ownKinds.ts`), and a Folder holding something neither app
 * has heard of still arrives through the widget chain like everything else.
 */
export async function readFolder(id: string, read: QueryFn = loadQuery()): Promise<FolderContents> {
  const contents = await resolveFolderContents(id, read, profiles.viaRelay(query), manifests)
  withFileTeams(contents.files)
  return contents
}

/**
 * A Folder's files for a move to plan from (SPEC §3.3) — what lists what
 * beneath it, and nothing a person reads, so no profiles are asked for.
 * Archived files included: a topic archived under a project, or every file
 * under an archived project, moves with it (SHI-37).
 */
export async function readFolderListing(id: string, read: QueryFn = loadQuery()): Promise<FolderContents['files']> {
  return (await resolveFolderContents(id, read, async () => ({}), manifests, { includeArchived: true })).files
}

/**
 * `[`'s search tier (PEE-21): the files whose current title or ref holds
 * `text`, as this identity can read them. Rejects on a refused read, which
 * `referenceSearch` answers as no hits for a while. Every file is read by the
 * list read; the types the relay finds by their words (`file_search.types`,
 * ALO-6) are found by their current summary, key and text too (§6.13).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/search-finds-a-file-by-the-words-of-its-current-fields.md
 */
export async function searchFiles(text: string): Promise<ReferenceCandidate[]> {
  const listed = (await searchedTypes()).filter((type) => type in KIND_OF_TYPE)
  const kinds = [...new Set(listed.map((type) => KIND_OF_TYPE[type]!))]
  // `types`: highlights and Artifacts, each asked by its `#k` (SPEC §6.13), as Leaf's ⌘K asks them (6d75ae75).
  const types = listed.filter((type) => KIND_OF_TYPE[type] === 30852)
  const byFields = kinds.length ? { kinds, types, query: (filters: Record<string, unknown>[]) => relay.queryWithMatches(filters as never) } : undefined
  return searchFileReferences(text, query, { cache: manifests, ...(byFields ? { byFields } : {}) })
}

/** The kind each type the relay may search is written as (TYPES.md). */
// Every highlight (a Decision, a To-do, a passage marked in a page) is found by its title (HIGH-4, Miky 2026-12-10).
const KIND_OF_TYPE: Readonly<Record<string, number>> = {
  [PROJECT_TYPE]: KIND.PROJECT,
  [ISSUE_TYPE]: KIND.ISSUE,
  [TOPIC_TYPE]: 30840,
  [DOCUMENT_TYPE]: 30842,
  'osnova.highlight': 30852,
  // An Artifact, found by its title, summary and the words on its page (6d75ae75).
  'osnova.artifact': 30852,
}

/** A topic as the Topics line draws it and a list entry names it (TOP-5). */
export interface TopicOfFile {
  /** Its address, `30840:<pubkey>:<d>`. */
  address: string
  /** Its Folder, read from its root (§6.2): where an entry about it is filed. */
  folder: string
  title: string
  /** Where it opens: Peek, as its manifest says. */
  openUrl?: string
  /** Archived: read-only in every app, so no Add and no Remove on it. */
  archived: boolean
}

/** A topic as its chip and Add to topic's row draw it. */
export function topicAsDrawn(address: string, folder: string, object: ForeignObject): TopicOfFile {
  // https only: the link comes from a manifest anyone may publish until WOR-2.
  return { address, folder, title: object.slots.title?.value || 'Untitled initiative', openUrl: safeLink(object.openUrl), archived: isArchived(object) }
}

/**
 * The topics whose list names this file (TOP-5, SPEC §6.14): `#o` on its id,
 * the newest entry per topic, only topics the reader can read, each with its
 * current title and archive — its own, or with its project (SHIPS-2). A–Z.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-topic-keeps-its-own-list-of-files.md
 */
export async function readFileTopics(file: string): Promise<TopicOfFile[]> {
  const listing = await topicsOfFile(query, file)
  if (listing.length === 0) return []
  const roots = new Map(listing.map((topic) => [topic.address, topic.root]))
  const objects = await resolveForeignRoots([...roots.keys()], query, manifests, { archivedWith: true })
  return objects
    .flatMap((object) => {
      const root = object.address ? roots.get(object.address) : undefined
      const folder = root ? folderOf(root) : null
      // Its team remembered before its chip draws a link, so one inside a private team has no title (PRI-5).
      if (folder && object.address) rememberFileTeams([{ address: object.address, team: folder }])
      return root && folder && !object.unreachable ? [topicAsDrawn(object.address!, folder, object)] : []
    })
    .sort((a, b) => a.title.localeCompare(b.title))
}

/**
 * Every topic the reader can read, with its list, its archive and whether it
 * is theirs (SHIPS-2): interop's one read, which Add to topic and the Topics
 * page draw from. Paged, as a read of every topic must be. The topics, their
 * lists and the parents walked for an archive are read by the list read: each
 * field's current change, never every move or look someone set (TOPI-5, ALL-6).
 */
export async function readAllTopics(from: 'relay' | 'copy' = 'relay'): Promise<TopicsRead> {
  const read =
    from === 'copy'
      ? await readTopics(withTimes(fromCopy.queryAll, fromCopy.times), signer.pubkey, { cache: copyManifests })
      : // The parents walked for an archive include a deleted one, read by the times read (aa0ddf0c).
        await readTopics(withTimes((filters) => relay.queryAll(filters as never), (filters) => times(filters)), signer.pubkey, { cache: manifests })
  return withTopicTeams(read)
}

/** Each topic's team remembered before it is drawn, so a link to one inside a private team carries no title (PRI-5). */
function withTopicTeams<R extends { topics: readonly { address: string; folder: string }[] }>(read: R): R {
  rememberFileTeams(read.topics.map((topic) => ({ address: topic.address, team: topic.folder })))
  return read
}

/** Each file's team (its `h`, `scopedTo`) remembered before it is drawn (PRI-5). */
function withFileTeams<F extends { address?: string; scopedTo?: string }>(files: readonly F[]): readonly F[] {
  rememberFileTeams(files.flatMap((file) => (file.address ? [{ address: file.address, team: file.scopedTo }] : [])))
  return files
}

/** The same reads, answered only from the copy on the device (SPD-5): `NotInCopy` where it cannot. */
const copy = copyRelay()
export const fromCopy = {
  query: ((filters) => copy.query(filters as never)) as QueryFn,
  queryAll: ((filters) => copy.queryAll(filters as never)) as QueryFn,
  times: ((filters) => copy.queryTimes(filters as never)) as TimesFn,
}

/**
 * Only your topics, newest activity first (ALO-17): interop's lean read, what
 * the sidebar draws its five from on every page but Topics and a topic's. One
 * request a call, never paged by `queryAll`, which would ask each filter for a
 * thousand events and keep interop's reads from ending on a short page.
 * `decrypt` opens your mute list. Your spaces come with it, marked, so a link
 * to one goes to Peek on every page; the sidebar leaves them out itself.
 */
export async function readSidebarTopics(decrypt: (ciphertext: string) => Promise<string | undefined>, from: 'relay' | 'copy' = 'relay'): Promise<YourTopicsRead> {
  if (from === 'copy') return withTopicTeams(await readYourTopics(fromCopy.query, signer.pubkey, { cache: copyManifests, decrypt, spaces: true, times: fromCopy.times }))
  return withTopicTeams(await readYourTopics(query, signer.pubkey, { cache: manifests, decrypt, spaces: true, times }))
}

/**
 * The Leaf documents a topic lists: what each is called now, where it opens,
 * who changed it last and when, and the pages directly under it (SHIPS-4,
 * TOPI-8). One read for all of them and their pages, by their fields'
 * current changes and never their text. People are named by Ship's own
 * directory, so none are looked up here. One the reader cannot read is not
 * returned.
 */
export async function readTopicDocuments(addresses: readonly string[]): Promise<ForeignObject[]> {
  if (addresses.length === 0) return []
  return [...withFileTeams(await resolveForeignRoots(addresses, query, manifests, { archivedWith: true, children: true }))]
}

const KIND_ROSTER = 39002
const ROSTER_COMMANDS: readonly number[] = [9000, 9001, 9021, 9022, 9007]
const KIND_FOLDER_STATE = 30890
const KIND_FOLDER_COMMAND = 1852
/** The viewer's private teams list, which `placeFilters` asks for too. */
const KIND_APP_DATA = 30078

/**
 * Filters asking the same kinds by the same tags, as one: each tag's values
 * together. It asks for more than each alone (an author with another's `d`),
 * so every topic takes back only what its own filters answer.
 */
function mergedFilters(filters: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  const groups = new Map<string, Record<string, unknown>>()
  for (const filter of filters) {
    const shape = JSON.stringify([filter.kinds, Object.keys(filter).sort()])
    const into = groups.get(shape)
    if (!into) {
      groups.set(shape, { ...filter })
      continue
    }
    for (const [key, value] of Object.entries(filter)) {
      if (key !== 'kinds' && Array.isArray(value)) into[key] = [...new Set([...(into[key] as unknown[]), ...value])]
    }
  }
  return [...groups.values()]
}

/** Whether an event answers a filter by its kinds, authors and `#x` tags, as NIP-01 reads them: the only parts `placeFilters` uses. */
function answersFilter(event: SignedEvent, filter: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([key, value]) => {
    const wanted = value as unknown[]
    if (key === 'kinds') return wanted.includes(event.kind)
    if (key === 'authors') return wanted.includes(event.pubkey)
    if (key.startsWith('#')) return event.tags.some((tag) => tag[0] === key.slice(1) && wanted.includes(tag[1]))
    return true
  })
}

/**
 * Who each topic lists, by key, for Explore's Members (TOPI-9; Miky, 6 Nov:
 * the same columns in every app): conversation's `placeListing`, the rule
 * Peek's people list draws — who chose a level, was added or made it, and its
 * team's members. How many is the list's length; the first three are a row's
 * faces (Katerina, 18 November, as Peek's `topicMembersAsViewer`).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-place-lists-who-chose-a-level-and-its-teams-members.md
 *
 * One paged read for every topic asked: each topic's `placeFilters` without
 * the viewer's private teams list (a topic's listing never needs it), merged
 * by shape. A failed read rejects: a failed read is not "nobody".
 */
export async function readTopicMembers(topics: readonly ReadTopic[], teams?: readonly FolderSummary[]): Promise<Map<string, string[] | undefined>> {
  if (topics.length === 0) return new Map()
  const people = await profileKeys()
  // A topic or space an agent made lists its owner, as its author (THEJ-2).
  const ownerOf = await standingOf()
  if (!people) throw new Error('The people could not be read just now.')
  const fronts = await frontsOf(topics.map((topic) => topic.folder), teams)
  const asked = topics.map((topic) => {
    const place = topicPlaceOf(topic, fronts)
    try {
      const filters = (placeFilters(place, signer.pubkey, people) as Record<string, unknown>[]).filter((filter) => !(filter.kinds as number[]).includes(KIND_APP_DATA))
      return { topic, place, filters }
    } catch {
      // A topic whose team is no team id cannot be read for its people: it draws no count, and the others still do.
      return { topic, place, filters: undefined }
    }
  })
  const events: SignedEvent[] = await relay.queryAll(mergedFilters(asked.flatMap(({ filters }) => filters ?? [])) as never)
  return new Map(
    asked.map(({ topic, place, filters }): [string, string[] | undefined] => {
      if (!filters) return [topic.address, undefined]
      const mine = events.filter((event) => filters.some((filter) => answersFilter(event, filter)))
      const roster = mine.filter((event) => event.kind === KIND_ROSTER || ROSTER_COMMANDS.includes(event.kind))
      const listing = mine.filter((event) => event.kind === KIND_FOLDER_STATE || event.kind === KIND_FOLDER_COMMAND)
      const own = mine.filter((event) => !roster.includes(event) && !listing.includes(event))
      // Who, by key, in the listing's order: the count is how many, and a row's faces are the first three (as Peek's topicMembersAsViewer).
      return [topic.address, placeListing(place, { events: own, roster, listing, ownerOf }).map((listed) => listed.pubkey)]
    }),
  )
}

/**
 * Each private team's front, mapped to its team: the pairing the relay signs on the team's `kind:39000` (SPEC §3),
 * from the teams the sidebar already holds when the caller passes them; read only when those name none of these topics'
 * teams (not read yet, or a team made since). A failed read maps nothing, and an Everyone topic then reads as before.
 */
async function frontsOf(topicFolders: readonly string[], teams?: readonly FolderSummary[]): Promise<ReadonlyMap<string, string>> {
  const knows = (list: readonly FolderSummary[]) => topicFolders.every((id) => list.some((folder) => folder.id === id || folder.front === id))
  const folders = teams && knows(teams) ? teams : await readFolders().catch(() => [] as FolderSummary[])
  return new Map(folders.flatMap((folder) => (folder.private && folder.front ? [[folder.front, folder.id] as const] : [])))
}

/**
 * A topic as a place: its team, and for an Everyone topic stored on a private team's front, the front too, so the
 * team's members and followers are reached there by its default and listed among its people (PRI-13; Miky, 9 Dec 2026).
 */
export function topicPlaceOf(topic: { address: string; folder: string }, fronts: ReadonlyMap<string, string>): Place {
  const team = fronts.get(topic.folder)
  return team ? { address: topic.address, team, front: topic.folder } : { address: topic.address, team: topic.folder }
}

/** How many stored roster commands one team's read asks for at most, as Peek's team read does. */
const ROSTER_COMMANDS_LIMIT = 1_000

/**
 * Who is in a team, for its page's members pill (D6, Katerina 18 November: "a team's page as Peek's"): its current
 * `kind:39002` and the stored commands naming it, read as Peek reads a team's roster (its `teamsFilters`'s first two),
 * and conversation's `teamMembersOf` — everyone the list names, in the order they joined; never a follower (§11.8).
 * One read. **Throws when the read failed**: a failed read is not "nobody".
 */
export async function readTeamMembers(team: string): Promise<TeamMember[]> {
  const events: SignedEvent[] = await relay.queryAll([
    { kinds: [KIND_ROSTER], '#d': [team] },
    { kinds: [...ROSTER_COMMANDS], '#h': [team], limit: ROSTER_COMMANDS_LIMIT },
  ] as never)
  return teamMembersOf(team, events)
}

/** A roster event's team: a `kind:39002` names it in `d`, a stored command in `h`. */
const rosterTeamOf = (event: SignedEvent) => event.tags.find((tag) => tag[0] === (event.kind === KIND_ROSTER ? 'd' : 'h'))?.[1]

/**
 * The teams the viewer is in, for the sidebar's Other teams (Katerina, 23 November: "as Peek's Teams column"): every
 * team's `kind:39002` and the stored commands naming it, in one read, as Peek's teams read asks for them, and
 * conversation's `teamMembersOf` for each, the rule {@link readTeamMembers} draws a team's page by. **Throws when the
 * read failed**: a failed read is not "in no team".
 */
export async function readTeamsYouAreIn(teams: readonly string[], viewer: string): Promise<ReadonlySet<string>> {
  if (teams.length === 0) return new Set()
  const events: SignedEvent[] = await relay.queryAll([
    { kinds: [KIND_ROSTER], '#d': [...teams] },
    { kinds: [...ROSTER_COMMANDS], '#h': [...teams], limit: ROSTER_COMMANDS_LIMIT },
  ] as never)
  const ofTeam = (team: string) => events.filter((event) => rosterTeamOf(event) === team)
  return new Set(teams.filter((team) => teamMembersOf(team, ofTeam(team)).some((member) => member.pubkey === viewer)))
}

/**
 * Who one topic lists, for its page's members pill (TOPI-8): the same rule
 * and read as Explore's count above, so the pill and Explore never disagree,
 * and Peek's people list draws the same. Its own events come back too, for an
 * Add to follow a leave. A failed read rejects.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-place-lists-who-chose-a-level-and-its-teams-members.md
 */
export async function readTopicPlace(topic: { address: string; folder: string }, teams?: readonly FolderSummary[]): Promise<{ listed: Listed[]; events: SignedEvent[] }> {
  const place = topicPlaceOf(topic, await frontsOf([topic.folder], teams))
  const people = await profileKeys()
  // A topic or space an agent made lists its owner, as its author (THEJ-2).
  const ownerOf = await standingOf()
  if (!people) throw new Error('The people could not be read just now.')
  const filters = (placeFilters(place, signer.pubkey, people) as Record<string, unknown>[]).filter((filter) => !(filter.kinds as number[]).includes(KIND_APP_DATA))
  const events: SignedEvent[] = await relay.queryAll(filters as never)
  const roster = events.filter((event) => event.kind === KIND_ROSTER || ROSTER_COMMANDS.includes(event.kind))
  const listing = events.filter((event) => event.kind === KIND_FOLDER_STATE || event.kind === KIND_FOLDER_COMMAND)
  const own = events.filter((event) => !roster.includes(event) && !listing.includes(event))
  return { listed: placeListing(place, { events: own, roster, listing, ownerOf }), events: own }
}

/**
 * `[`'s rows for files already in hand — a Folder's listing — or known only by
 * address — the files read recently, `at` each one's read marker (PEE-21).
 * Addresses are read as roots and changes alone: what a file is called now,
 * never its conversation.
 */
export async function fileCandidatesOf(
  files: readonly ForeignObject[] | { addresses: readonly string[]; at: ReadonlyMap<string, number> },
  tier: number,
): Promise<ReferenceCandidate[]> {
  // A file is picked as its id link (ALO-8, SPEC §13.1): interop's `pickedFileUri`.
  if (!('addresses' in files)) return fileCandidates(files, tier, query, { cache: manifests })
  const objects = await resolveForeignRoots(files.addresses, query, manifests)
  return fileCandidates(objects, tier, query, { cache: manifests, at: files.at })
}

/** The foreign files placed under one of Ship's objects, with their conversation counts. */
export interface RelatedFiles {
  /** Everything the Folder lists, whichever app owns it: `[`'s first Files tier (PEE-21). Absent before the read. */
  all?: ForeignObject[]
  /** One level, in the Folder's order — see `relatedTo`. */
  files: ForeignObject[]
  /**
   * What is under each of those files, and under those, keyed by the parent's
   * `ref` (FOL-4). From the same listing — every sub-file is in its parent's
   * team (SPEC §6.7) — so no request per level. A leaf has no entry.
   */
  inside: Record<string, ForeignObject[]>
  /** Comments addressed to each file, keyed by `ref`. Absent where the file has no address to ask about. */
  counts: Record<string, number>
}

/**
 * What is placed under a project or an issue — its Related section.
 *
 * **The same fetch as the folder view, with a different filter.** A file
 * somebody put under a project lives in that project's Folder, so the Folder
 * read already holds it, `parentRef` on it already says which file it is
 * under (interop 0.19.0: a bare file's own `a` tag; any other kind's declared
 * relation), and there is nothing to resolve twice.
 *
 * The count is one more query, from `conversationCountsOf`, and it is real for
 * the file this was built for: a bare file's `kind:1111`s carry `#a`, so the
 * badge is the discussion. Zero is a real zero — nothing addressed to it — and
 * not "nobody has discussed it", which the runtime's own note on the function
 * is careful about. Skipped entirely when there is nothing to count.
 */
export async function readRelated(folder: string, address: string): Promise<RelatedFiles> {
  const contents = await readFolder(folder)
  const files = relatedTo(contents.files, address)
  /*
    The nesting below each related file (FOL-4), walked in the listing with
    `nestingOf` — the one read that has a moved file under its new parent, and
    cycle-safe, so the walk ends. Counted with the rest in one query.
  */
  const nesting = nestingOf(contents.files)
  const inside: Record<string, ForeignObject[]> = {}
  const below: ForeignObject[] = []
  const stack = [...files]
  while (stack.length) {
    const parent = stack.pop() as ForeignObject
    const children = nesting.childrenOf(parent)
    if (children.length === 0 || inside[parent.ref]) continue
    inside[parent.ref] = children
    below.push(...children)
    stack.push(...children)
  }
  const counted = [...files, ...below]
  const counts = counted.length > 0 ? await conversationCountsOf(counted, query, manifests) : {}
  return { all: contents.files, files, inside, counts }
}

/** Every Folder this identity can see, for the sidebar. */
export async function readFolders(read: QueryFn = loadQuery()): Promise<FolderSummary[]> {
  const folders = await listFolders(read)
  // Which teams are private, before anything draws a link into one (PRI-5).
  rememberPrivateTeams(folders)
  return folders
}

/**
 * What archiving a Folder would hide, worded for the warning (FOL-46).
 *
 * The counts are interop's `archiveImpact`, so Ship and Peek say the same
 * numbers; the words are Ship's. `folders` is the sidebar's listing, which
 * saves reading it again and names where a file stays visible.
 */
export async function folderArchiveImpact(channel: string, folders?: FolderSummary[]): Promise<{ hides: string[]; staysVisible: string[] }> {
  const impact = await archiveImpact(channel, loadQuery(), { folders, cache: manifests })
  const hides = impact.hides.map(({ kind, count }) => countOf(kind, count))
  const byFolder = new Map<string, number>()
  for (const file of impact.staysVisible) {
    const name = file.in[0]?.name ?? 'another team'
    byFolder.set(name, (byFolder.get(name) ?? 0) + 1)
  }
  const staysVisible = [...byFolder].map(([name, n]) => `${n} ${n === 1 ? 'file' : 'files'} also in ${name}`)
  return { hides, staysVisible }
}

/** "14 issues", by the kind's plain name. A kind Ship has never heard of is a file. */
function countOf(kind: number, n: number): string {
  const [one, many] = KIND_WORDS[kind] ?? ['file', 'files']
  return `${n} ${n === 1 ? one : many}`
}

const KIND_WORDS: Record<number, [string, string]> = {
  30850: ['project', 'projects'],
  30851: ['issue', 'issues'],
  30840: ['initiative', 'initiatives'],
  39000: ['team', 'teams'],
}

/*
  KIN-9 — Ship's ⌘K makes another app's file in Ship by following the action that app's manifest declares, as Peek's
  and Leaf's ⌘K do: Leaf's New document, signed by the person in Ship, in a team, and the page stays.
  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-makes-another-apps-file-in-place-from-its-declared-action.md

  The steps are Leaf's `src/launcher/creations.ts` (KIN-11), on Ship's reads and signer, so the events are the ones
  Leaf's own New document writes. Ship's own Add issue and Add project stay its forms (`ownActions`); this is only for
  another app's file.
*/

/** A Leaf document: the other app's file Ship may make (Estiva ID's allowed kinds for Ship, KIN-9). */
export const LEAF_DOCUMENT = 30842

/** A named file (SPEC §6.13): a signal, an Artifact, by its `k`. */
const NAMED_FILE = 30852

/** A change to a file's field (SPEC §6.2): the only kind a new file's text goes out as. */
const FILE_CHANGE = 1851

/** Whether Ship may sign an event of this kind from its ⌘K: its own project and issue, and a Leaf document (KIN-9). */
export function shipMaySign(kind: number): boolean {
  return kind === KIND.PROJECT || kind === KIND.ISSUE || kind === LEAF_DOCUMENT
}

/**
 * What another app declares can be made on a team, with the teams you are in as the choices of where: Ship's ⌘K reads
 * only a team, since Ship's own creations are its forms. Null when there is none to read.
 */
export async function creatableUnder(parentKind: number): Promise<CreatableKindRead | null> {
  if (parentKind !== KIND_CHANNEL_METADATA) return null
  // Teams only, as Ship's sidebar and New project list them: never a Peek topic, a file's own channel or an archived team.
  const [roots, folders] = await Promise.all([query([{ kinds: [parentKind], limit: 1 }]), readFolders().then(topLevelFolders)])
  const [root] = roots
  const identifier = root?.tags.find((t) => t[0] === 'd')?.[1]
  if (!root || !identifier) return null
  // A team's record is the relay's (NIP-29), so every team's address is the relay's key and the team's id.
  const object = await resolveForeignObject(pointerToAddress({ kind: root.kind, pubkey: root.pubkey, identifier, relays: [] }), query, async () => ({}), 0, manifests).catch(() => null)
  const borrowed = (object?.actions ?? []).filter((a) => a.control === 'form' && a.declaredBy)
  if (borrowed.length === 0) return null
  const teams = folders.map((folder) => ({ address: `${KIND_CHANNEL_METADATA}:${root.pubkey}:${folder.id}`, title: folder.name ?? folder.id }))
  return { actions: borrowed, parents: teams, parentsFor: Object.fromEntries(borrowed.map((a) => [a.id, teams])) }
}

const refuse = (reason: string): LauncherApplied => ({ ok: false, reason })

/**
 * Make what another app's declared creation makes, in the team the person chose (`naddr`), signed by them in Ship: the
 * file, its text as its first change, then the team command that lists it (SPEC §6.1, §7.3). Anything but a creation
 * of a kind Ship may sign is refused.
 */
export async function applyCreation(args: LauncherApply): Promise<LauncherApplied> {
  const pubkey = signer.pubkey
  if (!pubkey) return refuse('Sign in to create it.')
  if (typeof args.value === 'string') return refuse('Ship does not do this.')
  let pointer: AddressPointer
  try {
    pointer = referenceToPointer(args.naddr) as AddressPointer
  } catch {
    return refuse('That team could not be found. Pick it again.')
  }
  if (pointer.kind !== KIND_CHANNEL_METADATA) return refuse('Ship does not do this.')
  const address = pointerToAddress(pointer)

  // The declaring manifest, as interop answers it only where resolving the team would have offered the action (MAN-8).
  const resolved = await resolveActingManifest(pointer, args.declaredBy, query, manifests).catch(() => null)
  if (!resolved) return refuse('That app no longer offers this here.')
  const declared = resolved.manifest.actions?.find((action) => action.id === args.actionId)
  if (!declared || declared.input?.type !== 'object' || !declared.input.properties) return refuse('Ship does not do this.')
  const kind = declared.emits.kind
  if (kind === KIND.PROJECT || kind === KIND.ISSUE || !shipMaySign(kind)) return refuse('Ship cannot make this.')

  const folder = pointer.identifier
  const team = (await readFolders().then(topLevelFolders).catch(() => null))?.find((f) => f.id === folder)
  if (!team) return refuse('That team is not one you are in, so nothing was made.')

  const value = Object.fromEntries(Object.entries(args.value).map(([k, v]) => [k, v === '@me' ? pubkey : v]))
  // A new file needs an identifier, and the runtime invents none: a `d` is a uuid (RFC 0.4 §4.3).
  const newId = crypto.randomUUID()
  const common = {
    manifest: resolved.manifest,
    kind: pointer.kind,
    address,
    objectAuthor: pointer.pubkey,
    folder,
    actionId: args.actionId,
    newId,
    pubkey,
    ...(declared.emits.listed === true ? { folderHasState: team.hasState } : {}),
  }

  // A new file's text is its first change, after the record (SPEC §7.3), written as the file's own app declares its
  // text, and only from the app that offered the creation.
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-new-files-text-is-its-first-change.md
  const { [TEXT_FIELD]: text = '', ...rest } = value
  const textOf = (manifest: typeof resolved.manifest) =>
    manifest.actions?.find(
      (candidate) => candidate.emits.field === TEXT_FIELD && candidate.emits.kind === FILE_CHANGE && actionAppliesTo(candidate, { kind }),
    )
  let textManifest = resolved.manifest
  let textAction = textOf(textManifest)
  if (text && !textAction) {
    // The declaring manifest whole, read by its own address: the newest manifest for the kind may be another app's,
    // which must not stop the text (KIN-9 security review). It counts by the workspace's list, as every manifest does.
    const [, author, d] = resolved.address.split(':')
    const events = await query([{ kinds: [31990], authors: [author], '#d': [d] }, ADDED_APPS_FILTER]).catch(() => [] as SignedEvent[])
    const newest = (fromAddedApps(events) ?? []).filter((e) => e.pubkey === author).sort((a, b) => b.created_at - a.created_at)[0]
    let whole: typeof resolved.manifest | null = null
    try {
      whole = newest ? (JSON.parse(newest.content) as typeof resolved.manifest) : null
    } catch {
      /* not a manifest: no text action */
    }
    if (whole) {
      textManifest = whole
      textAction = textOf(whole)
    }
  }
  if (text && !textAction) return refuse('Its app does not take this text from Ship yet, so nothing was made.')
  const built = buildActionEvents({ ...common, value: rest, createdAtMs: Date.now() })
  if (typeof built === 'string') return refuse(built)
  const [record, ...commands] = built as UnsignedEvent[]
  const file = { kind, pubkey, d: newId }
  let rootOut = false
  const publishSigned = async (event: SignedEvent) => {
    const result = await relay.publish(event)
    if (result.ok && event.kind === kind) rootOut = true
    return { ok: result.ok, reason: result.reason, eventId: event.id }
  }
  const made = await createFile({
    root: record,
    ...(text ? { text: { value: text, ...(args.contentFormat ? { format: args.contentFormat } : {}) } } : {}),
    build: (input) => {
      const one = buildActionEvents({
        ...common,
        manifest: textManifest,
        kind,
        address: `${kind}:${pubkey}:${newId}`,
        objectAuthor: pubkey,
        actionId: textAction!.id,
        newId: undefined,
        folderHasState: undefined,
        value: input.value,
        contentFormat: input.format,
        prev: input.prev,
        createdAtMs: input.createdAtMs,
      })
      if (typeof one === 'string') return one
      // Built by the action's id, so the event is checked too: Ship signs only a file change as the text.
      return one[0].kind === FILE_CHANGE ? (one[0] as UnsignedEvent) : 'Its app does not take this text from Ship yet.'
    },
    sign: (event) => signer.sign(event),
    publish: publishSigned,
    query,
    current: async (field) => (await openFile(query, file, { text: field === TEXT_FIELD }).catch(() => undefined))?.fields[field]?.event,
  }).catch((error: unknown) => ({
    ok: false as const,
    // A throw after the record went out (signing the text, say) still made the file: never "not created", or a second
    // Create makes a second one.
    created: rootOut,
    refused: failureReason(error),
  }))
  if (!made.ok && !made.created) return refuse(made.refused)
  const created = `${kind}:${pubkey}:${newId}`
  // The team commands in order, stopping at the first refusal or throw: the file exists by then, and only its listing is behind.
  for (const command of commands) {
    const followed = await signer
      .sign(command)
      .then((signed) => relay.publish(signed))
      .catch((error: unknown) => ({ ok: false, reason: failureReason(error) }))
    if (!followed.ok) return { ok: true, created, ...(made.ok ? {} : { textNotSaved: true }), incomplete: followed.reason ?? 'The team did not list it.' }
  }
  return made.ok ? { ok: true, created } : { ok: true, created, textNotSaved: true }
}
