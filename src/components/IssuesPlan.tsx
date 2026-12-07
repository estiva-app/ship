import { useState } from 'react'
import { IconCircleCheck, IconCircleDashed, IconFlag3, IconPlus } from '@tabler/icons-react'
import { Chip, ProgressRing, SectionHeader } from '@estiva-app/ui'
import type { PlanGroup } from '@estiva-app/interop'
import type { StatusEntry } from '@/lib/issues'
import type { IssueRowData } from '@/components/IssueRow'
import { IssuesTableFrame, IssuesTableIssue, type IssuesTableRow } from '@/components/IssuesTable'
import { EmptyState } from '@/components/ui/EmptyState'

/*
  A project's Issues tab as its plan (ISSU-3, from the approved prototype ISS-11, story 1): today's table, its
  columns and rows, with a bar per milestone in the plan's order: its number and name, how far it is, "Building
  now" on the first one with unfinished work, and "+" for a new issue in it. A finished milestone starts folded.
  Issues in no milestone are grouped last, under No milestone (Miky, 7 Dec, on the prototype). The grouping is
  interop's `planOf`, the rule Claude's `ship show` prints by.
*/

export interface IssuesPlanProps {
  /** The plan, as interop's `planOf` groups the project's listed issues. */
  plan: PlanGroup<IssuesTableRow>[]
  statuses: StatusEntry[]
  hrefFor: (issue: IssueRowData) => string
  /** "+" on a bar: New issue, filed into that milestone (`''`: none). Absent where Add issue is: nothing is added there. */
  onNew?: (milestone: string) => void
}

/** The Issues tab's table grouped under the project's milestones, No milestone last. */
export function IssuesPlan({ plan, statuses, hrefFor, onNew }: IssuesPlanProps) {
  return (
    // A size container: each bar is as wide as the box, not the table, so it stays in view while the table scrolls sideways.
    <div className="w-full" style={{ containerType: 'inline-size' }}>
    <IssuesTableFrame className="w-full">
      {plan.map((group) => (
        <Group key={group.milestone?.id ?? ''} group={group} statuses={statuses} hrefFor={hrefFor} {...(onNew ? { onNew } : {})} />
      ))}
    </IssuesTableFrame>
    </div>
  )
}

function Group({ group, statuses, hrefFor, onNew }: { group: PlanGroup<IssuesTableRow> } & Omit<IssuesPlanProps, 'plan'>) {
  const { milestone, issues, closed, state } = group
  const id = milestone?.id ?? ''
  const title = milestone ? `${milestone.number}. ${milestone.name}` : 'No milestone'
  // A finished milestone starts folded; the rest open ("finished ones fold away").
  const [open, setOpen] = useState(state !== 'finished')
  return (
    <tbody data-milestone={id || 'none'}>
      <tr className="border-b border-border-subtle">
        <td colSpan={6} className="p-1">
          {/* Pinned to the box's visible width: a table wider than its box (the Comments open) kept the bar's
              Building now, progress and "+" off to the right, out of sight. */}
          <div className="sticky left-1 flex h-9 w-[calc(100cqw-0.5rem)] items-center rounded-md bg-bg-surface px-1">
            <SectionHeader
              title={title}
              icon={!milestone ? <IconCircleDashed size={16} stroke={1.5} /> : state === 'finished' ? <IconCircleCheck size={16} stroke={1.5} className="text-success-default" /> : <IconFlag3 size={16} stroke={1.5} />}
              chevron
              isExpanded={open}
              onToggle={() => setOpen((o) => !o)}
              hover="none"
              look="row"
              {...(!milestone ? { count: issues.length } : {})}
              trailing={
                milestone ? (
                  <span className="flex items-center gap-3">
                    {state === 'building' && <Chip type="brand" label="Building now" />}
                    <ProgressRing done={closed} total={issues.length} />
                  </span>
                ) : undefined
              }
              {...(onNew ? { actions: [{ icon: <IconPlus size={16} stroke={1.5} />, tooltip: milestone ? 'New issue in this milestone' : 'New issue', onClick: () => onNew(id) }], showActions: 'always' as const } : {})}
              className="min-w-0 flex-1"
            />
          </div>
        </td>
      </tr>
      {open &&
        (issues.length ? (
          issues.map((issue) => <IssuesTableIssue key={issue.addr} issue={issue} statuses={statuses} hrefFor={hrefFor} />)
        ) : (
          <tr className="border-b border-border-subtle">
            <td colSpan={6} className="h-10 px-3">
              <EmptyState scope="section" message="No issues yet." />
            </td>
          </tr>
        ))}
    </tbody>
  )
}
