// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, renderHook, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import { addrToNaddr, encodeNpub } from '@estiva-app/protocol'
import type { ThreadData } from '@/components/ConversationThread'

/** Every topic the reader can open, as the relay's one read of them answers. */
const relay = vi.hoisted(() => ({
  topics: [] as { address: string; space: boolean; object: { title: string; archived?: object } }[],
  /** Why the relay refuses the read, when it does. */
  refused: '',
  found: [] as unknown[],
}))
vi.mock('./foreign', async () => ({
  ...(await vi.importActual<Record<string, unknown>>('./foreign')),
  readAllTopics: async () => {
    if (relay.refused) throw new Error(relay.refused)
    return { me: 'c'.repeat(64), topics: relay.topics, membership: {} }
  },
  // Relay search finds nothing unless a test says so: what is offered here comes from the topics.
  searchFiles: async () => relay.found,
  fileCandidatesOf: async (files: { title: string }[], tier: number) =>
    files.map((file) => {
      const id = relay.topics.find((topic) => topic.object === file)!.address
      return { id, uri: `nostr:${id}`, type: 'topic', kind: 30840, title: file.title, caption: '', tier }
    }),
}))

import { REFERENCE_COPY, fileSections, referenceCaptions, referenceSections, subscribeReferences, useReferencePage, type MessageScope } from './references'
import { prefetchTopics, resetTopicsForTests } from './topics'
import { short } from './people'

const QA2 = '3bb30d683788016b85c83604dd5660e4e172e95d46d4e3ebab623ff5847b1f71'
const STRANGER = 'd'.repeat(64)
const ISSUE = `nostr:${addrToNaddr(`30851:${'b'.repeat(64)}:widgets`)}`
const nameOf = (pubkey: string) => (pubkey === QA2 ? 'QA-2' : short(pubkey))

const thread = (id: string, body: string): ThreadData => ({
  id,
  root: { id, kind: 1111, author: { name: 'Claude' }, at: 1, body } as ThreadData['root'],
  replies: [],
})

/** The Messages section, wherever it is drawn. */
const messagesOf = (scope: MessageScope, query = '') => referenceSections(scope, query, nameOf).find((section) => section.label === REFERENCE_COPY.messages)!

describe("`[`'s row for a comment reads its opening words as Peek and Leaf do (PEEKM-6)", () => {
  const body = `Zebra probe: **bold words**, read [the widgets guide](https://example.com/guide) with nostr:${encodeNpub(QA2)} about ${ISSUE} then \`code\``
  const scope = { here: [thread('e'.repeat(64), body)], parent: [] }

  it('a link as its words, a person by name, and an issue as "Issue", never dropped', () => {
    expect(messagesOf(scope).items[0].snippet).toBe('Zebra probe: bold words, read the widgets guide with @QA-2 about Issue then code')
  })

  it('a person Ship cannot name as their shortened npub, not "someone" or Ship\'s own short key', () => {
    const npub = encodeNpub(STRANGER)
    expect(messagesOf({ here: [thread('f'.repeat(64), `ask nostr:${npub}`)], parent: [] }).items[0].snippet).toBe(`ask @${npub.slice(0, 12)}…`)
  })

  it("the chip of a referenced comment captions it the same way", () => {
    const uri = messagesOf(scope).items[0].uri
    expect(referenceCaptions(scope, nameOf)(uri)?.snippet).toBe('Zebra probe: bold words, read the widgets guide with @QA-2 about Issue then code')
  })
})

// Katerina, 30 Oct (widget review 19): Files first, and a message is found by its own words, not a link's raw text.
describe("`[`'s sections", () => {
  it('lists Files above Messages, as every app draws them', () => {
    expect(referenceSections({ here: [thread('e'.repeat(64), 'hello')], parent: [] }, '', nameOf).map((section) => section.label)).toEqual([REFERENCE_COPY.files, REFERENCE_COPY.messages])
  })

  it('finds a message by its words, not by the raw text of a link in it', () => {
    const scope = { here: [thread('e'.repeat(64), 'see https://ship.estiva.app/issue/zebra-plan-0212db6d about the launch')], parent: [] }
    expect(messagesOf(scope, 'zebra').items).toHaveLength(0)
    expect(messagesOf(scope, 'launch').items).toHaveLength(1)
  })
})

// Katerina, 19 Dec: #Bugs could not be referenced, and a topic showed an initiative's icon.
describe("`[` offers every topic you can open (PEE-118, PEE-119)", () => {
  afterEach(() => {
    resetTopicsForTests()
    relay.refused = ''
    relay.found = []
    vi.useRealTimers()
  })
  const bugs = (title: string, archived?: object) => ({ address: `30840:${STRANGER}:bugs`, space: true, object: { title, archived } })
  const offered = (typed: string) => fileSections(typed)[0].items.map((item) => item.label)

  it('by the name it was given since the tab read it', async () => {
    relay.topics = [bugs('Bugs')]
    const close = subscribeReferences(() => {})
    await waitFor(() => expect(offered('bugs')).toEqual(['Bugs']))
    relay.found = [{ id: relay.topics[0].address, uri: 'nostr:x', type: 'topic', kind: 30840, title: 'Defects', caption: '', tier: 2 }]
    await waitFor(() => expect(offered('defects')).toEqual(['Defects']))
    close()
  })

  it('not one archived since, once the list is opened again a while later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    relay.topics = [bugs('Bugs')]
    const close = subscribeReferences(() => {})
    await waitFor(() => expect(offered('bugs')).toEqual(['Bugs']))
    close()

    relay.topics = [bugs('Bugs', { at: 1 })]
    vi.setSystemTime(Date.now() + 6 * 60_000)
    const closeAgain = subscribeReferences(() => {})
    await waitFor(() => expect(offered('bugs')).toEqual([]))
    closeAgain()
  })

  it('none once the relay says you are no longer a member', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    relay.topics = [bugs('Bugs')]
    const close = subscribeReferences(() => {})
    await waitFor(() => expect(offered('bugs')).toEqual(['Bugs']))
    close()

    relay.refused = 'query failed: relay_membership_required'
    vi.setSystemTime(Date.now() + 6 * 60_000)
    const closeAgain = subscribeReferences(() => {})
    await waitFor(() => expect(offered('bugs')).toEqual([]))
    closeAgain()
  })

  it('none once you are no longer a member, whichever of the reads this tab holds is asked again and refused', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const later = () => vi.setSystemTime(Date.now() + 6 * 60_000)
    relay.topics = [bugs('Bugs')]
    const close = subscribeReferences(() => {})
    await waitFor(() => expect(offered('bugs')).toEqual(['Bugs']))
    close()
    // The list's own later read, then the Topics page's after it: the tab holds both.
    const [inList, onPage] = [bugs('Bugs in the list'), bugs('Bugs on the page')]
    relay.topics = [inList]
    later()
    const closeSecond = subscribeReferences(() => {})
    await waitFor(() => expect(offered('bugs')).toEqual(['Bugs in the list']))
    relay.topics = [onPage]
    await prefetchTopics()
    await waitFor(() => expect(offered('bugs')).toEqual(['Bugs on the page']))
    closeSecond()

    // Rows can still be built from either answer.
    relay.topics = [inList, onPage]
    relay.refused = 'query failed: relay_membership_required'
    later()
    const closeThird = subscribeReferences(() => {})
    await waitFor(() => expect(offered('bugs')).toEqual([]))
    // Everything the refused reads tell their listeners has been told, and the rows it would build are built.
    await prefetchTopics()
    await new Promise((resolve) => setImmediate(resolve))
    expect(offered('bugs')).toEqual([])
    closeThird()
  })

  it("one somebody else made, by its name, with the # when it is a team's; never an archived one", async () => {
    const topic = (d: string, title: string, space: boolean, archived?: object) => ({ address: `30840:${STRANGER}:${d}`, space, object: { title, archived } })
    relay.topics = [topic('bugs', 'Bugs', true), topic('launch', 'Bug bash', false), topic('old', 'Bugs of 2025', true, { at: 1 })]
    const close = subscribeReferences(() => {})

    const found = () => fileSections('bug')[0].items
    await waitFor(() => expect(found().map((item) => item.label).sort()).toEqual(['Bug bash', 'Bugs']))
    const icon = (label: string) => found().find((item) => item.label === label)!.icon as ReactElement | undefined
    expect(render(icon('Bugs')!).container.innerHTML).toContain('tabler-icon-hash')
    // An initiative keeps the list's own icon for it.
    expect(icon('Bug bash')).toBeUndefined()
    // From inside #Bugs too, once its name is typed (Miky, 22 Dec).
    const page = renderHook(() => useReferencePage({ address: relay.topics[0].address, folder: undefined, readState: {} }))
    expect(found().map((item) => item.label)).toContain('Bugs')
    expect(referenceSections({ here: [], parent: [] }, 'bug')[0].items.map((item) => item.label)).toContain('Bugs')
    page.unmount()
    // With nothing typed, the list stays this Folder's files and the ones you read lately.
    expect(fileSections('')[0].items).toEqual([])
    close()
  })
})

describe("`[` leads with the files of the page you are on", () => {
  afterEach(() => {
    relay.topics = []
  })

  it('and no longer with the ones of the page you left', async () => {
    relay.topics = [{ address: `30840:${STRANGER}:plan`, space: false, object: { title: 'Plan of project one' } }]
    const folder = [relay.topics[0].object] as unknown as Parameters<typeof useReferencePage>[0]['folder']
    const readState = {}
    const page = renderHook((props: Parameters<typeof useReferencePage>[0]) => useReferencePage(props), {
      initialProps: { address: `30850:${STRANGER}:one`, folder, readState },
    })
    const offered = () => fileSections('')[0].items.map((item) => item.label)
    await waitFor(() => expect(offered()).toEqual(['Plan of project one']))
    page.rerender({ address: `30850:${STRANGER}:two`, folder: undefined, readState })
    expect(offered()).toEqual([])
    page.unmount()
  })
})
