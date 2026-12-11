/**
 * Explore's Members column and a topic's people (readTopicMembers, readTopicPlace) read a topic's changes naming
 * someone with a profile, never every change it ever had (18d151fb; record
 * a-membership-change-names-the-person-it-is-about), and still list who joined.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignedEvent } from '@estiva-app/protocol'

const ME = 'a'.repeat(64)
const KATERINA = 'b'.repeat(64)
const TEAM = '85db5b59-9e49-4ea1-8e93-3d2a2d78c048'
const D = 'd68a8c78-5ec7-4652-b236-89ab57ac5b1e'
const TOPIC = `30840:${ME}:${D}`

let n = 0
const event = (e: Partial<SignedEvent> & { kind: number; tags: string[][] }): SignedEvent =>
  ({ id: String(++n).padStart(64, '0'), pubkey: ME, created_at: 1_700_000_000 + n, content: '', sig: '', ...e }) as SignedEvent
const root = event({ kind: 30840, tags: [['d', D], ['h', TEAM]] })
const rename = event({ kind: 1851, tags: [['a', TOPIC], ['O', D], ['field', 'title'], ['value', 'Renamed'], ['h', TEAM]] })
const listed = event({ kind: 1851, tags: [['a', TOPIC], ['O', D], ['field', 'lists:x'], ['value', 'true'], ['h', TEAM]] })
const joined = event({ kind: 1851, pubkey: KATERINA, tags: [['a', TOPIC], ['O', D], ['field', `member:${KATERINA}`], ['value', 'true'], ['h', TEAM], ['p', KATERINA]] })
const profiles = [ME, KATERINA].map((pubkey) => event({ kind: 0, pubkey, tags: [] }))
const stored = [root, rename, listed, joined, ...profiles]

const answers = (f: Record<string, unknown>, e: SignedEvent) =>
  Object.entries(f).every(([k, v]) =>
    k === 'kinds' ? (v as number[]).includes(e.kind) : k === 'authors' ? (v as string[]).includes(e.pubkey) : k.startsWith('#') ? e.tags.some((t) => t[0] === k.slice(1) && (v as string[]).includes(t[1])) : true,
  )
const asked: Record<string, unknown>[] = []
const answer = async (filters: Record<string, unknown>[]) => {
  asked.push(...filters)
  return stored.filter((e) => filters.some((f) => answers(f, e)))
}
// `vi.mock` is lifted above the constants: the relay answers through this hoisted slot.
const relaySlot = vi.hoisted(() => ({ answer: undefined as undefined | ((f: Record<string, unknown>[]) => Promise<unknown[]>) }))
relaySlot.answer = answer

vi.mock('./store', () => ({
  relay: { query: (f: Record<string, unknown>[]) => relaySlot.answer!(f), queryAll: (f: Record<string, unknown>[]) => relaySlot.answer!(f) },
  signer: { pubkey: 'a'.repeat(64) },
}))

const { readTopicMembers, readTopicPlace } = await import('./foreign')
const { resetProfileKeysForTests } = await import('./profileKeys')

const topic = { address: TOPIC, folder: TEAM } as Parameters<typeof readTopicMembers>[0][number]
const changesAsked = () => asked.filter((f) => (f.kinds as number[]).includes(1851))

beforeEach(() => {
  asked.length = 0
  resetProfileKeysForTests()
})

describe("a topic's people are read from the changes naming someone (18d151fb)", () => {
  it("Explore's Members lists who joined, and reads no rename or listed file of the topic", async () => {
    const members = await readTopicMembers([topic])
    expect(members.get(TOPIC)).toContain(KATERINA)
    expect(changesAsked().length).toBeGreaterThan(0)
    for (const f of changesAsked()) expect(f['#p']).toEqual([ME, KATERINA])
  })

  it("a topic's page lists who joined, and reads no rename or listed file of the topic", async () => {
    const { listed: people, events } = await readTopicPlace({ address: TOPIC, folder: TEAM })
    expect(people.map((p) => p.pubkey)).toContain(KATERINA)
    expect(events).not.toContain(rename)
    expect(events).not.toContain(listed)
  })

  it("when the profiles cannot be read, Explore's Members and the members pill reject rather than say nobody joined", async () => {
    // A topic's people are read by the changes naming each person with a profile (conversation 0.47): without them there is no read.
    relaySlot.answer = async (filters) => {
      if (filters.some((f) => (f.kinds as number[]).includes(0))) throw new Error('429')
      return answer(filters)
    }
    try {
      await expect(readTopicMembers([topic])).rejects.toThrow()
      await expect(readTopicPlace(topic)).rejects.toThrow()
      expect(changesAsked()).toEqual([])
    } finally {
      relaySlot.answer = answer
    }
  })
})

describe('a topic an agent made lists the agent’s owner (THEJ-2)', () => {
  it('Explore’s Members and the topic’s page list the person the agent’s profile names as owner, and an ownerless agent adds nobody', async () => {
    const { schnorr } = await import('@noble/curves/secp256k1')
    const { sha256 } = await import('@noble/hashes/sha256')
    const { bytesToHex, hexToBytes, utf8ToBytes } = await import('@noble/hashes/utils')
    const ownerSecret = hexToBytes('0f'.repeat(32))
    const owner = bytesToHex(schnorr.getPublicKey(ownerSecret))
    const agent = 'c'.repeat(64)
    const d = '0b6b8d1e-3f4a-4c2b-9e7d-5a1c2b3d4e5f'
    const made = `30840:${agent}:${d}`
    const agentRoot = event({ kind: 30840, pubkey: agent, tags: [['d', d], ['h', TEAM]] })
    const tag = ['auth', owner, '', bytesToHex(schnorr.sign(sha256(utf8ToBytes(`nostr:agent-auth:${agent}:`)), ownerSecret))]
    const withOwner = event({ kind: 0, pubkey: agent, tags: [tag], content: JSON.stringify({ name: 'Claude', bot: true }) })
    const ownerProfile = event({ kind: 0, pubkey: owner, tags: [] })
    stored.push(agentRoot, withOwner, ownerProfile)
    try {
      const members = await readTopicMembers([{ address: made, folder: TEAM } as typeof topic])
      // The agent itself is never listed: its person stands for it (NOA-4).
      expect(members.get(made)).toContain(owner)
      expect(members.get(made)).not.toContain(agent)
      const { listed: people } = await readTopicPlace({ address: made, folder: TEAM })
      expect(people.map((p) => p.pubkey)).toContain(owner)
      expect(people.map((p) => p.pubkey)).not.toContain(agent)

      // The same topic, its agent's profile carrying no owner: nobody is listed in its place.
      stored.splice(stored.indexOf(withOwner), 1, event({ kind: 0, pubkey: agent, tags: [], content: JSON.stringify({ name: 'Claude', bot: true }) }))
      resetProfileKeysForTests()
      const { listed: alone } = await readTopicPlace({ address: made, folder: TEAM })
      expect(alone.map((p) => p.pubkey)).not.toContain(owner)
    } finally {
      stored.splice(stored.indexOf(agentRoot))
    }
  })
})

describe('a private team’s Everyone topic lists the team’s members among its people (PRI-13)', () => {
  it('the topic’s page and Explore’s Members name a member of the team who never joined the topic', async () => {
    const RELAY = 'e'.repeat(64)
    const PRIVATE = '6f0b2c4d-8e1a-4b3c-9d5e-7f6a8b9c0d1e'
    const FRONT = '7a1c3e5f-9b2d-4c4e-8f6a-1b3d5f7a9c2e'
    const d = '2c4e6a8b-0d1f-4a3c-9e5b-7d9f1b3c5e7a'
    const ask = `30840:${ME}:${d}`
    const added = [
      event({ kind: 39000, pubkey: RELAY, tags: [['d', PRIVATE], ['name', 'Leadership'], ['private'], ['front', FRONT]] }),
      event({ kind: 39000, pubkey: RELAY, tags: [['d', FRONT], ['name', 'Leadership'], ['front-of', PRIVATE], ['closed']] }),
      event({ kind: 30890, pubkey: RELAY, tags: [['d', PRIVATE]] }),
      event({ kind: 30890, pubkey: RELAY, tags: [['d', FRONT], ['a', ask, '', 'space']] }),
      event({ kind: 39002, pubkey: RELAY, tags: [['d', PRIVATE], ['p', ME], ['p', KATERINA]] }),
      event({ kind: 9021, pubkey: KATERINA, tags: [['h', PRIVATE]] }),
      event({ kind: 30840, tags: [['d', d], ['h', FRONT]] }),
    ]
    stored.push(...added)
    try {
      const { listed } = await readTopicPlace({ address: ask, folder: FRONT })
      expect(listed.map((p) => p.pubkey)).toContain(KATERINA)
      const members = await readTopicMembers([{ address: ask, folder: FRONT } as typeof topic])
      expect(members.get(ask)).toContain(KATERINA)
    } finally {
      for (const e of added) stored.splice(stored.indexOf(e), 1)
    }
  })
})
