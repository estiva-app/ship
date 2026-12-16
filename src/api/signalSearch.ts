import { listFiles, type FileFields } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { relay } from './store'
import { loadQuery } from './foreign'
import { quotesOf, titleOrWords, TAB_OF, type SignalTab } from './useSuggestedSignals'

/**
 * A project's tab finds a signal of its word and adds it (Miky, 15 Dec: a signal marked by hand reaches a project from
 * Ship; Leaf never names a project). Every signal of the word the reader can read is offered, from any app, marked on a
 * page or not (Miky, 15 Dec, at kickoff): the relay serves only what the reader may read.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-highlight-is-made-on-one-side-and-used-on-the-other-and-only-the-using-app-answers-for-itself.md
 */

const HIGHLIGHT_KIND = 30852
const HIGHLIGHT_TYPE = 'osnova.highlight'
/** The relay's `file_search.max_page_size` (production's), which refuses a larger page. */
const PAGE = 20

/** The words each tab takes: the tab a signal of that word lands on (HIGH-1). */
export const WORDS_OF: Record<SignalTab, readonly string[]> = Object.entries(TAB_OF).reduce<Record<SignalTab, string[]>>(
  (out, [word, tab]) => ({ ...out, [tab]: [...out[tab], word] }),
  { insights: [], risks: [], journal: [], issues: [] },
)

/** One signal a search found, as its row draws it. */
export interface SignalHit {
  d: string
  address: string
  word: string
  title: string
  /** Who marked or wrote it: told when a project adds it (HIGH-8). */
  markedBy: string
  at: number
}

const setOnRoot = (root: SignedEvent, field: string): string | undefined => root.tags.find((t) => t[0] === 'set' && t[1] === field)?.[2]

/** The found signals of `words`, in the relay's order (best match first); deleted and archived ones left out. */
export function signalHits(found: readonly FileFields[], order: readonly string[], words: readonly string[]): SignalHit[] {
  const rank = new Map(order.map((address, i) => [address, i]))
  const out: SignalHit[] = []
  for (const { address, root, fields } of found) {
    if (!address.startsWith(`${HIGHLIGHT_KIND}:`) || !rank.has(address)) continue
    if (fields.deleted?.value === 'true' || fields.archived?.value === 'true') continue
    const word = (fields.word?.value ?? setOnRoot(root, 'word') ?? '').toLowerCase()
    if (!words.includes(word)) continue
    out.push({
      d: address.split(':').slice(2).join(':'),
      address,
      word,
      title: titleOrWords(fields.title?.value ?? setOnRoot(root, 'title') ?? '', quotesOf(root)),
      markedBy: root.pubkey,
      at: root.created_at,
    })
  }
  return out.sort((a, b) => rank.get(a.address)! - rank.get(b.address)!)
}

/**
 * The signals whose current title, summary or text holds `text` (the relay's search by fields, SPEC §6.13), of the
 * tab's words. Search cannot ask for a word, so the word is kept after the hit, from one page of the relay's answer.
 */
export async function searchSignals(text: string, tab: SignalTab): Promise<SignalSearch> {
  const wanted = text.trim()
  if (!wanted) return { hits: [], full: false }
  // `#k`: every named type is a 30852, and an Artifact (osnova.artifact) is searched by its words too (SPEC §6.13), so
  // without the type a page of Artifacts could crowd the signals out.
  const { matches } = await relay.queryWithMatches([{ kinds: [HIGHLIGHT_KIND], '#k': [HIGHLIGHT_TYPE], search: wanted, limit: PAGE, fields: 'newest' }] as never)
  const order = matches.map((m) => m.a)
  // A full page may hold more of other words than the relay answered: the tab's word can sit beyond it.
  const full = matches.length >= PAGE
  const ds = [...new Set(order.filter((a) => a.startsWith(`${HIGHLIGHT_KIND}:`)).map((a) => a.split(':').slice(2).join(':')))]
  if (!ds.length) return { hits: [], full }
  const found = await listFiles(loadQuery(), { kinds: [HIGHLIGHT_KIND], '#k': [HIGHLIGHT_TYPE], '#d': ds })
  return { hits: signalHits(found, order, WORDS_OF[tab]), full }
}

/** One search's answer: the tab's signals found, and whether the relay's page was full (more may match). */
export interface SignalSearch {
  hits: SignalHit[]
  full: boolean
}

/** The relay's refusal of an add some reader of the project could not read, in the words a person sees. */
export function addRefusal(reason: string | undefined): string {
  return /source-readers/.test(reason ?? '')
    ? 'Not everyone on this project can read that page, so it can’t be added here.'
    : 'Couldn’t add it. Try again.'
}
