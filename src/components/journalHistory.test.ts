/** A Journal entry's History in words (THE-26): a decision put in someone's name, and their correction, both show. */
import { describe, expect, it } from 'vitest'
import type { SignedEvent } from '@estiva-app/protocol'
import { journalHistory } from './journalHistory'

const CLAUDE = 'c'.repeat(64)
const MIKY = 'd'.repeat(64)
const QA2 = 'e'.repeat(64)
const names: Record<string, string> = { [CLAUDE]: 'Claude', [MIKY]: 'Miky', [QA2]: 'QA-2' }
const nameOf = (key: string) => names[key] ?? key
const personOf = (key: string) => ({ name: names[key] })
let n = 0
const change = (pubkey: string, at: number, tags: string[][]): SignedEvent => ({ id: String(++n).padStart(64, '0'), sig: '', pubkey, kind: 1851, created_at: at, content: '', tags })

describe('a To-do’s History (SCO-6)', () => {
  it('says each answer as the move Ship’s lists make of it, never a bare status word', () => {
    const status = (by: string, at: number, value: string) => change(by, at, [['field', 'status'], ['value', value]])
    const lines = journalHistory([status(QA2, 100, 'open'), status(QA2, 200, 'resolved'), status(QA2, 300, 'rejected'), status(MIKY, 400, 'proposed')], nameOf, personOf, 'todo')
    expect(lines.map((e) => [e.by.name, e.text])).toEqual([
      ['QA-2', 'kept it for Later'],
      ['QA-2', 'marked it Done'],
      ['QA-2', 'marked it Not doing'],
      ['Miky', 'put it back'],
    ])
  })
})

describe('an entry’s History', () => {
  it('says who named the decider and who corrected it, newest change last in the list it returns', () => {
    const recorded = change(CLAUDE, 100, [['set', 'about', 'p1', 'x'], ['set', 'decider', QA2, 'x'], ['set', 'status', 'accepted', 'x']])
    const corrected = change(QA2, 200, [['field', 'decider'], ['value', MIKY], ['p', MIKY]])
    const turnedDown = change(QA2, 300, [['field', 'status'], ['value', 'rejected'], ['stage', 'status', 'dropped']])
    expect(journalHistory([recorded, corrected, turnedDown], nameOf, personOf).map((e) => [e.by.name, e.text, e.at])).toEqual([
      ['Claude', 'said QA-2 decided it and set status to Accepted', 100],
      ['QA-2', 'said Miky decided it', 200],
      ['QA-2', 'set status to Rejected', 300],
    ])
  })

  it('says who cleared the decider, when a change sets it to nobody', () => {
    const cleared = change(QA2, 400, [['field', 'decider'], ['value', '']])
    expect(journalHistory([cleared], nameOf, personOf).map((e) => [e.by.name, e.text])).toEqual([['QA-2', 'cleared who decided it']])
  })

  it('leaves out a change a person does not read here, such as what it is about', () => {
    expect(journalHistory([change(CLAUDE, 100, [['field', 'about'], ['value', 'p1']])], nameOf, personOf)).toEqual([])
  })
})
