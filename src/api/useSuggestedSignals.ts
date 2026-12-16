import { useCallback, useEffect, useRef, useState } from 'react'
import { KIND_SUGGESTION, listFiles, listHeads, listedBy, signalFades, suggestionOf, suggestionState, type FileFields, type Suggestion } from '@estiva-app/interop'
import { ARTIFACT_TYPE, type SignedEvent } from '@estiva-app/protocol'
import { relay } from './store'
import { loadQuery } from './foreign'
import { useRefresh } from '../lib/useRefresh'

/**
 * Newly suggested (HIGH-6): the signals Claude's finder suggested to a project and nobody answered yet. An insight, a
 * question, a concern or a blocker waits above its tab's list; a Decision or an Update waits in place in the Journal,
 * and a To-do in Scope to decide (Miky, 10 Dec). Add lists it on the project, and Undo writes a second change naming
 * that add (the history keeps both); ✕ says "not for this project", and Undo deletes that no.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-that-uses-a-signal-lists-it-on-its-own-file-and-the-add-counts-for-that-files-readers.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-suggestion-is-a-signed-statement-beside-the-item-and-an-accept-is-one-change-that-names-it.md
 */

/** The project tab a signal's word belongs on. */
export type SignalTab = 'issues' | 'insights' | 'journal' | 'risks'
export const TAB_OF: Record<string, SignalTab> = {
  insight: 'insights',
  question: 'risks',
  concern: 'risks',
  blocker: 'risks',
  decision: 'journal',
  update: 'journal',
  todo: 'issues',
}

/** One passage a signal quotes, as its first record keeps it (§6.1 `sources`). */
export interface SignalQuote {
  start: string
  end?: string
  prefix?: string
  suffix?: string
  /** The page's blocks the passage was marked on: where its words are looked for now (HIGH-8). */
  blocks?: readonly string[]
}

/** The quoted passages of a signal's sources; none when its sources are whole blocks or cannot be read. */
export function quotesOf(root: SignedEvent): SignalQuote[] {
  const raw = root.tags.find((t) => t[0] === 'set' && t[1] === 'sources')?.[2]
  if (!raw) return []
  try {
    const sources: unknown = JSON.parse(raw)
    if (!Array.isArray(sources)) return []
    // A passage names its blocks as `part` on the wire (`sourcesValue`, §6.1).
    return sources.flatMap((s: { quote?: { start?: unknown; end?: unknown; prefix?: unknown; suffix?: unknown }; part?: unknown }) => {
      if (typeof s?.quote?.start !== 'string') return []
      const blocks = Array.isArray(s.part) && s.part.every((b) => typeof b === 'string') ? (s.part as string[]) : undefined
      // The words around it, kept when the same words repeat in their block, say which of them it is (§13).
      const around = {
        ...(typeof s.quote.prefix === 'string' ? { prefix: s.quote.prefix } : {}),
        ...(typeof s.quote.suffix === 'string' ? { suffix: s.quote.suffix } : {}),
      }
      return [{ start: s.quote.start, ...(typeof s.quote.end === 'string' ? { end: s.quote.end } : {}), ...around, ...(blocks?.length ? { blocks } : {}) }]
    })
  } catch {
    return []
  }
}

/**
 * The pages by id, only where exactly one file the reader can read holds it: a page named by bare id (§6.1 `o`) that
 * two files hold is drawn as no page, never as whichever came last (§6.14 "A listed id resolves"; review-security).
 */
export function pagesById(pages: readonly FileFields[]): Map<string, FileFields> {
  const held = new Map<string, FileFields | null>()
  for (const page of pages) {
    const d = page.address.split(':')[2]!
    held.set(d, held.has(d) && held.get(d)?.address !== page.address ? null : page)
  }
  return new Map([...held].filter((e): e is [string, FileFields] => e[1] !== null))
}

/**
 * The files signals were marked on, in one read: a Leaf document, or an Artifact, a named file of Leaf's Artifact type
 * whose signals are marked as a document's are (CLAUD-7). Any other named file under that id is no page.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-artifact-is-shared-like-a-signal-and-the-document-app-draws-the-whole-page.md
 */
export async function sourcePages(query: Parameters<typeof listFiles>[0], ds: readonly string[]): Promise<FileFields[]> {
  if (!ds.length) return []
  const files = await listFiles(query, { kinds: [DOCUMENT_KIND, HIGHLIGHT_KIND], '#d': ds })
  return files.filter((f) => f.address.startsWith(`${DOCUMENT_KIND}:`) || (f.address.startsWith(`${HIGHLIGHT_KIND}:`) && tagOf(f.root, 'k') === ARTIFACT_TYPE))
}

/** A blank title reads as its words: the first quote's start (To-do 50a9207f); with no quote, "Untitled signal". */
export const titleOrWords = (title: string, quotes: readonly SignalQuote[]): string => title.trim() || quotes[0]?.start.trim() || 'Untitled signal'

/** One suggested signal, as a tab draws it. */
export interface SuggestedSignal {
  /** The team it is filed in (its `h`): where its comments are. */
  team: string
  quotes: SignalQuote[]
  suggestion: Suggestion
  /** The signal's id (`d`) and address. */
  d: string
  address: string
  word: string
  title: string
  tab: SignalTab
  markedBy: string
  markedAt: number
  /** Why the finder thinks it bears on this project, in its own words (§6.16). */
  why: string
  /** The Leaf page it was marked on, when this reader can open it. */
  page?: { title: string; address: string }
  /** Marked on a page this reader cannot read (or that is gone): named, never linked (HIGH-8). */
  pageHidden?: true
  /** Who suggested it (Claude's key), and when, in ms. */
  by: string
  at: number
}

const DAY_MS = 24 * 60 * 60 * 1000
/** A suggestion nobody answered in 30 days leaves the list (an app's rule, SPEC §6.16 *A suggestion that a file list another*). */
export const SUGGESTION_SHOWN_MS = 30 * DAY_MS
const MAX_SUGGESTIONS = 200
const HIGHLIGHT_KIND = 30852
const DOCUMENT_KIND = 30842

const tagOf = (event: { tags: string[][] }, name: string): string | undefined => event.tags.find((t) => t[0] === name)?.[1]
const setOnRoot = (root: SignedEvent, field: string): string | undefined => root.tags.find((t) => t[0] === 'set' && t[1] === field)?.[2]

/** Everything the list is folded from: the suggestions, their answers, the undone ones, the signals and their pages. */
export interface SuggestedRead {
  events: SignedEvent[]
  signals: FileFields[]
  /** The pages the signals were marked on. */
  pages: FileFields[]
  /** The signals' own changes and comments, for whether Claude's has faded. */
  touches: SignedEvent[]
  /** The project's current list entry for each suggested signal (`lists:<d>` → its change id). */
  heads: Record<string, string>
  /** Every file's list changes naming the suggested signals, for whether one stands added somewhere (§6.1). */
  lists?: SignedEvent[]
}

/**
 * Whether a person's add of the signal stands on any file's list (§6.1 "added"), read as the finder reads it: per file,
 * the entry that stands after undone adds are left out (`listHeads`), set to `true` by a person.
 */
export function addedSomewhere(d: string, lists: readonly SignedEvent[], isPerson: (key: string) => boolean): boolean {
  const byFile = new Map<string, SignedEvent[]>()
  for (const e of lists) {
    if (tagOf(e, 'field') !== `lists:${d}`) continue
    const file = tagOf(e, 'a') ?? ''
    byFile.set(file, [...(byFile.get(file) ?? []), e])
  }
  for (const entries of byFile.values()) {
    const head = listHeads(entries).get(`lists:${d}`)
    const stands = head && entries.find((e) => e.id === head)
    if (stands && tagOf(stands, 'value') === 'true' && isPerson(stands.pubkey)) return true
  }
  return false
}

export async function readSuggestedSignals(project: { id: string; address: string; team: string }): Promise<SuggestedRead> {
  const stored = (await relay.queryAll([{ kinds: [KIND_SUGGESTION], '#O': [project.id], limit: MAX_SUGGESTIONS }])).filter((e) => e.kind === KIND_SUGGESTION)
  const offered = stored.flatMap((e) => {
    const suggestion = suggestionOf(e)
    const listed = suggestion && listedBy(suggestion)
    return listed ? [{ event: e, listed }] : []
  })
  if (!offered.length) return { events: [], signals: [], pages: [], touches: [], heads: {} }
  const ds = [...new Set(offered.map((o) => o.listed))]
  const [answers, found, lists] = await Promise.all([
    relay.queryAll([{ kinds: [1851, 9101], '#e': offered.map((o) => o.event.id) }]),
    listFiles(loadQuery(), { kinds: [HIGHLIGHT_KIND], '#d': ds }),
    relay.queryAll([{ kinds: [1851], '#o': ds }]),
  ])
  // The project's own list: its changes filed in its team, never one filed elsewhere that names it (review-security).
  const entries = lists.filter((e) => tagOf(e, 'a') === project.address && tagOf(e, 'h') === project.team && (tagOf(e, 'field') ?? '').startsWith('lists:'))
  const signals = found.filter((f) => f.address.startsWith(`${HIGHLIGHT_KIND}:`))
  const addresses = signals.map((f) => f.address)
  const pageDs = [...new Set(signals.map((f) => tagOf(f.root, 'o')).filter((d): d is string => !!d))]
  // An undone no is its signer's kind:5; an undone add is the change naming it, among the entries (§6.16). A person's
  // change or comment on a signal keeps Claude's from fading (§6.1).
  const declines = answers.filter((e) => e.kind === 9101)
  const [touches, undone, pages] = await Promise.all([
    addresses.length ? relay.queryAll([{ kinds: [1851], '#a': addresses }, { kinds: [1111], '#A': addresses }]) : [],
    declines.length ? relay.queryAll([{ kinds: [5], '#e': declines.map((e) => e.id) }]) : [],
    sourcePages(loadQuery(), pageDs),
  ])
  const events = [...new Map([...offered.map((o) => o.event), ...answers, ...entries, ...undone].map((e) => [e.id, e])).values()]
  return { events, signals, pages, touches, heads: Object.fromEntries(listHeads(entries)), lists }
}

/**
 * What waits on the project: a suggestion no person answered, newer than 30 days, of a signal this reader can open, not
 * deleted or archived, and not faded (Claude's, untouched by a person for 30 days, §6.1). The newest first.
 */
export function suggestedSignals(
  read: SuggestedRead,
  project: { id: string; team: string },
  { isPerson, now }: { isPerson: (key: string) => boolean; now: number },
): SuggestedSignal[] {
  const byD = new Map(read.signals.map((f) => [f.address.split(':')[2]!, f]))
  const pageOf = pagesById(read.pages)
  const out: SuggestedSignal[] = []
  const seen = new Set<string>()
  for (const event of read.events) {
    const suggestion = suggestionOf(event)
    const d = suggestion && listedBy(suggestion)
    if (!suggestion || !d || suggestion.file.id !== project.id || suggestion.file.team !== project.team) continue
    if (now - suggestion.at > SUGGESTION_SHOWN_MS) continue
    // A signal the project lists already, or listed once, reads as lapsed: the field moved past what Claude saw.
    const state = suggestionState(suggestion, { events: read.events, heads: new Map(Object.entries(read.heads)), mayAnswer: isPerson })
    if (state.state !== 'waiting') continue
    const file = byD.get(d)
    if (!file || seen.has(d)) continue
    const { root, fields } = file
    if (fields.deleted?.value === 'true' || fields.archived?.value === 'true') continue
    const word = (fields.word?.value ?? setOnRoot(root, 'word') ?? '').toLowerCase()
    const tab = TAB_OF[word]
    if (!tab) continue
    const markedAt = root.created_at * 1000
    const touches = read.touches.filter((e) => tagOf(e, 'a') === file.address || tagOf(e, 'A') === file.address)
    if (signalFades({ markedBy: root.pubkey, markedAt, touches, added: addedSomewhere(d, read.lists ?? [], isPerson), isPerson, now })) continue
    seen.add(d)
    const page = pageOf.get(tagOf(root, 'o') ?? '')
    const quotes = quotesOf(root)
    out.push({
      suggestion,
      d,
      address: file.address,
      team: tagOf(root, 'h') ?? '',
      quotes,
      word,
      title: titleOrWords(fields.title?.value ?? setOnRoot(root, 'title') ?? '', quotes),
      tab,
      markedBy: root.pubkey,
      markedAt,
      why: suggestion.reason,
      // A Leaf page carries its first title as a plain `title` tag on its record (448 of 448 on 10 Dec).
      ...(page
        ? { page: { title: page.fields.title?.value ?? setOnRoot(page.root, 'title') ?? page.root.tags.find((t) => t[0] === 'title')?.[1] ?? '', address: page.address } }
        : tagOf(root, 'o')
          ? { pageHidden: true as const }
          : {}),
      by: event.pubkey,
      at: suggestion.at,
    })
  }
  return out.sort((a, b) => b.at - a.at)
}

export type SuggestedState = { state: 'loading' } | { state: 'error' } | { state: 'ready'; signals: SuggestedSignal[] }

/** A project's Newly suggested, read when the page opens and again on each refresh. `reread` settles once it has landed. */
export function useSuggestedSignals(
  project: { id: string; team: string; address: string } | undefined,
  isPerson: (key: string) => boolean,
): SuggestedState & { reread: () => Promise<void> } {
  const [read, setRead] = useState<{ key: string; read: SuggestedRead | 'error' }>()
  const latest = useRef(0)
  const key = project ? `${project.id}:${project.team}` : ''
  const load = useCallback(async () => {
    if (!project) return
    const n = ++latest.current
    try {
      const r = await readSuggestedSignals(project)
      if (n === latest.current) setRead({ key, read: r })
    } catch (error: unknown) {
      console.warn('[suggested] could not read the suggestions', error)
      if (n === latest.current) setRead((held) => (held?.key === key && held.read !== 'error' ? held : { key, read: 'error' }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names the project
  }, [key])
  useEffect(() => void load(), [load])
  useRefresh(() => void load())
  if (!project || read?.key !== key) return { state: 'loading', reread: load }
  if (read.read === 'error') return { state: 'error', reread: load }
  return { state: 'ready', signals: suggestedSignals(read.read, project, { isPerson, now: Date.now() }), reread: load }
}
