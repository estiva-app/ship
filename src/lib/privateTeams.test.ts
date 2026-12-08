import { describe, expect, it } from 'vitest'
import { outsideOf, privateRoomOf, readsLabel } from './privateTeams'

const LEADERSHIP = { id: 'leadership', name: 'Leadership', private: true, front: 'leadership-front' }
const PRODUCT = { id: 'product', name: 'Product' }
const TEAMS = [LEADERSHIP, PRODUCT]

describe('a private team’s two rooms in Ship (PRI-7)', () => {
  it('a project on the front reads "Everyone", one inside "Leadership only", and an open team’s says nothing', () => {
    const front = privateRoomOf(TEAMS, 'leadership-front')!
    const inside = privateRoomOf(TEAMS, 'leadership')!
    expect(readsLabel(front.team.name, front.front)).toBe('Everyone')
    expect(readsLabel(inside.team.name, inside.front)).toBe('Leadership only')
    expect(privateRoomOf(TEAMS, 'product')).toBeUndefined()
  })

  it('someone known to be outside the team is outside on its front; a member is not', () => {
    expect(outsideOf(TEAMS, new Set(['product']), 'leadership-front')).toBe(LEADERSHIP)
    expect(outsideOf(TEAMS, new Set(['leadership']), 'leadership-front')).toBeUndefined()
  })

  it('nobody is drawn outside while the teams you are in are read, nor in an open team', () => {
    expect(outsideOf(TEAMS, undefined, 'leadership-front')).toBeUndefined()
    expect(outsideOf(TEAMS, new Set(), 'product')).toBeUndefined()
  })
})
