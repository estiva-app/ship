/**
 * HIGH-6: Add on the wire, through the Store, against a fake relay that answers reads from what it holds and keeps
 * what it is sent.
 *
 *   npx tsx scripts/suggestion-add.test.ts
 *
 * The claims: Add signs one `kind:1851` on the project, `lists:<d>` = `true`, naming the suggestion `accepts`, in the
 * project's team, following the project's current entry for that field; Add again after Undo follows the Undo, not the
 * project's first record (planted bug, /land of ship#564).
 */
import type { PublishResult, Relay, SignedEvent, UnsignedEvent } from '@estiva-app/protocol'
import { Store } from '../src/nostr/store'
import type { Signer } from '../src/nostr/signer'

let failures = 0
function check(label: string, condition: boolean, detail = '') {
  console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` — ${detail}` : ''}`)
  if (!condition) failures++
}

const ME = 'ab'.repeat(32)
// The person is the project's owner here, so the fold counts their changes without a team roster to read.
const OWNER = ME
const TEAM = '7b32200c-e4c0-4216-b79a-8490fc05e0bd'
const P = '4d01d41c-7f1e-4c55-8a0b-1b2c3d4e5f60'
const PROJECT = `30850:${OWNER}:${P}`
const SUGGESTION = '5'.repeat(64)

const held: SignedEvent[] = [
  { id: '1'.repeat(64), pubkey: OWNER, kind: 30850, created_at: 1_790_000_000, content: '', sig: 's', tags: [['d', P], ['h', TEAM], ['set', 'title', 'Launch']] },
]
type Filter = Record<string, unknown>
const matches = (e: SignedEvent, f: Filter) =>
  Object.entries(f).every(([key, want]) => {
    if (key === 'limit' || key === 'since' || key === 'until') return true
    const list = want as (string | number)[]
    if (key === 'kinds') return list.includes(e.kind)
    if (key === 'authors') return list.includes(e.pubkey)
    if (key === 'ids') return list.includes(e.id)
    if (key.startsWith('#')) return e.tags.some((t) => t[0] === key.slice(1) && list.includes(t[1]!))
    return true
  })
const answer = async (filters: Filter[]) => {
  const roots = held.filter((e) => filters.some((f) => matches(e, f)))
  // The relay's list read (SPEC §6.13): each root with the newest change of each of its fields.
  if (!filters.some((f) => f.fields === 'newest')) return roots
  const newest = new Map<string, SignedEvent>()
  for (const root of roots) {
    const address = `${root.kind}:${root.pubkey}:${root.tags.find((t) => t[0] === 'd')?.[1]}`
    for (const c of held.filter((e) => e.kind === 1851 && e.tags.some((t) => t[0] === 'a' && t[1] === address))) {
      const key = `${address}|${c.tags.find((t) => t[0] === 'field')?.[1]}`
      const was = newest.get(key)
      if (!was || c.created_at > was.created_at || (c.created_at === was.created_at && c.id > was.id)) newest.set(key, c)
    }
  }
  return [...roots, ...newest.values()]
}
let sent: SignedEvent[] = []
const relay = {
  query: answer,
  queryAll: answer,
  async publish(event: SignedEvent): Promise<PublishResult> {
    sent.push(event)
    held.push(event)
    return { ok: true } as PublishResult
  },
} as unknown as Relay
let n = 0
let clock = 1_800_000_000_000
const signer = { pubkey: ME, sign: async (unsigned: UnsignedEvent) => ({ ...unsigned, id: String(++n).padStart(64, '9'), sig: 'y' }) } as unknown as Signer
const store = new Store(relay, signer)
const tag = (e: SignedEvent, name: string) => e.tags.find((t) => t[0] === name)
const realNow = Date.now
Date.now = () => (clock += 1000)

// 1. Add.
let result = await store.addSuggestedSignal({ project: { address: PROJECT, folder: TEAM }, signal: 's1', suggestion: SUGGESTION })
const add = sent.at(-1)!
check('Add sends one change on the project', result.ok && sent.length === 1 && add.kind === 1851 && tag(add, 'a')?.[1] === PROJECT, JSON.stringify(result))
check('…listing the signal, signed by the person', tag(add, 'field')?.[1] === 'lists:s1' && tag(add, 'value')?.[1] === 'true' && add.pubkey === ME)
check('…naming the suggestion it accepts', JSON.stringify(add.tags.filter((t) => t[0] === 'e')) === JSON.stringify([['e', SUGGESTION, '', 'accepts']]), JSON.stringify(add.tags))
check('…in the project’s team, following its first record', tag(add, 'h')?.[1] === TEAM && tag(add, 'prev')?.[1] === held[0]!.id, JSON.stringify(add.tags))
check('…and hands back the signed add, for Undo', !!result.ok && 'added' in result && result.added?.id === add.id)

// 2. Undo, then Add again: the new add follows the undo.
await store.undoAdd(add)
const undo = sent.at(-1)!
sent = []
result = await store.addSuggestedSignal({ project: { address: PROJECT, folder: TEAM }, signal: 's1', suggestion: SUGGESTION })
check('Add again after Undo follows the Undo, not the project’s first record', result.ok && tag(sent[0]!, 'prev')?.[1] === undo.id, `${tag(sent[0]!, 'prev')?.[1]?.slice(0, 8)} vs undo ${undo.id.slice(0, 8)}`)

Date.now = realNow
if (failures) {
  console.log(`\n${failures} failed`)
  process.exit(1)
}
