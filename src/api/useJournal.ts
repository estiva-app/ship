import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { highlightsFirstLook, isNewHighlight } from '@estiva-app/conversation'
import { listFiles, openFile, type FileFields } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { signedIn } from '../auth/estivaId'
import { useRefresh } from '../lib/useRefresh'
import { loadQuery } from './foreign'
import { markRead, useLandedReadState } from './readStateSync'
import { relay } from './store'
import { formsOf } from '../nostr/files'

/**
 * A Journal entry (THE-28): a highlight (`osnova.highlight`, a `kind:30852` named file) whose word is a Decision or
 * an Update, about one of Ship's issues or projects.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-highlight-is-one-type-and-its-word-is-a-field.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-item-can-be-about-any-file-of-any-app-and-every-app-that-opens-that-file-shows-it.md
 */
export interface JournalEntry {
  /** `30852:<pubkey>:<d>`. */
  address: string
  d: string
  /** Who wrote it: the first record's signer. */
  author: string
  /** The team it is filed in, and read by (its `h`). */
  team: string
  /**
   * A Journal's words, or a To-do opened by its link beside its project (ATO-4), which no Journal lists; or, for a
   * signal a project added or was suggested (HIGH-7), opened beside Insights or Risks & questions, its own word.
   */
  word: 'decision' | 'update' | 'todo' | 'insight' | 'concern' | 'blocker' | 'question'
  /** A signal marked in a Leaf page (HIGH-7): who added it here or who suggested it, its words and its page. */
  source?: SignalSource
  title: string
  /** The status by its id: `proposed` when none was set (the record: a highlight with no status yet is proposed). */
  status: string
  /** Who set the current status, and when (seconds): the signer of that change, shown as it is (THE-27). None while no status was ever set. */
  statusBy?: string
  statusAt?: number
  /** While Superseded: the id (`d`) of the highlight that replaced it (TYPES.md `replacement`). */
  replacement?: string
  /** The person the entry says decided it, by key. */
  decider?: string
  /** The id (`d`) of the issue or project it is about. */
  about: string
  /** Why, and where it was said: the note of the change that set what it is about (record an-agents-change-says-why-in-its-note). */
  why: string
  /** When it was written, in seconds. */
  createdAt: number
  /** Every address it has had, its own first, for a To-do turned back from an issue (§6.15, ATO-4). */
  forms?: string[]
  /**
   * A To-do's current change for each field, and its first record's id: what its suggestions are read against
   * (SPEC §6.16), since a suggestion lapses once the field it would change has changed since.
   */
  heads?: ReadonlyMap<string, string>
  first?: string
}

/** Where a signal from a Leaf page stands on this project, and what it quotes (HIGH-7). */
export interface SignalSource {
  /** Who added it to the project, and when (ms); absent while it is only suggested. */
  added?: { by: string; at: number }
  /** A suggestion waiting on it: who suggested it, when (ms) and why. */
  suggested?: { by: string; at: number; why: string }
  quotes: readonly { start: string; end?: string; blocks?: readonly string[] }[]
  page?: { title: string; address: string }
  /** Marked on a page this reader cannot read, or that is gone: "a page not available to you", no link (HIGH-8). */
  pageHidden?: true
  /** The signal's id: its page opens on it at `#highlight-<id>` (HIGH-8). */
  signal?: string
}

export const HIGHLIGHT_KIND = 30852
const ISSUE_KIND = 30851
export const HIGHLIGHT_TYPE = 'osnova.highlight'
const WORDS = new Set(['decision', 'update'])
/** The most entries one Journal read asks for: a project's Journal holds tens, not hundreds. */
const MAX_ENTRIES = 300

const tagOf = (event: { tags: string[][] }, name: string): string | undefined => event.tags.find((t) => t[0] === name)?.[1]

/** The value a first record sets, `["set", field, value]` (§6.1). */
function setOnRoot(root: SignedEvent, field: string): string | undefined {
  return root.tags.find((t) => t[0] === 'set' && t[1] === field)?.[2]
}

/** One file read by its fields, as a Journal entry about one of `abouts`; undefined for anything else. */
export function entryOf(file: FileFields, abouts: ReadonlySet<string>, words: ReadonlySet<string> = WORDS): JournalEntry | undefined {
  const { root, fields } = file
  if (tagOf(root, 'k') !== HIGHLIGHT_TYPE) return undefined
  if (fields.deleted?.value === 'true' || fields.archived?.value === 'true') return undefined
  const word = fields.word?.value ?? setOnRoot(root, 'word')
  const about = fields.about?.value
  const d = tagOf(root, 'd')
  const team = tagOf(root, 'h')
  if (!word || !words.has(word) || !about || !abouts.has(about) || !d || !team) return undefined
  const status = fields.status
  // "Replaced by" only while the status is at stage superseded (record a-replaced-decision-names-the-one-that-replaced-it).
  const replacement = status?.value === 'superseded' ? fields.replacement?.value : undefined
  return {
    address: file.address,
    d,
    author: root.pubkey,
    team,
    word: word as JournalEntry['word'],
    title: fields.title?.value ?? setOnRoot(root, 'title') ?? '',
    status: status?.value ?? 'proposed',
    ...(status ? { statusBy: status.event.pubkey, statusAt: status.event.created_at } : {}),
    ...(replacement ? { replacement } : {}),
    ...(fields.decider?.value ? { decider: fields.decider.value } : {}),
    about,
    // A change's note is its content (§6.2).
    why: fields.about?.event.content.trim() ?? '',
    createdAt: root.created_at,
  }
}

/**
 * Where a Journal entry about these files is found: the changes that set what it is about carry the file's id in
 * `o` and the type in `K` (§6.2). Each such change names its entry by `a`.
 */
export function aboutChangesFilter(abouts: readonly string[]): Record<string, unknown> {
  return { kinds: [1851], '#o': [...abouts], '#K': [HIGHLIGHT_TYPE] }
}

/** The entries those changes name: their addresses, for the list read. */
export function entryAddressesOf(changes: readonly SignedEvent[]): string[] {
  const addresses = new Set<string>()
  for (const change of changes) {
    if (tagOf(change, 'K') !== HIGHLIGHT_TYPE) continue
    const a = tagOf(change, 'a')
    if (a?.startsWith(`${HIGHLIGHT_KIND}:`)) addresses.add(a)
  }
  return [...addresses]
}

/** A To-do as Scope to decide reads it: its entry, with its heads for its suggestions; undefined once it became something else. */
export function todoOf(file: FileFields, abouts: ReadonlySet<string>): JournalEntry | undefined {
  // Converted since (§6.15): it is an issue now, listed with the issues, not here.
  const form = file.fields.form?.value
  if (form && form !== file.address) return undefined
  const entry = entryOf(file, abouts, TODO_WORDS)
  if (!entry) return undefined
  return {
    ...entry,
    heads: new Map(Object.entries(file.fields).flatMap(([field, held]) => (held ? [[field, held.event.id] as [string, string]] : []))),
    ...(file.root.id ? { first: file.root.id } : {}),
  }
}

/** What one read of a Journal holds: its Decisions and Updates, and the To-dos about the same files (SCO-5). */
export interface JournalContents {
  entries: JournalEntry[]
  todos: JournalEntry[]
}

const newestFirst = (a: JournalEntry, b: JournalEntry) => b.createdAt - a.createdAt || a.address.localeCompare(b.address)

/**
 * Read every Journal entry about `abouts`, and every To-do about them, newest first. One read for both: the changes
 * that set what a highlight is about name To-dos as they name entries, and the files read are the same (SCO-5; the
 * architecture page "Scope to decide in Ship").
 */
export async function readJournal(abouts: readonly string[]): Promise<JournalContents> {
  if (!abouts.length) return { entries: [], todos: [] }
  const changes = (await relay.queryAll([aboutChangesFilter(abouts)] as never)) as SignedEvent[]
  // At most the newest MAX_ENTRIES named: a flood of changes naming made-up entries cannot make the one read too big to send.
  const addresses = entryAddressesOf([...changes].sort((a, b) => b.created_at - a.created_at)).slice(0, MAX_ENTRIES)
  if (!addresses.length) return { entries: [], todos: [] }
  const files = await listFiles(loadQuery(), { kinds: [HIGHLIGHT_KIND], '#d': addresses.map((a) => a.split(':')[2]) })
  const wanted = new Set(abouts)
  const named = new Set(addresses)
  const ours = files.filter((file) => named.has(file.address))
  return {
    entries: ours.map((file) => entryOf(file, wanted)).filter((entry): entry is JournalEntry => entry !== undefined).sort(newestFirst),
    todos: ours.map((file) => todoOf(file, wanted)).filter((entry): entry is JournalEntry => entry !== undefined).sort(newestFirst),
  }
}

/**
 * A To-do opened by its link (ATO-4; Miky, ATO-4 kickoff: beside its project, labelled To-do, with its conversation,
 * and not in the Journal list), read by its id; undefined when it is not a To-do about one of `abouts`, or no longer a
 * To-do: a file converted since opens as what it became (§6.15).
 */
export async function readTodo(d: string, abouts: readonly string[]): Promise<TodoLookup> {
  if (!abouts.length) return { state: 'none' }
  const [file] = (await listFiles(loadQuery(), { kinds: [HIGHLIGHT_KIND], '#d': [d] })).filter((f) => f.address.startsWith(`${HIGHLIGHT_KIND}:`))
  // Made an issue since (SCO-7): the column says where it went, with Undo. A list read may leave out a form that is
  // not current (§6.13), so a To-do it does not hold is looked for as a converted file before it is called unreadable.
  const form = file?.fields.form?.value
  if (!file || (form && form !== file.address)) return (await convertedTodo(d, abouts)) ?? (file ? { state: 'none' } : { state: 'unreadable' })
  const entry = todoOf(file, new Set(abouts))
  if (!entry) {
    // A To-do about a file outside this project: it waits in that project's Scope to decide (SCO-5).
    const about = file.fields.about?.value
    const word = file.fields.word?.value ?? file.root.tags.find((t) => t[0] === 'set' && t[1] === 'word')?.[2]
    if (word !== 'todo' || !about) return { state: 'none' }
    return { state: 'elsewhere', about, title: file.fields.title?.value ?? file.root.tags.find((t) => t[0] === 'set' && t[1] === 'title')?.[2] ?? '', author: file.root.pubkey, createdAt: file.root.created_at }
  }
  const forms = formsOf(file.address, file.events.map((event) => ({ event })))
  return { state: 'found', entry: forms ? { ...entry, forms } : entry }
}
const TODO_WORDS: ReadonlySet<string> = new Set(['todo'])

/**
 * A To-do of these files that is an issue now (SCO-7): its forms by its id (§6.15: a read by `#d` returns them all),
 * opened as what it is now, with what it was about, and who made it an issue, when. Undefined when it never was a
 * To-do about one of `abouts`, or is something else now.
 */
async function convertedTodo(d: string, abouts: readonly string[]): Promise<TodoLookup | undefined> {
  const query = loadQuery()
  const forms = ((await query([{ kinds: [HIGHLIGHT_KIND, ISSUE_KIND], '#d': [d] }] as never)) as SignedEvent[]).filter((e) => e.kind === HIGHLIGHT_KIND || e.kind === ISSUE_KIND)
  const todo = forms.find((e) => e.kind === HIGHLIGHT_KIND)
  if (!todo) return undefined
  const file = await openFile(query, { kind: HIGHLIGHT_KIND, pubkey: todo.pubkey, d }, { text: false })
  if (!file?.address.startsWith(`${ISSUE_KIND}:`)) return undefined
  const about = file.fields.about?.value
  if (!about || !abouts.includes(about)) return undefined
  const made = file.fields.form?.event
  const team = todo.tags.find((t) => t[0] === 'h')?.[1] ?? ''
  return {
    state: 'converted',
    d,
    team,
    issue: file.address,
    title: file.fields.title?.value ?? '',
    ...(file.fields.ref?.value ? { ref: file.fields.ref.value } : {}),
    ...(file.fields.project?.value ? { project: file.fields.project.value } : {}),
    ...(made ? { by: made.pubkey, at: made.created_at } : {}),
  }
}

/** What a To-do's link names, read beside a project: the To-do, one made an issue since, one about another file, or nothing this reader can read. */
export type TodoLookup =
  | { state: 'found'; entry: JournalEntry }
  | { state: 'converted'; d: string; team: string; issue: string; title: string; ref?: string; project?: string; by?: string; at?: number }
  | { state: 'elsewhere'; about: string; title: string; author: string; createdAt: number }
  | { state: 'unreadable' }
  | { state: 'none' }

/** The words a Journal draws (TYPES.md): one first look is kept for each (§11.1; Miky, THE-28 kickoff). */
export const JOURNAL_WORDS: readonly JournalEntry['word'][] = ['decision', 'update']

/**
 * Which entries are new to you in one list, the Journal of the file `listId` (a project's or an issue's id): written
 * after your first look at that list, and not opened since (record a-journal-entry-is-new-to-its-teams-readers-from-
 * their-first-look; SPEC §11.1). While `looking`, once your read state has landed, your first look is written, or
 * another device's copied into this one (§11.2). Before any first look nothing is new. A mark in the list only: no
 * Activity, no sidebar, no membership.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-journal-entry-is-new-to-its-teams-readers-from-their-first-look.md
 */
export function useJournalNew(listId: string | undefined, looking: boolean): (entry: JournalEntry) => boolean {
  const landed = useLandedReadState()
  const ready = landed !== undefined
  const held = useRef(landed)
  useEffect(() => {
    held.current = landed
  }, [landed])
  useEffect(() => {
    if (!looking || !ready || !listId) return
    for (const [key, seconds] of Object.entries(highlightsFirstLook(held.current ?? {}, JOURNAL_WORDS, listId, Date.now()))) markRead([key], seconds * 1000)
    // Once per list a visit: the merged view held at this moment decides write or copy.
  }, [looking, ready, listId])
  return useCallback(
    (entry: JournalEntry) => (landed && listId ? isNewHighlight(landed, { address: entry.address, word: entry.word, createdAt: entry.createdAt }, listId) : false),
    [landed, listId],
  )
}

export type JournalRead ={ state: 'loading' } | { state: 'error' } | { state: 'ready'; entries: JournalEntry[]; /** The To-dos about the same files (SCO-5); absent where none are read. */ todos?: JournalEntry[] }

/**
 * The Journal entries about `abouts` (a project's id and its issues' ids, or one issue's), read after the page has
 * drawn and again on Ship's refresh, so an entry recorded while the page is open arrives (THE-28). `null` reads
 * nothing.
 */
export function useJournal(abouts: readonly string[] | null): JournalRead & { retry: () => void } {
  const key = abouts ? [...abouts].sort().join(',') : ''
  const list = useMemo(() => (key ? key.split(',') : []), [key])
  const [read, setRead] = useState<{ key: string; read: JournalRead }>()
  // Each read is numbered: an older one that answers after a newer one is dropped, never drawn over it.
  const latest = useRef(0)
  const load = useCallback(() => {
    if (!key) return
    if (!signedIn()) {
      setRead({ key, read: { state: 'error' } })
      return
    }
    const n = ++latest.current
    readJournal(list)
      .then(({ entries, todos }) => {
        if (n === latest.current) setRead({ key, read: { state: 'ready', entries, todos } })
      })
      .catch((error: unknown) => {
        console.warn('[journal] could not read the entries', error)
        // A failed refresh keeps what the last read showed.
        if (n === latest.current) setRead((held) => (held?.key === key && held.read.state === 'ready' ? held : { key, read: { state: 'error' } }))
      })
  }, [key, list])
  useEffect(() => load(), [load])
  useRefresh(() => {
    load()
  })
  return { ...(read?.key === key ? read.read : { state: 'loading' }), retry: load }
}

/**
 * The To-do `d` names, read once it is not among the Journal's entries or the project's To-dos (ATO-4, SCO-5);
 * undefined until read.
 */
export function useTodo(
  d: string | undefined,
  abouts: readonly string[] | null,
  /** Read again when this changes (the Journal's next read): one made an issue, or turned back, since (SCO-7). */
  again?: unknown,
): TodoLookup | undefined {
  const key = d && abouts ? `${d}|${[...abouts].sort().join(',')}` : ''
  const [read, setRead] = useState<{ key: string; lookup: TodoLookup }>()
  useEffect(() => {
    if (!key || !d || !abouts || !signedIn()) return
    let live = true
    readTodo(d, abouts)
      .then((lookup) => {
        if (live) setRead({ key, lookup })
      })
      .catch((error: unknown) => console.warn('[journal] could not read the To-do', error))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is `d` and `abouts`
  }, [key, again])
  return read?.key === key ? read.lookup : undefined
}
