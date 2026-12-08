/**
 * A link Ship hands out to a file inside a private team carries no title (PRI-5, SPEC §7.7): the route Ship draws, the
 * address bar, and a topic's link to Peek. A file in an open team, or in a private team's front, keeps its title.
 */
import { beforeEach, describe, expect, test } from 'vitest'
import { KIND_BARE_FILE } from '@estiva-app/interop'
import { href } from '@/router'
import { forgetInside, rememberFileTeams, rememberPrivateTeams } from './insideLinks'
import { pagePathOf } from './fileLinks'
import { topicHref, topicInPeek } from './topicLinks'

const PK = 'c'.repeat(64)
const INSIDE = '11111111-1111-4111-8111-111111111111'
const OPEN = '22222222-2222-4222-8222-222222222222'
const FRONT = '33333333-3333-4333-8333-333333333333'
const PRIVATE_TEAM = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

beforeEach(() => {
  forgetInside()
  rememberFileTeams([
    { address: `30850:${PK}:${INSIDE}`, team: PRIVATE_TEAM },
    { address: `30850:${PK}:${OPEN}`, team: 'open-team' },
    { address: `${KIND_BARE_FILE}:${PK}:${FRONT}`, team: 'the-front' },
  ])
})

describe('a link into a private team carries no title', () => {
  test('a project inside a private team: its route has no words of its title', () => {
    rememberPrivateTeams([{ id: PRIVATE_TEAM, private: true }, { id: 'open-team' }, { id: 'the-front' }])
    expect(href({ name: 'issue', d: INSIDE, slug: 'Budget 2027' })).not.toMatch(/budget/i)
    expect(pagePathOf(30850, INSIDE, 'Budget 2027')).toMatch(new RegExp(`/${INSIDE}$`))
  })

  test('a project in an open team, and a topic on a private team’s front, keep theirs', () => {
    rememberPrivateTeams([{ id: PRIVATE_TEAM, private: true }, { id: 'open-team' }, { id: 'the-front' }])
    expect(pagePathOf(30850, OPEN, 'Launch plan')).toContain('launch-plan')
    expect(topicHref(`${KIND_BARE_FILE}:${PK}:${FRONT}`, 'Ask Leadership')).toContain('ask-leadership')
  })

  test('before the teams are read, a file whose team is known loses its title rather than leak it', () => {
    expect(pagePathOf(30850, OPEN, 'Launch plan')).not.toContain('launch')
  })

  test('a file another author holds by the same id in an open team still gets no title', () => {
    rememberFileTeams([{ address: `30850:${'d'.repeat(64)}:${INSIDE}`, team: 'open-team' }])
    rememberPrivateTeams([{ id: PRIVATE_TEAM, private: true }, { id: 'open-team' }])
    expect(pagePathOf(30850, INSIDE, 'Budget 2027')).not.toMatch(/budget/i)
  })

  test('a topic inside a private team: its link to Peek has no title either', () => {
    rememberFileTeams([{ address: `${KIND_BARE_FILE}:${PK}:${INSIDE}`, team: PRIVATE_TEAM }])
    rememberPrivateTeams([{ id: PRIVATE_TEAM, private: true }])
    expect(topicInPeek('https://peek.estiva.app/x', `${KIND_BARE_FILE}:${PK}:${INSIDE}`, 'Offsite plans')).not.toMatch(/offsite/i)
  })
})
