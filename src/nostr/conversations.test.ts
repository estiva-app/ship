/**
 * What Ship reads of a conversation for the one conversation's cards (ONE-6, step 2): a thread whose comment was
 * deleted says so, and a comment written on a selection in Leaf keeps the words it quotes. Nothing here is drawn yet.
 */
import { describe, expect, it } from 'vitest'
import type { SignedEvent } from '@estiva-app/protocol'
import { readState } from './read'

const ISSUE = '30851:' + 'a'.repeat(64) + ':issue-1'
const ANA = 'a'.repeat(64)
const RAVI = 'b'.repeat(64)
const [GONE, C1, R1, R2] = ['0', '1', '2', '3'].map((digit) => digit.repeat(64)) as [string, string, string, string]

const event = (e: Partial<SignedEvent> & Pick<SignedEvent, 'id' | 'kind' | 'tags'>): SignedEvent =>
  ({ pubkey: ANA, created_at: 1_790_000_000, content: '', sig: '0'.repeat(128), ...e }) as SignedEvent

const comment = (id: string, at: number, extra: string[][] = []) => event({ id, kind: 1111, created_at: at, tags: [['A', ISSUE], ['K', '30851'], ['h', 'f'], ...extra], content: id })
const replyTo = (parent: string, id: string, at: number) =>
  event({ id, kind: 1111, pubkey: RAVI, created_at: at, tags: [['A', ISSUE], ['K', '30851'], ['e', parent], ['k', '1111'], ['h', 'f']], content: id })

describe('a thread whose comment was deleted', () => {
  it('says its comment is missing, and keeps every reply in order', () => {
    const { conversations } = readState([replyTo(GONE, R2, 20), replyTo(GONE, R1, 10)])
    expect(conversations).toHaveLength(1)
    expect(conversations[0]).toMatchObject({ id: GONE, rootMissing: true })
    // The earliest reply stands in for it, as before, so nothing drawn today moves.
    expect([conversations[0]!.root.id, ...conversations[0]!.replies.map((r) => r.id)]).toEqual([R1, R2])
  })

  it('a thread whose comment is there says nothing of the kind', () => {
    const { conversations } = readState([comment(C1, 5), replyTo(C1, R1, 10)])
    expect(conversations[0]!.root.id).toBe(C1)
    expect(conversations[0]!.rootMissing).toBeUndefined()
  })
})

// ONE-9: NIP-22 nests a reply to a reply by its lowercase `e` alone, with no `E`, as Peek's thread column writes it.
describe('a reply to a reply', () => {
  it('is filed in its thread, under the thread’s comment, not as a thread of its own', () => {
    const { conversations } = readState([comment(C1, 5), replyTo(C1, R1, 10), replyTo(R1, R2, 20)])
    expect(conversations).toHaveLength(1)
    expect(conversations[0]!.root.id).toBe(C1)
    expect(conversations[0]!.replies.map((r) => r.id)).toEqual([R1, R2])
  })
})

describe('a comment written on a selection (Leaf, LEAF-7)', () => {
  it('keeps the words it quotes, start and end', () => {
    const { conversations } = readState([comment(C1, 5, [['quote', 'The board loses', 'its order']])])
    expect(conversations[0]!.root.quote).toEqual({ start: 'The board loses', end: 'its order' })
  })

  it('one on whole blocks or the whole file quotes nothing', () => {
    const { conversations } = readState([comment(C1, 5)])
    expect(conversations[0]!.root.quote).toBeUndefined()
  })
})
