import { useCallback, useMemo, useState } from 'react'
import { useFormHere } from '@/launcher/forms'
import { useUnfinished } from './creating'
import { useDeletedIssues } from '@/api/useDeletedIssues'
import { createProject, keyProblem, me, projectKeys, setProjectDeleted, suggestKey, takenKeys, type DirectoryView, type WorkspaceState } from '@/api'
import { useThreads } from '@/api/useThreads'
import { day, editedLabel } from '@/lib/time'
import { lastEditOf } from '@/lib/topics'
import type { FolderSummary } from '@estiva-app/interop'
import { NewProjectDialog } from '@/components/NewProjectDialog'
import { ProjectsView, type ProjectsLayout } from '@/views/ProjectsView'
import type { Archives } from '@/lib/archive'
import { projectTabs, type ProjectRowData } from '@/lib/projects'
import { go, href, openedInPlace, type ProjectsTab } from '../router'
import { useTabTitle } from '@/lib/tabTitle'
import { act, type Say } from './act'
import { useReopenHeld } from '@/auth/heldTyping'
import { folderName, projectsIn } from '@/lib/placement'

/** Where the New project dialog holds its fields through a passkey trip (AUT-4). */
const NEW_PROJECT_HOLD = 'new-project'

/** The table or the cards, as this device last chose (SHIPS-7). */
const LAYOUT_KEY = 'ship.projects-layout'

export function storedLayout(): ProjectsLayout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'cards' ? 'cards' : 'table'
  } catch {
    return 'table'
  }
}

/**
 * The projects list from the fold, in tabs by what each status means (SHIPS-7): the route's tab, Active when it
 * names none, as a table or cards. Nothing here recomputes what the fold decided — `archived`, `status` and `lead`
 * are read off the folded project. "Add project" opens the form in a dialog; a created project is on screen only
 * once the relay has been read again.
 *
 * Archived is FOL-46's (`archivesOf`): a project archived itself or with its team is on the Archived tab, and a
 * project counts only the issues not archived on their own.
 */
export function ProjectsPage({ state, directory, teams, archives, tab, folder, say, refresh }: { state: WorkspaceState; directory: DirectoryView; teams: FolderSummary[] | undefined; archives: Archives; tab: ProjectsTab; folder?: string; say: Say; refresh: () => Promise<void> }) {
  const [adding, setAdding] = useState(false)
  const openAdding = useCallback(() => setAdding(true), [])
  const unfinished = useUnfinished('Project')
  const [layout, setLayout] = useState<ProjectsLayout>(storedLayout)
  const chooseLayout = (next: ProjectsLayout) => {
    if (next !== layout) openedInPlace()
    setLayout(next)
    try {
      localStorage.setItem(LAYOUT_KEY, next)
    } catch {
      // A device that keeps nothing still switches; it opens on the table next time.
    }
  }
  useReopenHeld(NEW_PROJECT_HOLD, () => setAdding(true))
  // ⌘K's New project comes here from any other page, and opens this page's (KIN-6).
  useFormHere('project', openAdding)
  // Derived once per read, not per keystroke in the Add project dialog (SHI-4).
  // A key no ref starts with, deleted issues' included (SPEC §6.1): read while the dialog is open.
  const gone = useDeletedIssues(adding).deleted
  const counted = useMemo(() => [...state.issues, ...(gone ?? [])], [state.issues, gone])
  const keys = useMemo(() => {
    const byProject = projectKeys(state.projects, counted)
    return { byProject, taken: takenKeys(state.projects, counted, byProject) }
  }, [state.projects, counted])

  const { lists, deleted } = useMemo(() => {
    // A Folder's Projects lists only the projects in that team (SHIPS-5), by the sidebar's own rule, and names no Folder.
    const here = folder ? projectsIn(state.projects, teams ?? [], folder) : state.projects
    // A deleted project leaves every tab for the Archived tab's Deleted filter (SPEC §6.5).
    const live = here.filter((p) => !p.deleted)
    const tabs = folder ? projectTabs(live, state.issues, archives, directory.personOf) : projectTabs(live, state.issues, archives, directory.personOf, teams ?? [])
    // Who changed each last and when, as a team's page says it of the same project ("Ana, 5h ago").
    const byAddr = new Map(live.map((project) => [project.addr, project]))
    const withEdit = (row: ProjectRowData): ProjectRowData => {
      const project = byAddr.get(row.addr)
      const edit = project?.author && project.createdAt !== undefined ? lastEditOf({ author: project.author, createdAt: project.createdAt, fields: project.fields ?? {} }) : undefined
      return edit ? { ...row, at: edit.at, edited: editedLabel(directory.nameOf(edit.by), edit.at) } : row
    }
    return {
      lists: Object.fromEntries(Object.entries(tabs).map(([id, rows]) => [id, rows.map(withEdit)])) as typeof tabs,
      deleted: here.flatMap((project) =>
        project.deleted
          ? [
              {
                href: href({ name: 'project', d: project.id, slug: project.title, view: 'table' }),
                title: project.title,
                deleted: `Deleted by ${project.deleted.by === me ? 'you' : directory.nameOf(project.deleted.by)} · ${day(project.deleted.at)}`,
                onRestore: () =>
                  act('Restore', () => setProjectDeleted(project, false), say, refresh).then((ok) => {
                    if (ok) say('Project restored')
                  }),
              },
            ]
          : [],
      ),
    }
  }, [state, directory, archives, folder, teams, say, refresh])
  // The load holds a deleted project's newest change only (ALO-5): the Archived tab reads all of them, for its current
  // title, and draws its rows as loading until then rather than by a title it has since lost.
  const deletedHeld = useThreads(state, [], [], tab === 'archived' ? state.projects.filter((p) => p.deleted).map((p) => p.addr) : []).all
  // A team's Projects names the team, in the bar as its chip and in the browser's tab (Katerina, 2 December).
  const team = folder ? { name: folderName(teams, folder), href: href({ name: 'folder', id: folder }) } : undefined
  const title = team ? `${team.name} · Projects` : 'Projects'
  useTabTitle(folder ? title : null)

  return (
    <>
      <ProjectsView
        title={title}
        {...(team ? { team } : {})}
        lists={lists}
        deleted={deleted}
        deletedLoading={!deletedHeld}
        tab={tab}
        onTab={(next) => go({ name: 'projects', tab: next, folder })}
        layout={layout}
        onLayout={chooseLayout}
        showFolder={!folder}
        onAddProject={() => setAdding(true)}
      />
      {adding && (
        <NewProjectDialog
          teams={teams?.map((team) => ({ id: team.id, name: team.name ?? 'Untitled team', hasState: team.hasState, ...(team.private ? { private: true } : {}), ...(team.front ? { front: team.front } : {}) }))}
          team={folder}
          suggestKey={(title) => suggestKey(title, keys.taken)}
          keyProblem={(key) => keyProblem(key, state.projects, counted, keys.byProject)}
          holdKey={NEW_PROJECT_HOLD}
          onClose={() => {
            unfinished.forget()
            setAdding(false)
          }}
          onCreate={async (draft) => {
            const result = await createProject(draft, unfinished.held())
            if (!unfinished.landed(result, say)) return false
            await refresh()
            // A new project is Planned: show it where it now is, not on a tab it is missing from.
            if (tab !== 'all' && tab !== 'planned') go({ name: 'projects', tab: 'planned', folder })
            if (result.unlisted) say(`Project created, but not listed in its team, so Peek will not show it there — ${result.unlisted}`, 'error', 'not-added')
            else say('Project created')
            return true
          }}
        />
      )}
    </>
  )
}
