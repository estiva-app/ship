import { IconDotsVertical, IconSquareCheck } from '@tabler/icons-react'
import { Button, CollapsibleSection, IconButton, KindIcon, ListSection, ListTable, ListTableRow, Menu, MenuItem, MenuSeparator, MenuSub, MetaText, SectionHeader, type ListTableColumn } from '@estiva-app/ui'
import { EmptyState } from '@/components/ui/EmptyState'
import { agoOrDate } from '@/lib/time'
import { numbered } from './Plan'
import type { Line, Milestone, Place } from './fixtures'

/*
  CONCEPT — Scope to decide as it ships (ScopeToDecide.tsx, SCO-5 to SCO-8), with what this project adds:
  - an issue filed into the project with no milestone, or moved in from another project, waits here beside the To-dos
    (Miky, 18 Nov: "both the rough notes and the issues to sort out, one list"); it is an ordinary issue, and "Scope to
    decide" is where it is listed, not a status;
  - Claude's suggestion can name a milestone, one more group, "Into 4. …", with Accept all as every group has it;
  - Make it an issue asks which milestone; a waiting issue's three answers are into a milestone, to another project, or
    cancelled (Decided, 7 Dec).
  The ⋮ on a waiting line stands in for the buttons of the opened line, which this story does not draw: they are
  today's, with Make it an issue asking which milestone.
*/

/** What a person does with a line: put it where Claude suggested, or somewhere of their own. */
export type Answer = { line: Line; to: Place } | { line: Line; to: 'cancel' }

export interface ScopeProps {
  waiting: Line[]
  later: Line[]
  not: Line[]
  milestones: Milestone[]
  /** Absent where nobody may change the project. */
  onAnswer?: (answers: Answer[]) => void
}

const COLUMNS: ListTableColumn[] = [
  { label: 'Found in', width: 'large' },
  { label: 'Raised', width: 'medium' },
]

const placeKey = (p: Place) => (p.to === 'milestone' ? `m:${p.id}` : p.to === 'project' ? `p:${p.title}` : p.to)

function groupTitle(p: Place, milestones: Milestone[]): string {
  switch (p.to) {
    case 'milestone': {
      const m = milestones.find((x) => x.id === p.id)
      return m ? `Into ${numbered(m, milestones)}` : 'Into a milestone removed since'
    }
    case 'project':
      return `Add to ${p.title}`
    case 'keep':
      return 'Keep for Later'
    case 'turn-down':
      return 'Mark Not doing'
    case 'none':
      return 'No suggestion'
  }
}

/** Grouped by Claude's suggestion, milestones first in the plan's order; a line nobody suggested a place for sits last. */
function groupsOf(lines: Line[], milestones: Milestone[]) {
  const groups = new Map<string, { place: Place; lines: Line[] }>()
  for (const line of lines) {
    const key = placeKey(line.suggestion)
    groups.set(key, { place: line.suggestion, lines: [...(groups.get(key)?.lines ?? []), line] })
  }
  const rank = (p: Place) => (p.to === 'milestone' ? milestones.findIndex((m) => m.id === p.id) : p.to === 'none' ? 1000 : 100)
  return [...groups.values()].sort((a, b) => rank(a.place) - rank(b.place))
}

/** Where it came from: the issue a To-do was found in, or the project an issue was moved in from; none for one filed here. */
function foundCell(line: Line) {
  const from = line.movedFrom ? `From ${line.movedFrom}` : line.foundIn
  return from ? <MetaText tone="muted">{from}</MetaText> : <span />
}

/** The answers that are not Accept: today's, with a milestone named, for a To-do; the three a filed issue has. */
function LineMenu({ line, milestones, onAnswer }: { line: Line; milestones: Milestone[]; onAnswer: NonNullable<ScopeProps['onAnswer']> }) {
  const into = (label: string) => (
    <MenuSub label={label}>
      {milestones.map((m) => (
        <MenuItem key={m.id} label={numbered(m, milestones)} onClick={() => onAnswer([{ line, to: { to: 'milestone', id: m.id } }])} />
      ))}
    </MenuSub>
  )
  return (
    <Menu
      align="right"
      trigger={
        <IconButton variant="muted" tooltip="Answer" aria-label={`Answer “${line.title}”`}>
          <IconDotsVertical size={16} stroke={1.5} />
        </IconButton>
      }
    >
      {line.kind === 'todo' ? (
        <>
          {into('Make it an issue in')}
          <MenuItem label="Make it an issue in another project…" onClick={() => onAnswer([{ line, to: { to: 'project', title: 'another project' } }])} />
          <MenuSeparator />
          <MenuItem label="Keep for Later" onClick={() => onAnswer([{ line, to: { to: 'keep' } }])} />
          <MenuItem label="Not doing" onClick={() => onAnswer([{ line, to: { to: 'turn-down' } }])} />
        </>
      ) : (
        <>
          {into('Into a milestone')}
          <MenuItem label="Move to another project…" onClick={() => onAnswer([{ line, to: { to: 'project', title: 'another project' } }])} />
          <MenuSeparator />
          <MenuItem label="Cancel issue" destructive onClick={() => onAnswer([{ line, to: 'cancel' }])} />
        </>
      )}
    </Menu>
  )
}

/** A suggestion that can still be accepted: none names a milestone removed since it was made (milestone 4's risk). */
const acceptable = (p: Place, milestones: Milestone[]) => p.to !== 'none' && !(p.to === 'milestone' && !milestones.some((m) => m.id === p.id))

function Row({ line, milestones, onAnswer }: { line: Line; milestones: Milestone[]; onAnswer?: ScopeProps['onAnswer'] }) {
  const suggested = acceptable(line.suggestion, milestones)
  return (
    <ListTableRow
      href="#"
      onClick={(e) => e.preventDefault()}
      // An issue reads as an issue already: its kind and its ref before its title. A To-do keeps its own icon.
      label={line.ref ? `${line.ref} · ${line.title}` : line.title}
      icon={line.kind === 'issue' ? <KindIcon kind="issue" size={16} /> : <IconSquareCheck size={16} stroke={1.5} className="text-text-muted" aria-hidden />}
      {...(line.reason ? { description: line.reason } : line.filedBy && !line.movedFrom ? { description: `Filed by ${line.filedBy} with no milestone` } : {})}
      cells={[
        <span key="found">{foundCell(line)}</span>,
        <MetaText key="at" tone="muted">
          {agoOrDate(line.at)}
        </MetaText>,
      ]}
      {...(onAnswer
        ? {
            end: (
              <span className="flex items-center gap-1">
                {suggested && (
                  <Button size="small" variant="primary" onClick={() => onAnswer([{ line, to: line.suggestion }])}>
                    Accept
                  </Button>
                )}
                <LineMenu line={line} milestones={milestones} onAnswer={onAnswer} />
              </span>
            ),
          }
        : {})}
    />
  )
}

export function Scope({ waiting, later, not, milestones, onAnswer }: ScopeProps) {
  if (!waiting.length && !later.length && !not.length) return null
  const groups = groupsOf(waiting, milestones)
  return (
    <div className="flex flex-col gap-6 pt-4" data-scope>
      <ListSection title="Scope to decide" count={waiting.length}>
        {waiting.length ? (
          <div className="flex flex-col gap-4">
            {groups.map((group, i) => {
              const title = groupTitle(group.place, milestones)
              return (
                <div key={placeKey(group.place)} className="flex flex-col gap-1">
                  <SectionHeader
                    title={title}
                    count={group.lines.length}
                    look="quiet"
                    hover="none"
                    {...(onAnswer && acceptable(group.place, milestones) && group.lines.length > 1
                      ? {
                          trailing: (
                            <Button size="small" variant="outlined" onClick={() => onAnswer(group.lines.map((line) => ({ line, to: line.suggestion })))}>
                              Accept all
                            </Button>
                          ),
                        }
                      : {})}
                  />
                  <ListTable aria-label={title} nameLabel="To-do or issue" columns={COLUMNS} headings={i === 0} {...(onAnswer ? { end: true } : {})}>
                    {group.lines.map((line) => (
                      <Row key={line.id} line={line} milestones={milestones} {...(onAnswer ? { onAnswer } : {})} />
                    ))}
                  </ListTable>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="px-2">
            <EmptyState scope="section" message="Nothing to decide." />
          </div>
        )}
      </ListSection>
      {later.length > 0 && (
        <CollapsibleSection title="Later" count={later.length} defaultOpen={false}>
          <ListTable aria-label="Later" nameLabel="To-do" columns={COLUMNS} headings={false}>
            {later.map((line) => (
              <Row key={line.id} line={{ ...line, suggestion: { to: 'none' } }} milestones={milestones} />
            ))}
          </ListTable>
        </CollapsibleSection>
      )}
      {not.length > 0 && (
        <CollapsibleSection title="Not doing" count={not.length} defaultOpen={false}>
          <ListTable aria-label="Not doing" nameLabel="To-do" columns={COLUMNS} headings={false}>
            {not.map((line) => (
              <Row key={line.id} line={{ ...line, suggestion: { to: 'none' } }} milestones={milestones} />
            ))}
          </ListTable>
        </CollapsibleSection>
      )}
    </div>
  )
}
