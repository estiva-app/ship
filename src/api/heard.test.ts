import { describe, expect, it } from 'vitest'
import { cardTeams } from './heard'
import type { WorkspaceState } from '@/nostr/store'

const project = (addr: string, contentFolder: string) => ({ addr, contentFolder })
const issue = (addr: string, folder: string, projectAddr?: string) => ({ addr, folder, projectAddr })
const state = (s: { projects: unknown[]; issues: unknown[]; folders: string[] }) => s as unknown as Pick<WorkspaceState, 'projects' | 'issues' | 'folders'>

describe('cardTeams — which Ship cards the live socket keeps current (cdd9cdb8)', () => {
  it('a project is heard in its own team and its issues’ teams, an issue in its own and its project’s', () => {
    const teams = cardTeams(state({ projects: [project('P', 't1')], issues: [issue('I1', 't1', 'P'), issue('I2', 't2', 'P')], folders: ['t1', 't2'] }))
    expect(teams.get('P')?.sort()).toEqual(['t1', 't2'])
    expect(teams.get('I2')?.sort()).toEqual(['t1', 't2'])
  })

  it('a card with any team the socket does not watch stays on the tick', () => {
    const teams = cardTeams(state({ projects: [project('P', 't1')], issues: [issue('I1', 't3', 'P'), issue('I4', 't1')], folders: ['t1'] }))
    expect(teams.has('P')).toBe(false)
    expect(teams.has('I1')).toBe(false)
    expect(teams.get('I4')).toEqual(['t1'])
  })
})
