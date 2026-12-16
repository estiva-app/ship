/**
 * HIGH-7: an issue made from a To-do a project added lists that To-do (§6.14), and its page shows the To-do it came
 * from: its title, its words and the Leaf page they were marked in. The issue is folded by Ship's own read.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignedEvent } from '@estiva-app/protocol'
import { readState } from '@/nostr/read'
import { MadeFrom } from './MadeFrom'

const MIKY = 'a'.repeat(64)
const CLAUDE = 'c'.repeat(64)
const TEAM = '3167adea-877f-43c4-96fb-517a2b2d5d24'
const LEAF_URL = 'https://leaf.estiva.app/document/call-page1'

let n = 0
const ev = (over: Partial<SignedEvent> & { tags: string[][] }): SignedEvent => ({ id: (++n).toString(16).padStart(64, '0'), pubkey: MIKY, kind: 1851, created_at: 1_765_000_000, content: '', sig: '0'.repeat(128), ...over })

const sources = JSON.stringify([{ part: ['b1'], pin: 'p', quote: { start: 'ask Katerina', end: 'for the empty state' } }])
const todo = ev({ kind: 30852, pubkey: CLAUDE, tags: [['d', 't1'], ['k', 'osnova.highlight'], ['h', TEAM], ['o', 'page1'], ['set', 'word', 'todo'], ['set', 'title', 'Ask Katerina for the Explore empty state'], ['set', 'sources', sources]] })
const leafPage = ev({ kind: 30842, tags: [['d', 'page1'], ['h', TEAM], ['title', 'Call about navigation, 3 Dec']] })
const relay = [todo, leafPage]
const asked: Record<string, unknown>[][] = []

vi.mock('@/api/foreign', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/foreign')>()),
  loadQuery: () => async (filters: Record<string, unknown>[]) => {
    asked.push(filters)
    return relay.filter((e) => filters.some((f) => (f.kinds as number[]).includes(e.kind) && (f['#d'] as string[]).includes(e.tags.find((t) => t[0] === 'd')![1]!)))
  },
  resolveForeign: vi.fn(async () => ({ openUrl: LEAF_URL })),
}))

/** An issue as Ship reads it, with its changes: one listing the To-do when `lists` says so. */
function issueFields(lists: 'true' | 'false' | undefined) {
  const root = ev({ kind: 30851, tags: [['d', 'iss1'], ['title', ''], ['h', TEAM]] })
  const changes = lists
    ? [ev({ created_at: 1_765_000_010, tags: [['a', `30851:${MIKY}:iss1`], ['O', 'iss1'], ['field', 'lists:t1'], ['value', lists], ['h', TEAM], ['ts', '1765000010000'], ['o', 't1'], ['prev', root.id]] })]
    : []
  return readState([root, ...changes]).issues[0]!.fields
}

afterEach(() => {
  cleanup()
  asked.length = 0
})

describe('an issue made from a To-do', () => {
  it('shows the To-do it came from: its title, its words and its page in Leaf', async () => {
    render(<MadeFrom fields={issueFields('true')} />)
    const section = await screen.findByRole('region', { name: 'Made from' })
    expect(section.textContent).toContain('Ask Katerina for the Explore empty state')
    expect(section.textContent).toContain('“ask Katerina … for the empty state”')
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Call about navigation, 3 Dec' })?.getAttribute('href')).toBe(LEAF_URL))
  })

  it('names the Artifact a To-do was marked on as its page in Leaf (CLAUD-7)', async () => {
    const artifact = ev({ kind: 30852, pubkey: CLAUDE, tags: [['d', 'page1'], ['k', 'osnova.artifact'], ['h', TEAM], ['set', 'title', 'UX review: navigation']] })
    relay.splice(1, 1, artifact)
    try {
      render(<MadeFrom fields={issueFields('true')} />)
      await waitFor(() => expect(screen.queryByRole('link', { name: 'UX review: navigation' })?.getAttribute('href')).toBe(LEAF_URL))
    } finally {
      relay.splice(1, 1, leafPage)
    }
  })

  it('shows nothing, and reads nothing, for an issue that lists no To-do or took it off', async () => {
    const { container, rerender } = render(<MadeFrom fields={issueFields(undefined)} />)
    rerender(<MadeFrom fields={issueFields('false')} />)
    await Promise.resolve()
    expect(container.textContent).toBe('')
    expect(asked).toEqual([])
  })
})
