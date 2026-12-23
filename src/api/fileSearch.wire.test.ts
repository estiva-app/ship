import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addedApps } from '@/test/addedApps'

/*
  ALO-5: `[`'s search and the reads of files by address, at the wire — the
  filters Ship sends, through a relay held in memory
  that answers §6.13's list read (each root with its fields' changes) and its
  search (the files whose current words start with what was typed, and which).
*/
interface TestEvent {
  id: string
  sig: string
  pubkey: string
  created_at: number
  kind: number
  tags: string[][]
  content: string
}

const held: TestEvent[] = []
const asked: Record<string, unknown>[][] = []
/** The types the relay finds by the words of their current fields (NIP-11 `file_search.types`). */
let searched: string[] = []

const tagOf = (e: TestEvent, name: string) => e.tags.find((t) => t[0] === name)?.[1]
const addrOf = (e: TestEvent) => `${e.kind}:${e.pubkey}:${tagOf(e, 'd')}`
const startsAWord = (value: string | undefined, word: string) => !!value && value.toLowerCase().split(/\W+/).some((w) => w.startsWith(word.toLowerCase()))

function matches(filter: Record<string, unknown>, e: TestEvent): boolean {
  for (const [key, want] of Object.entries(filter)) {
    if (['limit', 'since', 'until', 'fields', 'search', 'search_mode', 'text'].includes(key)) continue
    const values = want as unknown[]
    if (key === 'kinds' && !values.includes(e.kind)) return false
    if (key === 'authors' && !values.includes(e.pubkey)) return false
    if (key === 'ids' && !values.includes(e.id)) return false
    if (key.startsWith('#') && !e.tags.some((t) => t[0] === key.slice(1) && values.includes(t[1]))) return false
  }
  return true
}

/** The current value of each of `root`'s fields, its root tag where no change set it. */
function current(root: TestEvent): Map<string, string> {
  const now = new Map<string, string>([['title', tagOf(root, 'name') ?? ''], ['description', tagOf(root, 'description') ?? '']])
  for (const e of held) if (e.kind === 1851 && tagOf(e, 'a') === addrOf(root)) now.set(tagOf(e, 'field')!, tagOf(e, 'value')!)
  return now
}

function answer(filters: Record<string, unknown>[]): { events: TestEvent[]; matches: { a: string; match: { fields: string[]; around?: string } }[] } {
  asked.push(filters)
  const out = new Set<TestEvent>()
  const found: { a: string; match: { fields: string[]; around?: string } }[] = []
  for (const f of filters) {
    if (f.fields === 'newest') {
      for (const root of held.filter((e) => e.kind !== 1851 && matches(f, e))) {
        if (typeof f.search === 'string') {
          const hit = [...current(root)].filter(([, value]) => startsAWord(value, f.search as string)).map(([field]) => (field === 'description' ? 'text' : field))
          if (!hit.length) continue
          found.push({ a: addrOf(root), match: { fields: hit, ...(hit[0] === 'text' ? { around: current(root).get('description') } : {}) } })
        }
        out.add(root)
        for (const e of held) if (e.kind === 1851 && tagOf(e, 'a') === addrOf(root)) out.add(e)
      }
      continue
    }
    for (const e of held) {
      if (!matches(f, e)) continue
      if (typeof f.search === 'string' && !startsAWord(tagOf(e, 'name') ?? tagOf(e, 'title') ?? tagOf(e, 'value'), f.search)) continue
      out.add(e)
    }
  }
  return { events: [...out], matches: found }
}

vi.mock('./store', () => ({
  relay: {
    query: async (filters: Record<string, unknown>[]) => answer(filters).events,
    queryAll: async (filters: Record<string, unknown>[]) => answer(filters).events,
    queryWithMatches: async (filters: Record<string, unknown>[]) => answer(filters),
  },
  signer: { pubkey: 'c'.repeat(64) },
  searchedTypes: async () => searched,
}))

const { artifactInLeaf, fileCandidatesOf, highlightOnItsPage, readTopicDocuments, searchFiles } = await import('./foreign')
const { addrToNaddr } = await import('@estiva-app/protocol')
const { addedSignals, readAddedSignals } = await import('./useAddedSignals')
const { buildManifest } = await import('../nostr/manifest')

const OWNER = 'a'.repeat(64)
let seq = 0
const event = (kind: number, tags: string[][], content = ''): TestEvent => ({ id: String(++seq).padStart(64, '0'), sig: '', pubkey: OWNER, created_at: 1_700_000_000 + seq, kind, tags, content })
const project = (d: string, title: string, description: string) => event(30850, [['d', d], ['name', title], ['description', description], ['h', 'team']])
const PROJECT = `30850:${OWNER}:p1`

beforeEach(() => {
  held.length = 0
  asked.length = 0
  searched = []
  const unsigned = buildManifest(OWNER, Date.now())
  held.push(addedApps(OWNER, 'b'.repeat(64)), event(unsigned.kind, unsigned.tags, unsigned.content), project('p1', 'Launch plan', 'First block.\nThird block mentions quoxalbit'))
  // An app that draws every file's text (the `document` aspect), as Leaf does: held from the first read, since the
  // listings are read once per page.
  const leaf = buildManifest('b'.repeat(64), Date.now())
  const leafTags = leaf.tags.map((t) => (t[0] === 'd' ? ['d', 'estiva-leaf'] : t[0] === 'web' ? ['web', 'https://leaf.estiva.app/o/<bech32>', 'naddr'] : t))
  held.push({ ...event(leaf.kind, leafTags, JSON.stringify({ ...JSON.parse(leaf.content), name: 'Leaf', aspect: 'document' })), pubkey: 'b'.repeat(64) })
})

describe("[ finds a project by a word of its text, where the relay finds projects by their words", () => {
  it('asks the relay to search projects by their current fields, and shows the words around the hit', async () => {
    searched = ['osnova.project']
    const rows = await searchFiles('quox')
    expect(asked.flat()).toContainEqual({ kinds: [30850], search: 'quox', limit: 20, fields: 'newest' })
    expect(rows.map((row) => [row.id, row.title, row.summary])).toEqual([[PROJECT, 'Launch plan', '…First block. Third block mentions quoxalbit']])
  })

  it('asks for an Artifact by the words on its page beside highlights, once the relay finds both (6d75ae75)', async () => {
    searched = ['osnova.highlight', 'osnova.artifact']
    const artifact = event(30852, [['d', 'art1'], ['k', 'osnova.artifact'], ['set', 'title', 'Probe review'], ['h', 'team']])
    held.push(artifact, event(1851, [['a', `30852:${OWNER}:art1`], ['field', 'description'], ['value', 'The zephyrquartz rollout'], ['h', 'team']]))
    const rows = await searchFiles('zephyrquartz')
    expect(asked.flat()).toContainEqual({ kinds: [30852], '#k': ['osnova.highlight', 'osnova.artifact'], search: 'zephyrquartz', limit: 20, fields: 'newest' })
    expect(rows.map((row) => [row.id, row.title, row.namedType])).toEqual([[`30852:${OWNER}:art1`, 'Probe review', 'osnova.artifact']])
  })

  it('with no project search announced, searches by title alone and does not find it', async () => {
    expect(await searchFiles('quox')).toEqual([])
    expect(asked.flat().some((f) => f.search !== undefined && f.fields === 'newest')).toBe(false)
    expect((await searchFiles('laun')).map((row) => row.id)).toEqual([PROJECT])
  })

})

describe('where an Artifact opens (6d75ae75)', () => {
  it("is Leaf's link to it, the document app's, by its naddr", async () => {
    const address = `30852:${OWNER}:art1`
    expect(await artifactInLeaf(address)).toBe(`https://leaf.estiva.app/o/${addrToNaddr(address)}`)
  })

  it('a signal marked on it, added to no project, opens on the Artifact in Leaf at that signal (CLAUD-7)', async () => {
    held.push(event(30852, [['d', 'art1'], ['k', 'osnova.artifact'], ['set', 'title', 'UX review'], ['h', 'team']]))
    const signal = addrToNaddr(`30852:${OWNER}:sig1`)
    // Leaf's link to the Artifact, naming the signal in place of the page: Leaf opens the page beside that signal.
    expect(await highlightOnItsPage(signal, 'art1')).toBe(`https://leaf.estiva.app/o/${signal}`)
  })

  it("a project's added signal marked on it names the Artifact as its page, read with the Leaf documents (CLAUD-7)", async () => {
    held.push(
      event(30852, [['d', 'art1'], ['k', 'osnova.artifact'], ['set', 'title', 'UX review'], ['h', 'team']]),
      event(30852, [['d', 'sig1'], ['k', 'osnova.highlight'], ['o', 'art1'], ['set', 'word', 'question'], ['set', 'title', 'Should sharing ask first?'], ['h', 'team']]),
      event(1851, [['a', PROJECT], ['O', 'p1'], ['field', 'lists:sig1'], ['value', 'true'], ['h', 'team'], ['ts', '1700000100000'], ['o', 'sig1']]),
    )
    const [signal] = addedSignals(await readAddedSignals({ address: PROJECT }), { isPerson: () => true })
    expect(signal).toMatchObject({ title: 'Should sharing ask first?', page: { title: 'UX review', address: `30852:${OWNER}:art1` } })
    expect(signal!.pageHidden).toBeUndefined()
  })

  it("a project's added signal whose page id names another signal reads its page as not available, never that signal", async () => {
    held.push(
      event(30852, [['d', 'sig0'], ['k', 'osnova.highlight'], ['set', 'title', 'Not a page'], ['h', 'team']]),
      event(30852, [['d', 'sig1'], ['k', 'osnova.highlight'], ['o', 'sig0'], ['set', 'word', 'question'], ['set', 'title', 'Should sharing ask first?'], ['h', 'team']]),
      event(1851, [['a', PROJECT], ['O', 'p1'], ['field', 'lists:sig1'], ['value', 'true'], ['h', 'team'], ['ts', '1700000100000'], ['o', 'sig1']]),
    )
    const [signal] = addedSignals(await readAddedSignals({ address: PROJECT }), { isPerson: () => true })
    expect(signal).toMatchObject({ title: 'Should sharing ask first?', pageHidden: true })
    expect(signal!.page).toBeUndefined()
  })

  it('a signal whose id names another signal, not a page, opens nowhere', async () => {
    held.push(event(30852, [['d', 'sig0'], ['k', 'osnova.highlight'], ['set', 'title', 'Not a page'], ['h', 'team']]))
    expect(await highlightOnItsPage(addrToNaddr(`30852:${OWNER}:sig1`), 'sig0')).toBeUndefined()
  })
})

// ALO-8 (decided 2026-11-06): a project picked from `[` is saved as its id link, as in Leaf and Peek.
describe('[ saves a picked project as its id link', () => {
  const ID = '5f0c1f2e-3a4b-4c5d-8e6f-7a8b9c0d1e2f'
  const KEPT = `30850:${OWNER}:${ID}`

  beforeEach(() => {
    held.push(project(ID, 'Quarterly plan', 'Body.'))
    searched = ['osnova.project']
  })

  it('a recently read project is offered as its Ship link by id, not a nostr: reference', async () => {
    const rows = await fileCandidatesOf({ addresses: [KEPT], at: new Map() }, 2)
    expect(rows.map((row) => row.uri)).toEqual([`https://ship.estiva.app/project/${ID}`])
  })

  it('a project found by typing is offered the same way', async () => {
    const rows = await searchFiles('quarter')
    expect(rows.map((row) => row.uri)).toEqual([`https://ship.estiva.app/project/${ID}`])
  })

})

describe('a file read by its address: by the list read', () => {
  it("a topic's document is read as its fields' current changes, not every change by #a", async () => {
    await readTopicDocuments([PROJECT])
    expect(asked.flat().some((f) => f.fields === 'newest')).toBe(true)
    // Its children are listed by `#a` too, but by the list read: no plain read of what names it.
    expect(asked.flat().some((f) => f.fields !== 'newest' && (f['#a'] as string[] | undefined)?.includes(PROJECT))).toBe(false)
  })

  it("[ rows for recently read files are read the same way, and named by what they are called now", async () => {
    held.push(event(1851, [['a', PROJECT], ['O', 'p1'], ['field', 'title'], ['value', 'Launch v2'], ['h', 'team']]))
    const rows = await fileCandidatesOf({ addresses: [PROJECT], at: new Map() }, 2)
    expect(rows.map((row) => row.title)).toEqual(['Launch v2'])
    expect(asked.flat().some((f) => (f['#a'] as string[] | undefined)?.includes(PROJECT))).toBe(false)
  })

  it("an issue's row is read the same way and named by its current title", async () => {
    const ISSUE = `30851:${OWNER}:i1`
    held.push(
      event(30851, [['d', 'i1'], ['title', 'Old name'], ['h', 'team'], ['a', PROJECT], ['ref', 'LAU-1']]),
      event(1851, [['a', ISSUE], ['O', 'i1'], ['field', 'title'], ['value', 'New name'], ['h', 'team']]),
    )
    const rows = (await fileCandidatesOf({ addresses: [ISSUE], at: new Map() }, 2)).map((row) => row.title)
    expect(rows).toEqual(['New name'])
    expect(asked.flat().some((f) => (f['#a'] as string[] | undefined)?.includes(ISSUE))).toBe(false)
  })

})

// An Artifact is a named file (30852) too, searched by its words once the relay indexes it (SPEC §6.13): a project's
// Add signal search asks for signals by their type, so a page of Artifacts never stands in a signal's place.
describe("a project's Add signal search asks for signals by their type", () => {
  const named = (d: string, type: string, title: string, word?: string) =>
    // `name` is what this fake relay searches; a named file's title is its `set`.
    event(30852, [['d', d], ['k', type], ['h', 'team'], ['name', title], ['set', 'title', title], ...(word ? [['set', 'word', word]] : [])])

  it('sends #k osnova.highlight on the search and on the read of what it found', async () => {
    held.push(named('s1', 'osnova.highlight', 'Pricing worry', 'insight'), named('a1', 'osnova.artifact', 'Pricing review'))
    const { searchSignals } = await import('./signalSearch')
    const { hits } = await searchSignals('pricing', 'insights')
    const searches = asked.flat().filter((f) => f.search !== undefined)
    expect(searches).toEqual([{ kinds: [30852], '#k': ['osnova.highlight'], search: 'pricing', limit: 20, fields: 'newest' }])
    expect(asked.flat().filter((f) => (f['#d'] as string[] | undefined)?.length)).toContainEqual(expect.objectContaining({ kinds: [30852], '#k': ['osnova.highlight'] }))
    expect(hits.map((hit) => hit.title)).toEqual(['Pricing worry'])
  })
})
