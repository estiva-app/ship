/**
 * What is archived in this workspace, and what is archived with it — FOL-46.
 *
 * **One field for every file.** A project, an issue and a Folder are each
 * archived by a change setting `archived` on its address, and restored by an
 * empty value; the change's note is the resolution the person gave. Ship's fold
 * already carries the winning value in `fields.archived`, and the activity list
 * holds the change it came from, which is where the note is.
 *
 * **The cascade is read, never written.** An issue is archived with its
 * project; a project is archived with its team when every team that lists it
 * is archived. Nothing is published to the children, so unarchiving the parent
 * restores exactly what was there — the rule interop applies to every app's
 * Folder listing, drawn here from Ship's own fold.
 *
 * Generic over the shapes it reads, so this file knows no kinds.
 */
import { archivedAncestorOf } from '@estiva-app/interop'
import { placedIn } from './placement'
import { archivedLine as sharedArchivedLine, type ArchiveDialogProps, type ArchivedNoticeProps } from '@estiva-app/ui'
import { groupedBy } from './grouped'
import { ago } from './time'
import { ARCHIVED_OR_DELETED } from '../nostr/files'

/** Ship wrote this note on every archive before FOL-46; it is not a resolution. */
export const PLACEHOLDER_NOTE = 'archived'

/** An archive, as a page draws it. */
export interface ArchiveState {
  /** Who archived it — the parent's archiver when it is archived `with` one. */
  by: string
  /** When, in seconds. */
  at: number
  resolution?: string
  /** Present when the file is hidden only because this parent is archived. `id` is a Folder's, for its page. */
  with?: { kind: 'project' | 'folder'; addr: string; title: string; id?: string }
}

interface Archivable {
  addr: string
  /** Each field's winning change: its `id` names the change in the activity list. */
  fields: Record<string, { value: string; by: string; at: number; id: string }>
}

interface ChangeLike {
  id: string
  target: string
  field: string
  value: string
  note: string
}

interface FolderLike {
  id: string
  name?: string
  channel?: string
  /** A private team's front (SPEC §3): its files are the team's. */
  front?: string
  addresses?: readonly string[]
  ids?: readonly string[]
  archived?: { by: string; at: number; resolution?: string }
}

/** The changes that archived or restored a file, by that file. */
const archivingOf = groupedBy<ChangeLike>((change) => (change.field === 'archived' ? [change.target] : []))

/** The file's own archive, if the winning `archived` change archived it. */
export function ownArchive(file: Archivable, activity: readonly ChangeLike[]): ArchiveState | undefined {
  const winner = file.fields.archived
  // Only `true`, as the fold and every manifest reader read it (SPEC §6.5, TES-2).
  if (winner?.value !== ARCHIVED_OR_DELETED) return undefined
  // The change that won, as the shared read counted it (MOV-4): its note is the resolution.
  const change = archivingOf(activity, file.addr).findLast((c) => c.id === winner.id)
  const note = change?.note.trim()
  return {
    by: winner.by,
    at: winner.at,
    ...(note && note !== PLACEHOLDER_NOTE ? { resolution: change!.note } : {}),
  }
}

/**
 * Why an archived file's own fields cannot change: its title, description and
 * rail stay shut until it is unarchived, while Archive and Delete stay open
 * (Miky, SHI-36). Ship's courtesy, not the relay's rule — the relay does not
 * know an archive and accepts the write from any other app.
 */
export function lockedReason(archive: ArchiveState | undefined): string | undefined {
  if (!archive) return undefined
  if (archive.with?.kind === 'project') return 'Unarchive its project to edit'
  if (archive.with?.kind === 'folder') return 'Unarchive its team to edit'
  return 'Unarchive to edit'
}

/**
 * The line in the comment box's place on an archived file: it takes no new
 * comment or reaction, in every app (Miky, 2026-10-17, reversing SHI-36's
 * "comments stay open"). The words are estiva-ui's, the same in every app;
 * Ship names what is archived by its kind.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-is-archived-with-the-closest-archived-file-above-it.md
 */
export function archivedLine(archive: ArchiveState | undefined): string | undefined {
  return sharedArchivedLine(archive && (archive.with ? { with: archive.with.addr } : {}), archive?.with?.kind === 'folder' ? 'team' : archive?.with?.kind)
}

/** The kit's `ArchiveDialog`, in Ship's words: the apps whose lists it leaves, and how to get it back (FOL-46). */
export const ARCHIVE_WORDS: Pick<ArchiveDialogProps, 'apps' | 'getBack'> = {
  apps: ['Ship', 'Peek'],
  getBack: 'Nothing is deleted: a link still opens it, and Unarchive brings everything back as it was.',
}

/**
 * The last line when archiving a private team, whose archive and its resolution everyone in the company reads (SPEC §3).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/whether-a-private-team-is-archived-is-read-by-the-whole-company.md
 */
export const PRIVATE_TEAM_GET_BACK = `${ARCHIVE_WORDS.getBack} Anyone can see it's archived, and the resolution.`

/**
 * The kit's `ArchivedNotice`, said in Ship's words: who by name, when as Ship
 * says a time ("3h ago"), and what it is archived with by its kind, a team
 * by its noun (FOL-46, TEA-8).
 */
export function archivedNoticeOf(archive: ArchiveState, nameOf: (pubkey: string) => string): Pick<ArchivedNoticeProps, 'by' | 'when' | 'resolution' | 'withWhat' | 'withTitle'> {
  return {
    by: nameOf(archive.by),
    when: ago(archive.at),
    ...(archive.resolution ? { resolution: archive.resolution } : {}),
    ...(archive.with ? { withWhat: archive.with.kind === 'folder' ? 'team' : archive.with.kind, withTitle: archive.with.title } : {}),
  }
}

export interface Archives {
  /** The project's archive: its own, or its team's when every team listing it is archived. */
  ofProject: (addr: string) => ArchiveState | undefined
  /** The issue's archive: its own, or its project's. */
  ofIssue: (issue: { addr: string }) => ArchiveState | undefined
}

/**
 * Every archive in the workspace, and the cascade.
 *
 * `folders` is the whole listing (`useFolders`), archived Folders included —
 * `topLevelFolders` has already left those out, and without them a project in
 * an archived team would look like one in no team at all.
 */
export function archivesOf(
  state: {
    projects: readonly (Archivable & { title: string; contentFolder?: string })[]
    issues: readonly (Archivable & { projectAddr?: string })[]
    activity: readonly ChangeLike[]
  },
  folders: readonly FolderLike[] = [],
): Archives {
  const projects = new Map<string, ArchiveState | undefined>()
  for (const project of state.projects) {
    const own = ownArchive(project, state.activity)
    if (own) {
      projects.set(project.addr, own)
      continue
    }
    // Placed as the sidebar places it (`placedIn`): by the states that list it, then by its own Folder, a private
    // team's front being its team's, so a project filed on a front follows its team's archive for everyone.
    // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/whether-a-private-team-is-archived-is-read-by-the-whole-company.md
    const placed = placedIn({ addr: project.addr, folder: project.contentFolder }, folders)
    const archivedTeam = placed.length && placed.every((folder) => folder.archived) ? placed[0] : undefined
    projects.set(
      project.addr,
      archivedTeam?.archived
        ? {
            ...archivedTeam.archived,
            with: { kind: 'folder', addr: archivedTeam.channel ?? archivedTeam.id, id: archivedTeam.id, title: archivedTeam.name ?? 'Untitled team' },
          }
        : undefined,
    )
  }
  const titleOf = new Map(state.projects.map((project) => [project.addr, project.title]))
  const issues = new Map<string, ArchiveState | undefined>()
  for (const issue of state.issues) {
    const own = ownArchive(issue, state.activity)
    if (own) {
      issues.set(issue.addr, own)
      continue
    }
    // SPEC §6.5's walk, interop's: an issue's parent is its project, a project's
    // is none in Ship's fold (its team stays Ship's own rule, above). `with` is
    // what is actually archived — the team, when only the team is.
    const projectAddr = issue.projectAddr
    const ancestor = archivedAncestorOf(
      issue.addr,
      (addr) => (addr === issue.addr ? projectAddr : undefined),
      (addr) => {
        const archive = projects.get(addr)
        return archive && { by: archive.by, at: archive.at, ...(archive.resolution ? { resolution: archive.resolution } : {}), ...(archive.with ? { with: archive.with.addr } : {}) }
      },
    )
    // Back to Ship's shape from the address interop named: a project, or the team its project is archived with.
    const named = ancestor?.with
    const withState: ArchiveState['with'] | undefined = !named
      ? undefined
      : titleOf.has(named)
        ? { kind: 'project', addr: named, title: titleOf.get(named) || 'its project' }
        : [...projects.values()].find((archive) => archive?.with?.addr === named)?.with
    issues.set(issue.addr, ancestor && withState ? { ...ancestor, with: withState } : undefined)
  }
  return {
    ofProject: (addr) => projects.get(addr),
    ofIssue: (issue) => issues.get(issue.addr),
  }
}
