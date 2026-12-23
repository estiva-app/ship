/**
 * An app the workspace removed while Ship was closed (SPEC §2.1): the copy on the device still lists it, and Ship draws
 * a reopened screen's topics from that copy first. What Ship writes links and names apps by must then come from the
 * relay's list all the same. The copy and the relay are the seam, each holding its own events.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-counts-only-once-the-workspace-adds-it.md
 */
import type { SignedEvent } from '@estiva-app/protocol'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addedApps } from '@/test/addedApps'
import { relayAnswer, timesAnswer } from '@/test/listRead'

const ME = 'c'.repeat(64)
const OWNER = 'a'.repeat(64)
const SHIP = 'b'.repeat(64)
const REMOVED = 'd'.repeat(64)
const TEAM = '7b32200c-e4c0-4216-b79a-8490fc05e0bd'
const TOPIC = `30840:${OWNER}:t`

const held = vi.hoisted(() => ({ copy: [] as unknown[], relay: [] as unknown[] }))

vi.mock('./store', () => {
  const query = async (filters: Record<string, unknown>[]) => relayAnswer(held.relay as SignedEvent[], filters)
  return { signer: { kind: 'local', pubkey: ME }, relay: { query, queryAll: query }, times: async (filters: Record<string, unknown>[]) => timesAnswer(held.relay as SignedEvent[], filters) }
})
vi.mock('../nostr/copyRelay', () => ({
  copyRelay: () => {
    const query = async (filters: Record<string, unknown>[]) => relayAnswer(held.copy as SignedEvent[], filters)
    return { query, queryAll: query, queryTimes: async (filters: Record<string, unknown>[]) => timesAnswer(held.copy as SignedEvent[], filters) }
  },
}))

const { forgetManifestsForTests, readAllTopics, readSidebarTopics } = await import('./foreign')
const { declaredManifests, forgetDeclaredManifestsForTests } = await import('./handoff')

let count = 0
const event = (kind: number, pubkey: string, tags: string[][], content = ''): SignedEvent => ({ id: String(++count).padStart(64, '0'), sig: '', pubkey, created_at: 1_700_000_000 + count, kind, tags, content })
const manifest = (pubkey: string, name: string, kind: string) =>
  event(31990, pubkey, [['d', name], ['k', kind], ['web', `https://${name}.example/o/<bech32>`, 'naddr']], JSON.stringify({ name, projections: { [kind]: { widget: 'card', slots: { title: { tag: 'title' } } } } }))

/** A topic you are in, under a project: each way of reading your topics then asks which app the project is of. */
const files = [
  event(30850, OWNER, [['d', 'p'], ['title', 'Website'], ['h', TEAM]]),
  event(30840, OWNER, [['d', 't'], ['title', 'Launch'], ['h', TEAM], ['a', `30850:${OWNER}:p`]]),
  event(1851, ME, [['a', TOPIC], ['O', 't'], ['field', `member:${ME}`], ['value', 'true'], ['p', ME], ['h', TEAM]]),
]
const manifests = [manifest(SHIP, 'ship', '30850'), manifest(REMOVED, 'removed', '30842')]

beforeEach(() => {
  forgetManifestsForTests()
  forgetDeclaredManifestsForTests()
  held.copy = [...files, ...manifests, addedApps(SHIP, REMOVED)]
  held.relay = [...files, ...manifests, addedApps(SHIP)]
})

describe('an app removed while Ship was closed, whose manifest and place on the list are still in the copy', () => {
  it.each([
    ['every topic', () => readAllTopics('copy')],
    ["the sidebar's topics", () => readSidebarTopics(async () => undefined, 'copy')],
  ])('does not count once %s are drawn from the copy', async (_, readFromCopy) => {
    expect((await readFromCopy()).topics.map((topic) => topic.address)).toEqual([TOPIC])
    expect((await declaredManifests()).map((one) => one.pubkey)).toEqual([SHIP])
  })
})
