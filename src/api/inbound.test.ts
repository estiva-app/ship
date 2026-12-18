import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addrToNaddr } from '@estiva-app/protocol'

/*
  6d75ae75: a link to a 30852 opens what it is. An Artifact is a page Leaf draws whole, so Ship's link to one (a `[`
  chip, a ⌘K pick) sends the person to Leaf, never to "you may not have access to its team".
*/
const OWNER = 'a'.repeat(64)
const ARTIFACT = `30852:${OWNER}:art1`
const LEAF_URL = 'https://leaf.estiva.app/o/naddr1art'
let root: { tags: string[][] } = { tags: [] }

vi.mock('./store', () => ({
  store: { resolveObject: async () => ({}) },
  copyStore: {},
  signer: { pubkey: OWNER },
}))
vi.mock('./foreign', async (original) => ({
  ...(await original<typeof import('./foreign')>()),
  loadQuery: () => async () => [],
  artifactInLeaf: vi.fn(async () => LEAF_URL),
  highlightOnItsPage: vi.fn(async () => undefined),
}))
vi.mock('@estiva-app/interop', async (original) => ({
  ...(await original<typeof import('@estiva-app/interop')>()),
  openFile: async () => ({ address: ARTIFACT, root, fields: {} }),
}))

const { resolveInbound } = await import('./index')
const { artifactInLeaf } = await import('./foreign')

beforeEach(() => {
  root = { tags: [['d', 'art1'], ['k', 'osnova.artifact'], ['set', 'title', 'Probe review'], ['h', 'team']] }
})

describe('a link to an Artifact opens it in Leaf (6d75ae75)', () => {
  it('sends an Artifact to Leaf, which draws its whole page', async () => {
    expect(await resolveInbound(addrToNaddr(ARTIFACT))).toEqual({ addr: ARTIFACT, kind: 'elsewhere', url: LEAF_URL })
  })

  it('whose app could not be asked is not judged: the read fails, so the link is asked again (PEEKS-26)', async () => {
    vi.mocked(artifactInLeaf).mockRejectedValueOnce(Object.assign(new Error('Estiva ID did not answer. Try again.'), { name: 'SignerNoAnswer' }))
    await expect(resolveInbound(addrToNaddr(ARTIFACT))).rejects.toMatchObject({ name: 'SignerNoAnswer' })
  })

  it('still sends a highlight marked on no page and in no project nowhere, as before', async () => {
    root = { tags: [['d', 'art1'], ['k', 'osnova.highlight'], ['h', 'team']] }
    expect(await resolveInbound(addrToNaddr(ARTIFACT))).toBeNull()
  })
})
