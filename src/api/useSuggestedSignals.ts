import { useCallback, useEffect, useRef, useState } from 'react'
import { KIND_SUGGESTION, listFiles, listedBy, signalFades, suggestionOf, suggestionState, type FileFields, type Suggestion } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { relay } from './store'
import { loadQuery } from './foreign'
import { useRefresh } from '../lib/useRefresh'

/**
 * Newly suggested (HIGH-6): the signals Claude's finder suggested to a project and nobody answered yet, each on the tab
 * of its word. Add lists it on the project; ✕ says "not for this project", and Undo takes that back.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-that-uses-a-signal-lists-it-on-its-own-file-and-the-add-counts-for-that-files-readers.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-suggestion-is-a-signed-statement-beside-the-item-and-an-accept-is-one-change-that-names-it.md
 */

/** The project tab a signal's word belongs on. */
export type SignalTab = 'issues' | 'insights' | 'journal' | 'risks'
const TAB_OF: Record<string, SignalTab> = {
  insight: 'insights',
  question: 'risks',
  concern: 'risks',
  blocker: 'risks',
  decision: 'journal',
  update: 'journal',
  todo: 'issues',
}

/** One suggested signal, as a tab draws it. */
export interface SuggestedSignal {
  suggestion: Suggestion
  /** The signal's id (`d`) and address. */
  d: string
  address: string
  word: string
  title: string
  tab: SignalTab
  markedBy: string
  markedAt: number
  /** Who suggested it (Claude's key), and when, in ms. */
  by: string
  at: number
}

const DAY_MS = 24 * 60 * 60 * 1000
/** A suggestion nobody answered in 30 days leaves the list (an app's rule, SPEC §6.16 *A suggestion that a file list another*). */
export const SUGGESTION_SHOWN_MS = 30 * DAY_MS
const MAX_SUGGESTIONS = 200
const HIGHLIGHT_KIND = 30852

const tagOf = (event: { tags: string[][] }, name: string): string | undefined => event.tags.find((t) => t[0] === name)?.[1]
const setOnRoot = (root: SignedEvent, field: string): string | undefined => root.tags.find((t) => t[0] === 'set' && t[1] === field)?.[2]

/** Everything the list is folded from, read in four steps: the suggestions, their answers, undone nos, the signals. */
export interface SuggestedRead {
  events: SignedEvent[]
  signals: FileFields[]
  /** The signals' own changes and comments, for whether Claude's has faded. */
  touches: SignedEvent[]
  /** The project's current list entry for each suggested signal (`lists:<d>` → its change id). */
  heads: Record<string, string>
}

export async function readSuggestedSignals(project: { id: string; address: string }): Promise<SuggestedRead> {
  const stored = (await relay.queryAll([{ kinds: [KIND_SUGGESTION], '#O': [project.id], limit: MAX_SUGGESTIONS }])).filter((e) => e.kind === KIND_SUGGESTION)
  const offered = stored.flatMap((e) => {
    const suggestion = suggestionOf(e)
    const listed = suggestion && listedBy(suggestion)
    return listed ? [{ event: e, listed }] : []
  })
  if (!offered.length) return { events: [], signals: [], touches: [], heads: {} }
  const ds = [...new Set(offered.map((o) => o.listed))]
  const [answers, found, entries] = await Promise.all([
    relay.queryAll([{ kinds: [1851, 9101], '#e': offered.map((o) => o.event.id) }]),
    listFiles(loadQuery(), { kinds: [HIGHLIGHT_KIND], '#d': ds }),
    relay.queryAll([{ kinds: [1851], '#a': [project.address], '#o': ds }]),
  ])
  const heads: Record<string, string> = {}
  const at: Record<string, number> = {}
  for (const e of entries) {
    const field = tagOf(e, 'field')
    if (!field?.startsWith('lists:') || (at[field] ?? -1) > e.created_at) continue
    at[field] = e.created_at
    heads[field] = e.id
  }
  const signals = found.filter((f) => f.address.startsWith(`${HIGHLIGHT_KIND}:`))
  const addresses = signals.map((f) => f.address)
  // A person's change or comment on a signal keeps Claude's from fading (§6.1).
  const touches = addresses.length ? await relay.queryAll([{ kinds: [1851], '#a': addresses }, { kinds: [1111], '#A': addresses }]) : []
  const declines = answers.filter((e) => e.kind === 9101)
  const undone = declines.length ? await relay.queryAll([{ kinds: [5], '#e': declines.map((e) => e.id) }]) : []
  return { events: [...offered.map((o) => o.event), ...answers, ...undone], signals, touches, heads }
}

/**
 * What waits on the project: a suggestion no person answered, newer than 30 days, of a signal this reader can open, not
 * deleted, and not faded (Claude's, untouched by a person for 30 days, §6.1). The newest first.
 */
export function suggestedSignals(
  read: SuggestedRead,
  project: { id: string; team: string },
  { isPerson, now }: { isPerson: (key: string) => boolean; now: number },
): SuggestedSignal[] {
  const byD = new Map(read.signals.map((f) => [f.address.split(':')[2]!, f]))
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
    if (signalFades({ markedBy: root.pubkey, markedAt, touches, added: false, isPerson, now })) continue
    seen.add(d)
    out.push({
      suggestion,
      d,
      address: file.address,
      word,
      title: fields.title?.value ?? setOnRoot(root, 'title') ?? '',
      tab,
      markedBy: root.pubkey,
      markedAt,
      by: event.pubkey,
      at: suggestion.at,
    })
  }
  return out.sort((a, b) => b.at - a.at)
}

export type SuggestedState = { state: 'loading' } | { state: 'error' } | { state: 'ready'; signals: SuggestedSignal[] }

/** A project's Newly suggested, read when the page opens and again on each refresh. */
export function useSuggestedSignals(
  project: { id: string; team: string; address: string } | undefined,
  isPerson: (key: string) => boolean,
): SuggestedState & { reread: () => void } {
  const [read, setRead] = useState<{ key: string; read: SuggestedRead | 'error' }>()
  const latest = useRef(0)
  const key = project ? `${project.id}:${project.team}` : ''
  const load = useCallback(() => {
    if (!project) return
    const n = ++latest.current
    readSuggestedSignals(project)
      .then((r) => n === latest.current && setRead({ key, read: r }))
      .catch((error: unknown) => {
        console.warn('[suggested] could not read the suggestions', error)
        if (n === latest.current) setRead((held) => (held?.key === key && held.read !== 'error' ? held : { key, read: 'error' }))
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names the project
  }, [key])
  useEffect(() => load(), [load])
  useRefresh(() => load())
  if (!project || read?.key !== key) return { state: 'loading', reread: load }
  if (read.read === 'error') return { state: 'error', reread: load }
  return { state: 'ready', signals: suggestedSignals(read.read, project, { isPerson, now: Date.now() }), reread: load }
}
