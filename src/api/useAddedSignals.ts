import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listEntries, listFiles, topicList, type FileFields, type ListedFile } from '@estiva-app/interop'
import { byOrder } from '@estiva-app/conversation'
import type { SignedEvent } from '@estiva-app/protocol'
import { loadQuery } from './foreign'
import { useRefresh } from '../lib/useRefresh'
import { TAB_OF, pagesById, quotesOf, titleOrWords, type SignalQuote, type SignalTab, type SuggestedSignal } from './useSuggestedSignals'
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
  /** Marked on a page this reader cannot read (or that is gone): named, never linked (HIGH-8). */
  pageHidden?: true
  team: string
  /** The project's own answer about it, kept beside the add (§6.14 `status:<d>`): a To-do's Later, Not doing or Done. */
  answer?: { status: string; by: string; at: number }
  /**
   * The issues whose newest entry lists it, and the team each entry is filed in: a To-do made an issue (§6.14). The
   * caller keeps an issue it reads, not deleted, whose own team that is (§6.2).
   */
  usedBy: { issue: string; team: string }[]
}

/** A project's answer as the tab reads it: its value, who set it and when (ms). */
const answerOf = (event: SignedEvent | undefined): { answer?: AddedSignal['answer'] } =>
  event ? { answer: { status: tagOf(event, 'value') ?? '', by: event.pubkey, at: Number(tagOf(event, 'ts')) || event.created_at * 1000 } } : {}

const HIGHLIGHT_KIND = 30852
const DOCUMENT_KIND = 30842

const tagOf = (event: { tags: string[][] }, name: string): string | undefined => event.tags.find((t) => t[0] === name)?.[1]
const setOnRoot = (root: SignedEvent, field: string): string | undefined => root.tags.find((t) => t[0] === 'set' && t[1] === field)?.[2]

/** What the tabs are folded from: the project's list, the signals on it and the pages they were marked on. */
export interface AddedRead {
  listed: ListedFile[]
  signals: FileFields[]
  pages: FileFields[]
  /** Every entry and answer naming an added To-do (`#o`): the project's answers and the issues that list it. */
  uses?: SignedEvent[]
  /** The project's address: read only with `uses`. */
  project?: string
}

/** Most changes one read of the To-dos' uses takes: an add, an answer or two, and an issue each. */
const MAX_USES = 500

export async function readAddedSignals(project: { address: string }): Promise<AddedRead> {
  const query = loadQuery()
  const listed = (await topicList(query, project.address, { fileKinds: [HIGHLIGHT_KIND] })).filter((l) => l.address?.startsWith(`${HIGHLIGHT_KIND}:`))
  if (!listed.length) return { listed, signals: [], pages: [], uses: [], project: project.address }
  const signals = (await listFiles(query, { kinds: [HIGHLIGHT_KIND], '#d': listed.map((l) => l.file) })).filter((f) => f.address.startsWith(`${HIGHLIGHT_KIND}:`))
  const pageDs = [...new Set(signals.map((f) => tagOf(f.root, 'o')).filter((d): d is string => !!d))]
  // Only a To-do is answered or made an issue: a project with none reads nothing more (load cost, HIGH-7).
  const todos = signals.filter((f) => wordOf(f) === 'todo').map((f) => f.address.split(':')[2]!)
  const [pages, uses] = await Promise.all([
    pageDs.length ? listFiles(query, { kinds: [DOCUMENT_KIND], '#d': pageDs }) : Promise.resolve([]),
    // Only the project's team: its answers are filed there, and so is every issue Make it an issue makes (§6.2).
    todos.length ? (query([{ kinds: [KIND_CHANGE], '#o': todos, '#h': [listed[0]!.entry.folder], limit: MAX_USES }] as never) as Promise<SignedEvent[]>) : Promise.resolve([]),
  ])
  return { listed, signals, pages, uses: uses.filter((e) => e.kind === KIND_CHANGE), project: project.address }
}

const KIND_CHANGE = 1851
const wordOf = (file: FileFields): string => (file.fields.word?.value ?? setOnRoot(file.root, 'word') ?? '').toLowerCase()

/**
 * The project's newest answer about each signal (§6.14 `status:<d>`): an entry's tags on the project, filed in its
 * team, naming the signal in `o`, signed by a person (an agent's or a script's answers nothing, and undoes no person's);
 * one older than the newest add is ignored, so a signal added again comes back undecided.
 */
export function answersOf(read: AddedRead, team: string, isPerson: (key: string) => boolean): Map<string, SignedEvent> {
  const newest = new Map<string, SignedEvent>()
  if (!read.project || !read.uses) return newest
  const project = read.project.split(':')[2]
  for (const e of read.uses) {
    const field = tagOf(e, 'field') ?? ''
    if (!field.startsWith('status:')) continue
    const d = field.slice('status:'.length)
    if (tagOf(e, 'a') !== read.project || tagOf(e, 'O') !== project || tagOf(e, 'h') !== team || !e.tags.some((t) => t[0] === 'o' && t[1] === d)) continue
    if (!isPerson(e.pubkey)) continue
    const seen = newest.get(d)
    if (!seen || byOrder(seen, e) < 0) newest.set(d, e)
  }
  for (const listed of read.listed) {
    const answer = newest.get(listed.file)
    if (answer && byOrder(answer, listed.entry.event) < 0) newest.delete(listed.file)
  }
  return newest
}


/** The project's added signals a reader can open, newest add first; not deleted or archived. */
export function addedSignals(read: AddedRead, { isPerson }: { isPerson: (key: string) => boolean }): AddedSignal[] {
  const byD = new Map(read.signals.map((f) => [f.address.split(':')[2]!, f]))
  const pageOf = pagesById(read.pages)
  const team = read.listed[0]?.entry.folder ?? ''
  const answers = answersOf(read, team, isPerson)
  // The issues in the project's team whose newest entry lists each To-do, an entry filed in any other team dropped before
  // the newest is chosen (§6.2): one written elsewhere neither hides a To-do nor brings it back. Whether the reader holds
  // each issue, not deleted, in that team, is the caller's.
  const usedBy = new Map<string, AddedSignal['usedBy']>()
  for (const use of listEntries(read.uses ?? [], () => team)) {
    if (!use.listed || !use.list.startsWith('30851:')) continue
    usedBy.set(use.file, [...(usedBy.get(use.file) ?? []), { issue: use.list, team: use.folder }])
  }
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
      ...(page
        ? { page: { title: page.fields.title?.value ?? setOnRoot(page.root, 'title') ?? tagOf(page.root, 'title') ?? '', address: page.address } }
        : tagOf(root, 'o')
          ? { pageHidden: true as const }
          : {}),
      team: tagOf(root, 'h') ?? '',
      ...answerOf(answers.get(listed.file)),
      usedBy: usedBy.get(listed.file) ?? [],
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
    // A To-do waits in Scope to decide until the project answers it beside its add (§6.14); the rest are decided by the add.
    ...(signal.word === 'todo'
      ? signal.answer
        ? { status: signal.answer.status, statusBy: signal.answer.by, statusAt: Math.floor(signal.answer.at / 1000) }
        : { status: 'proposed' }
      : { status: 'accepted', statusBy: signal.addedBy, statusAt: Math.floor(signal.addedAt / 1000) }),
    ...(signal.word === 'decision' ? { decider: signal.addedBy } : {}),
    about: projectId,
    why: '',
    createdAt: Math.floor(signal.markedAt / 1000),
    source: { added: { by: signal.addedBy, at: signal.addedAt }, quotes: signal.quotes, signal: signal.d, ...(signal.page ? { page: signal.page } : {}), ...(signal.pageHidden ? { pageHidden: true } : {}) },
  }
}

/**
 * The project's added To-dos as Scope to decide reads them (HIGH-7): each answered beside its add, and left out while an
 * issue this reader holds, not deleted, lists it by an entry filed in that issue's own team (§6.14, §6.2). Deleting the
 * issue brings the To-do back.
 */
export function addedTodos(signals: readonly AddedSignal[], issues: readonly { addr: string; folder: string; deleted?: unknown }[], projectId: string): JournalEntry[] {
  const listedBy = (s: AddedSignal) => s.usedBy.some((use) => issues.some((i) => i.addr === use.issue && i.folder === use.team && !i.deleted))
  return signals.filter((s) => s.tab === 'issues' && !listedBy(s)).map((s) => entryOfAdded(s, projectId))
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
    source: {
      suggested: { by: signal.by, at: signal.at, why: signal.why },
      quotes: signal.quotes,
      signal: signal.d,
      ...(signal.page ? { page: signal.page } : {}),
      ...(signal.pageHidden ? { pageHidden: true } : {}),
    },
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
