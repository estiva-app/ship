/**
 * A team's topic and an initiative are the same kind of file; only the team's own list says which is which. The
 * sidebar's read, on every page, names every topic a team marks. Once it lands, a link in the text and a row in Ctrl+K
 * draw # for such a topic, whether or not you are in it, and ◎ for an initiative (PEE-127; Katerina, 19 Dec).
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReferenceCandidate } from '@estiva-app/conversation'
import type { YourTopicsRead } from '@estiva-app/interop'
import { addrToNaddr } from '@estiva-app/protocol'
import { AppShell, ToastProvider } from '@estiva-app/ui'
import { useKeptLauncher } from '@estiva-app/launcher'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/* The sidebar's read, answered when a test says, and what the search finds. */
const relay = vi.hoisted(() => ({ land: undefined as ((read: unknown) => void) | undefined, hits: [] as unknown[] }))
vi.mock('./foreign', async (original) => ({
  ...(await original<typeof import('./foreign')>()),
  readSidebarTopics: vi.fn((_: unknown, from?: string) => (from === 'copy' ? Promise.reject(new Error('no copy')) : new Promise((resolve) => (relay.land = resolve)))),
  searchFiles: vi.fn(async () => relay.hits),
}))

import { MessageChip, MessageRow } from '@/components/ui/MessageLinks'
import { captureOpenFile } from '@/launcher/openFile'
import { ShipLauncher } from '@/launcher/ShipLauncher'
import type { ForeignObject } from './foreign'
import { resetTopicsForTests, useYourTopics } from './topics'

const OWNER = 'b'.repeat(64)
const BUGS = `30840:${OWNER}:11111111-1111-4111-8111-111111111111`
const LAUNCH = `30840:${OWNER}:22222222-2222-4222-8222-222222222222`
const uriOf = (address: string) => `nostr:${addrToNaddr(address, [])}`
const file = (address: string, title: string) =>
  ({ ref: address, address, kind: 30840, noun: 'initiative', eventId: 'e', widget: 'card', appName: 'Peek', slots: { title: { value: title } }, meta: [], actions: [], comments: [], viaRecommendation: true }) as unknown as ForeignObject

/** The sidebar, which reads your topics on every page but the topics' own. */
function Sidebar() {
  useYourTopics(true)
  return null
}
/** You are in no topic, and a team marks #Bugs as its own. */
const topicsLand = () => act(async () => relay.land!({ me: 'm', topics: [], at: new Map(), muted: undefined, spaces: new Set([BUGS]) } as unknown as YourTopicsRead))
/** The mark drawn in here, as a person tells them apart. */
const markIn = (element: Element | undefined) => (element?.querySelector('.tabler-icon-hash') ? '#' : element?.querySelector('.tabler-icon-target') ? '◎' : 'neither')

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {}
})
beforeEach(() => {
  resetTopicsForTests()
  relay.hits = []
})
afterEach(cleanup)

describe('a topic a team marks as its own, that you are not in', () => {
  it('wears # in a link already on the page when the topics land, loaded or loading; an initiative keeps ◎', async () => {
    render(
      <ToastProvider>
        <Sidebar />
        <p data-testid="chip"><MessageChip uri={uriOf(BUGS)} object={file(BUGS, 'Bugs')} /></p>
        <div data-testid="row"><MessageRow uri={uriOf(BUGS)} object={file(BUGS, 'Bugs')} /></div>
        <p data-testid="loading"><MessageChip uri={uriOf(BUGS)} object={undefined} /></p>
        <p data-testid="initiative"><MessageChip uri={uriOf(LAUNCH)} object={file(LAUNCH, 'Launch')} /></p>
      </ToastProvider>,
    )
    await topicsLand()
    expect(Object.fromEntries(['chip', 'row', 'loading', 'initiative'].map((id) => [id, markIn(screen.getByTestId(id))]))).toEqual({ chip: '#', row: '#', loading: '#', initiative: '◎' })
  })

  it('says a topic, not an initiative, when its link names one that is gone', async () => {
    render(
      <ToastProvider>
        <Sidebar />
        <div data-testid="bugs"><MessageRow uri={uriOf(BUGS)} object={null} /></div>
        <div data-testid="launch"><MessageRow uri={uriOf(LAUNCH)} object={null} /></div>
      </ToastProvider>,
    )
    await topicsLand()
    expect(screen.getByTestId('bugs').textContent).toMatch(/topic/i)
    expect(screen.getByTestId('launch').textContent).toMatch(/initiative/i)
  })

  it('wears # among Ctrl+K’s results, where an initiative wears ◎', async () => {
    const hit = (address: string, title: string) => ({ type: 'topic', kind: 30840, id: address, uri: uriOf(address), title, caption: '', tier: 2 }) as unknown as ReferenceCandidate
    relay.hits = [hit(BUGS, 'Bugs in the plan'), hit(LAUNCH, 'Launch plan')]
    function Box() {
      const kept = useKeptLauncher(captureOpenFile, (box) => <ShipLauncher {...box} people={[]} say={() => {}} />)
      return <ToastProvider><AppShell nav={<Sidebar />} onSearch={kept.toggle} searchPlaceholder="Search Ship...">{null}</AppShell>{kept.launcher}</ToastProvider>
    }
    render(<Box />)
    act(() => void fireEvent.keyDown(document, { key: 'k', ctrlKey: true }))
    const field = await waitFor(() => document.querySelector('[data-command-palette-field]') ?? expect.fail('no box'))
    fireEvent.change(field, { target: { value: 'plan' } })
    const row = (title: string) => screen.queryAllByRole('option').find((option) => option.textContent?.includes(title))
    await waitFor(() => expect(row('Launch plan')).toBeTruthy(), { timeout: 3000 })
    await topicsLand()
    expect([markIn(row('Bugs in the plan')), markIn(row('Launch plan'))]).toEqual(['#', '◎'])
  })
})
