import { describe, expect, it } from 'vitest'
import { archivedLine, archivesOf, lockedReason, ownArchive } from './archive'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const PROJECT = '30850:x:hive'
const OTHER_PROJECT = '30850:x:orchard'
const ISSUE = '30851:x:spring'
const LONE = '30851:x:lone'

type Fields = Record<string, { value: string; by: string; at: number; id: string }>
// Each field's winner names its change by id, as the shared read gives it; `w` is the winning one.
const field = (value: string, by = A, at = 10) => ({ value, by, at, id: 'w' })
const change = (target: string, value: string, note = '', id = 'w') => ({ id, target, field: 'archived', value, note })

describe('ownArchive — the winning change, and its note as the resolution (FOL-46)', () => {
  it('reads the winner off the shared read and the note off the change that won', () => {
    const file = { addr: PROJECT, fields: { archived: field('true', B, 20) } }
    const activity = [change(PROJECT, 'true', 'first', 'c1'), change(PROJECT, '', '', 'c2'), change(PROJECT, 'true', 'Moved to the orchard.')]
    expect(ownArchive(file, activity)).toEqual({ by: B, at: 20, resolution: 'Moved to the orchard.' })
  })

  it('is nothing once an empty value restored it', () => {
    expect(ownArchive({ addr: PROJECT, fields: { archived: field('') } }, [change(PROJECT, 'true'), change(PROJECT, '')])).toBeUndefined()
    expect(ownArchive({ addr: PROJECT, fields: {} }, [])).toBeUndefined()
  })

  it('does not read Ship’s old placeholder note, or an empty one, as a resolution', () => {
    const file = { addr: PROJECT, fields: { archived: field('true') } }
    expect(ownArchive(file, [change(PROJECT, 'true', 'archived')])).toEqual({ by: A, at: 10 })
    expect(ownArchive(file, [change(PROJECT, 'true', '  ')])).toEqual({ by: A, at: 10 })
  })
})

describe('archivesOf — the cascade is read, never written', () => {
  const project = (addr: string, archived = false, contentFolder = 'own') => ({
    addr,
    title: addr === PROJECT ? 'Hive' : 'Orchard',
    contentFolder,
    fields: (archived ? { archived: field('true') } : {}) as Fields,
  })
  const issue = (addr: string, projectAddr?: string, archived = false) => ({
    addr,
    projectAddr,
    fields: (archived ? { archived: field('true', B) } : {}) as Fields,
  })

  it('an issue is archived with its project, and says which', () => {
    const archives = archivesOf({
      projects: [project(PROJECT, true)],
      issues: [issue(ISSUE, PROJECT)],
      activity: [change(PROJECT, 'true', 'Swarmed.')],
    })
    expect(archives.ofIssue({ addr: ISSUE })).toEqual({ by: A, at: 10, resolution: 'Swarmed.', with: { kind: 'project', addr: PROJECT, title: 'Hive' } })
  })

  it('restoring the project restores the issue, which was never written to', () => {
    const archives = archivesOf({ projects: [project(PROJECT)], issues: [issue(ISSUE, PROJECT)], activity: [change(PROJECT, 'true'), change(PROJECT, '')] })
    expect(archives.ofIssue({ addr: ISSUE })).toBeUndefined()
  })

  it('an issue archived on its own stays archived, with no `with`, whatever its project does', () => {
    const archives = archivesOf({ projects: [project(PROJECT)], issues: [issue(LONE, PROJECT, true)], activity: [change(LONE, 'true', 'Duplicate.')] })
    expect(archives.ofIssue({ addr: LONE })).toEqual({ by: B, at: 10, resolution: 'Duplicate.' })
  })

  it('a project is archived with its team when every team listing it is archived', () => {
    const team = { id: 'team', name: 'Apiary', channel: '39000:r:team', addresses: [PROJECT], archived: { by: A, at: 30, resolution: 'Season over.' } }
    const live = { id: 'live', name: 'Orchard', addresses: [OTHER_PROJECT] }
    const archives = archivesOf({ projects: [project(PROJECT), project(OTHER_PROJECT)], issues: [issue(ISSUE, PROJECT)], activity: [] }, [team, live])
    expect(archives.ofProject(PROJECT)).toEqual({
      by: A,
      at: 30,
      resolution: 'Season over.',
      with: { kind: 'folder', addr: '39000:r:team', id: 'team', title: 'Apiary' },
    })
    expect(archives.ofProject(OTHER_PROJECT)).toBeUndefined()
    // …and its issues with it, naming what is actually archived: the team, not the project (PEEKM-2).
    expect(archives.ofIssue({ addr: ISSUE })?.with).toEqual({ kind: 'folder', addr: '39000:r:team', id: 'team', title: 'Apiary' })
    expect(archivedLine(archives.ofIssue({ addr: ISSUE }))).toBe('Unarchive the team to comment.')
  })

  it('a project also listed by a live team stays visible', () => {
    const archived = { id: 'team', addresses: [PROJECT], archived: { by: A, at: 30 } }
    const live = { id: 'live', addresses: [PROJECT] }
    expect(archivesOf({ projects: [project(PROJECT)], issues: [], activity: [] }, [archived, live]).ofProject(PROJECT)).toBeUndefined()
  })

  it('a project no state lists is placed by its own Folder, as the sidebar places it', () => {
    const own = { id: 'own', archived: { by: A, at: 30 } }
    expect(archivesOf({ projects: [project(PROJECT)], issues: [], activity: [] }, [own]).ofProject(PROJECT)?.with?.id).toBe('own')
  })

  it("a project filed on a private team's front, which no list an outsider reads names, is archived with its team", () => {
    // The outsider reads the team (its front folded in) but not its inside list, so only the project's room places it.
    const team = { id: 'leadership', name: 'Leadership', channel: '39000:r:leadership', front: 'front-of-leadership', archived: { by: A, at: 30 } }
    const archives = archivesOf({ projects: [project(PROJECT, false, 'front-of-leadership')], issues: [], activity: [] }, [team])
    expect(archives.ofProject(PROJECT)?.with).toEqual({ kind: 'folder', addr: '39000:r:leadership', id: 'leadership', title: 'Leadership' })
    // Unarchived, it is back.
    expect(archivesOf({ projects: [project(PROJECT, false, 'front-of-leadership')], issues: [], activity: [] }, [{ ...team, archived: undefined }]).ofProject(PROJECT)).toBeUndefined()
  })
})

describe('archivedLine — the line in the comment box’s place, in every app’s words (PEEKM-2)', () => {
  it('names the file itself, or what is archived above it, by its kind', () => {
    expect(archivedLine(undefined)).toBeUndefined()
    expect(archivedLine({ by: A, at: 10 })).toBe('Archived. Unarchive it to comment.')
    const archives = archivesOf({ projects: [{ addr: PROJECT, title: 'Hive', fields: { archived: field('true') } }], issues: [{ addr: ISSUE, projectAddr: PROJECT, fields: {} }], activity: [] })
    expect(archivedLine(archives.ofIssue({ addr: ISSUE }))).toBe('Unarchive the project to comment.')
  })
})

describe('lockedReason — an archived file is read until it is unarchived (SHI-36)', () => {
  it('locks nothing that is not archived', () => {
    expect(lockedReason(undefined)).toBeUndefined()
  })

  it('names what to unarchive: the file itself, its project, or its Folder', () => {
    expect(lockedReason({ by: A, at: 10 })).toBe('Unarchive to edit')
    expect(lockedReason({ by: A, at: 10, with: { kind: 'project', addr: PROJECT, title: 'Hive' } })).toBe('Unarchive its project to edit')
    expect(lockedReason({ by: A, at: 10, with: { kind: 'folder', addr: 'f', id: 'f', title: 'Steer' } })).toBe('Unarchive its team to edit')
  })
})
