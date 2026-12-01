import type { JournalEntry } from '@/api/useJournal'
import type { HistoryEntry } from '@/components/History'
import { ANA, MARA, RAVI } from './issues'

/** A project's Journal as the relay gives it back: hand-written entries and Claude's, waiting, held, ended. Times are relative to now. */
const NOW = Math.floor(Date.now() / 1000)
const H = 3600
const KEYS = { claude: 'c'.repeat(64), ana: 'a'.repeat(64), ravi: 'b'.repeat(64), mara: 'd'.repeat(64), alexandra: 'e'.repeat(64) }
const PEOPLE: Record<string, { name: string; picture?: string; bot?: boolean }> = {
  [KEYS.claude]: { name: 'Claude', bot: true },
  [KEYS.ana]: ANA,
  [KEYS.ravi]: RAVI,
  [KEYS.mara]: MARA,
  [KEYS.alexandra]: { name: 'Alexandra Konstantinidou' },
}

/** Who wrote what: names, faces, and Claude's robot. */
export const JOURNAL_PEOPLE = {
  nameOf: (key: string) => PEOPLE[key]?.name ?? 'Someone',
  pictureOf: (key: string) => PEOPLE[key]?.picture,
  isBot: (key: string) => PEOPLE[key]?.bot === true,
}

function entry(d: string, hours: number, e: Pick<JournalEntry, 'author' | 'word' | 'title'> & Partial<JournalEntry>): JournalEntry {
  return { address: `30852:${e.author}:${d}`, d, team: 'product', about: 'onboarding', status: 'accepted', why: '', createdAt: NOW - hours * H, ...e }
}

export const JOURNAL_ENTRIES: JournalEntry[] = [
  entry('e1', 3, { author: KEYS.claude, word: 'update', title: 'The weekly sync now reads its decisions from the project’s Journal', why: 'Merged in the sync’s template and checked on the next sync' }),
  entry('e2', 22, { author: KEYS.ana, word: 'update', title: 'The first draft of the onboarding copy is in review' }),
  entry('e3', 23, { author: KEYS.claude, word: 'decision', decider: KEYS.ravi, title: 'Only an accepted decision can replace another', why: 'Ravi’s call at the review, from the reviewer’s finding' }),
  entry('e4', 23.5, { author: KEYS.claude, word: 'decision', decider: KEYS.claude, status: 'rejected', statusBy: KEYS.ravi, statusAt: NOW - 20 * H, title: 'A save that fails shows the relay’s own message' }),
  entry('e5', 26, {
    author: KEYS.claude,
    word: 'decision',
    decider: KEYS.ravi,
    title: 'An entry belongs to the file it is about, not to an app',
    why: 'Said by Ravi in a Claude session, asked whether Ship should own its entries so a mention in one reaches Peek',
  }),
  entry('e6', 40, { author: KEYS.ravi, word: 'update', title: 'The Journal tab is live' }),
  entry('e7', 44, { author: KEYS.claude, word: 'decision', decider: KEYS.claude, status: 'proposed', title: 'Save what an entry is about, its decider and its status in one change', why: 'Claude’s own call while building the Journal' }),
  entry('e8', 21 * 24, { author: KEYS.mara, word: 'decision', decider: KEYS.mara, status: 'superseded', replacement: 'e3', statusBy: KEYS.ravi, statusAt: NOW - 23 * H, title: 'Any decision can replace another' }),
  entry('e9', 40 * 24, { author: KEYS.mara, word: 'update', title: 'Kick-off: scope and the first milestone agreed' }),
]

/** Long names and a link in its why: nothing in the opened entry may widen its column. */
export const LONG_JOURNAL_ENTRY: JournalEntry = entry('l1', 2, {
  author: KEYS.alexandra,
  word: 'decision',
  decider: KEYS.ravi,
  statusBy: KEYS.alexandra,
  statusAt: NOW - 1 * H,
  title: 'Every project keeps its Journal entries, newest first, under day headings',
  why: 'Merged in https://github.com/estiva-app/ship/pull/457/files#diff-journal-list-and-checked-on-production and run as the agent on this project',
})

/** A first entry, just written by hand: the line has one dot and draws nothing. */
export const ONE_JOURNAL_ENTRY: JournalEntry[] = [entry('k1', 0.15, { author: KEYS.ana, word: 'update', title: 'This is an update, and its first line is its title' })]

/** The text an opened entry reads, by its id. */
export const JOURNAL_TEXT: Record<string, string> = {
  e5: '“An entry is nobody’s app.” The same entry can show in a project’s Journal, a Peek conversation or another app. What makes one Ship’s is that it is about a Ship file: a project or an issue.',
  e8: 'Any accepted decision may be marked replaced by any other, whatever its status.',
  e7: 'The relay takes several fields in one change and refuses the whole change when one is out of date, so an entry never stands half-written.',
}

/** An opened decision's History, newest first. */
export const JOURNAL_HISTORY: HistoryEntry[] = [
  { id: 'h2', by: RAVI, at: NOW - 25 * H, text: 'Ravi Mehta set status to Accepted' },
  { id: 'h1', by: { name: 'Claude', bot: true }, at: NOW - 26 * H, text: 'Claude wrote it' },
]
