import { IconLinkOff } from '@tabler/icons-react'
import { ISSUE_MILESTONE_FIELD } from '@estiva-app/interop'
import { newestDrawn, useMarkRead, useShownThreads } from '@/lib/useMarkRead'
import { useNewSince } from '@/lib/useNewSince'
import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { DrawnFromCopy, TeamsYouAreIn, useHeldPick } from './useHeldPick'
import { ArchiveDialog, ArchivedNotice, DeletedNotice } from '@estiva-app/ui'
import type { DocumentAsks } from '@estiva-app/ui/editor'
import { PageSkeleton } from '@/components/PageSkeleton'
import { day } from '@/lib/time'
import { authorOf } from '@/lib/authorShown'
import { ARCHIVE_WORDS, archivedLine, archivedNoticeOf, lockedReason, ownArchive, type Archives } from '@/lib/archive'
import { issueStatuses, lookupStatus, unlistedFirst, addMentioned, archiveIssue, commentsOn, commentsOnForms, deleteIssue, deleteMessage, editMessage, noteFileText, reply, setIssueDeleted, setIssueField, moveIssue, startConversation, type DirectoryView, type FolderState, type WorkspaceState, threadContext, useMergedReadState, useFeedJudges, unreadByThread } from '@/api'
import { me, useMentionsElsewhere } from '@/api'
import { MEMBER_FIELD_PREFIX, fileReadMarkers, memberOfField } from '@estiva-app/conversation'
import { useRelated, withoutTopics } from '@/api/useRelated'
import { useFileTopics } from '@/api/useFileTopics'
import { useThreads } from '@/api/useThreads'
import { useDeletedIssues, useIssueByLink } from '@/api/useDeletedIssues'
import { Members } from '@/components/Members'
import { membershipActions } from './membership'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { IssueView } from '@/views/IssueView'
import { go, href, replace } from '../router'
import { addrToNaddr } from '@estiva-app/protocol'
import { placedIn } from '@/lib/placement'
import { outsideOf } from '@/lib/privateTeams'
import { act, actInField, answerOf, deleteAnswer, sayOnceLeft, type Say } from './act'
import { editedFor, historyFor, withChangesOf } from './history'
import { useHistoryFold } from '@/api/useFileChanges'
import { useSideColumn } from './sideColumn'
import { FileTopicsOf } from '@/components/FileTopicsOf'
import { MadeFrom } from '@/components/MadeFrom'
import { activityFor, cardEditOf, copyFileLink, copyText, folderOfMessage, pickerPeople, reactTo, refreshAfter, resolveAnswer, threadFor, useMentionLinks, withElsewhere } from './ProjectPage'
import { useReferencePage } from '@/api/references'
import { createIssue } from '@/api'
import { NewIssueDialog } from '@/components/NewIssueDialog'
import { useFormHere } from '@/launcher/forms'
import { useReopenHeld } from '@/auth/heldTyping'
import { useUnfinished } from './creating'
import { useJournal, useJournalNew, type JournalEntry } from '@/api/useJournal'
import { IssueJournal } from '@/components/JournalList'
import { JournalEntryColumn } from '@/components/JournalEntryColumn'
import { useJournalActions } from './journalActions'
import { BoxReadersContext, useBoxReaders } from '@/components/conversations/readers'

/**
 * One issue from the fold, as the old app's issueView: the trail (its
 * project, or none), title and description, every conversation that
 * mentions it — including ones started in Peek before it came up — its
 * history, and its fields. History and conversation stay two sections (REW-4). Every
 * field edit is one change event to the issue's own Folder, followed by a
 * re-read; a refused one leaves the field as the relay has it.
 */
export function IssuePage({ state, directory, teams, archives, d, say, refresh }: { state: WorkspaceState; directory: DirectoryView; /** The top-level Folders, for the team its project is in (its header's chip); `undefined` while they are read. */ teams?: readonly { id: string; name?: string; addresses?: readonly string[]; private?: true; front?: string }[]; /** What is archived, and what with — FOL-46. */ archives: Archives; /** The object's `d`, which is all a §7.2 URL carries. */ d: string; say: Say; refresh: (folders?: string[]) => Promise<void> }) {
  // A deleted issue leaves the lists and still opens by its link, with who deleted it and Restore (SPEC §6.5).
  const loaded = state.issues.find((candidate) => candidate.id === d) ?? state.deletedIssues?.find((candidate) => candidate.id === d)
  // No load carries a deleted issue's first record, so its link reads it by its `d`.
  const byLink = useIssueByLink(d, !loaded)
  /*
    A file turned into something else since (§6.15, ATO-4): its issue URL opens what it is now, as its link does,
    never "not in this workspace". The lists leave it out; only a URL kept from before reaches here.
  */
  const nowElse = loaded ? undefined : byLink.now
  useEffect(() => {
    if (nowElse) replace({ name: 'inbound', naddr: addrToNaddr(nowElse) })
  }, [nowElse])
  const issue = loaded ?? byLink.issue
  const project = issue?.projectAddr ? state.projects.find((candidate) => candidate.addr === issue.projectAddr) : undefined
  /*
    The milestone it is in (ISSU-5): one its project still lists, else none (record: a reader counts an issue's
    milestone only if its current project has it). Its project's milestones in the plan's order, "No milestone" last.
    why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-milestone-is-a-property-of-its-project-and-an-issue-names-the-one-it-is-in.md
  */
  const milestones = project?.milestones ?? []
  const named = issue?.fields[ISSUE_MILESTONE_FIELD]?.value
  const milestone = named && milestones.some((m) => m.id === named) ? named : ''
  const milestoneName = (id: string) => {
    const one = milestones.find((m) => m.id === id)
    return one ? `${one.number}. ${one.name}` : 'No milestone'
  }
  // A status, assignee, project or milestone picked while the page is drawn from the copy waits for the relay's read (SPD-5).
  const fromCopy = useContext(DrawnFromCopy)
  const yours = useContext(TeamsYouAreIn)
  // Inside a private team, its boxes warn of a mention of someone outside it (PRI-12).
  const readers = useBoxReaders(teams, issue?.folder)
  const picks = useHeldPick(
    fromCopy,
    (field) => (field === 'status' ? issue?.status : field === 'assignee' ? issue?.assignee : field === 'milestone' ? milestone : issue?.projectAddr) ?? '',
    (field, value) =>
      field === 'status'
        ? lookupStatus(issueStatuses(), value).label
        : field === 'assignee'
          ? value
            ? directory.nameOf(value)
            : 'Unassigned'
          : field === 'milestone'
            ? milestoneName(value)
            : (state.projects.find((p) => p.addr === value)?.title ?? 'No project'),
    (field, value) => {
      if (!issue) return
      const note =
        field === 'status'
          ? `Status → ${value}`
          : field === 'assignee'
            ? value
              ? 'Assign'
              : 'Unassign'
            : field === 'milestone'
              ? value
                ? `Into milestone ${milestoneName(value)}`
                : 'Out of its milestone'
              : `Move to ${state.projects.find((p) => p.addr === value)?.title ?? 'No project'}`
      // A failure names the field in the person's words, not the stored value (EST-7).
      const notSaved = (reason: string) =>
        `${field === 'status' ? 'Status' : field === 'assignee' ? 'Assignee' : field === 'milestone' ? 'Milestone' : 'Project'} not saved: ${reason}`
      // A move empties its milestone in the same change (moveIssue).
      const write = field === 'project' ? () => moveIssue(issue, value, note) : () => setIssueField(issue, field as 'status' | 'assignee' | 'milestone', value, note, undefined)
      void act(note, write, say, () => refresh([issue.folder]), notSaved)
    },
    () => {
      if (!issue) return undefined
      if (issue.deleted) return 'deleted meanwhile.'
      const reason = lockedReason(archives.ofIssue(issue))
      return reason ? `archived meanwhile. ${reason}.` : undefined
    },
  )
  // ⌘K's Add issue on an issue (KIN-6): a new issue in this one's project, as the project page's Add issue makes it.
  const [addingIssue, setAddingIssue] = useState(false)
  // The numbering read starts as the dialog opens, so it runs while the title is typed, not after Create issue (SHI-101).
  useDeletedIssues(addingIssue)
  const newIssue = useUnfinished('Issue')
  const takesIssues = !!project && !project.deleted && !archives.ofProject(project.addr)
  useFormHere('issue', useMemo(() => (takesIssues ? () => setAddingIssue(true) : undefined), [takesIssues]))
  // Back from a passkey trip, the form opens again here holding what was typed (AUT-4), as on the project page.
  useReopenHeld(project && takesIssues ? `new-issue:${project.addr}` : undefined, () => setAddingIssue(true))
  // Its team is its project's, by the rule the sidebar marks it with (App's teamOf); an issue in no project is in no team.
  const team = project && teams ? placedIn({ addr: project.addr, folder: project.contentFolder }, teams)[0] : undefined
  /*
    The conversations this page draws, read for it (APP-5): its own Folder's,
    its project's for what `[` offers, and every Folder holding a comment on it
    or a mention of it, for its conversation and Activity.
  */
  // Every form it had (§6.15, ATO-4): what was said on the To-do it was converted from is the issue's.
  const forms = useMemo(() => (issue ? (issue.forms ?? [issue.addr]) : []), [issue])
  const held = useThreads(state, issue ? [issue.folder, ...(project ? [project.contentFolder] : [])] : [], forms)

  /*
    The object's own discussion — CON-7. `conversationsAbout` returned the union
    of comments and mentions, so a Peek thread that named this issue on its last
    message sat in here indistinguishably from something written about it. §5.1
    calls that indefensible; the mentions are in Activity below.
  */
  const conversations = useMemo(
    () => (forms.length > 1 ? commentsOnForms(state.conversations, forms, state.anchors) : issue ? commentsOn(state.conversations, issue.addr, state.anchors) : []),
    [issue, forms, state],
  )
  /* Activity is where else this issue was mentioned (PEE-26): the Overview's first section (ONE-6, step 4d). */
  const { events: elsewhere, reread: rereadElsewhere } = useMentionsElsewhere(issue?.addr, state)
  const linksAnswered = useMentionLinks(issue?.addr, state, elsewhere)
  const activity = useMemo(
    () => (issue ? activityFor(issue.addr, state, directory, archives, undefined, undefined, elsewhere) : { items: [], truncated: 0 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a link's answer coming back reads the list again
    [issue, state, directory, archives, linksAnswered, elsewhere],
  )
  // A message read from elsewhere is edited and deleted in its own Folder, as any other.
  const acting = withElsewhere(state, elsewhere)
  /* An issue's comments are its own stream, keyed on its address — SPEC §11.1
     (FOL-16) — so reading it advances that address and one `thread:` context
     per discussion, and never the project's channel: §11.2, and doing it the
     other way would make reading one issue mark the whole project read. Before
     FOL-16 only the threads moved, and the roots answered to the project's
     marker, so a new top-level comment stayed new until the project page was
     opened and opening the project page read every issue's roots.

     Both advance only while the comments are drawn: a `thread:` context
     while its replies are shown (CON-34, under §11.3's thread rule), the
     issue's own stream whenever the comments column is shown (66b31c4b, Miky
     2026-10-06: what is not on screen is not read). The comments are in the
     column beside the page since ONE-6, step 4c, until the header hides them
     or the Overview takes their place (step 4d); before, they were the
     Activity tab's. */
  // The column beside the page: the comments, until the person hides them or shows the Overview (Katerina, 2 November).
  const side = useSideColumn()
  // The Journal entries about this issue (THE-28), read once the page has drawn, so its text and comment box never wait.
  const journalAbouts = useMemo(() => (issue ? [issue.id] : null), [issue])
  const journal = useJournal(journalAbouts)
  // The first look is the page's own, entries or none, so the first entry recorded about this issue is new here too.
  const isNewEntry = useJournalNew(issue?.id, journal.state === 'ready')
  const [openEntry, setOpenEntry] = useState<string>()
  const entry = journal.state === 'ready' ? journal.entries.find((e) => e.address === openEntry) : undefined
  // Accept, ✕, a status, a replacement (THE-27): no box here, the project's Journal holds it.
  const journalActions = useJournalActions(say, journal.retry, journal)
  // An entry opened beside the page takes the comments' place: while it is open they are not on screen, so not seen.
  const commentsShown = side.comments.shown && !entry
  const [shownThreads, onThreadShown] = useShownThreads()
  const drawn = useMemo(() => newestDrawn(conversations, shownThreads), [conversations, shownThreads])
  // Nor while its conversations are on the way (APP-5): with none drawn, the mark would be the clock's.
  // Under its address and `file:<d>` (§11.6): the id is every form's, so reading the issue clears the To-do it was too.
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-files-unread-state-is-keyed-file-and-its-id.md
  const fileContexts = useMemo(() => (commentsShown && held.all && issue ? Object.keys(fileReadMarkers(issue.addr, 0)) : []), [issue, commentsShown, held.all])
  useMarkRead(fileContexts, drawn.rootsAt)
  useMarkRead(commentsShown ? shownThreads.map(threadContext) : [], drawn.repliesAt)
  const threads = useMemo(
    () => conversations.map((c) => threadFor(c, directory, issue ? { value: issue.description, format: issue.descriptionFormat } : undefined, issue?.addr, state.edits, state.attachments, state.urgent, state.parts, state.embeds)),
    [conversations, directory, issue],
  )
  /* The divider in the feed (CRO-13, CON-19). Every root here is about the
     issue, so they all answer to the issue's marker, which §11.3 propagates
     down to their replies — and the project's marker is deliberately not in the
     picture. Whether a message is new to you is §11.8's call, made by the
     package: you must be a member of the issue, and a muted issue lights only
     for a message that names you. */
  const merged = useMergedReadState()
  const judges = useFeedJudges(issue ? { addr: issue.addr, createdAt: issue.createdAt } : undefined, undefined)
  const verdictAt = useCallback(
    (frontier: Readonly<Record<string, number>>) => (judges.file ? unreadByThread(conversations, frontier, () => judges.file) : undefined),
    [conversations, judges],
  )
  // Judged against the frontier this visit opened on, so the divider outlives the page's own marks (99557309).
  const { unread, stillUnread } = useNewSince(issue?.addr, merged, verdictAt)
  /*
    Where issues are read by their fields (ISS-4) the load holds each field's
    current change only: History is folded, and its every change read when it
    is opened, as a project's. "Edited" reads the same, so it names the text's
    last save, which the opened issue's read carries.
  */
  const byFields = state.issueTexts !== undefined
  const historyRead = useHistoryFold(byFields ? issue?.addr : undefined)
  const everyChange = historyRead.changes
  const ownChanges = useMemo(() => (issue && byFields ? withChangesOf(issue, state, everyChange ?? undefined) : state), [issue, byFields, state, everyChange])
  const statuses = issueStatuses()
  const history = useMemo(() => (issue ? historyFor(issue.addr, ownChanges, directory, statuses) : []), [issue, ownChanges, directory, statuses])
  const people = useMemo(() => pickerPeople(state, directory), [state, directory])
  const projects = useMemo(
    // No move into an archived project, a new child under it (SPEC §6.5); its own stays listed, and moving out stays offered.
    () => [{ value: '', label: 'No project' }, ...state.projects.filter((p) => p.addr === issue?.projectAddr || (!p.deleted && !archives.ofProject(p.addr))).map((p) => ({ value: p.addr, label: p.title }))],
    [state, archives, issue?.projectAddr],
  )
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [archiving, setArchiving] = useState(false)
  /* What somebody placed under this issue from another app — RFC 0.5 §10.7.
     Read from the issue's own Folder, the one a file placed under it is
     written into; see the same line on ProjectPage. */
  const related = useRelated(issue?.folder, issue?.addr)
  const topics = useFileTopics(issue?.id)
  const shownRelated = useMemo(() => withoutTopics(related, topics.state), [related, topics.state])
  /* What `[` offers here (PEE-21): this issue's messages, then its project's
     (Miky, 2026-10-03); this Folder's files from the Related read, then the
     ones you read recently. This issue is never offered under Files. */
  const projectThreads = useMemo(
    () => (project ? commentsOn(state.conversations, project.addr, state.anchors).map((c) => threadFor(c, directory, undefined, project.addr, state.edits, state.attachments, state.urgent, state.parts, state.embeds)) : []),
    [project, state, directory],
  )
  useReferencePage({ address: issue?.addr, parent: projectThreads, folder: typeof related === 'object' ? related.all : undefined, readState: merged })
  // Each text shown is one a save may be edited from (ISS-5): the change it follows, as on a project.
  useEffect(() => {
    if (issue) noteFileText(issue)
  }, [issue])

  if (!issue) {
    if (byLink.reading || nowElse) return <PageSkeleton shape="issue" />
    return (
      <EmptyState
        icon={<IconLinkOff size={16} stroke={1.5} />}
        message="That issue is not in this workspace, or is in a team you cannot read."
      />
    )
  }

  const set = (field: 'title' | 'description' | 'status' | 'assignee' | 'project', value: string, note: string, contentFormat?: string) =>
    act(note, () => setIssueField(issue, field, value, note, contentFormat), say, () => refresh([issue.folder]))
  // Its own archive, which the ⋯ toggles; and the one shown first, which may be its project's (FOL-46).
  const own = ownArchive(issue, state.activity)
  const archive = archives.ofIssue(issue)
  const deleted = issue.deleted
  // A deleted issue reached by its link draws once its every change is held, not by a first title it may have lost (as a project's).
  if (deleted && loaded && byFields && !state.issueTexts!.includes(issue.addr)) return <PageSkeleton shape="issue" />
  // The notice's Unarchive waits for the answer.
  const unarchive = () =>
    act('Unarchive', () => archiveIssue(issue, false), say, () => refresh([issue.folder])).then((ok) => {
      if (ok) say('Issue restored')
    })
  /*
    Someone outside a private team, on its front (PRI-7): an issue they filed keeps its title and text theirs, and its
    status, owner, project and milestone are the team's; anyone else's is the team's alone. Comments stay open.

    why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/on-a-private-teams-front-anyone-adds-and-only-its-members-change.md
  */
  const outsideTeam = outsideOf(teams, yours, issue.folder)
  const teamName = outsideTeam?.name ?? 'its team'
  const ownWords = !!outsideTeam && issue.author === me
  const outsideReason = outsideTeam && (ownWords ? `${teamName} sets its status and who takes it` : `Only ${teamName} changes this issue`)

  return (
    <BoxReadersContext.Provider value={readers}>
      <IssueView
        // When it last changed, over the page (ONE-6, step 4a).
        edited={editedFor(issue.addr, ownChanges, directory, { at: issue.createdAt, by: issue.author })}
        // Folded and read on opening where the load holds only current changes; where it holds every change, open and read already.
        historyFold={byFields ? { open: historyRead.open, onOpenChange: historyRead.setOpen, pending: historyRead.open && everyChange === undefined } : undefined}
        // The list read carries no text: the first record's would show, and a save would overwrite the current one from it.
        // Drawn from the copy, the copy's text shows and waits for the relay's before it can be edited (SPD-5).
        textPending={fromCopy || (byFields && !state.issueTexts!.includes(issue.addr))}
        comments={side.comments}
        overview={side.overview}
        madeFrom={<MadeFrom fields={issue.fields} />}
        journal={
          <IssueJournal
            read={journal}
            onRetry={journal.retry}
            {...(project ? { journalHref: href({ name: 'project', d: project.id, slug: project.title, view: 'table', tab: 'journal' }) } : {})}
            isNew={isNewEntry}
            openAddress={openEntry}
            onOpen={(e) => setOpenEntry((open) => (open === e.address ? undefined : e.address))}
            nameOf={directory.nameOf}
            pictureOf={(key) => directory.personOf(key)?.picture}
            isBot={(key) => directory.personOf(key)?.bot === true}
            authorOf={(key) => authorOf(directory, key)}
            {...(deleted || archive || outsideReason ? {} : { onAnswer: journalActions.onAnswer, answering: journalActions.answering })}
          />
        }
        entryColumn={
          entry ? (
            <JournalEntryColumn
              entry={entry}
              entries={journal.state === 'ready' ? journal.entries : []}
              // The entries about this issue alone: why Superseded is shut says so.
              journalOf="issue"
              // Another entry opens beside its project's Journal, where every entry of the project is.
              {...(project ? { hrefOf: (other: JournalEntry) => href({ name: 'project', d: project.id, slug: project.title, view: 'table', tab: 'journal', entry: other.d }) } : {})}
              {...(deleted || archive || outsideReason ? {} : { actions: journalActions })}
              state={state}
              directory={directory}
              say={say}
              refresh={refresh}
              onClose={() => setOpenEntry(undefined)}
              people={people}
            />
          ) : undefined
        }
        archivedNotice={
          deleted ? (
            // A link to a deleted issue still opens it: who deleted it, and Restore, as a project's (SPEC §6.5).
            <DeletedNotice
              by={deleted.by === me ? 'You' : directory.nameOf(deleted.by)}
              when={day(deleted.at)}
              onRestore={() =>
                act('Restore', () => setIssueDeleted(issue, false), say, () => refresh([issue.folder])).then((ok) => {
                  if (!ok) return
                  say('Issue restored')
                  // Read by its link, it is read again: restored, it is not deleted any more.
                  if (!loaded) byLink.reread()
                })
              }
            />
          ) : (
            archive && (
              <ArchivedNotice
                {...archivedNoticeOf(archive, directory.nameOf)}
                onUnarchive={unarchive}
                // Opens what is archived: the project, or the team it is archived with.
                {...(archive.with?.kind === 'folder' && archive.with.id
                  ? { onOpenParent: () => go({ name: 'folder', id: archive.with!.id! }) }
                  : archive.with && project
                    ? { onOpenParent: () => go({ name: 'project', d: project.id, slug: project.title, view: 'table' }) }
                    : {})}
              />
            )
          )
        }
        // Archived, its own fields stay shut until it is unarchived (SHI-36), and it takes no comment or reaction (Decided 2026-10-17).
        // Deleted, the same until it is restored.
        lockedReason={deleted ? 'Restore to edit' : (lockedReason(archive) ?? (ownWords ? undefined : outsideReason))}
        {...(outsideReason ? { fieldsReason: outsideReason } : {})}
        commentsClosed={deleted ? 'This issue is deleted.' : archivedLine(archive)}
        members={
          <Members
            // A new issue is a new dialog: an open one must not carry over to the next page.
            key={issue.addr}
            members={judges.members}
            me={me}
            people={people}
            nameOf={directory.nameOf}
            personOf={directory.personOf}
            standing={directory.standing}
            roles={[{ pubkey: issue.author, role: 'Author' }, ...(issue.assignee ? [{ pubkey: issue.assignee, role: 'Assignee' }] : [])]}
            // Someone outside a private team joins nothing on its front, their own issue included: the relay takes
            // no membership from them there (PRI-7).
            {...(outsideReason ? { readOnlyReason: outsideReason } : {})}
            {...membershipActions({ kind: 'issue', issue }, issue.title, directory.nameOf, say, async () => {
              await Promise.all([judges.reload(), refresh([issue.folder])])
            })}
          />
        }
        // Its team, the one chip after the trail (Katerina, 18 November, D7).
        {...(team ? { team: { id: team.id, name: team.name ?? team.id } } : {})}
        crumbs={{
          issuesHref: href({ name: 'issues' }),
          project: project ? { title: project.title, href: href({ name: 'project', d: project.id, slug: project.title, view: 'table' }) } : undefined,
          ref: issue.ref,
        }}
        title={issue.title}
        description={issue.description}
        descriptionFormat={issue.descriptionFormat}
        nameOf={directory.nameOf}
        onRename={(value) => set('title', value, 'Rename')}
        summary={issue.summary}
        // A refusal is said under the field, with your text still in it — not in a toast (SUM-4).
        onSummarize={(value) => actInField('Summary', () => setIssueField(issue, 'summary', value, 'Summary'), () => refresh([issue.folder]))}
        onCopyBlockLink={(link) => void copyText(link, 'Link copied', 'Copy this link:', say)}
        onDescribe={async (value, contentFormat, left, from) => {
          // A block both of you changed asks, nothing saved (§13.3): the editor holds it, with their words, as on a project.
          let asks: DocumentAsks | undefined
          const ok = await act(
            'Description',
            async () => {
              const result = await setIssueField(issue, 'description', value, 'Description', contentFormat, from)
              if ('asks' in result) asks = result.asks
              return asks ? { ok: true } : result
            },
            sayOnceLeft(say, issue.title || 'Untitled issue', left),
            () => refresh([issue.folder]),
          )
          return asks ?? ok
        }}
        // Where issues are kept in order, a save is merged with words saved since (ISS-5).
        merges={byFields}
        // Whoever a save names anew is added to the issue, as the Add button does (WBD-7).
        onMention={(people) => addMentioned({ kind: 'issue', issue }, people, me)}
        // The profile's name only: with none the line says "Someone", as Leaf's does, never a shortened key.
        descriptionBy={issue.fields.description && issue.fields.description.by !== me ? (directory.profileOf(issue.fields.description.by)?.name ?? null) : null}
        related={shownRelated}
        topics={<FileTopicsOf topics={topics} say={say} />}
        threads={threads}
        conversationsLoading={!held.folders}
        mentionsLoading={!held.all}
        unread={unread}
        stillUnread={stillUnread}
        onThreadShown={onThreadShown}
        // Each conversation write answers the relay's refusal as it came; the kit says it in the shared words (ONE-4).
        onStartConversation={(body, files, picks, blockId) => answerOf(() => startConversation({ folder: issue.folder, about: issue.addr, body, blockId, files, urgent: picks?.urgent, embeds: picks?.embeds }), () => refresh([issue.folder]))}
        onReply={(threadId, body, files, picks) => {
          const conversation = conversations.find((c) => c.id === threadId)
          if (!conversation) return Promise.resolve('That conversation is no longer on this page.')
          return answerOf(() => reply(conversation, issue.folder, body, files, picks?.urgent, picks?.embeds), () => refresh([issue.folder]))
        }}
        activity={activity.items}
        activityTruncated={activity.truncated}
        about={issue.addr}
        /*
          A reaction, published then re-read — CON-2.

          `mine` is the id of the viewer's own reaction when they have one, so
          the same gesture adds or retracts. The retraction targets the
          reaction's own event, never the message: a kind:5 naming the message
          would be asking the relay to delete somebody's comment.
        */
        /*
          No `refresh`: a reaction is a kind:7 and is not in the fold, so a
          workspace re-read would spend 38 bridge requests to learn nothing.
          The reaction surface re-reads its own query instead — one request.
        */
        onReact={(messageId, emoji, mine) => reactTo(acting, messageId, emoji, mine)}
        // A resolve is a kind:9101, re-read with the reactions, so no workspace re-read either (ONE-8).
        onResolve={(threadId, resolved, note) => resolveAnswer(acting, threadId, resolved, note, say)}
        /*
          Deleting a comment — CON-3.

          `refresh` here, unlike `onReact`: a comment IS in the fold, so the
          workspace has to be re-read for it to leave the page. The relay stops
          returning a deleted event, so the next read simply does not contain
          it and nothing folds a tombstone.

          No author check. The relay accepts a kind:5 from the target's author
          or from the NIP-OA owner of an authoring agent, and no client can
          evaluate the second half — so the control is offered and the refusal
          is reported (SPEC §6.5, corrected 2026-09-06), in the shared words.
          A refusal answers false, which keeps the confirm dialog open behind
          the banner.
        */
        onDeleteMessage={(messageId) => {
          const folder = folderOfMessage(acting, messageId)
          return deleteAnswer(() => deleteMessage(messageId), say, () => refreshAfter(state, folder, refresh, rereadElsewhere))
        }}
        /*
          Editing a comment — CON-4.

          **The message's OWN Folder, never this page's.** An edit is
          channel-scoped (40003 is in `requires_h_channel_scope`), and a message
          read from elsewhere belongs to a different file — publishing it under
          this surface's Folder would be refused, or worse, accepted into the
          wrong channel. So the Folder is looked up from the message.

          `refresh` because an edit IS in the read: `edits.ts` folds it beside
          the fold, so the new text arrives on the next workspace read rather
          than being patched in locally.

          No author check. The relay takes an edit from the target's effective
          author or the NIP-OA owner of an authoring agent, and no client can
          evaluate the second half — same reasoning as the deletion above.
        */
        onEditMessage={(messageId, body, removeCard, files, dropped) => {
          const folder = folderOfMessage(acting, messageId)
          if (!folder) {
            return Promise.resolve('That message has no team to publish an edit into.')
          }
          return answerOf(() => editMessage(folder, messageId, body, cardEditOf(acting, messageId, removeCard, dropped), files), () => refreshAfter(state, folder, refresh, rereadElsewhere))
        }}
        history={history}
        fields={{
          status: picks.valueOf('status', issue.status),
          // Each with its colour, so the picker draws the status's shape (ONE-6, step 4b).
          statuses: unlistedFirst(picks.valueOf('status', issue.status), issueStatuses()),
          onStatusChange: (value) => picks.pick('status', value, issue.status),
          assignee: picks.valueOf('assignee', issue.assignee ?? ''),
          people,
          onAssigneeChange: (value) => picks.pick('assignee', value, issue.assignee ?? ''),
          project: picks.valueOf('project', issue.projectAddr ?? ''),
          projects,
          onProjectChange: (value) => picks.pick('project', value, issue.projectAddr ?? ''),
          ...(milestones.length
            ? {
                milestone: {
                  value: picks.valueOf('milestone', milestone),
                  options: [...milestones.map((m) => ({ value: m.id, label: `${m.number}. ${m.name}` })), { value: '', label: 'No milestone' }],
                  onChange: (value: string) => picks.pick('milestone', value, milestone),
                },
              }
            : {}),
          note: picks.note,
          archived: !!own,
        }}
        menu={{
          // Its own archive, which the ⋯ toggles; archived only with its project, its own Archive stays offered (SPEC §6.5).
          archive: own ? 'own' : archive ? 'with' : 'none',
          onArchive: () => (own ? unarchive() : setArchiving(true)),
          onDelete: () => setConfirmingDelete(true),
          onCopyLink: () => void copyFileLink(issue.addr, issue.title, say),
          ...(outsideReason ? { outsideReason, ownWords } : {}),
        }}
      />
      {archiving && (
        <ArchiveDialog
          {...ARCHIVE_WORDS}
          title={issue.title}
          what="issue"
          hides={conversations.length ? [`its ${conversations.length} ${conversations.length === 1 ? 'conversation' : 'conversations'}`] : []}
          onClose={() => setArchiving(false)}
          onArchive={async (resolution) => {
            const ok = await act('Archive', () => archiveIssue(issue, true, resolution || undefined), say, () => refresh([issue.folder]))
            if (ok) say('Issue archived')
            return ok
          }}
        />
      )}
      {confirmingDelete && (
        <ConfirmDialog
          title={`Delete “${issue.title}”?`}
          confirmLabel="Delete issue"
          destructive
          onClose={() => setConfirmingDelete(false)}
          onConfirm={async () => {
            const result = await deleteIssue(issue)
            if (!result.ok) {
              say(`Delete rejected — ${result.reason}`, 'error', 'not-deleted')
              return false
            }
            say('Issue deleted')
            // Nothing left to render here.
            go(project ? { name: 'project', d: project.id, slug: project.title, view: 'table' } : { name: 'issues' })
            // Its own Folder only: re-reading the whole workspace per delete is PER-17.
            await refresh([issue.folder])
            return true
          }}
        >
          {byFields ? (
            // Restorable, as a project's (SPEC §6.5): its number stays its own.
            <p>It leaves every list and search. Its link still opens it, with Restore.</p>
          ) : (
            <p>This publishes a NIP-09 deletion request. Relays may decline it, and copies held elsewhere are unaffected.</p>
          )}
          {/* Deleting the issue never deletes the discussion, and the dialog says so (SHI-3). */}
          {conversations.length > 0 &&
            (byFields ? (
              <p>Its {conversations.length === 1 ? 'conversation stays' : `${conversations.length} conversations stay`} in the team, and come back with it.</p>
            ) : (
              <p>
                Its {conversations.length} {conversations.length === 1 ? 'conversation is a separate event and is' : 'conversations are separate events and are'} not deleted — they stay
                in the team and stop being reachable from here.
              </p>
            ))}
        </ConfirmDialog>
      )}
      {addingIssue && project && (
        <NewIssueDialog
          projects={[{ value: project.addr, label: project.title }]}
          project={{ addr: project.addr, title: project.title }}
          holdKey={`new-issue:${project.addr}`}
          {...(outsideTeam ? { note: `${outsideTeam.name ?? 'Its team'} sets its status and owner.` } : {})}
          onClose={() => {
            newIssue.forget()
            setAddingIssue(false)
          }}
          onCreate={async (draft) => {
            const result = await createIssue(project, state, draft, newIssue.held())
            if (!newIssue.landed(result, say)) return false
            await refresh([result.folder ?? project.contentFolder])
            say('Issue created')
            return true
          }}
        />
      )}
    </BoxReadersContext.Provider>
  )
}
