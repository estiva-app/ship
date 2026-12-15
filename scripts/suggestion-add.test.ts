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
import { schnorr } from '@noble/curves/secp256k1'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils'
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

// 3. HIGH-8 (SPEC §6.14): an add of someone else's signal tells whoever marked it — for one an agent marked, the
// owner its profile names — and an add by the marker, or by the marker's agent, tells nobody.
const markerSecret = new Uint8Array(32).fill(7)
const MARKER = bytesToHex(schnorr.getPublicKey(markerSecret))
const AGENT = 'cd'.repeat(32)
const LONE_BOT = 'ef'.repeat(32)
const agentAuth = bytesToHex(schnorr.sign(sha256(utf8ToBytes(`nostr:agent-auth:${AGENT}:`)), markerSecret))
const profile = (pubkey: string, tags: string[][]): SignedEvent => ({ id: pubkey.slice(0, 63) + '0', kind: 0, pubkey, created_at: 1_700_000_000, tags, content: JSON.stringify({ name: 'Claude', bot: true }), sig: '' })
held.push(profile(AGENT, [['auth', MARKER, '', agentAuth]]), profile(LONE_BOT, []))
const toldOf = (e: SignedEvent) => JSON.stringify(e.tags.filter((t) => t[0] === 'p' || (t[0] === 't' && t[1] === 'told')))
const addFor = async (who: Store, signal: string, marker: string) => {
  sent = []
  const r = await who.addSuggestedSignal({ project: { address: PROJECT, folder: TEAM }, signal, suggestion: SUGGESTION, marker })
  return { ok: r.ok, entry: sent.at(-1)! }
}
let told = await addFor(store, 's2', MARKER)
check('Add of someone else’s signal names its marker and says told, after the entry’s tags', told.ok && toldOf(told.entry) === JSON.stringify([['p', MARKER], ['t', 'told']]) && told.entry.tags.slice(-2)[0]![0] === 'p', JSON.stringify(told.entry.tags))
told = await addFor(store, 's3', AGENT)
check('Add of a signal someone’s agent marked names the agent’s owner, never the agent', told.ok && toldOf(told.entry) === JSON.stringify([['p', MARKER], ['t', 'told']]), toldOf(told.entry))
told = await addFor(store, 's4', ME)
check('Add of your own signal tells nobody', told.ok && toldOf(told.entry) === '[]', toldOf(told.entry))
told = await addFor(store, 's5', LONE_BOT)
check('Add of a signal an agent nobody owns marked tells nobody', told.ok && toldOf(told.entry) === '[]', toldOf(told.entry))
const asAgent = new Store(relay, { pubkey: AGENT, sign: signer.sign } as unknown as Signer)
told = await addFor(asAgent, 's6', MARKER)
check('Add by the marker’s own agent tells nobody', told.ok && told.entry.pubkey === AGENT && toldOf(told.entry) === '[]', toldOf(told.entry))
// Undo of a told add takes it off naming nobody (§6.14: a `false` entry names nobody).
told = await addFor(store, 's8', MARKER)
sent = []
await store.undoAdd(told.entry)
check('Undo of a told add names nobody', tag(sent.at(-1)!, 'value')?.[1] === 'false' && toldOf(sent.at(-1)!) === '[]', toldOf(sent.at(-1)!))
// A profiles read that fails still adds, telling nobody.
const failing = new Store({ ...relay, query: async (filters: Filter[]) => (filters.some((f) => (f.kinds as number[] | undefined)?.includes(0)) ? Promise.reject(new Error('busy')) : answer(filters)) } as unknown as Relay, signer)
told = await addFor(failing, 's9', MARKER)
check('Add lands telling nobody when the profiles cannot be read', told.ok && tag(told.entry, 'value')?.[1] === 'true' && toldOf(told.entry) === '[]', toldOf(told.entry))

// 4. An issue made from a To-do lists it, telling its marker; taking it off names nobody.
const ISSUE = `30851:${OWNER}:${'9'.repeat(8)}-0000-4000-8000-000000000000`
held.push({ id: '2'.repeat(64), pubkey: OWNER, kind: 30851, created_at: 1_790_000_000, content: '', sig: 's', tags: [['d', ISSUE.split(':')[2]!], ['h', TEAM]] })
sent = []
await store.setListedInTopic({ topic: { address: ISSUE, folder: TEAM }, file: 's7', listed: true, marker: MARKER })
check('An issue listing someone else’s To-do names its marker and says told', toldOf(sent.at(-1)!) === JSON.stringify([['p', MARKER], ['t', 'told']]), toldOf(sent.at(-1)!))
sent = []
await store.setListedInTopic({ topic: { address: ISSUE, folder: TEAM }, file: 's7', listed: false, marker: MARKER })
check('Taking it off names nobody', tag(sent.at(-1)!, 'value')?.[1] === 'false' && toldOf(sent.at(-1)!) === '[]', toldOf(sent.at(-1)!))

// 5. A signal found on the project's tab (Miky, 15 Dec): the same add naming no suggestion, telling its marker.
sent = []
const found = await store.addSuggestedSignal({ project: { address: PROJECT, folder: TEAM }, signal: 's10', marker: MARKER })
const foundAdd = sent.at(-1)!
check('Add of a found signal lists it on the project, signed by the person', found.ok && sent.length === 1 && foundAdd.kind === 1851 && tag(foundAdd, 'a')?.[1] === PROJECT && tag(foundAdd, 'field')?.[1] === 'lists:s10' && tag(foundAdd, 'value')?.[1] === 'true' && foundAdd.pubkey === ME, JSON.stringify(foundAdd?.tags))
check('…naming no suggestion', !foundAdd.tags.some((t) => t[0] === 'e'), JSON.stringify(foundAdd.tags))
check('…and telling whoever marked it', toldOf(foundAdd) === JSON.stringify([['p', MARKER], ['t', 'told']]), toldOf(foundAdd))

Date.now = realNow
if (failures) {
  console.log(`\n${failures} failed`)
  process.exit(1)
}
