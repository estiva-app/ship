import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useFormHere } from '@/launcher/forms'
import { useUnfinished } from './creating'
import { issueStatuses, conversationsAbout, createIssue, me, setIssueDeleted, type DirectoryView, type FolderState, type WorkspaceState } from '@/api'
import { useDeletedIssues } from '@/api/useDeletedIssues'
import { act } from './act'
import { day } from '@/lib/time'
import { authorOf } from '@/lib/authorShown'
import type { IssueRowData } from '@/components/IssueRow'
import { NewIssueDialog } from '@/components/NewIssueDialog'
import { IssuesView, type IssuesScope } from '@/views/IssuesView'
import type { Archives } from '@/lib/archive'
import { href, openedInPlace } from '../router'
import { useTabTitle } from '@/lib/tabTitle'
import { type Say } from './act'
import { useReopenHeld } from '@/auth/heldTyping'
import { useThreads } from '@/api/useThreads'
import type { FolderSummary } from '@estiva-app/interop'
import { folderName, projectsIn } from '@/lib/placement'
import { outsideOf } from '@/lib/privateTeams'
import { TeamsYouAreIn } from './useHeldPick'

/** Where the Issues page's New issue dialog holds its fields through a passkey trip (AUT-4). */
const NEW_ISSUE_HOLD = 'new-issue'

/**
 * One issue as the list draws it — status and assignee read off the fold, never recomputed.
 * `counted` is false while the conversations are on the way (APP-5): the row then draws no count.
 */
export function rowFor(issue: FolderState['issues'][number], state: FolderState, directory: DirectoryView, counted = true): IssueRowData {
  const parent = issue.projectAddr ? state.projects.find((p) => p.addr === issue.projectAddr) : undefined
  return {
    addr: issue.addr,
    id: issue.id,
    ref: issue.ref,
    title: issue.title,
    summary: issue.summary,
    status: issue.status,
    ...(issue.stage ? { stage: issue.stage } : {}),
    // The chip names the parent and links to it; a parentless issue (B10),
    // or one whose project is not in this read, shows none.
    project: parent ? { title: parent.title, href: href({ name: 'project', d: parent.id, slug: parent.title, view: 'table' }) } : undefined,
    assignee: issue.assignee ? directory.personOf(issue.assignee) : undefined,
    openedBy: authorOf(directory, issue.author),
    at: issue.createdAt,
    conversations: counted ? conversationsAbout(state.conversations, issue.addr).length : undefined,
  }
}

export const hrefForIssue = (issue: { id: string; title?: string }) =>
  href({ name: 'issue', d: issue.id, slug: issue.title })

/**
 * Every issue the reader can see, or a Folder's: the All and Assigned to me
 * tabs (a screen choice, not a route — as today) over the grouped list. "Assigned to me" is by the viewer's key. The
 * list is what `loadAll` could read, and nothing here calls it complete.
 * "Add issue" asks which project, since none is selected here.
 *
 * An archived issue, or one archived with its project or its team (FOL-46),
 * is listed only under Archived, and a deleted one under Archived's Deleted
 * filter (Miky, 19 Nov); a link still opens either. An archived project is
 * not offered for a new issue.
 */
export function IssuesPage({ state, directory, teams, archives, folder, say, refresh }: { state: WorkspaceState; directory: DirectoryView; teams: FolderSummary[] | undefined; archives: Archives; folder?: string; say: Say; refresh: (folders?: string[]) => Promise<void> }) {
  // Opens on your own work (Miky, 2 November).
  const [scope, setScope] = useState<IssuesScope>('mine')
  const [adding, setAdding] = useState(false)
  const openAdding = useCallback(() => setAdding(true), [])
  const unfinished = useUnfinished('Issue')
  useReopenHeld(NEW_ISSUE_HOLD, () => setAdding(true))
  // ⌘K's Add issue with no project open comes here, and opens this page's (KIN-6).
  useFormHere('issue', openAdding)
  // A Folder's Issues are the issues of the projects in it (SHIPS-5), and its Add issue offers only those projects.
  const yours = useContext(TeamsYouAreIn)
  const projects = useMemo(() => (folder ? projectsIn(state.projects, teams ?? [], folder) : state.projects), [state, folder, teams])
  const { live, archivedIssues } = useMemo(() => {
    const here = folder ? new Set(projects.map((project) => project.addr)) : undefined
    const inScope = state.issues.filter((issue) => !here || (!!issue.projectAddr && here.has(issue.projectAddr)))
    return { live: inScope.filter((issue) => !archives.ofIssue(issue)), archivedIssues: inScope.filter((issue) => archives.ofIssue(issue)) }
  }, [state, archives, folder, projects])
  // The deleted ones are read anew each time the Archived tab opens (SPEC §6.5), never on a load.
  const gone = useDeletedIssues(scope === 'archived', true)
  // The numbering read starts as the dialog opens, so it runs while the title is typed, not after Create issue (SHI-101).
  useDeletedIssues(adding)
  // A read that did not answer is said, not drawn as "none": someone looking for a deleted issue must not conclude it is gone.
  useEffect(() => {
    if (gone.failed) say('Deleted issues could not load. Open Archived again to retry.', 'error', 'not-loaded')
  }, [gone.failed, say])
  const deleted = useMemo(() => {
    const here = folder ? new Set(projects.map((project) => project.addr)) : undefined
    // The ones this page's load holds too: every deleted one before the switch, and any heard deleted since.
    const read = gone.deleted ?? []
    const known = new Set(read.map((issue) => issue.addr))
    return [...read, ...(gone.deleted ? (state.deletedIssues ?? []).filter((issue) => !known.has(issue.addr)) : [])]
      .filter((issue) => !here || (!!issue.projectAddr && here.has(issue.projectAddr)))
      .map((issue) => ({
        href: hrefForIssue(issue),
        title: [issue.ref, issue.title || 'Untitled issue'].filter(Boolean).join(' '),
        deleted: `Deleted by ${issue.deleted!.by === me ? 'you' : directory.nameOf(issue.deleted!.by)} · ${day(issue.deleted!.at)}`,
        onRestore: () =>
          act('Restore', () => setIssueDeleted(issue, false), say, refresh).then((ok) => {
            if (!ok) return
            say('Issue restored')
            gone.reload()
          }),
      }))
  }, [gone, state.deletedIssues, folder, projects, directory, say, refresh])
  // A row counts its issue's conversations wherever they are, so every Folder's, read after the rows draw (APP-5).
  const counted = useThreads(state, state.folders).all
  const rows = useMemo(() => live.map((issue) => rowFor(issue, state, directory, counted)), [live, state, directory, counted])
  const archivedRows = useMemo(() => archivedIssues.map((issue) => rowFor(issue, state, directory, counted)), [archivedIssues, state, directory, counted])
  const mine = useMemo(() => new Set(live.filter((issue) => issue.assignee === me).map((issue) => issue.addr)), [live])
  const projectOptions = useMemo(
    () => projects.filter((p) => !p.deleted && !archives.ofProject(p.addr)).map((p) => ({ value: p.addr, label: p.title })),
    [projects, archives],
  )

  // A team's Issues names the team, in the bar as its chip and in the browser's tab (Katerina, 2 December).
  const team = folder ? { name: folderName(teams, folder), href: href({ name: 'folder', id: folder }) } : undefined
  const title = team ? `${team.name} · Issues` : 'Issues'
  useTabTitle(folder ? title : null)

  return (
    <>
      <IssuesView title={title} {...(team ? { team } : {})} issues={rows} statuses={issueStatuses()} mine={mine} scope={scope} onScope={(next) => {
        if (next !== scope) openedInPlace()
        setScope(next)
      }} hrefFor={hrefForIssue} onAddIssue={() => setAdding(true)} archived={archivedRows} deleted={deleted} deletedLoading={scope === 'archived' && !gone.deleted} />
      {adding && (
        <NewIssueDialog
          projects={projectOptions}
          holdKey={NEW_ISSUE_HOLD}
          // A project on a private team's front, chosen by someone outside it: who sorts what they file (PRI-7).
          note={(addr) => {
            const outside = outsideOf(teams, yours, state.projects.find((p) => p.addr === addr)?.contentFolder)
            return outside && `${outside.name ?? 'Its team'} sets its status and owner.`
          }}
          onClose={() => {
            unfinished.forget()
            setAdding(false)
          }}
          onCreate={async (draft) => {
            const project = state.projects.find((p) => p.addr === draft.projectAddr)
            if (!project) {
              say('Pick a project for this issue.', 'error', null)
              return false
            }
            const result = await createIssue(project, state, draft, unfinished.held())
            if (!unfinished.landed(result, say)) return false
            // Its team alone, as on a project's page: the whole workspace held the dialog about 3 s more (SHI-101).
            await refresh([result.folder ?? project.contentFolder])
            say('Issue created')
            return true
          }}
        />
      )}
    </>
  )
}
