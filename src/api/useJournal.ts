import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { highlightsFirstLook, isNewHighlight } from '@estiva-app/conversation'
import { listFiles, type FileFields } from '@estiva-app/interop'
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
  /** A Journal's words, or a To-do opened by its link beside its project (ATO-4), which no Journal lists. */
  word: 'decision' | 'update' | 'todo'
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
}

export const HIGHLIGHT_KIND = 30852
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

/** Read every Journal entry about `abouts`, newest first. */
export async function readJournal(abouts: readonly string[]): Promise<JournalEntry[]> {
  if (!abouts.length) return []
  const changes = (await relay.queryAll([aboutChangesFilter(abouts)] as never)) as SignedEvent[]
  // At most the newest MAX_ENTRIES named: a flood of changes naming made-up entries cannot make the one read too big to send.
  const addresses = entryAddressesOf([...changes].sort((a, b) => b.created_at - a.created_at)).slice(0, MAX_ENTRIES)
  if (!addresses.length) return []
  const files = await listFiles(loadQuery(), { kinds: [HIGHLIGHT_KIND], '#d': addresses.map((a) => a.split(':')[2]) })
  const wanted = new Set(abouts)
  const named = new Set(addresses)
  return files
    .filter((file) => named.has(file.address))
    .map((file) => entryOf(file, wanted))
    .filter((entry): entry is JournalEntry => entry !== undefined)
    .sort((a, b) => b.createdAt - a.createdAt || a.address.localeCompare(b.address))
}

/**
 * A To-do opened by its link (ATO-4; Miky, ATO-4 kickoff: beside its project, labelled To-do, with its conversation,
 * and not in the Journal list), read by its id; undefined when it is not a To-do about one of `abouts`, or no longer a
 * To-do: a file converted since opens as what it became (§6.15).
 */
export async function readTodo(d: string, abouts: readonly string[]): Promise<JournalEntry | undefined> {
  if (!abouts.length) return undefined
  const [file] = (await listFiles(loadQuery(), { kinds: [HIGHLIGHT_KIND], '#d': [d] })).filter((f) => f.address.startsWith(`${HIGHLIGHT_KIND}:`))
  if (!file) return undefined
  const form = file.fields.form?.value
  if (form && form !== file.address) return undefined
  const entry = entryOf(file, new Set(abouts), TODO_WORDS)
  const forms = formsOf(file.address, file.events.map((event) => ({ event })))
  return entry && forms ? { ...entry, forms } : entry
}
const TODO_WORDS: ReadonlySet<string> = new Set(['todo'])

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

export type JournalRead ={ state: 'loading' } | { state: 'error' } | { state: 'ready'; entries: JournalEntry[] }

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
      .then((entries) => {
        if (n === latest.current) setRead({ key, read: { state: 'ready', entries } })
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

/** The To-do `d` names, read once it is not among the Journal's entries (ATO-4); undefined until read, or when none. */
export function useTodo(d: string | undefined, abouts: readonly string[] | null): JournalEntry | undefined {
  const key = d && abouts ? `${d}|${[...abouts].sort().join(',')}` : ''
  const [read, setRead] = useState<{ key: string; entry: JournalEntry | undefined }>()
  useEffect(() => {
    if (!key || !d || !abouts || !signedIn()) return
    let live = true
    readTodo(d, abouts)
      .then((entry) => {
        if (live) setRead({ key, entry })
      })
      .catch((error: unknown) => console.warn('[journal] could not read the To-do', error))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is `d` and `abouts`
  }, [key])
  return read?.key === key ? read.entry : undefined
}
