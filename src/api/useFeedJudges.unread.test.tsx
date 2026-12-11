import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import type { SignedEvent } from '@estiva-app/protocol'
import { schnorr } from '@noble/curves/secp256k1'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils'

/*
  A project you never joined shows no unread dots (SPEC §11.8, CON-19). Ship
  reads every project in the workspace, so being able to open one says nothing
  about whether you belong to it. This goes through the judge the project page
  is handed, into `unreadByThread`, which is what draws the divider: the facts
  under it are covered in `useFeedJudges.test.ts`, the verdict a page acts on
  is covered here (PEE-50 planted it, and nothing went red).
*/
/** The reader's key, from a secret, so the test can sign an owner tag for the reader's agent (PEE-79). */
const ME_SECRET = hexToBytes('0c'.repeat(32))
const ME = bytesToHex(schnorr.getPublicKey(ME_SECRET))
const OWNER = 'a'.repeat(64)
const ELSE = 'd'.repeat(64)
const PROJECT = { addr: `30850:${OWNER}:the-project`, createdAt: 1000 }
const FOLDER = 'b7c1e0a4-2f3d-4a86-9c15-8d0e6f2a4b91'

/** The project's record channel, which its page also judges (its chat, not its issue threads). */
const CHANNEL = 'e2a9c4f1-7b3d-4c58-a6e0-1f9d2b7c8a35'

let onRelay: SignedEvent[] = []
/** What the reader's mute list decrypts to; the real `nip44` contract is covered by its own tests. */
let mutePlaintext: string | undefined
vi.mock('./store', () => ({
  relay: { queryAll: async () => onRelay },
  signer: {
    get pubkey() {
      return ME
    },
  },
}))
vi.mock('./nip44', () => ({ nip44: { decrypt: async () => mutePlaintext } }))
vi.mock('../auth/estivaId', () => ({ signedIn: () => true }))
vi.mock('@/lib/useRefresh', () => ({ useRefresh: () => {} }))

const { useFeedJudges, resetFeedFactsForTests } = await import('./useFeedJudges')
const { unreadByThread } = await import('./unreadFeed')
const { readState } = await import('../nostr/read')
const { resetProfileKeysForTests } = await import('./profileKeys')

let n = 0
/** A comment on the project as Ship publishes one: NIP-22, the project as its root. */
const comment = (pubkey: string, at: number, content: string): SignedEvent => ({
  id: (++n).toString(16).padStart(64, '0'),
  pubkey,
  kind: 1111,
  created_at: at,
  tags: [['A', PROJECT.addr], ['a', PROJECT.addr], ['K', '30850'], ['h', FOLDER]],
  content,
  sig: '0'.repeat(128),
})

/** The threads the project page would mark new, for whoever is signed in, with no read marker yet. */
async function dotsFor(events: SignedEvent[], channel?: string) {
  onRelay = events
  const { result } = renderHook(() => useFeedJudges(PROJECT, channel))
  await waitFor(() => expect(result.current.file).toBeDefined())
  const judge = result.current.file
  const { conversations } = readState(events, () => [])
  return unreadByThread(conversations, {}, () => judge)
}

beforeEach(() => {
  resetFeedFactsForTests()
  onRelay = []
  mutePlaintext = undefined
})

/** The reader's mute list as Peek writes it (§12: a `kind:30078` encrypted to self), holding `keys`. */
function muteList(keys: string[]): SignedEvent {
  mutePlaintext = JSON.stringify({ v: 1, updatedAt: 1700, keys })
  return {
    id: (++n).toString(16).padStart(64, '0'),
    pubkey: ME,
    kind: 30078,
    created_at: 1700,
    tags: [['d', 'estiva:muted:v1'], ['t', 'estiva-appdata']],
    content: 'ciphertext',
    sig: '0'.repeat(128),
  }
}

describe('unread dots on a project page', () => {
  it('shows none on a project you can read but never joined', async () => {
    const dots = await dotsFor([comment(ELSE, 2000, 'Shipping Friday.')])
    expect(dots).toEqual({})
  })

  it('shows one once you have joined it by commenting, for what came after', async () => {
    const mine = comment(ME, 1500, 'Count me in.')
    const theirs = comment(ELSE, 2000, 'Shipping Friday.')
    const dots = await dotsFor([mine, theirs])
    expect(Object.values(dots).flat()).toEqual([theirs.id])
  })

  it('shows none on the issue threads of a project you muted, on a page that also has a record channel', async () => {
    const mine = comment(ME, 1500, 'Count me in.')
    const theirs = comment(ELSE, 2000, 'Shipping Friday.')
    const dots = await dotsFor([mine, muteList([PROJECT.addr]), theirs], CHANNEL)
    expect(dots).toEqual({})
  })

  it('still shows one when only the project’s chat is muted, so the case above is the project’s own mute at work', async () => {
    const mine = comment(ME, 1500, 'Count me in.')
    const theirs = comment(ELSE, 2000, 'Shipping Friday.')
    const dots = await dotsFor([mine, muteList([CHANNEL]), theirs], CHANNEL)
    expect(Object.values(dots).flat()).toEqual([theirs.id])
  })
})

describe('a comment by the reader’s own agent (PEE-79)', () => {
  const AGENT = 'a1'.repeat(32)
  /** The agent's profile as Estiva ID publishes it: `bot`, with its owner's NIP-OA tag signed by `secret`. */
  const agentProfile = (owner: string, secret: Uint8Array): SignedEvent => ({
    id: (++n).toString(16).padStart(64, '0'),
    pubkey: AGENT,
    kind: 0,
    created_at: 1,
    tags: [['auth', owner, '', bytesToHex(schnorr.sign(sha256(utf8ToBytes(`nostr:agent-auth:${AGENT}:`)), secret))]],
    content: JSON.stringify({ name: 'Claude', bot: true }),
    sig: '0'.repeat(128),
  })

  beforeEach(() => resetProfileKeysForTests())

  it('shows no dot to its owner on a project they joined, while another member’s comment still shows one', async () => {
    const joined = comment(ME, 1500, 'Count me in.')
    const agents = comment(AGENT, 1800, 'Recorded the decision on the Journal.')
    const theirs = comment(ELSE, 2000, 'Shipping Friday.')
    const dots = await dotsFor([agentProfile(ME, ME_SECRET), joined, agents, theirs])
    expect(Object.values(dots).flat()).toEqual([theirs.id])
  })

  it('still shows one for a colleague’s agent, whose owner tag is valid but names the colleague', async () => {
    const colleagueSecret = hexToBytes('0e'.repeat(32))
    const colleague = bytesToHex(schnorr.getPublicKey(colleagueSecret))
    const joined = comment(ME, 1500, 'Count me in.')
    const agents = comment(AGENT, 1800, 'Recorded the decision on the Journal.')
    const dots = await dotsFor([agentProfile(colleague, colleagueSecret), joined, agents])
    expect(Object.values(dots).flat()).toEqual([agents.id])
  })

  it('shows its owner a reply on a project only the agent commented on for 30 days after the agent’s last comment (NOA-4)', async () => {
    const RELEASE = Date.UTC(2026, 11, 12) / 1000
    const DAY = 86400
    const agents = comment(AGENT, RELEASE + 100, 'Recorded the decision on the Journal.')
    const soon = comment(ELSE, RELEASE + 100 + 29 * DAY, 'Thanks, shipping Friday.')
    const late = comment(ELSE, RELEASE + 100 + 31 * DAY, 'Moved to Monday.')
    const dots = await dotsFor([agentProfile(ME, ME_SECRET), agents, soon, late])
    expect(Object.values(dots).flat()).toEqual([soon.id])
  })

  it('still shows one when the owner tag on the agent’s profile was not signed by the reader', async () => {
    const joined = comment(ME, 1500, 'Count me in.')
    const agents = comment(AGENT, 1800, 'Recorded the decision on the Journal.')
    const dots = await dotsFor([agentProfile(ME, hexToBytes('0d'.repeat(32))), joined, agents])
    expect(Object.values(dots).flat()).toEqual([agents.id])
  })
})

describe('a file the reader’s agent wrote is the reader’s too (THEJ-2)', () => {
  const AGENT = 'a2'.repeat(32)
  const ENTRY = { addr: `30852:${AGENT}:the-entry`, createdAt: 1000 }
  /** The agent's profile as Estiva ID publishes it: `bot`, with `owner`'s NIP-OA tag signed by `secret`, or no tag. */
  const agentProfile = (owner?: { pubkey: string; secret: Uint8Array }): SignedEvent => ({
    id: (++n).toString(16).padStart(64, '0'),
    pubkey: AGENT,
    kind: 0,
    created_at: 1,
    tags: owner ? [['auth', owner.pubkey, '', bytesToHex(schnorr.sign(sha256(utf8ToBytes(`nostr:agent-auth:${AGENT}:`)), owner.secret))]] : [],
    content: JSON.stringify({ name: 'Claude', bot: true }),
    sig: '0'.repeat(128),
  })
  /** A comment on the agent's entry, as Ship publishes one. */
  const onEntry = (pubkey: string, at: number, content: string): SignedEvent => ({
    id: (++n).toString(16).padStart(64, '0'),
    pubkey,
    kind: 1111,
    created_at: at,
    tags: [['A', ENTRY.addr], ['a', ENTRY.addr], ['K', '30852'], ['P', AGENT], ['h', FOLDER]],
    content,
    sig: '0'.repeat(128),
  })
  async function read(events: SignedEvent[]) {
    onRelay = events
    const { result } = renderHook(() => useFeedJudges(ENTRY, undefined))
    await waitFor(() => expect(result.current.file).toBeDefined())
    await waitFor(() => expect(result.current.members).toBeDefined())
    const judge = result.current.file
    const { conversations } = readState(events, () => [])
    return { dots: unreadByThread(conversations, {}, () => judge), members: [...(result.current.members?.keys() ?? [])].sort() }
  }

  beforeEach(() => resetProfileKeysForTests())

  it('a colleague’s comment on an entry the reader’s agent wrote shows a dot, though the reader never wrote there', async () => {
    const theirs = onEntry(ELSE, 2000, 'Why this one?')
    const { dots } = await read([agentProfile({ pubkey: ME, secret: ME_SECRET }), theirs])
    expect(Object.values(dots).flat()).toEqual([theirs.id])
  })

  it('an agent with no owner on its profile adds nobody: the same comment shows no dot', async () => {
    const theirs = onEntry(ELSE, 2000, 'Why this one?')
    const { dots } = await read([agentProfile(), theirs])
    expect(dots).toEqual({})
  })

  it('the entry’s Members lists the owner and never the agent, for whoever opens it, a colleague’s agent included', async () => {
    const colleagueSecret = hexToBytes('0e'.repeat(32))
    const colleague = bytesToHex(schnorr.getPublicKey(colleagueSecret))
    const { members } = await read([agentProfile({ pubkey: colleague, secret: colleagueSecret })])
    expect(members).toEqual([colleague])
  })
})
