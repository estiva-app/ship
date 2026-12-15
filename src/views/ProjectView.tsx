import { IconBox, IconLayoutKanban, IconTable } from '@tabler/icons-react'
import type { ContentFormat, Imeta } from '@estiva-app/protocol'
import type { Answer, Picks } from '@/components/conversations/shared'
import { useState, type ReactNode } from 'react'
import type { Editor } from '@tiptap/react'
import { navigateTo } from '@/router'
import { useOpenFile } from '@/launcher/openFile'
import { Chip, PageHeader, TabRow, TeamChip } from '@estiva-app/ui'
import { Breadcrumb } from '@/components/ui/Breadcrumb'
import { ScrollArea } from '@/components/ui/ScrollArea'
import { href, linkTo, type ProjectTab } from '@/router'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Tabs } from '@/components/ui/Tabs'
import type { StatusEntry } from '@/lib/issues'
import { Board } from '@/components/Board'
import type { ThreadData, UnreadByThread } from '@/components/ConversationThread'
import type { ActivityItem } from '@/components/Activity'
import type { HistoryEntry } from '@/components/History'
import type { IssueRowData } from '@/components/IssueRow'
import { IssuesTable, type IssuesTableRow } from '@/components/IssuesTable'
import { IssuesPlan } from '@/components/IssuesPlan'
import type { PlanGroup } from '@estiva-app/interop'
import { ProjectFields, type ProjectFieldsProps } from '@/components/PageFields'
import { PageActions, type PageActionsProps } from '@/components/PageActions'
import { OverviewPanel, type OverviewPanelProps } from '@/components/OverviewPanel'
import { LiveHeader, type LiveHeaderProps } from '@/components/editing/LiveHeader'
import { ThreadList } from '@/components/conversations/ThreadList'
import { useBlockComment } from '@/components/conversations/useBlockComment'
import { Centred } from '@/components/layout/ReadingColumn'
import type { RelatedState } from '@/api/useRelated'

/**
 * One project, in tabs (Katerina, 29 September, shaped like Linear's):
 *
 * - **Overview** — the title, its fields and the description, always editable, in one centred 768px column.
 * - **Issues** — the issues, full width, because the board has a column per status, with Table / Board at the right
 *   end of the tab row.
 *
 * "Add issue" is on Overview and Issues, not on the Journal. No details column (ONE-6, step 4b): the fields are a row under the summary, the
 * actions the header's ⋯. Beside the page on both tabs, one at a time, its comments (step 4c) or its Overview (step
 * 4d: Activity, the conversations elsewhere that name it; its History; what is placed under it, "Related"), each shown
 * or hidden from the header; the Activity tab went into the Overview (Katerina, 2 November). The open tab and the
 * Table / Board toggle are in the URL (`?tab=issues`, `?view=board`), so the caller owns them.
 */
export interface ProjectViewProps {
  crumbs: { projectsHref: string; title: string }
  /** The team it is in (`placedIn`): the one chip after the trail (Katerina, 18 November, D7). Absent: in no team, or not read yet. */
  team?: { id: string; name: string }
  header: {
    title: string
    /** The one-line summary under the title (SPEC §6.12); absent when it has none. */
    summary?: string
    description: string
    descriptionFormat: ContentFormat
    nameOf?: (pubkey: string) => string
    archived: boolean
    onRename: (v: string) => Promise<boolean> | boolean
    /** Save the summary: `true`, or the words for why it was refused. Empty clears it. */
    onSummarize?: (v: string) => Promise<true | string>
    onDescribe: LiveHeaderProps['onDescribe']
    merges?: boolean
    textPending?: boolean
    onMention?: LiveHeaderProps['onMention']
    /** Who saved the description last, by name, when it was not you (LTX-3). */
    descriptionBy?: string | null
  }
  /** "Add issue", at the right end of the tab row; none on an archived project, so no button. */
  onAddIssue?: () => void
  /** The open tab — in the URL. */
  tab: ProjectTab
  onTab: (tab: ProjectTab) => void
  view: 'table' | 'board'
  onView: (view: 'table' | 'board') => void
  issues: IssuesTableRow[]
  /** The list view grouped under the project's milestones (ISSU-3); absent for a project with none, which lists flat. The Board is unchanged. */
  plan?: PlanGroup<IssuesTableRow>[]
  /** "+" on a milestone's bar: Add issue, filed into it (`''`: none). Shown only where Add issue is. */
  onAddIssueIn?: (milestone: string) => void
  issueStatuses: StatusEntry[]
  hrefFor: (issue: IssueRowData) => string
  /** Foreign files placed under this project — RFC 0.5 §10.7: the Overview's "Related", drawn only when there is something to say; see `hasRelated`. */
  related?: RelatedState
  /** The topics that list it, with Add to topic (TOP-5): the Overview's "Topics", where the rail had them. */
  topics?: ReactNode
  /** Its Milestones section (ISSU-4), first in the Overview: `MilestonesSection`. */
  milestones?: ReactNode
  threads: ThreadData[]
  /** The comments, and the Overview's Activity, are still on the way (APP-5): drawn as loading, never as none. */
  conversationsLoading?: boolean
  mentionsLoading?: boolean
  /** Thread id → its message ids new when the page opened. Drives the "new since" line (CRO-13), held for the visit (99557309). */
  unread?: UnreadByThread
  /** Thread id → its message ids still unread now. Drives "N new" (SHI-38). */
  stillUnread?: UnreadByThread
  /** A thread's replies drawn or hidden — the page marks the drawn ones read (CON-34). */
  onThreadShown?: (threadId: string, open: boolean) => void
  /**
   * `files` are attachments already on the relay — SHI-2; `picks` the composer's urgent mentions (CON-25);
   * `blockId` when it starts from a block's menu, a comment anchored to that block — SPEC §13.6, RIC-18.
   */
  onStartConversation: (text: string, files: readonly Imeta[], picks?: Picks, blockId?: string) => Promise<Answer>
  onReply: (threadId: string, text: string, files: readonly Imeta[], picks?: Picks) => Promise<Answer>
  /** The block menu's Copy link (RIC-18): copies and says so. */
  onCopyBlockLink?: (link: string) => void
  /** Threads elsewhere that mention this project — CON-9: the Overview's Activity. */
  activity: ActivityItem[]
  /** How many the horizon left out — `ACTIVITY_HORIZON`. Said on screen, never implied. */
  activityTruncated?: number
  /** Its own changes, in words: the Overview's History. */
  history: HistoryEntry[]
  /** History folded until opened, and read then: `OverviewPanel`'s `historyFold`. */
  historyFold?: OverviewPanelProps['historyFold']
  /** Status, assignee and progress, as a row between the summary and the description (ONE-6, step 4b). */
  fields: Omit<ProjectFieldsProps, 'readOnlyReason' | 'lockedReason'>
  /** The header's ⋯: Move to Folder…, Copy link, Archive or Unarchive, Delete. */
  menu: Omit<PageActionsProps, 'what' | 'comments' | 'overview' | 'readOnlyReason' | 'lockedReason'>
  /** Its comments, in the column beside the page, and whether they are shown: the header's button shows or hides them, and the page reads them only while they are. */
  comments: { shown: boolean; onShownChange: (shown: boolean) => void }
  /** Its Overview, in the same column in the comments' place: the header's side-panel button (ONE-6, step 4d). */
  overview: { shown: boolean; onShownChange: (shown: boolean) => void }
  /** This object's address, so an unsent message is kept against it — CON-10. */
  about?: string
  /** Add or take back a reaction on a message — CON-2. */
  onReact?: (messageId: string, emoji: string, mine?: string) => Promise<Answer>
  /** Resolve a thread with a note, or reopen it (ONE-8). */
  onResolve?: (threadId: string, resolved: boolean, note?: string) => Promise<Answer>
  /** Publish a deletion for one message — CON-3. Omitted where nobody may write. */
  onDeleteMessage?: (messageId: string) => Promise<boolean | void> | boolean | void
  /** Publish an edit of one message — CON-4. Omitted where nobody may write. */
  onEditMessage?: (messageId: string, body: string, removeCard?: string, files?: readonly Imeta[], dropped?: string) => Promise<Answer>
  /** Why writes are unavailable — every write control on the page is disabled with it. */
  readOnlyReason?: string
  /** Why this project's own title, description, fields and Add issue are shut while it can still be discussed, archived or deleted — an archived project (SHI-36). */
  lockedReason?: string
  /**
   * In a private team, who sees it, "Everyone" or "Leadership only" (PRI-7): said on the team chip in its name's place,
   * as PRI-1's stories draw it; the chip still opens the team (PRI-17, Miky 11 Dec), and the lock stays on the team.
   */
  readers?: string
  /** The line in the comment box's place when this file takes no comment or reaction — archived (Decided 2026-10-17). */
  commentsClosed?: string
  /** The upload behind attach. Injected so a story needs no relay; the app's by default. */
  upload?: (file: File) => Promise<Imeta>
  /** The `ArchivedNotice` of an archived project: the first thing on every tab (FOL-46). */
  archivedNotice?: ReactNode
  /** The members pill, at the end of the breadcrumb row (SHI-31). */
  members?: ReactNode
  /** When it last changed, in the header: "Edited 5m ago", who and exactly when under the pointer. */
  edited?: { label: string; exact: string }
  /** The Journal tab's content (THE-28), and whether an entry in it is new to you: the tab's dot. */
  journal?: ReactNode
  journalNew?: boolean
  /** A Journal entry opened beside the list, in the side column's place while it is open. */
  entryColumn?: ReactNode
  /** Scope to decide, Later and Not doing, under the issues on the Issues tab, in both views (SCO-5). */
  scope?: ReactNode
  /**
   * Newly suggested (HIGH-6): on Insights and Risks & questions, the suggestions waiting above the list — or the read's
   * loading or failed state in their place. Decisions, Updates and To-dos wait in place in the Journal and Scope.
   */
  suggested?: (tab: ProjectTab) => ReactNode
  /** Whether a suggestion waits on a tab: the tab's dot, and no empty line under Newly suggested. */
  suggestedOn?: (tab: ProjectTab) => boolean
  /** Add signal on every tab but Overview: find a signal of the tab's word and add it. Absent where nothing is written. */
  onAddSignal?: () => void
  /**
   * Concept (project documents, Miky 15 Dec): the tabs become Overview, Issues, Signals, Journal and Documents. The
   * blockers sit on Overview; `page` is an open document, which takes the whole tab and scrolls inside itself.
   */
  concept?: { signals: ReactNode; documents: ReactNode; blockers?: ReactNode; page?: boolean; end?: ReactNode }
}

const CONCEPT_TABS = (journalNew: boolean): { id: ProjectTab; label: string; unread?: boolean }[] => [
  { id: 'overview', label: 'Overview' },
  { id: 'issues', label: 'Issues' },
  { id: 'signals', label: 'Signals' },
  { id: 'journal', label: 'Journal', unread: journalNew },
  { id: 'documents', label: 'Documents' },
]

/**
 * Overview, Issues, Insights, the Journal (THE-28; its dot while an entry in it is new to you) and Risks & questions
 * (HIGH-6), in the approved story's order.
 */
export const tabsOf = (journalNew: boolean, waitsOn: (tab: ProjectTab) => boolean = () => false): { id: ProjectTab; label: string; unread?: boolean }[] => withWaiting(waitsOn, [
  { id: 'overview', label: 'Overview' },
  { id: 'issues', label: 'Issues' },
  { id: 'insights', label: 'Insights' },
  { id: 'journal', label: 'Journal', unread: journalNew },
  { id: 'risks', label: 'Risks & questions' },
])

/** A tab holding a suggestion that waits for an answer wears the dot, as one holding something new (HIGH-6). */
const withWaiting = (waitsOn: (tab: ProjectTab) => boolean, tabs: { id: ProjectTab; label: string; unread?: boolean }[]) =>
  tabs.map((t) => (waitsOn(t.id) ? { ...t, unread: true } : t))

/** One project's page, in tabs: Overview and Issues; its comments or its Overview beside it. */
export function ProjectView({ crumbs, team, header, onAddIssue, tab, onTab, view, onView, issues, plan, onAddIssueIn, issueStatuses, hrefFor, related, topics, milestones, threads, conversationsLoading, mentionsLoading, unread, stillUnread, onThreadShown, onStartConversation, onReply, onCopyBlockLink, activity, activityTruncated, history, historyFold, fields, menu, comments, overview, about, onReact, onResolve, onDeleteMessage, onEditMessage, readOnlyReason, lockedReason, readers, commentsClosed, upload, archivedNotice, members, edited, journal, journalNew, entryColumn, scope, suggested, suggestedOn, onAddSignal, concept }: ProjectViewProps) {
  // A block menu's Comment shows the column, with that block above its box (RIC-18).
  const comment = useBlockComment(header.description, header.descriptionFormat, () => comments.onShownChange(true), onStartConversation)
  // What ⌘K asks about while this project is open (KIN-6): its description, its issues one line each, its own comments.
  const [editor, setEditor] = useState<Editor | null>(null)
  // A suggestion's dot on a tab clears once you have opened that tab, as the approved story has it (HIGH-6).
  const [seenTabs, setSeenTabs] = useState<ReadonlySet<ProjectTab>>(() => new Set([tab]))
  if (!seenTabs.has(tab)) setSeenTabs(new Set([...seenTabs, tab]))
  useOpenFile(
    about
      ? {
          address: about,
          kind: 'project',
          title: header.title,
          ...(team ? { team: team.id } : {}),
          project: { title: header.title },
          editor,
          description: header.description,
          format: header.descriptionFormat,
          issues: issues.map((issue) => ({
            address: issue.addr,
            ref: issue.ref,
            title: issue.title,
            status: issueStatuses.find((s) => s.value === issue.status)?.label ?? issue.status,
            who: issue.assignee?.name,
            open: () => navigateTo(hrefFor(issue)),
          })),
          threads,
          canComment: !(readOnlyReason ?? commentsClosed),
          canEdit: !(readOnlyReason ?? lockedReason),
          showComments: () => comments.onShownChange(true),
          startDraft: comment.draft,
        }
      : null,
  )
  return (
    // `data-surface`, `data-view` and `data-tab` are the smoke test's waypoints — see IssuesView. The Table/Board
    // toggle and the tabs swap content in place on the same route, so without them a test cannot tell "it
    // rendered" from "the click did nothing". A page that scrolls inside itself — see IssueView.
    <div data-surface="project" data-view={view} data-tab={tab} className="flex min-h-0 flex-1 [contain:size]">
      <div className="flex min-w-0 flex-1 flex-col">
      {/* The kit's PageHeader (ONE-6, steps 4a and 4b) — see IssueView. The box before the name says it is a project — the sidebar's icon for one (Katerina, 2026-09-09). */}
      <PageHeader
        title={<Breadcrumb items={[{ label: 'Projects', ...linkTo(crumbs.projectsHref) }, { label: crumbs.title, icon: <IconBox size={16} stroke={1.5} /> }]} />}
        after={team ? <TeamChip name={readers ?? team.name} {...linkTo(href({ name: 'folder', id: team.id }))} /> : readers && <Chip type="neutral" label={readers} />}
        {...(edited ? { time: edited } : {})}
        members={members}
        actions={<PageActions what="project" comments={{ ...comments, unread: Object.values(stillUnread ?? {}).some((ids) => ids.length > 0) }} overview={overview} {...menu} readOnlyReason={readOnlyReason} lockedReason={lockedReason} />}
      />
      {/* The kit's tab row, as every page with tabs has it (Katerina, 2 December): 20px under the bar, the page 24px
          under it, the view switch and Add issue at its end. It stays while the page scrolls, as it did. */}
      <TabRow<ProjectTab>
        aria-label="Project"
        tabs={concept ? CONCEPT_TABS(journalNew ?? false) : tabsOf(journalNew ?? false, (id) => id !== tab && !seenTabs.has(id) && !!suggestedOn?.(id))}
        active={tab}
        onChange={onTab}
        end={
          <>
            {tab === 'issues' && (
              <Tabs
                tabs={[
                  { id: 'table', label: 'Table', icon: <IconTable size={16} stroke={1.5} /> },
                  { id: 'board', label: 'Board', icon: <IconLayoutKanban size={16} stroke={1.5} /> },
                ]}
                active={view}
                onChange={onView}
                size="small"
              />
            )}
            {/* A signal of the tab's word found and added by hand (Miky, 15 Dec); a To-do lands in Scope to decide. */}
            {concept?.end}
            {onAddSignal && tab !== 'overview' && tab !== 'documents' && (
              <Button variant="outlined" onClick={onAddSignal} disabledReason={readOnlyReason}>
                Add signal
              </Button>
            )}
            {/* Not on the Journal: what is written there is an update or a decision, never an issue. The row keeps its height. */}
            {onAddIssue && (tab === 'overview' || tab === 'issues') && (
              <Button variant="primary" onClick={onAddIssue} disabledReason={readOnlyReason}>
                Add issue
              </Button>
            )}
          </>
        }
      />

      {/* Concept: an open document takes the whole tab, its paper and its Signals sidebar each scrolling on their own. */}
      {concept?.page && tab === 'documents' ? (
        <div className="flex min-h-0 flex-1">{concept.documents}</div>
      ) : (
      // Both columns scroll in a ScrollArea (D40): the bar takes no width, so the 24px of padding read the same with a bar as without.
      <ScrollArea className="min-h-0 min-w-0 flex-1" contentClassName="flex flex-col gap-6 px-6 pb-5">
        {tab === 'overview' && (
          // Blocks 16px apart (Katerina, 1 November).
          <Centred underTabRow>
            {archivedNotice}
            <LiveHeader fields={<><ProjectFields {...fields} readOnlyReason={readOnlyReason} lockedReason={lockedReason} />{concept?.blockers && <div className="pt-4">{concept.blockers}</div>}</>} title={header.title} titlePlaceholder="Untitled project" onRename={header.onRename} summary={header.summary} onSummarize={header.onSummarize} description={header.description} format={header.descriptionFormat} onDescribe={header.onDescribe} merges={header.merges} textPending={header.textPending} onMention={header.onMention} descriptionBy={header.descriptionBy} nameOf={header.nameOf} readOnly={!!(readOnlyReason ?? lockedReason)} upload={upload} onCommentOnBlock={readOnlyReason ?? commentsClosed ? undefined : comment.start} onCopyBlockLink={onCopyBlockLink} holdKey={about && `description:${about}`} onDescriptionEditor={setEditor} />
          </Centred>
        )}

        {tab === 'issues' && archivedNotice}
        {(tab === 'insights' || tab === 'risks') &&
          (suggested ? suggested(tab) : <EmptyState scope="section" message={tab === 'insights' ? 'No insights waiting.' : 'No risks or questions waiting.'} />)}
        {tab === 'issues' &&
          (plan && view === 'table' ? (
            // Its milestones draw even before an issue is in one: each says it has none yet.
            <IssuesPlan plan={plan} statuses={issueStatuses} hrefFor={hrefFor} {...(onAddIssue && onAddIssueIn && !readOnlyReason ? { onNew: onAddIssueIn } : {})} />
          ) : !issues.length ? (
            <EmptyState scope="section" message="No issues yet." />
          ) : view === 'board' ? (
            <Board issues={issues} statuses={issueStatuses} hrefFor={hrefFor} />
          ) : (
            <IssuesTable issues={issues} statuses={issueStatuses} hrefFor={hrefFor} />
          ))}
        {/* The project's To-dos under its issues (SCO-5), under the Board as under the list. */}
        {tab === 'issues' && scope}
        {tab === 'journal' && journal}
        {tab === 'signals' && concept?.signals}
        {tab === 'documents' && concept?.documents}
      </ScrollArea>
      )}
      </div>

      {/* A Journal entry opened beside its list (THE-28), in the column's place while it is open. */}
      {entryColumn}

      {/* Its Overview, in the comments' place (ONE-6, step 4d): Activity, History, and what is placed under it ("Related"). */}
      {overview.shown && !entryColumn && (
        <div className="flex shrink-0 flex-col border-l border-border-default" data-overview-column>
          <OverviewPanel milestones={milestones} activity={activity} activityTruncated={activityTruncated} loading={mentionsLoading} history={history} historyFold={historyFold} topics={topics} related={related} about={about} nameOf={header.nameOf} />
        </div>
      )}
      {/* Its comments, the kit's one column, 384px beside the page on both tabs, Issues too (Katerina, 2 November: A). */}
      {comments.shown && !entryColumn && (
        <div className="flex shrink-0 flex-col border-l border-border-default" data-comments-column>
          <ThreadList threads={threads} loading={conversationsLoading} unread={unread} stillUnread={stillUnread} onThreadShown={onThreadShown} onStart={comment.post} anchor={comment.anchor} onDropAnchor={comment.drop} drafted={comment.drafted} onReply={onReply} disabledReason={readOnlyReason ?? commentsClosed} nameOf={header.nameOf} onReact={onReact} onResolve={onResolve} onDeleteMessage={onDeleteMessage} onEditMessage={onEditMessage} about={about} upload={upload} className="min-h-0 flex-1" />
        </div>
      )}
    </div>
  )
}
