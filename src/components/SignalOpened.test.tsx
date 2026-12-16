/**
 * HIGH-7: a signal marked in a Leaf page, as a person meets it on a project — under its word on Insights or Risks &
 * questions, in the Journal with the project's own entries, and opened beside the list with its words and its page.
 */
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FileFields, ListedFile } from '@estiva-app/interop'
import { serializeBlockDocument, type BlockDocument, type SignedEvent } from '@estiva-app/protocol'
import { resolveForeign } from '@/api/foreign'
import { usePassageStates } from '@/api/usePassageStates'
import type { Passage } from '@/api/passageStates'
import { addedSignals, addedTodos, entryOfAdded, entryOfSuggested } from '@/api/useAddedSignals'
import type { SuggestedSignal } from '@/api/useSuggestedSignals'
import { AddedSignals } from './AddedSignals'
import { JournalEntryPanel } from './JournalEntryColumn'

// The page's own app answers for its link (its manifest's `openUrl`); resolveForeign's read has its own tests.
const LEAF_URL = 'https://leaf.estiva.app/document/call-about-navigation-page1'
vi.mock('@/api/foreign', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/api/foreign')>()), resolveForeign: vi.fn(async () => ({ openUrl: LEAF_URL })) }))

const MIKY = 'a'.repeat(64)
const CLAUDE = 'c'.repeat(64)
const PROJECT = `30850:${MIKY}:proj`
const nameOf = (key: string) => (key === MIKY ? 'Miky' : 'Claude')
const isPerson = (key: string) => key !== CLAUDE

const ev = (over: Partial<SignedEvent> & { tags: string[][] }): SignedEvent => ({ id: Math.random().toString(16).slice(2).padEnd(64, '0'), pubkey: MIKY, kind: 1851, created_at: 1_765_000_000, content: '', sig: '', ...over })

/** A signal Claude marked on a Leaf page, as the list read folds it. */
function signal(d: string, word: string, title: string, extra: { deleted?: boolean; quote?: string } = {}): FileFields {
  const sources = JSON.stringify([{ part: ['b1'], pin: 'p', quote: { start: extra.quote ?? 'we keep notes private', end: 'until access lands' } }])
  const root = ev({ kind: 30852, pubkey: CLAUDE, tags: [['d', d], ['k', 'osnova.highlight'], ['h', 'hq'], ['o', 'page1'], ['set', 'word', word], ['set', 'title', title], ['set', 'sources', sources]] })
  return {
    address: `30852:${CLAUDE}:${d}`,
    root,
    fields: extra.deleted ? { deleted: { value: 'true', event: root } } : {},
    events: [root],
  } as unknown as FileFields
}

/** The project's newest entry for a signal, signed by `by`. */
function listed(d: string, by: string, at = 1_765_000_100): ListedFile {
  const event = ev({ pubkey: by, created_at: at, tags: [['a', PROJECT], ['O', 'proj'], ['field', `lists:${d}`], ['value', 'true'], ['h', 'hq'], ['ts', String(at * 1000)], ['o', d]] })
  return { file: d, address: `30852:${CLAUDE}:${d}`, folder: 'hq', entry: { list: PROJECT, file: d, folder: 'hq', listed: true, event } } as unknown as ListedFile
}

const page = { address: `30842:${MIKY}:page1`, root: ev({ kind: 30842, tags: [['d', 'page1'], ['h', 'hq'], ['title', 'Call about navigation, 3 Dec']] }), fields: {}, events: [] } as unknown as FileFields

afterEach(() => {
  cleanup()
  // Each test that reads a page's text sets its own; the rest get the page's link only.
  vi.mocked(resolveForeign).mockResolvedValue({ openUrl: LEAF_URL } as never)
})

describe('the signals a project added', () => {
  it('puts each on the tab of its word, with its words and the page it was marked on', () => {
    const read = { listed: [listed('s1', MIKY), listed('s2', MIKY, 1_765_000_200), listed('s3', MIKY)], signals: [signal('s1', 'concern', 'Export may leak notes'), signal('s2', 'decision', 'Notes stay private'), signal('s3', 'todo', 'Ask Katerina')], pages: [page] }
    const got = addedSignals(read, { isPerson })
    expect(got.map((s) => [s.title, s.tab])).toEqual([
      ['Notes stay private', 'journal'],
      ['Export may leak notes', 'risks'],
      ['Ask Katerina', 'issues'],
    ])
    expect(got[1]).toMatchObject({ addedBy: MIKY, markedBy: CLAUDE, page: { title: 'Call about navigation, 3 Dec' }, quotes: [{ start: 'we keep notes private', end: 'until access lands' }] })
  })

  it('names no page when two files hold the page id the signal points at', () => {
    const other = { ...page, address: `30842:${'e'.repeat(64)}:page1`, root: ev({ kind: 30842, pubkey: 'e'.repeat(64), tags: [['d', 'page1'], ['h', 'hq'], ['title', 'Not where it was said']] }) } as unknown as FileFields
    const [got] = addedSignals({ listed: [listed('s1', MIKY)], signals: [signal('s1', 'concern', 'Export may leak notes')], pages: [page, other] }, { isPerson })
    expect(got!.page).toBeUndefined()
  })

  it('leaves out one only an agent added, and one deleted since', () => {
    const read = { listed: [listed('s1', CLAUDE), listed('s2', MIKY)], signals: [signal('s1', 'insight', 'By an agent'), signal('s2', 'insight', 'Deleted', { deleted: true })], pages: [] }
    expect(addedSignals(read, { isPerson })).toEqual([])
  })

  it('reads a blank title as the words it quotes', () => {
    const read = { listed: [listed('s1', MIKY)], signals: [signal('s1', 'insight', '  ', { quote: 'People open Ship from Peek' })], pages: [] }
    expect(addedSignals(read, { isPerson })[0]!.title).toBe('People open Ship from Peek')
  })

  it('names a blank-titled whole-block signal as untitled rather than drawing an empty line', () => {
    const file = signal('s1', 'insight', '')
    const root = { ...file.root, tags: file.root.tags.map((t) => (t[1] === 'sources' ? ['set', 'sources', JSON.stringify([{ part: ['b1'], pin: 'p' }])] : t)) }
    expect(addedSignals({ listed: [listed('s1', MIKY)], signals: [{ ...file, root } as FileFields], pages: [] }, { isPerson })[0]!.title).toBe('Untitled signal')
  })

  it('reads an added Decision as decided by whoever pressed Add', () => {
    const [decision] = addedSignals({ listed: [listed('s2', MIKY)], signals: [signal('s2', 'decision', 'Notes stay private')], pages: [page] }, { isPerson })
    expect(entryOfAdded(decision!, 'proj')).toMatchObject({ status: 'accepted', decider: MIKY, author: CLAUDE, about: 'proj', word: 'decision' })
  })
})

describe('Risks & questions', () => {
  it('groups what was added by word, and a row opens it', () => {
    const signals = addedSignals({ listed: [listed('s1', MIKY), listed('s2', MIKY)], signals: [signal('s1', 'blocker', 'Sync blocks Friday'), signal('s2', 'concern', 'Export may leak notes')], pages: [page] }, { isPerson })
    const onOpen = vi.fn()
    render(<AddedSignals tab="risks" signals={signals} onOpen={onOpen} nameOf={nameOf} pictureOf={() => undefined} isBot={(k) => k === CLAUDE} />)
    expect(screen.getByRole('region', { name: 'Blockers' }).textContent).toContain('Sync blocks Friday')
    expect(screen.getByRole('region', { name: 'Concerns' }).textContent).toContain('Export may leak notes')
    expect(screen.queryByRole('region', { name: 'Open questions' })).toBeNull()
    fireEvent.click(screen.getByText('Export may leak notes'))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ d: 's2' }))
  })
})

describe('a signal opened beside its tab', () => {
  const draw = (entry: ReturnType<typeof entryOfAdded>, answer?: { onAdd: () => void; onDecline: () => void }) =>
    render(
      <JournalEntryPanel
        entry={entry}
        nameOf={nameOf}
        text={null}
        {...(answer ? { signalAnswer: { busy: false, ...answer } } : {})}
        history={{ open: false, onOpenChange: () => undefined, pending: false, entries: [] }}
        commentCount={0}
        conversation={({ lead }) => <div>{lead}</div>}
        onClose={() => undefined}
      />,
    )

  it('says who marked it and who added it, its words and its page, and no status to pick', async () => {
    const [concern] = addedSignals({ listed: [listed('s1', MIKY)], signals: [signal('s1', 'concern', 'Export may leak notes')], pages: [page] }, { isPerson })
    draw(entryOfAdded(concern!, 'proj'))
    const details = screen.getByRole('region', { name: 'Details' }).textContent ?? ''
    expect(screen.getByText(/Marked by Claude/)).toBeTruthy()
    expect(details).toContain('Added by')
    expect(details).toContain('Miky')
    expect(details).toContain('Call about navigation, 3 Dec')
    // Its page opens in Leaf, at the link Leaf gives it, never at Ship's own /o/ (which lands on Ship's Topics).
    // On its passage: Leaf opens the signal beside the page at `#highlight-<d>` (HIGH-8).
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Call about navigation, 3 Dec' })?.getAttribute('href')).toBe(`${LEAF_URL}#highlight-s1`))
    // Its words are what it says, over its Details, not one of them.
    expect(details).not.toContain('we keep notes private')
    expect(screen.getByText('“we keep notes private … until access lands”')).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('says its words were edited since they were marked, or are no longer on the page, as the page reads now (HIGH-8)', async () => {
    const para = (id: string, text: string) => ({ type: 'paragraph', id, content: [{ type: 'text', text }] })
    const now = (...content: unknown[]) => ({ openUrl: LEAF_URL, slots: { body: { value: serializeBlockDocument({ type: 'doc', content } as BlockDocument), format: 'blocks' } } })
    const [concern] = addedSignals({ listed: [listed('s1', MIKY)], signals: [signal('s1', 'concern', 'Export may leak notes')], pages: [page] }, { isPerson })
    vi.mocked(resolveForeign).mockResolvedValue(now(para('b1', 'we keep notes shared until access lands')) as never)
    draw(entryOfAdded(concern!, 'proj'))
    expect(await screen.findByText('Edited since marked.')).toBeTruthy()
    cleanup()
    vi.mocked(resolveForeign).mockResolvedValue(now(para('b9', 'we keep notes private until access lands')) as never)
    draw(entryOfAdded(concern!, 'proj'))
    expect(await screen.findByText('This passage is no longer on the page.')).toBeTruthy()
    cleanup()
    vi.mocked(resolveForeign).mockResolvedValue(now(para('b1', 'So we keep notes private until access lands.')) as never)
    draw(entryOfAdded(concern!, 'proj'))
    // Once the page's text was read, the quote is drawn in the page's highlight, with no caption.
    await waitFor(() => expect(vi.mocked(resolveForeign).mock.calls.some(([, options]) => (options as { full?: boolean } | undefined)?.full)).toBe(true))
    await act(async () => {})
    expect(screen.queryByText('Edited since marked.')).toBeNull()
    expect(screen.queryByText('This passage is no longer on the page.')).toBeNull()
  })

  it('never shows one signal’s passage state under another from the same page (HIGH-8)', async () => {
    const para = (id: string, text: string) => ({ type: 'paragraph', id, content: [{ type: 'text', text }] })
    vi.mocked(resolveForeign).mockResolvedValue({ openUrl: LEAF_URL, slots: { body: { value: serializeBlockDocument({ type: 'doc', content: [para('b1', 'we keep notes shared until access lands'), para('b2', 'export is off for now')] } as BlockDocument), format: 'blocks' } } } as never)
    const edited: Passage[] = [{ start: 'we keep notes private', end: 'until access lands', blocks: ['b1'] }]
    const asMarked = [{ start: 'export is off for now', blocks: ['b2'] }]
    const { result, rerender } = renderHook(({ passages }) => usePassageStates(page.address, passages), { initialProps: { passages: edited } })
    await waitFor(() => expect(result.current).toEqual(['reworded']))
    rerender({ passages: asMarked })
    expect(result.current).not.toEqual(['reworded'])
    await waitFor(() => expect(result.current).toEqual(['here']))
  })

  it('names a page the reader cannot read as not available, with no link (HIGH-8)', () => {
    const [concern] = addedSignals({ listed: [listed('s1', MIKY)], signals: [signal('s1', 'concern', 'Export may leak notes')], pages: [] }, { isPerson })
    draw(entryOfAdded(concern!, 'proj'))
    const details = screen.getByRole('region', { name: 'Details' }).textContent ?? ''
    expect(details).toContain('Leaf · Page not available')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('names whoever added a Decision once, as the one who decided it', () => {
    const [decision] = addedSignals({ listed: [listed('s2', MIKY)], signals: [signal('s2', 'decision', 'Notes stay private')], pages: [page] }, { isPerson })
    draw(entryOfAdded(decision!, 'proj'))
    expect(screen.getByText(/Decided by Miky · marked by Claude/)).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Details' }).textContent).not.toContain('Added by')
  })

  it('answers a waiting one with Add and Not for this project', () => {
    const waiting = { suggestion: { id: 'sg' }, d: 's1', address: `30852:${CLAUDE}:s1`, team: 'hq', quotes: [{ start: 'we keep notes private' }], word: 'concern', title: 'Export may leak notes', tab: 'risks', markedBy: CLAUDE, markedAt: 1_765_000_000_000, why: 'It is about private notes', by: CLAUDE, at: 1_765_000_050_000 } as unknown as SuggestedSignal
    const onAdd = vi.fn()
    const onDecline = vi.fn()
    draw(entryOfSuggested(waiting, 'proj'), { onAdd, onDecline })
    expect(screen.getByRole('region', { name: 'Details' }).textContent).toContain('It is about private notes')
    // The answer waiting on you sits in the notice, as an entry waiting for your answer has it.
    const notice = within(screen.getByRole('region', { name: 'Notice' }))
    expect(notice.getByText('Waiting for your answer')).toBeTruthy()
    fireEvent.click(notice.getByRole('button', { name: 'Add' }))
    fireEvent.click(notice.getByRole('button', { name: 'Not for this project' }))
    expect(onAdd).toHaveBeenCalledOnce()
    expect(onDecline).toHaveBeenCalledOnce()
  })
})

describe('a To-do the project added, in Scope to decide', () => {
  /** A change naming the To-do: the project's answer, or an issue's entry listing it. */
  const answer = (d: string, status: string, at: number, by = MIKY, team = 'hq') =>
    ev({ pubkey: by, created_at: at, tags: [['a', PROJECT], ['O', 'proj'], ['field', `status:${d}`], ['value', status], ['h', team], ['ts', String(at * 1000)], ['o', d], ['stage', `status:${d}`, 'accepted']] })
  const ISSUE = `30851:${MIKY}:iss1`
  const issueEntry = (d: string, at: number, team = 'hq') =>
    ev({ created_at: at, tags: [['a', ISSUE], ['O', 'iss1'], ['field', `lists:${d}`], ['value', 'true'], ['h', team], ['ts', String(at * 1000)], ['o', d]] })
  const read = (uses: SignedEvent[]) => ({ listed: [listed('t1', MIKY)], signals: [signal('t1', 'todo', 'Ask Katerina')], pages: [page], uses, project: PROJECT })

  it('waits unanswered until the project answers it, then stands where the newest answer puts it', () => {
    expect(addedTodos(addedSignals(read([]), { isPerson }), [], 'proj')).toMatchObject([{ d: 't1', status: 'proposed' }])
    const [later] = addedTodos(addedSignals(read([answer('t1', 'rejected', 1_765_000_200), answer('t1', 'open', 1_765_000_300)]), { isPerson }), [], 'proj')
    expect(later).toMatchObject({ status: 'open', statusBy: MIKY })
  })

  it('comes back unanswered when the answer is older than its newest add', () => {
    const [todo] = addedTodos(addedSignals(read([answer('t1', 'open', 1_765_000_050)]), { isPerson }), [], 'proj')
    expect(todo).toMatchObject({ status: 'proposed' })
  })

  it('waits unanswered when the only answer is filed in another team than the project’s', () => {
    const [todo] = addedTodos(addedSignals(read([answer('t1', 'resolved', 1_765_000_300, MIKY, 'elsewhere')]), { isPerson }), [], 'proj')
    expect(todo).toMatchObject({ status: 'proposed' })
  })

  it('takes no answer from an agent: alone it leaves the To-do waiting, and a newer one keeps a person’s', () => {
    const [alone] = addedTodos(addedSignals(read([answer('t1', 'resolved', 1_765_000_300, CLAUDE)]), { isPerson }), [], 'proj')
    expect(alone).toMatchObject({ status: 'proposed' })
    const [kept] = addedTodos(addedSignals(read([answer('t1', 'open', 1_765_000_300, MIKY), answer('t1', 'rejected', 1_765_000_400, CLAUDE)]), { isPerson }), [], 'proj')
    expect(kept).toMatchObject({ status: 'open' })
  })

  it('leaves Scope to decide while an issue lists it, and comes back once that issue is deleted', () => {
    const signals = addedSignals(read([issueEntry('t1', 1_765_000_400)]), { isPerson })
    expect(addedTodos(signals, [{ addr: ISSUE, folder: 'hq' }], 'proj')).toEqual([])
    expect(addedTodos(signals, [{ addr: ISSUE, folder: 'hq', deleted: { by: MIKY, at: 1 } }], 'proj')).toHaveLength(1)
    // An issue this reader does not hold, or an entry filed outside the issue's team, takes nothing away.
    expect(addedTodos(signals, [], 'proj')).toHaveLength(1)
    expect(addedTodos(addedSignals(read([issueEntry('t1', 1_765_000_400, 'elsewhere')]), { isPerson }), [{ addr: ISSUE, folder: 'hq' }], 'proj')).toHaveLength(1)
  })

  it('stays when an issue in another team lists it, and a newer entry filed elsewhere does not bring it back', () => {
    // Someone in another team lists the To-do on an issue of theirs: the project's Scope to decide is not theirs to empty.
    expect(addedTodos(addedSignals(read([issueEntry('t1', 1_765_000_400, 'elsewhere')]), { isPerson }), [{ addr: ISSUE, folder: 'elsewhere' }], 'proj')).toHaveLength(1)
    const offElsewhere = ev({ created_at: 1_765_000_500, tags: [['a', ISSUE], ['O', 'iss1'], ['field', 'lists:t1'], ['value', 'false'], ['h', 'elsewhere'], ['ts', '1765000500000'], ['o', 't1']] })
    expect(addedTodos(addedSignals(read([issueEntry('t1', 1_765_000_400), offElsewhere]), { isPerson }), [{ addr: ISSUE, folder: 'hq' }], 'proj')).toEqual([])
  })
})

describe('a signal marked on an Artifact (CLAUD-7)', () => {
  // Claude's UX review, saved to Leaf as an Artifact: a named file of Leaf's Artifact type, its signals marked on it.
  const artifactRoot = ev({ kind: 30852, pubkey: CLAUDE, tags: [['d', 'page1'], ['k', 'osnova.artifact'], ['h', 'hq'], ['set', 'title', 'UX review: sharing']] })

  it("names the Artifact on the card's source line with its icon, and a Leaf document with its title alone", () => {
    const artifactPage = { address: `30852:${CLAUDE}:page1`, root: artifactRoot, fields: {}, events: [] } as unknown as FileFields
    const onArtifact = addedSignals({ listed: [listed('s1', MIKY)], signals: [signal('s1', 'question', 'Should sharing outside the team ask first?')], pages: [artifactPage] }, { isPerson })
    const { unmount } = render(<AddedSignals tab="risks" signals={onArtifact} onOpen={() => undefined} nameOf={nameOf} pictureOf={() => undefined} isBot={(k) => k === CLAUDE} />)
    const card = screen.getByLabelText('Should sharing outside the team ask first?')
    expect(card.textContent).toContain('Leaf · UX review: sharing')
    expect(card.querySelector('svg.tabler-icon-file-spark')).not.toBeNull()
    unmount()
    const onDocument = addedSignals({ listed: [listed('s1', MIKY)], signals: [signal('s1', 'question', 'Should sharing outside the team ask first?')], pages: [page] }, { isPerson })
    render(<AddedSignals tab="risks" signals={onDocument} onOpen={() => undefined} nameOf={nameOf} pictureOf={() => undefined} isBot={(k) => k === CLAUDE} />)
    const docCard = screen.getByLabelText('Should sharing outside the team ask first?')
    expect(docCard.textContent).toContain('Leaf · Call about navigation, 3 Dec')
    expect(docCard.querySelector('svg.tabler-icon-file-spark')).toBeNull()
  })
})
