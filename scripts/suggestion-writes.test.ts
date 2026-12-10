/**
 * HIGH-6: what Add's Undo, ✕ and ✕'s Undo put on the wire, through the Store, offline against a fake relay that
 * records what it is sent.
 *
 *   npx tsx scripts/suggestion-writes.test.ts
 *
 * The claims: Undo after Add is a second `kind:1851` on the same field, `value false`, following the add (`prev`) and
 * naming it `undoes`, signed by the person who added (Miky, 10 Dec: the history keeps both changes); Undo of somebody
 * else's add sends nothing. ✕ is a `kind:9101` declining the suggestion; its Undo is a `kind:5` of that `9101`.
 */
import type { PublishResult, Relay, SignedEvent, UnsignedEvent } from '@estiva-app/protocol'
import { suggestionOf } from '@estiva-app/interop'
import { Store } from '../src/nostr/store'
import type { Signer } from '../src/nostr/signer'

let failures = 0
function check(label: string, condition: boolean, detail = '') {
  console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` — ${detail}` : ''}`)
  if (!condition) failures++
}

const ME = 'ab'.repeat(32)
const OTHER = 'cd'.repeat(32)
const CLAUDE = 'ef'.repeat(32)
const TEAM = '7b32200c-e4c0-4216-b79a-8490fc05e0bd'
const P = '4d01d41c-7f1e-4c55-8a0b-1b2c3d4e5f60'
const PROJECT = `30850:${OTHER}:${P}`

let sent: SignedEvent[] = []
const relay = {
  async publish(event: SignedEvent): Promise<PublishResult> {
    sent.push(event)
    return { ok: true } as PublishResult
  },
} as unknown as Relay
let n = 0
const signer = { pubkey: ME, sign: async (unsigned: UnsignedEvent) => ({ ...unsigned, id: String(++n).padStart(64, '9'), sig: 'y' }) } as unknown as Signer
const store = new Store(relay, signer)
const tags = (event: { tags: string[][] }, ...names: string[]) => event.tags.filter((t) => names.includes(t[0]!))

const suggestion: SignedEvent = {
  id: '5'.repeat(64),
  pubkey: CLAUDE,
  kind: 1853,
  created_at: 1_800_000_000,
  content: 'It names a risk this project has not written down.',
  sig: 's',
  tags: [['a', PROJECT], ['O', P], ['K', 'osnova.project'], ['h', TEAM], ['set', 'lists:s1', 'true', ''], ['o', 's1']],
}
const add = (by: string): SignedEvent => ({
  id: '7'.repeat(64),
  pubkey: by,
  kind: 1851,
  created_at: 1_800_000_010,
  content: '',
  sig: 's',
  tags: [['a', PROJECT], ['O', P], ['h', TEAM], ['ts', '1800000010000'], ['field', 'lists:s1'], ['value', 'true'], ['o', 's1'], ['prev', '6'.repeat(64)], ['e', suggestion.id, '', 'accepts']],
})

// 1. Undo after Add.
sent = []
let result = await store.undoAdd(add(ME))
check('Undo after Add sends one change', result.ok && sent.length === 1 && sent[0]!.kind === 1851, JSON.stringify(result))
const undo = sent[0]!
check(
  '…on the same field, taking the signal off, following the add and naming it undoes',
  JSON.stringify(tags(undo, 'field', 'value', 'prev', 'e')) === JSON.stringify([['field', 'lists:s1'], ['value', 'false'], ['prev', '7'.repeat(64)], ['e', '7'.repeat(64), '', 'undoes']]),
  JSON.stringify(tags(undo, 'field', 'value', 'prev', 'e')),
)
check('…on the project, in its team, signed by the person who added', undo.pubkey === ME && JSON.stringify(tags(undo, 'a', 'O', 'h')) === JSON.stringify([['a', PROJECT], ['O', P], ['h', TEAM]]))

// 2. Undo of somebody else's add: nothing sent.
sent = []
result = await store.undoAdd(add(OTHER))
check("Undo of someone else's add is refused and sends nothing", !result.ok && sent.length === 0, JSON.stringify(result))

// 3. ✕ and its Undo.
sent = []
const no = await store.declineSuggestion(suggestionOf(suggestion)!)
check('✕ sends one 9101 declining the suggestion, in its team', no.ok && sent.length === 1 && sent[0]!.kind === 9101 && JSON.stringify(tags(sent[0]!, 'e', 'h', 'action')) === JSON.stringify([['h', TEAM], ['e', suggestion.id], ['action', 'declined']]), JSON.stringify(sent[0]?.tags))
const declined = sent[0]!
sent = []
result = await store.undoDecline(no.id!, TEAM)
check("✕'s Undo is a kind:5 of that no, in its team", result.ok && sent.length === 1 && sent[0]!.kind === 5 && JSON.stringify(tags(sent[0]!, 'e', 'h')) === JSON.stringify([['e', declined.id], ['h', TEAM]]), JSON.stringify(sent[0]?.tags))

if (failures) {
  console.log(`\n${failures} failed`)
  process.exit(1)
}
