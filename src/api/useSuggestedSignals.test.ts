// @vitest-environment jsdom
/**
 * HIGH-6: what Newly suggested shows on a project, from the events the relay returns — a waiting suggestion on its
 * word's tab; not once a person said no, again after Undo; not past 30 days, not a faded Claude signal, not one the
 * project lists already.
 */
import { describe, expect, it } from 'vitest'
import { answering, buildDecline, buildSuggestion, buildUndoAdd, buildUndoDecline, listAnswer, listHeads, suggestionOf, type FileFields } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { suggestedSignals, type SuggestedRead } from './useSuggestedSignals'

const CLAUDE = 'c'.repeat(64)
const MIKY = 'a'.repeat(64)
const KATERINA = 'b'.repeat(64)
const TEAM = '7b32200c-e4c0-4216-b79a-8490fc05e0bd'
const P = '4d01d41c-7f1e-4c55-8a0b-1b2c3d4e5f60'
const project = { id: P, team: TEAM }
const file = { address: `30850:${MIKY}:${P}`, id: P, type: 'osnova.project', team: TEAM }
const DAY = 24 * 60 * 60 * 1000
const NOW = 1_800_000_000_000
const isPerson = (key: string) => key !== CLAUDE

let n = 0
const signed = (e: object): SignedEvent => ({ ...(e as SignedEvent), id: String(++n).padStart(64, '0'), sig: 'f'.repeat(128) })
const offer = (d: string, at = NOW - DAY) => signed(buildSuggestion({ pubkey: CLAUDE, file, answer: listAnswer(d), reason: 'A concern', createdAtMs: at }) as object)
const signal = (d: string, word: string, by = CLAUDE, at = NOW - DAY): FileFields => {
  const root = signed({ pubkey: by, kind: 30852, created_at: at / 1000, content: '', tags: [['d', d], ['k', 'osnova.highlight'], ['h', TEAM], ['set', 'title', `Signal ${d}`], ['set', 'word', word]] })
  return { address: `30852:${by}:${d}`, root, fields: {} } as unknown as FileFields
}
const read = (events: SignedEvent[], signals: FileFields[], extra: Partial<SuggestedRead> = {}): SuggestedRead => ({ events, signals, touches: [], heads: {}, pages: [], ...extra })
const shown = (r: SuggestedRead) => suggestedSignals(r, project, { isPerson, now: NOW }).map((s) => `${s.d}:${s.tab}`)

describe('Newly suggested on a project', () => {
  it('shows a waiting suggestion on the tab of its word', () => {
    expect(shown(read([offer('s1'), offer('s2', NOW - 1000)], [signal('s1', 'concern'), signal('s2', 'insight')]))).toEqual(['s2:insights', 's1:risks'])
  })

  it('leaves out one a person said no to, and shows it again once that no is deleted (Undo)', () => {
    const s = offer('s1')
    const no = signed(buildDecline({ pubkey: KATERINA, suggestion: suggestionOf(s)!, createdAtMs: NOW - 1000 }))
    expect(shown(read([s, no], [signal('s1', 'concern')]))).toEqual([])
    const undo = signed(buildUndoDecline({ pubkey: KATERINA, decline: no, team: TEAM, createdAtMs: NOW }) as object)
    expect(shown(read([s, no, undo], [signal('s1', 'concern')]))).toEqual(['s1:risks'])
  })

  it('leaves out a suggestion nobody answered in 30 days', () => {
    expect(shown(read([offer('s1', NOW - 31 * DAY)], [signal('s1', 'concern')]))).toEqual([])
  })

  it("leaves out Claude's signal nobody touched in 30 days, and keeps one a person marked", () => {
    const old = NOW - 40 * DAY
    expect(shown(read([offer('s1'), offer('s2')], [signal('s1', 'concern', CLAUDE, old), signal('s2', 'concern', MIKY, old)]))).toEqual(['s2:risks'])
  })

  it("keeps Claude's old signal a person added to another project, and lets it fade once that add is undone", () => {
    const old = NOW - 40 * DAY
    const other = `30850:${MIKY}:other`
    const add = signed({ pubkey: MIKY, kind: 1851, created_at: old / 1000 + 5, content: '', tags: [['a', other], ['h', TEAM], ['field', 'lists:s1'], ['value', 'true'], ['o', 's1']] })
    const signals = [signal('s1', 'concern', CLAUDE, old)]
    expect(shown(read([offer('s1')], signals, { lists: [add] }))).toEqual(['s1:risks'])
    const undo = signed(buildUndoAdd({ pubkey: MIKY, add, createdAtMs: old + 60_000 }) as object)
    expect(shown(read([offer('s1')], signals, { lists: [add, undo] }))).toEqual([])
  })

  it('leaves out a suggestion to a project with the same id in another team', () => {
    const elsewhere = signed(buildSuggestion({ pubkey: CLAUDE, file: { ...file, team: 'another-team' }, answer: listAnswer('s1'), reason: 'A concern', createdAtMs: NOW - DAY }) as object)
    expect(shown(read([elsewhere], [signal('s1', 'concern')]))).toEqual([])
  })

  it('leaves out a signal the project already lists', () => {
    expect(shown(read([offer('s1')], [signal('s1', 'concern')], { heads: { 'lists:s1': 'e'.repeat(64) } }))).toEqual([])
  })

  it('leaves out one a person added, and shows it again once they undo the add with a change naming it', () => {
    const s = offer('s1')
    const add = signed(
      answering(
        { pubkey: MIKY, created_at: NOW / 1000 - 5, kind: 1851, content: '', tags: [['a', file.address], ['O', P], ['h', TEAM], ['ts', String(NOW - 5000)], ['field', 'lists:s1'], ['value', 'true'], ['o', 's1']] },
        s.id,
        'accepts',
      ) as object,
    )
    const heads = (events: SignedEvent[]) => Object.fromEntries(listHeads(events))
    expect(shown(read([s, add], [signal('s1', 'concern')], { heads: heads([add]) }))).toEqual([])
    const undo = signed(buildUndoAdd({ pubkey: MIKY, add, createdAtMs: NOW }) as object)
    expect(shown(read([s, add, undo], [signal('s1', 'concern')], { heads: heads([add, undo]) }))).toEqual(['s1:risks'])
  })

  it('leaves out a signal archived or deleted since it was suggested', () => {
    const gone = (d: string, field: 'archived' | 'deleted') => ({ ...signal(d, 'concern'), fields: { [field]: { value: 'true' } } }) as unknown as FileFields
    expect(shown(read([offer('s1'), offer('s2'), offer('s3')], [gone('s1', 'archived'), gone('s2', 'deleted'), signal('s3', 'concern')]))).toEqual(['s3:risks'])
  })

  it("carries the finder's why and the page the signal was marked on", () => {
    const page = { address: `30842:${MIKY}:doc1`, root: signed({ pubkey: MIKY, kind: 30842, created_at: 1, content: '', tags: [['d', 'doc1'], ['set', 'title', 'Pricing notes']] }), fields: {} } as unknown as FileFields
    const marked = signal('s1', 'concern')
    marked.root.tags.push(['o', 'doc1'])
    const [s] = suggestedSignals(read([offer('s1')], [marked], { pages: [page] }), project, { isPerson, now: NOW })
    expect(s).toMatchObject({ why: 'A concern', page: { title: 'Pricing notes', address: page.address } })
  })
})
