import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addrToNaddr, RelayBusyError } from '@estiva-app/protocol'

/*
  6d75ae75: a link to a 30852 opens what it is. An Artifact is a page Leaf draws whole, so Ship's link to one (a `[`
  chip, a ⌘K pick) sends the person to Leaf, never to "you may not have access to its team".
*/
const OWNER = 'a'.repeat(64)
const ARTIFACT = `30852:${OWNER}:art1`
const LEAF_URL = 'https://leaf.estiva.app/o/naddr1art'
let root: { tags: string[][] } = { tags: [] }

vi.mock('./store', () => ({
  store: { resolveObject: async () => ({ event: root, folder: 'team' }) },
  copyStore: {},
  signer: { pubkey: OWNER },
}))
vi.mock('./foreign', async (original) => ({
  ...(await original<typeof import('./foreign')>()),
  loadQuery: () => async () => [],
  artifactInLeaf: vi.fn(async () => LEAF_URL),
  highlightOnItsPage: vi.fn(async () => undefined),
  resolveForeign: vi.fn(async () => null),
}))
vi.mock('@estiva-app/interop', async (original) => ({
  ...(await original<typeof import('@estiva-app/interop')>()),
  openFile: async () => ({ address: ARTIFACT, root, fields: {} }),
}))

const { resolveInbound } = await import('./index')
const { artifactInLeaf, resolveForeign } = await import('./foreign')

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

describe('a link to a file no app the workspace added opens (fb6e45f8)', () => {
  const INVOICE = `30852:${OWNER}:inv1`
  const plain = { unclaimed: true, kind: 30852, address: INVOICE, noun: 'invoice', slots: { title: { value: 'March' } } } as never
  beforeEach(() => {
    root = { tags: [['d', 'inv1'], ['k', 'acme.invoice'], ['h', 'team']] }
  })

  it('opens its plain page here, whether its type is a named one or a document whose app was removed', async () => {
    vi.mocked(resolveForeign).mockResolvedValue(plain)
    expect(await resolveInbound(addrToNaddr(INVOICE))).toEqual({ addr: INVOICE, kind: 'plain', file: plain })
    root = { tags: [['d', 'doc1'], ['h', 'team']] }
    expect(await resolveInbound(addrToNaddr(`30842:${OWNER}:doc1`))).toMatchObject({ kind: 'plain' })
  })

  it('whose read failed is asked again, never drawn as a file no app opens', async () => {
    vi.mocked(resolveForeign).mockRejectedValueOnce(new Error('refused'))
    await expect(resolveInbound(addrToNaddr(INVOICE))).rejects.toThrow('refused')
  })

  it('is a busy server’s answer, asked again, when the list of apps was not heard: never "you may not have access"', async () => {
    vi.mocked(resolveForeign).mockResolvedValueOnce(null)
    await expect(resolveInbound(addrToNaddr(INVOICE))).rejects.toThrow(RelayBusyError)
  })
})
