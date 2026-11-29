/**
 * What a Journal read gives back (THE-28), from events shaped as `ship journal` (THE-29) writes them on production: a
 * `kind:30852` first record with its title and word, then one change setting `about` (+`o`), `decider` (+`p`) and
 * `status` (+`stage`), its note the why. Folded by interop's own `filesOf`, as the list read folds them.
 */
import { describe, expect, it } from 'vitest'
import { filesOf } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { entryAddressesOf, entryOf } from './useJournal'

const CLAUDE = 'b38fd2687b17bbde2e8079577cba601936acfe1b731d2d2ba7cdef29a063db46'
const MIKY = 'a'.repeat(64)
const TEAM = 'a78e60b1-a41f-48c9-bcb0-6ceacdee8c69'
const PROJECT = '636ba7cd-9100-42cd-94c6-793eda3eb2fc'
const ISSUE = '516f3067-b573-42d0-9312-77917c668299'
let n = 0
const id = () => (++n).toString(16).padStart(64, '0')

function entry(d: string, { word = 'decision', about = ISSUE, status = 'accepted', decider = MIKY, why = 'said in a Claude session, 2026-11-29', type = 'osnova.highlight', at = 1_795_970_000, extra = [] as string[][] } = {}): SignedEvent[] {
  const address = `30852:${CLAUDE}:${d}`
  const root = { id: id(), sig: '0'.repeat(128), pubkey: CLAUDE, kind: 30852, created_at: at, content: '', tags: [['d', d], ['k', type], ['h', TEAM], ['set', 'title', `Entry ${d.slice(0, 4)}`], ['set', 'word', word]] }
  const change = {
    id: id(),
    sig: '0'.repeat(128),
    pubkey: CLAUDE,
    kind: 1851,
    created_at: at + 1,
    content: why,
    tags: [['a', address], ['O', d], ['K', type], ['h', TEAM], ['set', 'about', about], ['set', 'decider', decider], ['set', 'status', status], ['o', about], ['p', decider], ...extra],
  }
  return [root, change] as SignedEvent[]
}

const ABOUTS = new Set([PROJECT, ISSUE])
const read = (events: SignedEvent[]) => filesOf(events).map((file) => entryOf(file, ABOUTS))

describe('a Journal read', () => {
  it('finds an entry by the change that set what it is about, and only a highlight’s', () => {
    const decision = entry('f34cf3d3-64ea-4e97-ab1b-256f5cdedada')
    const other = entry('11111111-1111-4111-8111-111111111111', { type: 'acme.position' })
    expect(entryAddressesOf([decision[1], other[1]])).toEqual([`30852:${CLAUDE}:f34cf3d3-64ea-4e97-ab1b-256f5cdedada`])
  })

  it('reads an entry as its writer, its word, its title, its status, who decided it, what it is about and why', () => {
    const [found] = read(entry('f34cf3d3-64ea-4e97-ab1b-256f5cdedada'))
    expect(found).toMatchObject({
      author: CLAUDE,
      team: TEAM,
      word: 'decision',
      title: 'Entry f34c',
      status: 'accepted',
      decider: MIKY,
      about: ISSUE,
      why: 'said in a Claude session, 2026-11-29',
      createdAt: 1_795_970_000,
    })
  })

  it('leaves out an entry about another file, a word that is not a Decision or an Update, and a deleted one', () => {
    const elsewhere = entry('22222222-2222-4222-8222-222222222222', { about: '99999999-9999-4999-8999-999999999999' })
    const insight = entry('33333333-3333-4333-8333-333333333333', { word: 'insight' })
    const deleted = entry('44444444-4444-4444-8444-444444444444', { extra: [['set', 'deleted', 'true']] })
    expect(read([...elsewhere, ...insight, ...deleted]).filter(Boolean)).toEqual([])
  })

  it('an Update about the project itself is on its Journal', () => {
    const [found] = read(entry('55555555-5555-4555-8555-555555555555', { word: 'update', about: PROJECT }))
    expect(found).toMatchObject({ word: 'update', about: PROJECT })
  })
})
