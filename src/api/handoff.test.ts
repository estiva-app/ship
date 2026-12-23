import { beforeEach, describe, expect, it, vi } from 'vitest'
import { withAddedApps } from '@/test/addedApps'
import { addrToNaddr, RelayBusyError } from '@estiva-app/protocol'

const query = vi.fn()
const resolveForeign = vi.fn()
vi.mock('./store', () => ({ relay: { query: (filters: unknown) => query(filters) } }))
vi.mock('./foreign', async () => {
  const { readAllManifests } = await import('@estiva-app/interop')
  return {
    resolveForeign: (reference: string, options?: unknown) => resolveForeign(reference, options),
    readManifests: () => readAllManifests(query as never),
  }
})

const { resolveHandoff, forgetDeclaredManifestsForTests } = await import('./handoff')

const D = '2a48e88d-d999-4ebf-a1de-1668880a8cdc'
const PK = 'f'.repeat(64)
const PEEK = {
  id: 'peek',
  pubkey: 'a'.repeat(64),
  created_at: 1,
  kind: 31990,
  content: JSON.stringify({ name: 'Peek' }),
  tags: [
    ['k', '39000'],
    ['web', 'https://peek.estiva.app/o/<bech32>', 'naddr'],
    ['urls', 'https://peek.estiva.app/topic/<slug>-<d>', '30840'],
    ['urls', 'https://peek.estiva.app/topic/<slug>-<d>?thread=<id>', '1111'],
  ],
}
const SHIP = { id: 'ship', pubkey: 'b'.repeat(64), created_at: 1, content: '{}', kind: 31990, tags: [['urls', 'https://ship.estiva.app/issue/<slug>-<d>', '30851']] }
const LEAF = {
  id: 'leaf',
  pubkey: 'c'.repeat(64),
  created_at: 1,
  kind: 31990,
  content: JSON.stringify({ name: 'Leaf' }),
  tags: [
    ['web', 'https://leaf.estiva.app/o/<bech32>', 'naddr'],
    ['urls', 'https://leaf.estiva.app/document/<slug>-<d>', '30842'],
  ],
}

/** The relay: manifests for a 31990 read, `files` for anything else. */
function relayWith(files: { kind: number; pubkey: string; id: string; created_at: number }[]) {
  query.mockImplementation(async (filters: { kinds?: number[] }[]) => (filters[0].kinds?.includes(31990) ? withAddedApps([PEEK, SHIP, LEAF]) : files))
}

beforeEach(() => {
  query.mockReset()
  resolveForeign.mockReset()
})

describe('resolveHandoff', () => {
  it('asks for the declared kind by `d` and resolves the file through its app', async () => {
    relayWith([{ kind: 30842, pubkey: PK, id: 'e1', created_at: 1 }])
    const openUrl = `https://leaf.estiva.app/o/${addrToNaddr(`30842:${PK}:${D}`)}`
    resolveForeign.mockResolvedValue({ ref: 'r', appName: 'Leaf', openUrl })
    const handoff = await resolveHandoff('document', `plan-${D}`)
    expect(query).toHaveBeenLastCalledWith([{ kinds: [30842], '#d': [D], limit: 2 }])
    // In full: the link's page draws a deleted file, which a card's read leaves out (ALO-23).
    expect(resolveForeign).toHaveBeenCalledWith(`30842:${PK}:${D}`, { full: true })
    // Named by the manifest whose `web` template built the projection's link,
    // and the link is the same path on that app's host, which serves it.
    expect(handoff).toEqual({ state: 'found', object: expect.objectContaining({ appName: 'Leaf' }), app: 'Leaf', openUrl: `https://leaf.estiva.app/document/plan-${D}` })
  })

  it('says a topic under a word Ship does not serve is Ship’s to draw, unless the link names one message in it (SHIPS-4)', async () => {
    relayWith([{ kind: 30840, pubkey: PK, id: 'e1', created_at: 1 }])
    expect(await resolveHandoff('topic', `level-2-${D}`)).toEqual({ state: 'own', kind: 30840, d: D })
    expect(resolveForeign).not.toHaveBeenCalled()
  })

  it('carries a thread link’s comment on to the owner’s host', async () => {
    relayWith([{ kind: 30840, pubkey: PK, id: 'e1', created_at: 1 }])
    resolveForeign.mockResolvedValue({ ref: 'r', appName: 'File', openUrl: `https://peek.estiva.app/o/${addrToNaddr(`30840:${PK}:${D}`)}` })
    const handoff = await resolveHandoff('topic', `level-2-${D}`, `thread=${'c'.repeat(64)}`)
    expect(handoff).toMatchObject({ app: 'Peek', openUrl: `https://peek.estiva.app/topic/level-2-${D}?thread=${'c'.repeat(64)}` })
  })

  it('names no app for a link no manifest’s template built, and follows only https', async () => {
    relayWith([{ kind: 30842, pubkey: PK, id: 'e1', created_at: 1 }])
    resolveForeign.mockResolvedValue({ ref: 'r', appName: 'File', openUrl: 'https://elsewhere.example/x' })
    expect(await resolveHandoff('document', D)).toEqual({ state: 'found', object: expect.anything(), openUrl: 'https://elsewhere.example/x' })
    resolveForeign.mockResolvedValue({ ref: 'r', appName: 'File', openUrl: 'intent://leaf.estiva.app/o/naddr1x' })
    expect(await resolveHandoff('document', D)).toEqual({ state: 'found', object: expect.anything() })
  })

  it('names no app for a file whose app the workspace removed, though its manifest is still stored', async () => {
    forgetDeclaredManifestsForTests()
    query.mockImplementation(async (filters: { kinds?: number[] }[]) => (filters[0].kinds?.includes(31990) ? [LEAF, ...withAddedApps([PEEK, SHIP])] : [{ kind: 30842, pubkey: PK, id: 'e1', created_at: 1 }]))
    resolveForeign.mockResolvedValue({ ref: 'r', appName: 'File', openUrl: `https://leaf.estiva.app/o/${addrToNaddr(`30842:${PK}:${D}`)}` })
    const handoff = await resolveHandoff('document', `plan-${D}`)
    forgetDeclaredManifestsForTests()
    expect(handoff).not.toHaveProperty('app')
    expect(JSON.stringify(handoff)).not.toContain('/document/')
  })

  it('says a file of Ship’s own is Ship’s, for the page to open it here (rule 4)', async () => {
    relayWith([{ kind: 30851, pubkey: PK, id: 'e1', created_at: 1 }])
    expect(await resolveHandoff('note', D)).toEqual({ state: 'own', kind: 30851, d: D })
    expect(resolveForeign).not.toHaveBeenCalled()
  })

  it('says nothing was found rather than drawing an empty file', async () => {
    relayWith([])
    expect(await resolveHandoff('topic', D)).toEqual({ state: 'missing' })
  })

  // LTX-6 security review: with a file's path on every app's host, more links land here.
  it('opens nothing when a second author holds the same `d`, rather than the newest of them', async () => {
    relayWith([
      { kind: 30840, pubkey: 'b'.repeat(64), id: 'e2', created_at: 2 },
      { kind: 30840, pubkey: PK, id: 'e1', created_at: 1 },
    ])
    resolveForeign.mockResolvedValue({ ref: 'r', appName: 'File', openUrl: 'https://peek.estiva.app/o/x' })
    expect(await resolveHandoff('topic', D)).toEqual({ state: 'missing' })
    expect(resolveForeign).not.toHaveBeenCalled()
  })

  it('is a busy server’s answer, asked again, for a file that is there while the list of apps was not heard: never "no app opens it"', async () => {
    relayWith([{ kind: 30842, pubkey: PK, id: 'e1', created_at: 1 }])
    resolveForeign.mockResolvedValue(null)
    await expect(resolveHandoff('document', D)).rejects.toThrow(RelayBusyError)
  })

  it('opens an issue that began as a To-do under a word nobody declares: one author’s file, as it is now (§6.15)', async () => {
    const form = (kind: number, pubkey: string, created_at: number) => ({ kind, pubkey, id: `${kind}${pubkey}`.slice(0, 64), created_at, content: '', tags: [['d', D]] })
    relayWith([form(30851, PK, 2), form(30852, PK, 1)])
    expect(await resolveHandoff('note', D)).toEqual({ state: 'own', kind: 30851, d: D })
    // Somebody else's record of the same `d` still makes it nobody's.
    relayWith([form(30851, PK, 2), form(30852, 'b'.repeat(64), 1)])
    expect(await resolveHandoff('note', D)).toEqual({ state: 'missing' })
  })
})
