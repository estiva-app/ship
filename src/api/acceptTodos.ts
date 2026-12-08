import type { Issue, Project } from '../nostr/files'
import { suggestKey, takenKeys } from '../nostr/keys'
import { makeTodoAnIssue, setJournalStatus, type SuggestionAnswer } from './journalWrites'
import type { ScopeLine } from './useScope'
import { createProject, type Visible } from './writes'

/**
 * Accept and Accept all (SCO-8): each To-do put where the suggestion waiting on it says, by the very answer a person
 * gives by hand (SCO-6's Later and Not doing, SCO-7's Make it an issue), signed as them and naming that suggestion as
 * accepted. One change per To-do, one after another; the first that fails stops the rest, so the person knows which
 * did not land.
 *
 * A run counts what it makes as it goes, since Ship reads them back only once, at the end, and the page keeps that
 * count across runs (`earlier`): two issues made in one project get two refs, and To-dos Claude suggested for the
 * same follow-up project go into the one project the first of them made (story 7b), never a second of that name.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-suggestion-is-a-signed-statement-beside-the-item-and-an-accept-is-one-change-that-names-it.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/where-claude-would-put-a-to-do-is-a-suggestion-any-app-shows-and-a-person-accepts.md
 */

export interface AcceptRun {
  /** The team a follow-up project is made in: this project's, since a convert never changes a file's team. */
  team: { folder: string; hasState?: boolean }
  /** What this reader holds now, for numbering refs and finding the projects a suggestion names. */
  visible: Visible
  /** Who is accepting: a follow-up project they made earlier takes the rest of its group. */
  me: string
  /** A To-do whose status was written, so its buttons wait for the read that shows it. */
  answered?: (line: ScopeLine) => void
  /**
   * What earlier runs on this page made and Ship may not have read back yet: the refs they numbered and the follow-up
   * projects they made. A run adds its own, so the next Accept, pressed before the read lands, numbers after them and
   * puts the rest of a follow-up group into the same project. The caller runs one Accept at a time.
   */
  earlier?: { refs: string[]; projects: Project[] }
}

export interface AcceptResult {
  /** How many To-dos landed where suggested. */
  accepted: number
  /** The follow-up projects made, by address. */
  made: string[]
  /** The To-do that did not land, and why, in words a person reads; the ones after it were not tried. */
  failed?: { line: ScopeLine; reason: string }
}

const NOT_HELD = 'The project it suggests isn’t one you can see just now, so nothing was changed. Reload and try again.'
const NO_TEAM = 'Its team is still being read, so nothing was changed. Try again in a moment.'

export async function acceptSuggestions(lines: readonly ScopeLine[], run: AcceptRun): Promise<AcceptResult> {
  const earlier = run.earlier ?? { refs: [], projects: [] }
  const held = new Set(run.visible.projects.map((p) => p.addr))
  const projects = [...run.visible.projects, ...earlier.projects.filter((p) => !held.has(p.addr))]
  // Refs numbered here and not read back yet: held as issues, so the next convert into the same project takes the next.
  const visible = (): Visible => ({
    ...run.visible,
    projects,
    issues: [...run.visible.issues, ...earlier.refs.map((ref) => ({ addr: `numbered:${ref}`, ref }) as unknown as Issue)],
  })
  const result: AcceptResult = { accepted: 0, made: [] }

  /**
   * The follow-up project of this title: one this page made for a suggestion (whatever this machine's clock said), else
   * one you made in this team since Claude suggested it (an earlier Accept, before a reload), else a new one. Never
   * someone else's project of that name: the suggestion is a new project, and only you made that one.
   */
  const followUp = async (title: string, suggestedAt: number): Promise<Project | string> => {
    const name = title.trim()
    const made =
      earlier.projects.find((p) => p.title.trim() === name) ??
      projects.find((p) => p.author === run.me && p.contentFolder === run.team.folder && !p.deleted && p.title.trim() === name && p.createdAt * 1000 >= suggestedAt)
    if (made) return made
    if (run.team.hasState === undefined) return NO_TEAM
    const key = suggestKey(name, takenKeys(projects, visible().issues))
    const created = await createProject({ title: name, description: '', summary: '', key, team: { folder: run.team.folder, hasState: run.team.hasState } })
    if (!created.ok) return created.reason
    // The new project as numbering needs it: its address, its team and the key just written with it (as New project… does).
    const project = { addr: created.addr, id: created.addr.split(':')[2] ?? '', title: name, key, contentFolder: run.team.folder, createdAt: Math.floor(Date.now() / 1000), fields: {} } as unknown as Project
    projects.push(project)
    earlier.projects.push(project)
    result.made.push(created.addr)
    return project
  }

  for (const line of lines) {
    const suggestion = line.place === 'decide' && line.suggestion?.waiting ? line.suggestion : undefined
    if (!suggestion) continue
    // Accept is the suggestion's own yes: written only while it still waits (record a-suggestion-is-a-signed-statement…).
    const yes: SuggestionAnswer = { suggestion: suggestion.id, marker: 'accepts', only: true }
    const { place } = suggestion
    let failed: string | undefined
    if (place.to === 'keep' || place.to === 'turn-down') {
      const written = await setJournalStatus(line.todo, place.to === 'keep' ? 'open' : 'rejected', '', yes)
      if (written.ok) run.answered?.(line)
      else failed = written.reason
    } else {
      const target = place.to === 'issue' ? (projects.find((p) => p.addr === place.project) ?? NOT_HELD) : await followUp(place.title, suggestion.at)
      if (typeof target === 'string') failed = target
      else {
        // Into the milestone it names (ISSU-6); a follow-up project has none yet.
        const made = await makeTodoAnIssue(line.todo, target, visible(), yes, place.to === 'issue' ? (place.milestone ?? '') : '')
        if (!made.ok) failed = made.reason
        else if (made.ref) earlier.refs.push(made.ref)
      }
    }
    if (failed !== undefined) return { ...result, failed: { line, reason: failed } }
    result.accepted++
  }
  return result
}
