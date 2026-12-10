import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listFiles, topicList, type FileFields, type ListedFile } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { loadQuery } from './foreign'
import { useRefresh } from '../lib/useRefresh'
import { TAB_OF, quotesOf, titleOrWords, type SignalQuote, type SignalTab, type SuggestedSignal } from './useSuggestedSignals'
import type { JournalEntry } from './useJournal'

/**
 * The signals a project added (HIGH-7): each on the tab of its word (Miky, 8 Dec), an Insight under Insights, a
 * Concern, a Blocker or a Question under Risks & questions, a Decision or an Update in the Journal, a To-do in Scope to
 * decide. A signal is added while the project's newest entry for it lists it and a person signed that entry (§6.14);
 * the signal itself is never changed.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-that-uses-a-signal-lists-it-on-its-own-file-and-the-add-counts-for-that-files-readers.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-highlight-is-made-on-one-side-and-used-on-the-other-and-only-the-using-app-answers-for-itself.md
 */

/** A signal the project added, as its tab draws it. */
export interface AddedSignal {
  d: string
  address: string
  word: string
  title: string
  tab: SignalTab
  /** Who marked it, and when (ms). */
  markedBy: string
  markedAt: number
  /** Who added it to the project, and when (ms): for a Decision, who decided it here. */
  addedBy: string
  addedAt: number
  /** The add's change id: the `prev` its next change follows. */
  add: string
  quotes: SignalQuote[]
  /** The Leaf page it was marked on, when this reader can open it. */
  page?: { title: string; address: string }
  team: string
}

const HIGHLIGHT_KIND = 30852
const DOCUMENT_KIND = 30842

const tagOf = (event: { tags: string[][] }, name: string): string | undefined => event.tags.find((t) => t[0] === name)?.[1]
const setOnRoot = (root: SignedEvent, field: string): string | undefined => root.tags.find((t) => t[0] === 'set' && t[1] === field)?.[2]

/** What the tabs are folded from: the project's list, the signals on it and the pages they were marked on. */
export interface AddedRead {
  listed: ListedFile[]
  signals: FileFields[]
  pages: FileFields[]
}

export async function readAddedSignals(project: { address: string }): Promise<AddedRead> {
  const query = loadQuery()
  const listed = (await topicList(query, project.address, { fileKinds: [HIGHLIGHT_KIND] })).filter((l) => l.address?.startsWith(`${HIGHLIGHT_KIND}:`))
  if (!listed.length) return { listed, signals: [], pages: [] }
  const signals = (await listFiles(query, { kinds: [HIGHLIGHT_KIND], '#d': listed.map((l) => l.file) })).filter((f) => f.address.startsWith(`${HIGHLIGHT_KIND}:`))
  const pageDs = [...new Set(signals.map((f) => tagOf(f.root, 'o')).filter((d): d is string => !!d))]
  const pages = pageDs.length ? await listFiles(query, { kinds: [DOCUMENT_KIND], '#d': pageDs }) : []
  return { listed, signals, pages }
}


/** The project's added signals a reader can open, newest add first; not deleted or archived. */
export function addedSignals(read: AddedRead, { isPerson }: { isPerson: (key: string) => boolean }): AddedSignal[] {
  const byD = new Map(read.signals.map((f) => [f.address.split(':')[2]!, f]))
  const pageOf = new Map(read.pages.map((f) => [f.address.split(':')[2]!, f]))
  const out: AddedSignal[] = []
  for (const listed of read.listed) {
    const entry = listed.entry.event
    if (!listed.entry.listed || !isPerson(entry.pubkey)) continue
    const file = byD.get(listed.file)
    if (!file || file.address !== listed.address) continue
    const { root, fields } = file
    if (fields.deleted?.value === 'true' || fields.archived?.value === 'true') continue
    const word = (fields.word?.value ?? setOnRoot(root, 'word') ?? '').toLowerCase()
    const tab = TAB_OF[word]
    if (!tab) continue
    const quotes = quotesOf(root)
    const page = pageOf.get(tagOf(root, 'o') ?? '')
    out.push({
      d: listed.file,
      address: file.address,
      word,
      title: titleOrWords(fields.title?.value ?? setOnRoot(root, 'title') ?? '', quotes),
      tab,
      markedBy: root.pubkey,
      markedAt: root.created_at * 1000,
      addedBy: entry.pubkey,
      addedAt: Number(tagOf(entry, 'ts')) || entry.created_at * 1000,
      add: entry.id,
      quotes,
      // A Leaf page carries its first title as a plain `title` tag on its record (448 of 448 on 10 Dec).
      ...(page ? { page: { title: page.fields.title?.value ?? setOnRoot(page.root, 'title') ?? tagOf(page.root, 'title') ?? '', address: page.address } } : {}),
      team: tagOf(root, 'h') ?? '',
    })
  }
  return out.sort((a, b) => b.addedAt - a.addedAt)
}

/**
 * An added signal as the project's own entry: a Decision decided by whoever pressed Add (the prototype's
 * JournalHoldsTheDecision; the add record: a person's add counts as a person's mark), about this project.
 */
export function entryOfAdded(signal: AddedSignal, projectId: string): JournalEntry {
  return {
    address: signal.address,
    d: signal.d,
    author: signal.markedBy,
    team: signal.team,
    word: signal.word as JournalEntry['word'],
    title: signal.title,
    status: 'accepted',
    statusBy: signal.addedBy,
    statusAt: Math.floor(signal.addedAt / 1000),
    ...(signal.word === 'decision' ? { decider: signal.addedBy } : {}),
    about: projectId,
    why: '',
    createdAt: Math.floor(signal.markedAt / 1000),
    source: { added: { by: signal.addedBy, at: signal.addedAt }, quotes: signal.quotes, ...(signal.page ? { page: signal.page } : {}) },
  }
}

/** A suggested signal opened beside its tab (decided 10 Dec at HIGH-6's /land: built once for added and suggested). */
export function entryOfSuggested(signal: SuggestedSignal, projectId: string): JournalEntry {
  return {
    address: signal.address,
    d: signal.d,
    author: signal.markedBy,
    team: signal.team,
    word: signal.word as JournalEntry['word'],
    title: signal.title,
    status: 'proposed',
    about: projectId,
    why: '',
    createdAt: Math.floor(signal.markedAt / 1000),
    source: { suggested: { by: signal.by, at: signal.at, why: signal.why }, quotes: signal.quotes, ...(signal.page ? { page: signal.page } : {}) },
  }
}

export type AddedState ={ state: 'loading' } | { state: 'error' } | { state: 'ready'; signals: AddedSignal[] }

/** A project's added signals, read when the page opens and again on each refresh. `reread` settles once it has landed. */
export function useAddedSignals(project: { address: string } | undefined, isPerson: (key: string) => boolean): AddedState & { reread: () => Promise<void> } {
  const [read, setRead] = useState<{ key: string; read: AddedRead | 'error' }>()
  const latest = useRef(0)
  const key = project?.address ?? ''
  const load = useCallback(async () => {
    if (!key) return
    const n = ++latest.current
    try {
      const r = await readAddedSignals({ address: key })
      if (n === latest.current) setRead({ key, read: r })
    } catch (error: unknown) {
      console.warn('[added] could not read the added signals', error)
      if (n === latest.current) setRead((held) => (held?.key === key && held.read !== 'error' ? held : { key, read: 'error' }))
    }
  }, [key])
  useEffect(() => void load(), [load])
  useRefresh(() => void load())
  const held = read?.key === key ? read.read : undefined
  // Folded once per read, so the Journal and Scope to decide built from it keep their identity between renders.
  const signals = useMemo(() => (held && held !== 'error' ? addedSignals(held, { isPerson }) : undefined), [held, isPerson])
  if (!key || held === undefined) return { state: 'loading', reread: load }
  if (held === 'error' || !signals) return { state: 'error', reread: load }
  return { state: 'ready', signals, reread: load }
}
