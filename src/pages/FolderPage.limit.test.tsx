/**
 * A team's page past the relay's per-minute limit (SHI-71).
 *
 * 23 Nov, as a test account: a team page opened after the apps had been opened a few times in a minute said "This
 * team could not be read." at once, where Ship's home, issue and Topics pages show loading and then the page. The
 * relay had only said wait (`rate-limited: quota exceeded; retry in 12s`). Now the page keeps loading, reads when the
 * wait is over, and draws the team with its members; anything else the relay refuses still says so at once.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RelayBusyError } from '@estiva-app/protocol'
import { noteRateLimited, resetRelayBudget } from '@/lib/relayBudget'
import { FolderPage } from './FolderPage'

const ME = 'a'.repeat(64)
const ANA = 'b'.repeat(64)

vi.mock('@/api', () => ({ renameFolder: vi.fn(), archiveFolder: vi.fn(), me: 'a'.repeat(64) }))
vi.mock('@/api/useFolders', () => ({ reloadFolders: async () => {} }))
const say = vi.fn()

/** The team's own read and its roster; the rest of `@/api/foreign` is the real one. */
const readFolder = vi.fn()
const readTeamMembers = vi.fn()
vi.mock('@/api/foreign', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/foreign')>()),
  readFolder: (id: string) => readFolder(id),
  readTeamMembers: (id: string) => readTeamMembers(id),
  loadQuery: () => async () => [],
}))
vi.mock('@/api/topics', () => ({
  useTopics: () => ({ me: 'a'.repeat(64), topics: [] }),
  useMuted: () => ({ muted: new Set(), settled: true }),
  useTopicActivity: () => ({ values: undefined }),
  useTopicMembers: () => ({ values: undefined }),
  reloadTopics: async () => {},
}))

const team = (id = 'f1', name = 'Onboarding') => ({ id, name, hasState: true, admins: [ME], source: 'state', files: [] })
const MEMBERS = [
  { pubkey: ME, since: 1 },
  { pubkey: ANA, since: 2 },
]

const QUOTA = 'rate-limited: quota exceeded; retry in 12s'
/** The relay's refusal as a read meets it: the transport records the wait, and the read rejects with the relay's words. */
async function refusedOnQuota(): Promise<never> {
  noteRateLimited(QUOTA)
  throw new Error(`query failed: ${QUOTA}`)
}

/** The server stayed busy through protocol's own quiet retries: the read rejects with protocol's busy error. */
async function busy(): Promise<never> {
  throw new RelayBusyError(503)
}

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const loading = () => document.querySelector('[data-loading="folder"]')
const failed = () => screen.queryByText('This team could not be read.')

function show(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers()
  readFolder.mockReset()
  readTeamMembers.mockReset()
  readTeamMembers.mockResolvedValue([])
})
afterEach(() => {
  show('visible')
  resetRelayBudget()
  vi.useRealTimers()
})

describe('FolderPage — a team whose read failed', () => {
  it('when the signer did not answer says it could not load, and Try again draws the team (PEEKS-26)', async () => {
    readFolder.mockRejectedValueOnce(Object.assign(new Error('Estiva ID did not answer. Try again.'), { name: 'SignerNoAnswer' })).mockResolvedValue(team())
    render(<FolderPage id="f1" say={say} />)
    await pass(0)
    expect(screen.getByText('Could not load. Try again in a moment.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await pass(0)
    expect(screen.getByRole('heading', { name: 'Onboarding' })).toBeInTheDocument()
  })
})

describe('FolderPage — past the per-minute limit a team page waits (SHI-71)', () => {
  it('keeps loading while the relay says wait, then draws the team, and never says it could not be read', async () => {
    readFolder.mockImplementationOnce(refusedOnQuota).mockResolvedValue(team())
    render(<FolderPage id="f1" say={say} />)

    await pass(5_000)
    expect(loading()).not.toBeNull()
    expect(failed()).toBeNull()
    expect(readFolder).toHaveBeenCalledTimes(1)

    // The relay said 12 s and rounds down: asked again a second after.
    await pass(8_100)
    expect(screen.getByRole('heading', { name: 'Onboarding' })).toBeInTheDocument()
    expect(failed()).toBeNull()
    expect(readFolder).toHaveBeenCalledTimes(2)
  })

  it('waits again when the relay says wait a second time', async () => {
    readFolder.mockImplementationOnce(refusedOnQuota).mockImplementationOnce(refusedOnQuota).mockResolvedValue(team())
    render(<FolderPage id="f1" say={say} />)

    await pass(13_100)
    expect(readFolder).toHaveBeenCalledTimes(2)
    expect(loading()).not.toBeNull()
    expect(failed()).toBeNull()

    await pass(13_100)
    expect(screen.getByRole('heading', { name: 'Onboarding' })).toBeInTheDocument()
  })

  it('shows who is in the team once the wait is over, when the members read was refused too', async () => {
    readFolder.mockResolvedValue(team())
    readTeamMembers.mockImplementationOnce(refusedOnQuota).mockResolvedValue(MEMBERS)
    render(<FolderPage id="f1" say={say} />)

    await pass(5_000)
    expect(screen.getByRole('heading', { name: 'Onboarding' })).toBeInTheDocument()
    expect(screen.queryByLabelText('2 members')).toBeNull()

    await pass(8_100)
    expect(screen.getByLabelText('2 members')).toBeInTheDocument()
  })

  it('still says the team could not be read, at once, when the relay refuses for another reason', async () => {
    readFolder.mockImplementation(async () => {
      throw new Error('query failed: restricted: not a channel member')
    })
    render(<FolderPage id="f1" say={say} />)

    await pass(0)
    expect(failed()).not.toBeNull()
    await pass(60_000)
    expect(readFolder).toHaveBeenCalledTimes(1)
  })

  it('does not ask from a hidden tab, and reads when it is shown', async () => {
    readFolder.mockImplementationOnce(refusedOnQuota).mockResolvedValue(team())
    render(<FolderPage id="f1" say={say} />)
    await pass(0)
    show('hidden')

    await pass(60_000)
    expect(readFolder).toHaveBeenCalledTimes(1)
    expect(failed()).toBeNull()

    show('visible')
    await pass(0)
    expect(screen.getByRole('heading', { name: 'Onboarding' })).toBeInTheDocument()
  })

  it('shown again while the relay says wait once more, it waits that out before asking', async () => {
    readFolder.mockImplementationOnce(refusedOnQuota).mockResolvedValue(team())
    render(<FolderPage id="f1" say={say} />)
    await pass(0)
    show('hidden')
    await pass(60_000)

    // Another tab of the same person was refused a moment ago: the wait is shared.
    noteRateLimited('rate-limited: quota exceeded; retry in 20s')
    show('visible')
    await pass(5_000)
    expect(readFolder).toHaveBeenCalledTimes(1)
    expect(loading()).not.toBeNull()

    await pass(16_100)
    expect(screen.getByRole('heading', { name: 'Onboarding' })).toBeInTheDocument()
    expect(readFolder).toHaveBeenCalledTimes(2)
  })

  it('keeps loading while the server says busy, then draws the team with its members, and never says it could not be read (SHIPP-3)', async () => {
    readFolder.mockImplementationOnce(busy).mockImplementationOnce(busy).mockResolvedValue(team())
    readTeamMembers.mockImplementationOnce(busy).mockResolvedValue(MEMBERS)
    render(<FolderPage id="f1" say={say} />)

    await pass(4_000)
    expect(loading()).not.toBeNull()
    expect(failed()).toBeNull()
    expect(readFolder).toHaveBeenCalledTimes(1)

    await pass(10_100)
    expect(screen.getByRole('heading', { name: 'Onboarding' })).toBeInTheDocument()
    expect(screen.getByLabelText('2 members')).toBeInTheDocument()
    expect(failed()).toBeNull()
    expect(readFolder).toHaveBeenCalledTimes(3)
  })

  it('says the server is busy, not that the team could not be read, once it stayed busy for a minute (SHIPP-3)', async () => {
    readFolder.mockImplementation(busy)
    render(<FolderPage id="f1" say={say} />)

    await pass(55_000)
    expect(loading()).not.toBeNull()
    expect(screen.queryByText('Server busy. Try again in a moment.')).toBeNull()

    await pass(10_000)
    expect(screen.getByText('Server busy. Try again in a moment.')).toBeInTheDocument()
    expect(failed()).toBeNull()
    const asked = readFolder.mock.calls.length
    await pass(60_000)
    expect(readFolder).toHaveBeenCalledTimes(asked)
  })

  it('shown again after a long time hidden while the server was busy, it waits the server out again before saying busy (SHIPP-3)', async () => {
    readFolder.mockImplementation(busy)
    render(<FolderPage id="f1" say={say} />)
    await pass(0)
    show('hidden')
    await pass(180_000)
    expect(readFolder).toHaveBeenCalledTimes(1)

    readFolder.mockImplementationOnce(busy).mockResolvedValue(team())
    show('visible')
    await pass(5_100)
    expect(screen.queryByText('Server busy. Try again in a moment.')).toBeNull()
    await pass(5_100)
    expect(screen.getByRole('heading', { name: 'Onboarding' })).toBeInTheDocument()
  })

  it('asks nothing more for a team the person has left, and draws the one they opened', async () => {
    readFolder.mockImplementation(async (id: string) => (id === 'f1' ? refusedOnQuota() : team('f2', 'Design')))
    const page = render(<FolderPage id="f1" say={say} />)
    await pass(1_000)
    page.rerender(<FolderPage id="f2" say={say} />)

    await pass(60_000)
    expect(screen.getByRole('heading', { name: 'Design' })).toBeInTheDocument()
    expect(readFolder.mock.calls.filter(([id]) => id === 'f1')).toHaveLength(1)
  })
})
