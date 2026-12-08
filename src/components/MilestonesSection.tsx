import { useState } from 'react'
import { IconCircleCheck, IconCircleDashed, IconDotsVertical, IconFlag3, IconGripVertical, IconPlus } from '@tabler/icons-react'
import { Button, EmptyState, IconButton, Menu, MenuItem, MenuSeparator, MetaText, SectionHeader, SortableRows } from '@estiva-app/ui'
import type { Milestone, PlanGroup } from '@estiva-app/interop'
import { MilestoneDialog, RemoveMilestoneDialog } from '@/components/MilestoneDialogs'
import { useToast } from '@/components/ui/Toast'

/** What the section writes; each answers whether it went through (a refusal is said by the caller). */
export interface MilestoneEdits {
  onAdd: (name: string, note: string) => Promise<boolean>
  onEdit: (id: string, name: string, note: string) => Promise<boolean>
  /** Its new place: just after `after`, or first (`null`). */
  onMove: (id: string, after: string | null) => Promise<boolean>
  onRemove: (id: string) => Promise<boolean>
  /** Put a removed one back where it was, with its issues (the toast's Undo, ISSU-9). */
  onRestore: (id: string) => Promise<boolean>
}

export interface MilestonesSectionProps {
  /** The project's milestones in the plan's order (`Project.milestones`); empty for none. */
  milestones: readonly Milestone[]
  /** The project's plan (interop's `planOf`): each milestone's issues and how far it is, No milestone last when it holds any. */
  plan: readonly PlanGroup<unknown>[] | undefined
  /** Absent where nothing is written (an archived or deleted project): no "+", no ⋯, no drag. */
  edits?: MilestoneEdits
}

type Dialog = { kind: 'add' } | { kind: 'edit'; milestone: Milestone } | { kind: 'remove'; milestone: Milestone; title: string; issues: number }

/**
 * A project's Milestones section, first in its Overview column (ISSU-4; Miky, 7 Dec: where milestones are added and
 * managed, as Linear has it): each milestone in the plan's order with how far it is ("67% of 12"), the completed ones
 * behind "Show N completed", No milestone last with its count. "+" adds one, last; its ⋯ has Edit…, Move up, Move down
 * and Remove…; a row is dragged by its grip to a new place, with the kit's SortableRows as Peek's topic Files are
 * (TOPI-5, ISSU-8). Moves count over the
 * milestones as shown: with the completed ones folded, a move steps past them.
 * A removal is followed by a toast with Undo, which puts it back where it was with its issues (ISSU-9). One with issues
 * asks first; an empty one is removed at once, the Undo its safety net (Miky, 8 Dec, at ISSU-9's kickoff).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-milestone-is-a-property-of-its-project-and-an-issue-names-the-one-it-is-in.md
 */
export function MilestonesSection({ milestones, plan, edits }: MilestonesSectionProps) {
  const [showDone, setShowDone] = useState(false)
  const { showToast } = useToast()
  // Removed (the write went through): the toast names it, and its Undo puts it back.
  const remove = async (m: Milestone) => {
    if (!edits) return false
    const ok = await edits.onRemove(m.id)
    if (ok) showToast({ label: `Removed “${m.name}”`, type: 'success', actionLabel: 'Undo', onAction: () => void edits.onRestore(m.id) })
    return ok
  }
  const [dialog, setDialog] = useState<Dialog>()
  // A move shows at once, in the order it asked for, until the plan read back says otherwise (or it was refused).
  const signature = milestones.map((m) => `${m.id}:${m.order ?? ''}`).join(',')
  const [moved, setMoved] = useState<{ base: string; ids: string[] }>()
  const ids = moved?.base === signature ? moved.ids : milestones.map((m) => m.id)
  const byId = new Map(milestones.map((m) => [m.id, m]))
  const order = ids.map((id) => byId.get(id)).filter((m): m is Milestone => !!m)
  const groupOf = new Map(plan?.filter((g) => g.milestone).map((g) => [g.milestone!.id, g]))
  const none = plan?.find((g) => !g.milestone)?.issues.length ?? 0
  const finished = (m: Milestone) => groupOf.get(m.id)?.state === 'finished'
  const completed = order.filter(finished)
  const shown = order.filter((m) => showDone || !finished(m))

  const move = (id: string, after: string | null) => {
    if (!edits) return
    const rest = ids.filter((x) => x !== id)
    const next = [...rest]
    next.splice(after === null ? 0 : rest.indexOf(after) + 1, 0, id)
    if (next.join() === ids.join()) return
    setMoved({ base: signature, ids: next })
    void edits.onMove(id, after).then((ok) => {
      if (!ok) setMoved(undefined)
    })
  }
  // Just before `target` in the whole order, whatever is folded between: after the one before it there, or first.
  const before = (id: string, target: Milestone) => {
    const rest = ids.filter((x) => x !== id)
    const at = rest.indexOf(target.id)
    move(id, at > 0 ? rest[at - 1]! : null)
  }
  // A drop among the rows shown: just before the row after it, or last (on No milestone). The part never calls this for
  // a drop where the milestone already is, nor for anything dragged from elsewhere.
  const dropped = (id: string, next: string | null) => {
    const target = next === null ? undefined : byId.get(next)
    if (target) before(id, target)
    else move(id, ids.filter((x) => x !== id).at(-1) ?? null)
  }

  return (
    <section className="mx-2 mt-4 flex flex-col gap-1" aria-label="Milestones" data-milestones>
      <SectionHeader
        title="Milestones"
        {...(milestones.length ? { count: milestones.length } : {})}
        hover="none"
        {...(edits ? { actions: [{ icon: <IconPlus size={16} stroke={1.5} />, tooltip: 'Add milestone', onClick: () => setDialog({ kind: 'add' }) }], showActions: 'always' as const } : {})}
      />
      {milestones.length === 0 ? (
        <EmptyState scope="section" message={edits ? 'No milestones yet. + adds the first.' : 'No milestones.'} />
      ) : (
        <>
          {completed.length > 0 && (
            <div className="px-1">
              <Button variant="muted" size="small" onClick={() => setShowDone((s) => !s)}>
                {showDone ? `Hide ${completed.length} completed` : `Show ${completed.length} completed`}
              </Button>
            </div>
          )}
          <SortableRows
            as="ul"
            aria-label="Milestones"
            items={shown}
            keyOf={(m) => m.id}
            enabled={!!edits}
            onMove={(id, place) => dropped(id, place.before)}
            renderRow={(m, { index }) => {
              const group = groupOf.get(m.id)
              const count = group?.issues.length ?? 0
              const pct = count ? Math.round(((group?.closed ?? 0) / count) * 100) : 0
              // Its number in the whole plan, as the Issues tab numbers it, folded ones counted.
              const title = `${order.indexOf(m) + 1}. ${m.name}`
              return (
                <div className="group/row flex h-8 items-center gap-2 rounded-md px-1 hover:bg-bg-hover" data-milestone-row={m.id}>
                  {edits && <IconGripVertical size={14} stroke={1.5} aria-hidden className="shrink-0 cursor-grab text-text-muted opacity-0 group-hover/row:opacity-100" />}
                  {finished(m) ? <IconCircleCheck size={16} stroke={1.5} className="shrink-0 text-success-default" /> : <IconFlag3 size={16} stroke={1.5} className="shrink-0 text-text-secondary" />}
                  <span className="min-w-0 flex-1 truncate text-body-2 text-text-primary">{title}</span>
                  <MetaText tone="muted">{count ? `${pct}% of ${count}` : 'No issues'}</MetaText>
                  {edits && (
                    <Menu
                      align="right"
                      trigger={
                        <IconButton variant="muted" tooltip="More" aria-label={`More options for ${title}`}>
                          <IconDotsVertical size={16} stroke={1.5} />
                        </IconButton>
                      }
                    >
                      <MenuItem label="Edit…" onClick={() => setDialog({ kind: 'edit', milestone: m })} />
                      <MenuItem label="Move up" disabledReason={index === 0 ? 'It is first' : undefined} onClick={() => before(m.id, shown[index - 1]!)} />
                      <MenuItem label="Move down" disabledReason={index === shown.length - 1 ? 'It is last' : undefined} onClick={() => move(m.id, shown[index + 1]!.id)} />
                      <MenuSeparator />
                      {count ? (
                        <MenuItem label="Remove…" destructive onClick={() => setDialog({ kind: 'remove', milestone: m, title, issues: count })} />
                      ) : (
                        <MenuItem label="Remove" destructive onClick={() => void remove(m)} />
                      )}
                    </Menu>
                  )}
                </div>
              )
            }}
            // Last, the default: how many issues are in no milestone. A drop here puts the milestone last.
            end={
              <div className="flex h-8 items-center gap-2 px-1" data-milestone-row="none">
                {edits && <span className="w-3.5 shrink-0" aria-hidden />}
                <IconCircleDashed size={16} stroke={1.5} className="shrink-0 text-text-muted" />
                <span className="min-w-0 flex-1 truncate text-body-2 text-text-secondary">No milestone</span>
                <MetaText tone="muted">{none === 1 ? '1 issue' : `${none} issues`}</MetaText>
                {edits && <span className="w-8 shrink-0" aria-hidden />}
              </div>
            }
          />
        </>
      )}
      {edits && dialog?.kind === 'add' && <MilestoneDialog onSave={edits.onAdd} onClose={() => setDialog(undefined)} />}
      {edits && dialog?.kind === 'edit' && (
        <MilestoneDialog milestone={dialog.milestone} onSave={(name, note) => edits.onEdit(dialog.milestone.id, name, note)} onClose={() => setDialog(undefined)} />
      )}
      {edits && dialog?.kind === 'remove' && (
        <RemoveMilestoneDialog title={dialog.title} issues={dialog.issues} onRemove={() => remove(dialog.milestone)} onClose={() => setDialog(undefined)} />
      )}
    </section>
  )
}
