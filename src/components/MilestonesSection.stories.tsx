import type { Meta, StoryObj } from '@storybook/react-vite'
import { planOf, type Milestone } from '@estiva-app/interop'
import { ISSUES } from '@/fixtures/issues'
import { ToastProvider } from '@/components/ui/Toast'
import { MilestonesSection } from './MilestonesSection'

const milestone = (id: string, number: number, name: string, note?: string): Milestone => ({ id, number, name, ...(note ? { note } : {}), listed: true, prev: { listed: '', name: '', note: '', order: '' }, prevAt: 0 })
const MILESTONES = [
  milestone('m1', 1, 'Shared package', 'Every app and Claude read a project’s milestones.'),
  milestone('m2', 2, 'Claude writes the plan'),
  milestone('m3', 3, 'Miky reads the plan in Ship'),
  milestone('m4', 4, 'Placing new work'),
]
// Where each fixture issue sits: 6 and 7 done in 1; 8 cancelled and 2 in progress in 2; 1, 3, 4 in 3; 5 in none.
const IN: Record<string, string | undefined> = { '6': 'm1', '7': 'm1', '8': 'm2', '2': 'm2', '1': 'm3', '3': 'm3', '4': 'm3' }
const PLAN = planOf(MILESTONES, ISSUES, (issue) => ({ milestone: IN[issue.id], since: Number(issue.id), closed: issue.status === 'done' || issue.status === 'cancelled' }))
const wait = async () => true

/** A project's Milestones section, first in its Overview column (ISSU-4; the approved prototype's stories 1, 7–9). */
const meta = {
  title: 'Projects/MilestonesSection',
  component: MilestonesSection,
  args: { milestones: MILESTONES, plan: PLAN, edits: { onAdd: wait, onEdit: wait, onMove: wait, onRemove: wait, onRestore: wait } },
  parameters: { layout: 'padded' },
  decorators: [(Story) => <ToastProvider><div className="w-96">{Story()}</div></ToastProvider>],
} satisfies Meta<typeof MilestonesSection>

export default meta
type Story = StoryObj<typeof meta>

/** Milestone 1 finished and folded behind "Show 1 completed"; "+" adds, ⋯ edits, moves and removes, a row drags by its grip. */
export const Milestones: Story = {}

/** A project with no milestones yet: its issues are one list, and "+" adds the first. */
export const NoneYet: Story = { args: { milestones: [], plan: undefined } }

/** An archived project: the same plan, read-only. */
export const ReadOnly: Story = { args: { edits: undefined } }
