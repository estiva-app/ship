import type { SignedEvent } from '@estiva-app/protocol'
import type { AgentOf } from '@estiva-app/ui'
import type { HistoryEntry } from '@/components/History'
import type { Person } from '@/api/useDirectory'

const STATUS_WORDS: Record<string, string> = { proposed: 'Proposed', accepted: 'Accepted', superseded: 'Superseded', rejected: 'Rejected' }
const WORDS: Record<string, string> = { decision: 'a Decision', update: 'an Update' }

/** The fields one change sets: each `set` it carries (SPEC §6.2), else its `field` and `value`. */
function settingsOf(change: SignedEvent): { field: string; value: string }[] {
  const sets = change.tags.filter((t) => t[0] === 'set' && t[1] && typeof t[2] === 'string').map((t) => ({ field: t[1]!, value: t[2]! }))
  if (sets.length) return sets
  const field = change.tags.find((t) => t[0] === 'field')?.[1]
  const value = change.tags.find((t) => t[0] === 'value')?.[1]
  return field && value !== undefined ? [{ field, value }] : []
}

/**
 * A To-do's status said as the move Ship's lists make of it (SCO-6): Later and Not doing are Ship's names for kept and
 * turned down, so its History says the move, never a bare status word.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-to-do-stays-a-simple-to-do-kept-or-turned-down-on-a-highlights-statuses-and-later-is-ships-name.md
 */
const TODO_MOVES: Record<string, string> = { open: 'kept it for Later', rejected: 'marked it Not doing', resolved: 'marked it Done', proposed: 'put it back' }

/** One setting in words, or nothing for a field a person does not read here (what it is about, the replacement's id). */
function sentenceOf(field: string, value: string, nameOf: (pubkey: string) => string, word?: string): string | undefined {
  if (field === 'status' && word === 'todo' && TODO_MOVES[value]) return TODO_MOVES[value]
  if (field === 'status') return `set status to ${STATUS_WORDS[value] ?? value}`
  if (field === 'decider') return value ? `said ${nameOf(value)} decided it` : 'cleared who decided it'
  if (field === 'title') return `renamed it to “${value}”`
  if (field === 'word') return `made it ${WORDS[value] ?? value}`
  if (field === 'description') return 'edited its text'
  return undefined
}

/**
 * A Journal entry's History (THE-26): who changed its status, who decided it, its title and its text, and when — so a
 * decision put in someone's name, and their correction of it, can both be seen. One line a change, in words; the
 * several fields one change sets read as one line ("set status to Accepted and said Miky decided it").
 */
export function journalHistory(
  changes: readonly SignedEvent[],
  nameOf: (pubkey: string) => string,
  /** Who a change is drawn as: `personOf`, or `authorOf` so a person's agent reads as its person with the mark (WHA-7). */
  byOf: (pubkey: string) => Person & { agent?: AgentOf },
  /** The entry's word now: a To-do's status reads as the move (SCO-6). */
  word?: string,
): HistoryEntry[] {
  const out: HistoryEntry[] = []
  for (const change of changes) {
    const words = settingsOf(change)
      .map((s) => sentenceOf(s.field, s.value, nameOf, word))
      .filter((w): w is string => !!w)
    if (!words.length) continue
    const person = byOf(change.pubkey)
    const by = { name: person.name ?? nameOf(change.pubkey), ...(person.picture ? { picture: person.picture } : {}), ...(person.bot ? { bot: true } : {}), ...(person.agent ? { agent: person.agent } : {}) }
    out.push({ id: change.id, by, at: change.created_at, text: words.join(' and ') })
  }
  return out
}
