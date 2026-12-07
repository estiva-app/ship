/**
 * A reopened conversation's link cards come from the copy on the device (8f26f67d), and once the screen is live a
 * file in a team the person has left drops at once (Miky, 7 Dec; record
 * ship-shows-a-reopened-screen-as-it-was-last-seen-while-the-sign-in-can-still-be-used). Here the copy holds a project
 * in team A listing two issues, one in team A and one in team B, which the person has left. How the cards are built
 * from events is interop's `resolveForeignRoots`, covered there; this answers with fixed cards, so the test sees which
 * team the copy says each one is in, and what is left of it once live.
 */
import { describe, expect, it, vi } from 'vitest'
import type { ForeignObject } from './foreign'

const PK = 'a'.repeat(64)
const PROJECT = `30850:${PK}:project`
const IN_A = `30851:${PK}:in-a`
const IN_B = `30851:${PK}:in-b`

const held = vi.hoisted(() => ({
  // Each file's event in the copy, by its address, and the team its `h` names.
  teams: new Map<string, string | undefined>(),
}))

vi.mock('./store', () => ({ signer: { kind: 'local' }, relay: { query: async () => [], queryAll: async () => [] }, times: undefined }))
vi.mock('../nostr/copyRelay', () => ({
  copyRelay: () => {
    const query = async (filters: { kinds: number[]; authors: string[]; '#d': string[] }[]) =>
      filters.flatMap((filter) => {
        const address = `${filter.kinds[0]}:${filter.authors[0]}:${filter['#d'][0]}`
        if (!held.teams.has(address)) return []
        const team = held.teams.get(address)
        return [{ kind: filter.kinds[0], pubkey: filter.authors[0], tags: [['d', filter['#d'][0]], ...(team ? [['h', team]] : [])] }]
      })
    return { query, queryAll: query, queryTimes: async () => ({}) }
  },
}))
vi.mock('@estiva-app/interop', async (actual) => ({
  ...(await actual<object>()),
  resolveForeignRoots: async (addresses: string[]) => {
    const file = (address: string, title: string) => ({ ref: address, address, title, slots: {}, meta: [], actions: [] })
    return addresses.map((address) => ({ ...file(address, 'Project'), children: [file(IN_A, 'Issue in A'), file(IN_B, 'Issue in B')] }))
  },
  peopleViaRelay: () => async () => ({}),
}))

const { cardsFromCopy, copyCardOnceLive } = await import('./foreign')

const rows = (card: ForeignObject | undefined) => card?.children?.map((child) => (child as unknown as { title: string }).title)

describe('cardsFromCopy — once the screen is live, a file in a team the person has left drops (8f26f67d)', () => {
  it('keeps the card and its rows in a team the person is in, and drops a row in a team they have left', async () => {
    held.teams = new Map([
      [PROJECT, 'team-a'],
      [IN_A, 'team-a'],
      [IN_B, 'team-b'],
    ])
    const card = (await cardsFromCopy([PROJECT])).get(PROJECT)!
    expect(rows(card)).toEqual(['Issue in A', 'Issue in B'])

    expect(rows(copyCardOnceLive(card, new Set(['team-a', 'team-b'])))).toEqual(['Issue in A', 'Issue in B'])
    expect(rows(copyCardOnceLive(card, new Set(['team-a'])))).toEqual(['Issue in A'])
  })

  it('drops the whole card when its own team is one the person has left, or before the rosters are read', async () => {
    held.teams = new Map([
      [PROJECT, 'team-b'],
      [IN_A, 'team-a'],
      [IN_B, 'team-b'],
    ])
    const card = (await cardsFromCopy([PROJECT])).get(PROJECT)!
    expect(copyCardOnceLive(card, new Set(['team-a']))).toBeUndefined()
    expect(copyCardOnceLive(card, undefined)).toBeUndefined()
  })

  it('drops a file whose team the copy cannot name, and keeps one in no team', async () => {
    held.teams = new Map([
      [PROJECT, undefined],
      [IN_A, 'team-a'],
    ])
    const card = (await cardsFromCopy([PROJECT])).get(PROJECT)!
    // The project's event carries no `h`: in no team. Issue in B is not in the copy: its team is unknown.
    expect(rows(copyCardOnceLive(card, new Set(['team-a'])))).toEqual(['Issue in A'])
  })
})
