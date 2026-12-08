import type { ReactElement } from 'react'
import { act, createEvent, fireEvent, render as renderInto, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { planOf, type Milestone } from '@estiva-app/interop'
import { ToastProvider } from '@/components/ui/Toast'
import { MilestonesSection, type MilestoneEdits } from './MilestonesSection'

// Inside the app's toast, as Ship draws it (App.tsx).
const render = (ui: ReactElement) => renderInto(ui, { wrapper: ToastProvider })

/*
  The project's Milestones section (ISSU-4): what a person sees in it and what each press asks to write. The write
  itself is tested at the wire (api/milestones.wire.test.ts).
*/

const milestone = (id: string, number: number, name: string): Milestone => ({ id, number, name, listed: true, prev: { listed: '', name: '', note: '', order: '' }, prevAt: 0 })
// m1 finished (its one issue done), m2 being built, m3 finished, m4 empty; one issue in no milestone.
const MILESTONES = [milestone('m1', 1, 'Prototype'), milestone('m2', 2, 'Shared package'), milestone('m3', 3, 'Claude writes'), milestone('m4', 4, 'Ship reads')]
const ISSUES = [
  { id: 'a', in: 'm1', closed: true },
  { id: 'b', in: 'm2', closed: false },
  { id: 'c', in: 'm2', closed: true },
  { id: 'd', in: 'm3', closed: true },
  { id: 'e', in: undefined, closed: false },
]
const PLAN = planOf(MILESTONES, ISSUES, (i) => ({ milestone: i.in, since: 0, closed: i.closed }))

const edits = (): MilestoneEdits & { [K in keyof MilestoneEdits]: ReturnType<typeof vi.fn> } => ({
  onAdd: vi.fn(async () => true),
  onEdit: vi.fn(async () => true),
  onMove: vi.fn(async () => true),
  onRemove: vi.fn(async () => true),
  onRestore: vi.fn(async () => true),
})
const rows = () => screen.getAllByRole('listitem').map((li) => li.textContent)
const menuOf = (title: string) => fireEvent.click(screen.getByRole('button', { name: `More options for ${title}` }))

describe("a project's Milestones section", () => {
  it('lists the open milestones in the plan’s order with how far each is, the finished ones folded, No milestone last', () => {
    render(<MilestonesSection milestones={MILESTONES} plan={PLAN} edits={edits()} />)
    expect(rows()).toEqual(['2. Shared package50% of 2', '4. Ship readsNo issues', 'No milestone1 issue'])
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 completed' }))
    expect(rows()).toEqual(['1. Prototype100% of 1', '2. Shared package50% of 2', '3. Claude writes100% of 1', '4. Ship readsNo issues', 'No milestone1 issue'])
  })

  it('moves among the milestones as shown: with the finished ones folded, Move up steps past them, and the top one is first', async () => {
    const e = edits()
    render(<MilestonesSection milestones={MILESTONES} plan={PLAN} edits={e} />)
    menuOf('4. Ship reads')
    await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: /Move up/ })))
    // Just before "Shared package", whatever is folded above it: after "Prototype".
    expect(e.onMove).toHaveBeenCalledWith('m4', 'm1')
    // It shows in its new place at once, before the plan is read back.
    expect(rows().slice(0, 2)).toEqual(['2. Ship readsNo issues', '3. Shared package50% of 2'])
    menuOf('2. Ship reads')
    expect(screen.getByRole('menuitem', { name: /Move up/ })).toHaveAttribute('aria-disabled', 'true')
  })

  it('moves a dragged milestone to where it is dropped: on a row, just before it; on No milestone, last', async () => {
    const e = edits()
    render(<MilestonesSection milestones={MILESTONES} plan={PLAN} edits={e} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 completed' }))
    const held = new Map<string, string>()
    const data = { get types() { return [...held.keys()] }, setData: (type: string, value: string) => held.set(type, value), getData: (type: string) => held.get(type) ?? '', effectAllowed: '', dropEffect: '' }
    const row = (title: string) => screen.getAllByRole('listitem').find((li) => li.textContent?.startsWith(title))!
    fireEvent.dragStart(row('4. Ship reads'), { dataTransfer: data })
    fireEvent.dragOver(row('2. Shared package'), { dataTransfer: data })
    await act(async () => fireEvent.drop(row('2. Shared package'), { dataTransfer: data }))
    expect(e.onMove).toHaveBeenLastCalledWith('m4', 'm1')
    fireEvent.dragStart(row('1. Prototype'), { dataTransfer: data })
    fireEvent.dragOver(row('No milestone'), { dataTransfer: data })
    await act(async () => fireEvent.drop(row('No milestone'), { dataTransfer: data }))
    expect(e.onMove).toHaveBeenLastCalledWith('m1', 'm3')
  })

  it('puts a milestone dropped on a row’s lower half just after it, and moves nothing when it is dropped on itself', async () => {
    const e = edits()
    render(<MilestonesSection milestones={MILESTONES} plan={PLAN} edits={e} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 completed' }))
    const held = new Map<string, string>()
    const data = { get types() { return [...held.keys()] }, setData: (type: string, value: string) => held.set(type, value), getData: (type: string) => held.get(type) ?? '', effectAllowed: '', dropEffect: '' }
    const row = (title: string) => screen.getAllByRole('listitem').find((li) => li.textContent?.startsWith(title))!
    const drop = async (from: string, on: string, clientY: number) => {
      const target = row(on)
      target.getBoundingClientRect = () => ({ top: 100, height: 32, bottom: 132, left: 0, right: 200, width: 200, x: 0, y: 100, toJSON: () => ({}) })
      // jsdom has no DragEvent, so the pointer's height is set on the event by hand.
      const at = (event: Event) => Object.defineProperty(event, 'clientY', { value: clientY })
      fireEvent.dragStart(row(from), { dataTransfer: data })
      fireEvent(target, at(createEvent.dragOver(target, { dataTransfer: data })))
      await act(async () => fireEvent(target, at(createEvent.drop(target, { dataTransfer: data }))))
    }
    // Down by one: Prototype on Shared package's lower half lands after it, before Claude writes.
    await drop('1. Prototype', '2. Shared package', 125)
    expect(e.onMove).toHaveBeenLastCalledWith('m1', 'm2')
    e.onMove.mockClear()
    await drop('4. Ship reads', '4. Ship reads', 105)
    await drop('4. Ship reads', '4. Ship reads', 125)
    expect(e.onMove).not.toHaveBeenCalled()
  })

  it('puts a moved milestone back where it was when the move is refused', async () => {
    const e = edits()
    e.onMove.mockResolvedValue(false)
    render(<MilestonesSection milestones={MILESTONES} plan={PLAN} edits={e} />)
    menuOf('2. Shared package')
    await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: /Move down/ })))
    expect(e.onMove).toHaveBeenCalledWith('m2', 'm4')
    expect(rows().slice(0, 2)).toEqual(['2. Shared package50% of 2', '4. Ship readsNo issues'])
  })

  it('asks once before removing one, saying its issues move to No milestone', async () => {
    const e = edits()
    render(<MilestonesSection milestones={MILESTONES} plan={PLAN} edits={e} />)
    menuOf('2. Shared package')
    fireEvent.click(screen.getByRole('menuitem', { name: /Remove/ }))
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('Remove “2. Shared package”?')
    expect(dialog).toHaveTextContent('Its 2 issues move to No milestone.')
    expect(e.onRemove).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' })))
    expect(e.onRemove).toHaveBeenCalledWith('m2')
  })

  it('after a removal, Undo in the toast puts that milestone back (ISSU-9)', async () => {
    const e = edits()
    render(<MilestonesSection milestones={MILESTONES} plan={PLAN} edits={e} />)
    menuOf('2. Shared package')
    fireEvent.click(screen.getByRole('menuitem', { name: /Remove/ }))
    await act(async () => fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' })))
    expect(screen.getByText('Removed “Shared package”')).toBeInTheDocument()
    expect(e.onRestore).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Undo' })))
    expect(e.onRestore).toHaveBeenCalledWith('m2')
  })

  it('removes an empty milestone without asking, and offers Undo (Miky, 8 Dec)', async () => {
    const e = edits()
    render(<MilestonesSection milestones={MILESTONES} plan={PLAN} edits={e} />)
    menuOf('4. Ship reads')
    await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' })))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(e.onRemove).toHaveBeenCalledWith('m4')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Undo' })))
    expect(e.onRestore).toHaveBeenCalledWith('m4')
  })

  it('says nothing was removed when the removal was refused: no toast, no Undo', async () => {
    const e = edits()
    e.onRemove.mockResolvedValue(false)
    render(<MilestonesSection milestones={MILESTONES} plan={PLAN} edits={e} />)
    menuOf('4. Ship reads')
    await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' })))
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('adds one by its name and note', async () => {
    const e = edits()
    render(<MilestonesSection milestones={MILESTONES} plan={PLAN} edits={e} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add milestone' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Name/ }), { target: { value: '  Ship it ' } })
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Note/ }), { target: { value: 'Miky reads it' } })
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Add milestone' })))
    expect(e.onAdd).toHaveBeenCalledWith('Ship it', 'Miky reads it')
  })

  it('offers no add, menu or drag where nothing is written (an archived project)', () => {
    render(<MilestonesSection milestones={MILESTONES} plan={PLAN} />)
    expect(screen.queryByRole('button', { name: 'Add milestone' })).toBeNull()
    expect(screen.queryByRole('button', { name: /More options/ })).toBeNull()
    expect(screen.getAllByRole('listitem').some((li) => li.getAttribute('draggable') === 'true')).toBe(false)
  })

  it('says how to start a plan when a project has no milestones, and only that there are none where nothing is written', () => {
    const { unmount } = render(<MilestonesSection milestones={[]} plan={undefined} edits={edits()} />)
    expect(screen.getByText('No milestones yet. + adds the first.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add milestone' })).toBeInTheDocument()
    unmount()
    render(<MilestonesSection milestones={[]} plan={undefined} />)
    expect(screen.getByText('No milestones.')).toBeInTheDocument()
  })
})
