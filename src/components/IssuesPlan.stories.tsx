import type { Meta, StoryObj } from '@storybook/react-vite'
import { planOf, type Milestone } from '@estiva-app/interop'
import { ISSUES, ISSUE_STATUSES, hrefFor } from '@/fixtures/issues'
import { IssuesPlan } from './IssuesPlan'

const milestone = (id: string, number: number, name: string): Milestone => ({ id, number, name, listed: true, prev: { listed: '', name: '', note: '', order: '' }, prevAt: 0 })
const MILESTONES = [milestone('m1', 1, 'Shared package'), milestone('m2', 2, 'Claude writes the plan'), milestone('m3', 3, 'Miky reads the plan in Ship'), milestone('m4', 4, 'Placing new work')]
// Where each fixture issue sits: 6 and 7 done in 1; 8 cancelled and 2 in progress in 2; 1, 3, 4 in 3; 5 in none.
const IN: Record<string, string | undefined> = { '6': 'm1', '7': 'm1', '8': 'm2', '2': 'm3', '1': 'm3', '3': 'm3', '4': 'm3' }
const closed = (status: string) => status === 'done' || status === 'cancelled'
const planFor = (milestones: Milestone[], into: Record<string, string | undefined>) =>
  planOf(milestones, ISSUES, (issue) => ({ milestone: into[issue.id], since: Number(issue.id), closed: closed(issue.status) }))!

/** A project's Issues tab as its plan (ISSU-3): the issues under its milestones, the one being built marked, finished ones folded, No milestone last. */
const meta = {
  title: 'Issues/IssuesPlan',
  component: IssuesPlan,
  args: { plan: planFor(MILESTONES, IN), statuses: ISSUE_STATUSES, hrefFor, onNew: () => {} },
  parameters: { layout: 'padded' },
} satisfies Meta<typeof IssuesPlan>

export default meta
type Story = StoryObj<typeof meta>

/** Story 1: milestone 1 finished and folded, 2 finished too, 3 being built, 4 empty, No milestone last. */
export const ThePlan: Story = {}

/** Story 4: every milestone finished, none marked as being built. */
export const AllFinished: Story = {
  args: { plan: planFor(MILESTONES.slice(0, 2), { '6': 'm1', '7': 'm1', '8': 'm2' }).filter((group) => group.milestone) },
}

/** Story 11: someone who cannot add an issue here sees the same plan, with no "+". */
export const ReadOnly: Story = { args: { onNew: undefined } }
