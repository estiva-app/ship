import { useState } from 'react'
import { IconCircleCheck, IconCircleDashed, IconDotsVertical, IconFlag3, IconGripVertical, IconPlus } from '@tabler/icons-react'
import { Button, Chip, IconButton, Menu, MenuItem, MenuSeparator, MetaText, ProgressRing, SectionHeader } from '@estiva-app/ui'
import type { StatusEntry } from '@/lib/issues'
import type { IssueRowData } from '@/components/IssueRow'
import { IssuesTableFrame, IssuesTableIssue } from '@/components/IssuesTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { SkeletonBar } from '@/components/ui/Skeleton'
import type { Milestone, PlanIssue } from './fixtures'

/*
  CONCEPT — a project's Issues tab grouped by its milestones (project "Issues grouped by milestone in Ship", ISS-11).
  Today's table, its columns and its rows, with a bar per milestone in the plan's order: its number and name, how far
  it is, "Building now" on the first one with unfinished work, and "+" for a new issue in it. A finished milestone
  starts folded. Issues with no milestone are grouped last, under No milestone, where a new issue lands (Miky, 7 Dec,
  on the prototype). Milestones are added and managed in the Milestones section of the side column, as Linear has it
  (Miky, 7 Dec): Edit, Move up, Move down, Remove, and a row dragged to a new place ("drag and drop + menu", kickoff).
  Ideas from the November stories (BuildPlan.tsx): the filled bar, the flag that turns into a tick, Building now.
*/

const FINISHED = new Set(['done', 'cancelled'])

/** Finished: it has issues and every one is done or cancelled. Worked out, never set (Decided, 7 Dec). */
export const finished = (issues: PlanIssue[]) => issues.length > 0 && issues.every((i) => FINISHED.has(i.status))

/** The one being built: the first in the order with unfinished work. */
export const buildingNow = (milestones: Milestone[], issues: PlanIssue[]) => milestones.find((m) => issues.some((i) => i.milestone === m.id && !FINISHED.has(i.status)))?.id

/** Its number comes from its place in the order, so a reorder renumbers and touches no issue. */
export const numbered = (m: Milestone, milestones: Milestone[]) => `${milestones.indexOf(m) + 1}. ${m.name}`

/** Inside a group: open issues first, in the order they were put in; done ones after (Decided, 7 Dec). */
const ordered = (issues: PlanIssue[]) => [...issues.filter((i) => !FINISHED.has(i.status)), ...issues.filter((i) => FINISHED.has(i.status))]

export interface PlanProps {
  milestones: Milestone[]
  /** All the project's issues; those whose milestone is not on the list are under No milestone. */
  issues: PlanIssue[]
  /** The issues are read after the project, which carries the milestones: the bars come first, their rows after. */
  read?: 'ready' | 'loading' | 'error'
  onRetry?: () => void
  statuses: StatusEntry[]
  hrefFor: (issue: IssueRowData) => string
  /** "+" on a bar: New issue, filed into that milestone (`''`: none). Absent where nobody may add one. */
  onNew?: (milestone: string) => void
}

export function Plan({ milestones, issues, read = 'ready', onRetry, statuses, hrefFor, onNew }: PlanProps) {
  if (read === 'error')
    return (
      <div className="pt-4">
        <EmptyState scope="section" message="The issues didn’t load." {...(onRetry ? { action: { label: 'Try again', onClick: onRetry } } : {})} />
      </div>
    )
  const now = buildingNow(milestones, issues)
  const placed = new Set(milestones.map((m) => m.id))
  const none = issues.filter((i) => !placed.has(i.milestone))
  const common = { loading: read === 'loading', statuses, hrefFor, ...(onNew ? { onNew } : {}) }
  return (
    <IssuesTableFrame className="w-full">
      {milestones.map((m) => (
        <Group key={m.id} id={m.id} title={numbered(m, milestones)} issues={issues.filter((i) => i.milestone === m.id)} now={m.id === now} {...common} />
      ))}
      {/* The default: a new issue, a removed milestone's issues and one moved in from another project land here. */}
      {none.length > 0 && <Group id="" title="No milestone" issues={none} now={false} {...common} />}
    </IssuesTableFrame>
  )
}

function Group({ id, title, issues, now, loading, statuses, hrefFor, onNew }: { id: string; title: string; issues: PlanIssue[]; now: boolean; loading: boolean; statuses: StatusEntry[]; hrefFor: (issue: IssueRowData) => string; onNew?: (milestone: string) => void }) {
  const done = issues.filter((i) => FINISHED.has(i.status)).length
  const isFinished = id !== '' && finished(issues)
  // A finished milestone starts folded; the rest open (Decided, 7 Dec: "finished ones fold away").
  const [open, setOpen] = useState(!isFinished)
  return (
    <tbody data-milestone={id || 'none'}>
      <tr className="border-b border-border-subtle">
        <td colSpan={6} className="p-1">
          <div className="flex h-9 items-center rounded-md bg-bg-surface px-1">
            <SectionHeader
              title={title}
              icon={id === '' ? <IconCircleDashed size={16} stroke={1.5} /> : isFinished ? <IconCircleCheck size={16} stroke={1.5} className="text-success-default" /> : <IconFlag3 size={16} stroke={1.5} />}
              chevron
              isExpanded={open}
              onToggle={() => setOpen((o) => !o)}
              hover="none"
              look="row"
              {...(id === '' ? { count: issues.length } : {})}
              trailing={
                loading || id === '' ? undefined : (
                  <span className="flex items-center gap-3">
                    {now && <Chip type="brand" label="Building now" />}
                    <ProgressRing done={done} total={issues.length} />
                  </span>
                )
              }
              {...(onNew ? { actions: [{ icon: <IconPlus size={16} stroke={1.5} />, tooltip: id ? 'New issue in this milestone' : 'New issue', onClick: () => onNew(id) }], showActions: 'always' as const } : {})}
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
              <EmptyState scope="section" message="No issues yet." />
            </td>
          </tr>
        ))}
    </tbody>
  )
}

export interface MilestoneEdits {
  onAdd: () => void
  /** Edit…: its name and note. */
  onEdit: (milestone: Milestone) => void
  /** Remove…: Ship says first where its issues go. */
  onRemove: (milestone: Milestone) => void
  /** Move up, Move down, or a drop: its new place in the order. */
  onMove: (id: string, to: number) => void
}

/**
 * The Milestones section, first in the project's side column (Miky, 7 Dec: "the place to manage and add milestones",
 * after Linear's): each milestone in the order, how far it is as "67% of 12", its ⋯; the completed ones hidden behind
 * one line; No milestone last, with its count. "+" adds one; a row is dragged by its handle to a new place.
 */
export function MilestonesSection({ milestones, issues, edits }: { milestones: Milestone[]; issues: PlanIssue[]; edits?: MilestoneEdits }) {
  const [showDone, setShowDone] = useState(false)
  const [dragging, setDragging] = useState<string>()
  const [over, setOver] = useState<number>()
  const placed = new Set(milestones.map((m) => m.id))
  const none = issues.filter((i) => !placed.has(i.milestone)).length
  const completed = milestones.filter((m) => finished(issues.filter((i) => i.milestone === m.id)))
  const drop = (to: number) => {
    if (dragging && edits) {
      const from = milestones.findIndex((m) => m.id === dragging)
      edits.onMove(dragging, from < to ? to - 1 : to)
    }
    setDragging(undefined)
    setOver(undefined)
  }
  return (
    <section className="mx-2 mt-4 flex flex-col gap-1" aria-label="Milestones" data-milestones>
      <SectionHeader
        title="Milestones"
        {...(milestones.length ? { count: milestones.length } : {})}
        hover="none"
        {...(edits ? { actions: [{ icon: <IconPlus size={16} stroke={1.5} />, tooltip: 'Add milestone', onClick: edits.onAdd }], showActions: 'always' as const } : {})}
      />
      {milestones.length === 0 ? (
        <EmptyState scope="section" message="No milestones. The issues are listed as one list." />
      ) : (
        <>
          {completed.length > 0 && (
            <div className="px-1">
              <Button variant="muted" size="small" onClick={() => setShowDone((s) => !s)}>
                {showDone ? `Hide ${completed.length} completed` : `Show ${completed.length} completed`}
              </Button>
            </div>
          )}
          <ul className="flex flex-col">
            {milestones.map((m, index) => {
              const own = issues.filter((i) => i.milestone === m.id)
              const isFinished = completed.includes(m)
              if (isFinished && !showDone) return null
              const pct = own.length ? Math.round((own.filter((i) => FINISHED.has(i.status)).length / own.length) * 100) : 0
              const title = numbered(m, milestones)
              return [
                over === index && dragging && dragging !== m.id ? <li key={`drop-${m.id}`} aria-hidden className="mx-1 h-0.5 rounded-full bg-accent-primary" /> : null,
                <li
                  key={m.id}
                  draggable={!!edits}
                  onDragStart={() => setDragging(m.id)}
                  onDragEnd={() => (setDragging(undefined), setOver(undefined))}
                  onDragOver={(e) => {
                    if (!dragging) return
                    e.preventDefault()
                    setOver(index)
                  }}
                  onDrop={() => drop(index)}
                  className="group/row flex h-8 items-center gap-2 rounded-md px-1 hover:bg-bg-hover"
                  data-milestone-row={m.id}
                >
                  {edits && <IconGripVertical size={14} stroke={1.5} aria-hidden className="shrink-0 cursor-grab text-text-muted opacity-0 group-hover/row:opacity-100" />}
                  {isFinished ? <IconCircleCheck size={16} stroke={1.5} className="shrink-0 text-success-default" /> : <IconFlag3 size={16} stroke={1.5} className="shrink-0 text-text-secondary" />}
                  <span className="min-w-0 flex-1 truncate text-body-2 text-text-primary">{title}</span>
                  <MetaText tone="muted">{own.length ? `${pct}% of ${own.length}` : 'No issues'}</MetaText>
                  {edits && (
                    <Menu
                      align="right"
                      trigger={
                        <IconButton variant="muted" tooltip="More" aria-label={`More options for ${title}`}>
                          <IconDotsVertical size={16} stroke={1.5} />
                        </IconButton>
                      }
                    >
                      <MenuItem label="Edit…" description="Its name and note" onClick={() => edits.onEdit(m)} />
                      <MenuItem label="Move up" disabledReason={index === 0 ? 'It is first' : undefined} onClick={() => edits.onMove(m.id, index - 1)} />
                      <MenuItem label="Move down" disabledReason={index === milestones.length - 1 ? 'It is last' : undefined} onClick={() => edits.onMove(m.id, index + 1)} />
                      <MenuSeparator />
                      <MenuItem label="Remove…" destructive onClick={() => edits.onRemove(m)} />
                    </Menu>
                  )}
                </li>,
              ]
            })}
            {/* Last, the default: how many issues are in no milestone. */}
            {over === milestones.length && dragging && <li aria-hidden className="mx-1 h-0.5 rounded-full bg-accent-primary" />}
            <li
              className="flex h-8 items-center gap-2 px-1"
              data-milestone-row="none"
              // A drop here puts the milestone last.
              onDragOver={(e) => {
                if (!dragging) return
                e.preventDefault()
                setOver(milestones.length)
              }}
              onDrop={() => drop(milestones.length)}
            >
              {edits && <span className="w-3.5 shrink-0" aria-hidden />}
              <IconCircleDashed size={16} stroke={1.5} className="shrink-0 text-text-muted" />
              <span className="min-w-0 flex-1 truncate text-body-2 text-text-secondary">No milestone</span>
              <MetaText tone="muted">{none === 1 ? '1 issue' : `${none} issues`}</MetaText>
              {edits && <span className="w-8 shrink-0" aria-hidden />}
            </li>
          </ul>
        </>
      )}
    </section>
  )
}
