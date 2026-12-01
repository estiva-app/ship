/**
 * Answering the Journal as a person sees it (THE-27): Accept and ✕ on an entry that waits and only there, who set a
 * status and when, and a replaced decision linked both ways.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JournalEntry } from '@/api/useJournal'
import { EntryNotice, EntryStanding, JournalEntryPanel } from './JournalEntryColumn'
import { ProjectJournal } from './JournalList'

const CLAUDE = 'c'.repeat(64)
const MIKY = 'd'.repeat(64)
const KATERINA = 'e'.repeat(64)
const names: Record<string, string> = { [CLAUDE]: 'Claude', [MIKY]: 'Miky', [KATERINA]: 'Katerina' }
const PEOPLE = [
  { value: MIKY, name: 'Miky' },
  { value: KATERINA, name: 'Katerina' },
]
const nameOf = (key: string) => names[key] ?? key
const entry = (d: string, status: string, title: string, more: Partial<JournalEntry> = {}): JournalEntry => ({
  address: `30852:${CLAUDE}:${d}`,
  d,
  author: CLAUDE,
  team: 'a78e60b1-a41f-48c9-bcb0-6ceacdee8c69',
  word: 'decision',
  title,
  status,
  about: '636ba7cd-9100-42cd-94c6-793eda3eb2fc',
  why: '',
  createdAt: 1_795_970_000,
  ...more,
})
const WAITS = entry('1', 'proposed', 'Keep 5 min in OPT-3')
const DECIDED = entry('2', 'accepted', 'One type, its word a field', { statusBy: MIKY, statusAt: Math.floor(Date.now() / 1000) - 60 })

afterEach(cleanup)

describe('Accept and ✕ in the Journal', () => {
  it('only the entry that waits offers them, and Accept answers yes for that entry', () => {
    const onAnswer = vi.fn()
    render(<ProjectJournal read={{ state: 'ready', entries: [WAITS, DECIDED] }} isNew={() => false} onOpen={vi.fn()} nameOf={nameOf} onAnswer={onAnswer} />)
    const [waiting, decided] = within(screen.getByRole('list', { name: 'Journal' })).getAllByRole('listitem')
    expect(within(decided).queryByRole('button', { name: 'Accept' })).toBeNull()
    fireEvent.click(within(waiting).getByRole('button', { name: 'Accept' }))
    expect(onAnswer).toHaveBeenCalledWith(WAITS, true)
    fireEvent.click(within(waiting).getByRole('button', { name: 'Turn down' }))
    expect(onAnswer).toHaveBeenLastCalledWith(WAITS, false)
  })

  it('where nobody may write, an entry that waits says Proposed and offers no answer', () => {
    render(<ProjectJournal read={{ state: 'ready', entries: [WAITS] }} isNew={() => false} onOpen={vi.fn()} nameOf={nameOf} />)
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull()
    expect(screen.getByText('Proposed')).toBeTruthy()
  })
})

/** Where an opened entry stands, as its panel draws it: its pickers and lines, then its notice in a section of its own. */
const Standing = (props: Parameters<typeof EntryStanding>[0]) => (
  <>
    <EntryStanding {...props} />
    <EntryNotice {...props} />
  </>
)

/** The opened entry as its panel draws it, its comments left out: where its facts sit, under Details. */
const Panel = ({ entry: e, entries, hrefOf }: { entry: JournalEntry; entries: JournalEntry[]; hrefOf?: (entry: JournalEntry) => string }) => (
  <JournalEntryPanel
    entry={e}
    entries={entries}
    {...(hrefOf ? { hrefOf } : {})}
    nameOf={nameOf}
    text={null}
    history={{ open: false, onOpenChange: () => undefined, pending: false, entries: [] }}
    commentCount={0}
    conversation={({ lead }) => <div>{lead}</div>}
    onClose={() => undefined}
  />
)

describe('an opened entry’s standing', () => {
  it('says who accepted it and when, as a row under Details beside its why', () => {
    render(<Panel entry={DECIDED} entries={[DECIDED]} />)
    const details = within(screen.getByRole('region', { name: 'Details' }))
    expect(details.getByText('Accepted')).toBeTruthy()
    expect(details.getByText(/^Miky · /)).toBeTruthy()
  })

  it('a replaced decision links what replaced it, and the newer one links what it replaces', () => {
    const newer = entry('3', 'accepted', 'Main and All')
    const old = entry('4', 'superseded', 'One search box', { replacement: '3', statusBy: MIKY, statusAt: 1_795_970_100 })
    const hrefOf = (e: JournalEntry) => `/journal/${e.d}`
    render(<Standing entry={old} entries={[newer, old]} hrefOf={hrefOf} nameOf={nameOf} />)
    expect(screen.getByRole('link', { name: 'Main and All' }).getAttribute('href')).toBe('/journal/3')
    expect(screen.getByText(/^Superseded by Miky/)).toBeTruthy()
    cleanup()
    render(<Panel entry={newer} entries={[newer, old]} hrefOf={hrefOf} />)
    const details = within(screen.getByRole('region', { name: 'Details' }))
    expect(details.getByText('Replaces')).toBeTruthy()
    expect(details.getByRole('link', { name: 'One search box' }).getAttribute('href')).toBe('/journal/4')
  })

  it('a replaced decision offers Undo, which makes it accepted again and so drops what replaced it', () => {
    const setStatus = vi.fn()
    const newer = entry('3', 'accepted', 'Main and All')
    const old = entry('4', 'superseded', 'One search box', { replacement: '3', statusBy: MIKY, statusAt: 1_795_970_100 })
    render(<Standing entry={old} entries={[newer, old]} actions={{ setStatus }} nameOf={nameOf} />)
    expect(screen.getByText(/^Replaced by/).textContent).toContain('Main and All')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(setStatus).toHaveBeenCalledWith(old, 'accepted')
  })

  it('marking a decision Superseded asks which decision replaced it, and writes both together', async () => {
    const setStatus = vi.fn()
    const newer = entry('3', 'accepted', 'Main and All')
    const waiting = entry('5', 'proposed', 'Not yet answered')
    render(<Standing entry={DECIDED} entries={[DECIDED, newer, waiting]} actions={{ setStatus }} nameOf={nameOf} />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Status' }))
    await userEvent.click(await screen.findByRole('option', { name: /Superseded/ }))
    expect(setStatus).not.toHaveBeenCalled()
    await userEvent.click(await screen.findByRole('combobox', { name: 'Replaced by which decision?' }))
    expect(screen.queryByRole('option', { name: 'Not yet answered' })).toBeNull()
    await userEvent.click(await screen.findByRole('option', { name: 'Main and All' }))
    expect(setStatus).toHaveBeenCalledWith(DECIDED, 'superseded', '3')
  })

  it('a turned-down entry says who turned it down, and Undo puts it back to waiting for an answer', () => {
    const setStatus = vi.fn()
    const rejected = entry('6', 'rejected', 'A save that fails shows the relay’s own message', { statusBy: MIKY, statusAt: Math.floor(Date.now() / 1000) - 60 })
    render(<Standing entry={rejected} entries={[rejected]} actions={{ setStatus }} nameOf={nameOf} />)
    expect(screen.getByText(/^By Miky/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(setStatus).toHaveBeenCalledWith(rejected, 'proposed')
  })

  it('someone who may not change a decision still reads its status and who decided', () => {
    render(<EntryStanding entry={{ ...DECIDED, decider: MIKY }} entries={[DECIDED]} nameOf={nameOf} />)
    expect(screen.getByText('Accepted')).toBeTruthy()
    expect(screen.getByText('Miky')).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  describe('Superseded is always listed on a decision, shut with why while it cannot be chosen (Katerina, 1 December)', () => {
    /** The status list, opened, and its Superseded row: `undefined` when the list leaves it out. */
    async function supersededRow(user: ReturnType<typeof userEvent.setup>) {
      await user.click(screen.getByRole('combobox', { name: 'Status' }))
      await screen.findByRole('listbox')
      return screen.getAllByRole('option').find((option) => option.textContent?.includes('Superseded'))
    }

    it('an accepted decision with no other accepted decision in the project: shut, saying so, and picking it does nothing', async () => {
      const user = userEvent.setup()
      const setStatus = vi.fn()
      render(<EntryStanding entry={DECIDED} entries={[DECIDED, WAITS]} actions={{ setStatus }} nameOf={nameOf} />)
      const row = await supersededRow(user)
      expect(row?.getAttribute('aria-disabled')).toBe('true')
      await user.hover(row!)
      expect((await screen.findByRole('tooltip')).textContent).toBe('No other accepted decision in this project yet.')
      await user.click(row!)
      expect(setStatus).not.toHaveBeenCalled()
      expect(screen.queryByRole('combobox', { name: 'Replaced by which decision?' })).toBeNull()
    })

    it('opened from an issue, where the Journal is the entries about it, the reason names the issue', async () => {
      const user = userEvent.setup()
      render(<EntryStanding entry={DECIDED} entries={[DECIDED]} actions={{ setStatus: vi.fn() }} nameOf={nameOf} journalOf="issue" />)
      const row = await supersededRow(user)
      expect(row?.getAttribute('aria-disabled')).toBe('true')
      await user.hover(row!)
      expect((await screen.findByRole('tooltip')).textContent).toBe('No other accepted decision about this issue yet.')
    })

    it('a rejected decision: shut, only an accepted one can be superseded, even with another to name', async () => {
      const user = userEvent.setup()
      const turnedDown = entry('6', 'rejected', 'Two search boxes', { statusBy: MIKY, statusAt: 1_795_970_100 })
      render(<EntryStanding entry={turnedDown} entries={[turnedDown, DECIDED]} actions={{ setStatus: vi.fn() }} nameOf={nameOf} />)
      const row = await supersededRow(user)
      expect(row?.getAttribute('aria-disabled')).toBe('true')
      await user.hover(row!)
      expect((await screen.findByRole('tooltip')).textContent).toBe('Only an accepted decision can be superseded.')
    })
  })

  it('a decision its own writer accepted names nobody under Details; one accepted by someone else does', () => {
    render(<Panel entry={{ ...DECIDED, statusBy: CLAUDE }} entries={[DECIDED]} />)
    expect(screen.queryByRole('region', { name: 'Details' })).toBeNull()
  })

  it('the person a decision names can say who really decided, even while it waits (THE-26)', async () => {
    const setDecider = vi.fn()
    const named = { ...WAITS, decider: MIKY }
    render(<Standing entry={named} entries={[named]} actions={{ setStatus: vi.fn(), setDecider }} nameOf={nameOf} people={PEOPLE} />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Decided by' }))
    await userEvent.click(await screen.findByRole('option', { name: /Katerina/ }))
    expect(setDecider).toHaveBeenCalledWith(named, KATERINA)
  })

  it('an Update names no decider, so it offers none to change', () => {
    const update = { ...DECIDED, word: 'update' as const }
    render(<Standing entry={update} entries={[update]} actions={{ setStatus: vi.fn(), setDecider: vi.fn() }} nameOf={nameOf} people={PEOPLE} />)
    expect(screen.queryByRole('combobox', { name: 'Decided by' })).toBeNull()
    expect(screen.getByRole('combobox', { name: 'Status' })).toBeTruthy()
  })

  it('an entry that waits offers Accept and ✕ to whoever may write, and nothing to change yet', () => {
    const setStatus = vi.fn()
    render(<Standing entry={WAITS} entries={[WAITS]} actions={{ setStatus }} nameOf={nameOf} />)
    fireEvent.click(screen.getByRole('button', { name: 'Turn down' }))
    expect(setStatus).toHaveBeenCalledWith(WAITS, 'rejected')
  })
})
