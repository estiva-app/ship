import { useState, type DragEvent } from 'react'
import { IconCircleCheck, IconFlag3, IconGripVertical, IconPlus } from '@tabler/icons-react'
import { Button, Chip, MenuItem, MenuSeparator, ProgressRing, SectionHeader } from '@estiva-app/ui'
import { cn } from '@/lib/cn'
import type { StatusEntry } from '@/lib/issues'
import type { IssueRowData } from '@/components/IssueRow'
import { IssuesTableFrame, IssuesTableIssue } from '@/components/IssuesTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { SkeletonBar } from '@/components/ui/Skeleton'
import type { Milestone, PlanIssue } from './fixtures'

/*
  CONCEPT — a project's Issues tab grouped by its milestones (project "Issues grouped by milestone in Ship", ISS-11).
  Today's table, its columns and its rows, with a bar per milestone in the plan's order: its number and name, how far
  it is, "Building now" on the first one with unfinished work, "+" for a new issue in it, and its ⋯ (Edit, Move up,
  Move down, Remove). A bar is dragged by its handle to a new place (Miky, 7 Dec, at kickoff: "like linear.app, drag
  and drop + menu"). A finished milestone starts folded. Ideas from the November stories (BuildPlan.tsx): the filled
  bar, the flag that turns into a tick, Building now.
*/

const FINISHED = new Set(['done', 'cancelled'])

/** Finished: it has issues and every one is done or cancelled. Worked out, never set (Decided, 7 Dec). */
export const finished = (issues: PlanIssue[]) => issues.length > 0 && issues.every((i) => FINISHED.has(i.status))

/** The one being built: the first in the order with unfinished work. */
export const buildingNow = (milestones: Milestone[], issues: PlanIssue[]) => milestones.find((m) => issues.some((i) => i.milestone === m.id && !FINISHED.has(i.status)))?.id

/** Its number comes from its place in the order, so a reorder renumbers and touches no issue. */
export const numbered = (m: Milestone, milestones: Milestone[]) => `${milestones.indexOf(m) + 1}. ${m.name}`

/** Inside a milestone: open issues first, in the order they were put in; done ones after (Decided, 7 Dec). */
const ordered = (issues: PlanIssue[]) => [...issues.filter((i) => !FINISHED.has(i.status)), ...issues.filter((i) => FINISHED.has(i.status))]

export interface PlanEdits {
  /** "+" on a bar: the new-issue dialog, with this milestone picked. */
  onNew: (milestone: string) => void
  /** Edit…: its name and note. */
  onEdit: (milestone: Milestone) => void
  /** Remove…: Ship says first where its issues go. */
  onRemove: (milestone: Milestone) => void
  /** Move up, Move down, or a drop: its new place in the order. */
  onMove: (id: string, to: number) => void
  onAdd: () => void
}

export interface PlanProps {
  milestones: Milestone[]
  /** The project's issues that are in one of its milestones; the rest wait in Scope to decide. */
  issues: PlanIssue[]
  /** The issues are read after the project, which carries the milestones: the bars come first, their rows after. */
  read?: 'ready' | 'loading' | 'error'
  onRetry?: () => void
  statuses: StatusEntry[]
  hrefFor: (issue: IssueRowData) => string
  /** Absent where nobody may change the project: no "+", no ⋯, no handle, no Add milestone. */
  edits?: PlanEdits
}

export function Plan({ milestones, issues, read = 'ready', onRetry, statuses, hrefFor, edits }: PlanProps) {
  const [dragging, setDragging] = useState<string>()
  const [over, setOver] = useState<number>()
  const now = buildingNow(milestones, issues)
  const drop = (to: number) => {
    if (dragging && edits) {
      const from = milestones.findIndex((m) => m.id === dragging)
      edits.onMove(dragging, from < to ? to - 1 : to)
    }
    setDragging(undefined)
    setOver(undefined)
  }
  if (read === 'error')
    return (
      <div className="pt-4">
        <EmptyState scope="section" message="The issues didn’t load." {...(onRetry ? { action: { label: 'Try again', onClick: onRetry } } : {})} />
      </div>
    )
  return (
    <div className="flex flex-col items-start gap-2">
      <IssuesTableFrame className="w-full">
        {milestones.map((m, index) => (
          <MilestoneBody
            key={m.id}
            m={m}
            index={index}
            milestones={milestones}
            issues={issues.filter((i) => i.milestone === m.id)}
            loading={read === 'loading'}
            now={m.id === now}
            statuses={statuses}
            hrefFor={hrefFor}
            {...(edits ? { edits } : {})}
            dropHere={dragging !== undefined && over === index && dragging !== m.id}
            drag={{
              start: () => setDragging(m.id),
              end: () => (setDragging(undefined), setOver(undefined)),
              over: (e) => {
                if (!dragging) return
                e.preventDefault()
                setOver(index)
              },
              drop: () => drop(index),
            }}
          />
        ))}
        {/* A drop after the last bar: the end of the order. */}
        {dragging && (
          <tbody
            onDragOver={(e) => {
              e.preventDefault()
              setOver(milestones.length)
            }}
            onDrop={() => drop(milestones.length)}
          >
            <tr>
              <td colSpan={6} className="h-4 px-2">
                {over === milestones.length && <div className="h-0.5 rounded-full bg-accent-primary" />}
              </td>
            </tr>
          </tbody>
        )}
      </IssuesTableFrame>
      {edits && (
        <Button variant="muted" size="small" leadingIcon={<IconPlus size={16} stroke={1.5} />} onClick={edits.onAdd}>
          Add milestone
        </Button>
      )}
    </div>
  )
}

function MilestoneBody({
  m,
  index,
  milestones,
  issues,
  loading,
  now,
  statuses,
  hrefFor,
  edits,
  dropHere,
  drag,
}: {
  m: Milestone
  index: number
  milestones: Milestone[]
  issues: PlanIssue[]
  loading: boolean
  now: boolean
  statuses: StatusEntry[]
  hrefFor: (issue: IssueRowData) => string
  edits?: PlanEdits
  dropHere: boolean
  drag: { start: () => void; end: () => void; over: (e: DragEvent) => void; drop: () => void }
}) {
  const done = issues.filter((i) => FINISHED.has(i.status)).length
  const isFinished = finished(issues)
  // A finished milestone starts folded; the rest open (Decided, 7 Dec: "finished ones fold away").
  const [open, setOpen] = useState(!isFinished)
  const title = numbered(m, milestones)
  return (
    <tbody data-milestone={m.id} onDragOver={drag.over} onDrop={drag.drop}>
      {dropHere && (
        <tr aria-hidden>
          <td colSpan={6} className="px-2 pt-1">
            <div className="h-0.5 rounded-full bg-accent-primary" />
          </td>
        </tr>
      )}
      <tr className="group/bar border-b border-border-subtle" draggable={!!edits} onDragStart={drag.start} onDragEnd={drag.end}>
        <td colSpan={6} className="p-1">
          <div className="flex h-9 items-center rounded-md bg-bg-surface pl-1">
            {edits && (
              <IconGripVertical
                size={16}
                stroke={1.5}
                aria-hidden
                className="shrink-0 cursor-grab text-text-muted opacity-0 transition-opacity group-hover/bar:opacity-100"
              />
            )}
            <SectionHeader
              title={title}
              icon={isFinished ? <IconCircleCheck size={16} stroke={1.5} className="text-success-default" /> : <IconFlag3 size={16} stroke={1.5} />}
              chevron
              isExpanded={open}
              onToggle={() => setOpen((o) => !o)}
              hover="none"
              look="row"
              trailing={
                loading ? undefined : (
                  <span className={cn('flex items-center gap-3', !edits && 'mr-2')}>
                    {now && <Chip type="brand" label="Building now" />}
                    <ProgressRing done={done} total={issues.length} />
                  </span>
                )
              }
              {...(edits
                ? {
                    actions: [{ icon: <IconPlus size={16} stroke={1.5} />, tooltip: 'New issue in this milestone', onClick: () => edits.onNew(m.id) }],
                    menu: (
                      <>
                        <MenuItem label="Edit…" description="Its name and note" onClick={() => edits.onEdit(m)} />
                        <MenuItem label="Move up" disabledReason={index === 0 ? 'It is first' : undefined} onClick={() => edits.onMove(m.id, index - 1)} />
                        <MenuItem label="Move down" disabledReason={index === milestones.length - 1 ? 'It is last' : undefined} onClick={() => edits.onMove(m.id, index + 1)} />
                        <MenuSeparator />
                        <MenuItem label="Remove…" destructive onClick={() => edits.onRemove(m)} />
                      </>
                    ),
                    menuLabel: `More options for ${title}`,
                    showActions: 'always' as const,
                  }
                : {})}
              className="min-w-0 flex-1"
            />
          </div>
        </td>
      </tr>
      {open &&
        (loading ? (
          [0, 1].map((n) => (
            <tr key={n} className="border-b border-border-subtle">
              <td colSpan={6} className="h-10 px-3">
                <SkeletonBar className="h-3 w-1/2" />
              </td>
            </tr>
          ))
        ) : issues.length ? (
          ordered(issues).map((issue) => <IssuesTableIssue key={issue.addr} issue={issue} statuses={statuses} hrefFor={hrefFor} />)
        ) : (
          <tr className="border-b border-border-subtle">
            <td colSpan={6} className="h-10 px-3">
              <EmptyState scope="section" message={edits ? 'No issues yet. “+” files one into it.' : 'No issues yet.'} />
            </td>
          </tr>
        ))}
    </tbody>
  )
}
