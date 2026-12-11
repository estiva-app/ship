/**
 * Where a signal's passage stands on its Leaf page now (HIGH-8), as Ship says it when the signal is opened: as marked,
 * edited since it was marked, or no longer on the page.
 */
import { describe, expect, it } from 'vitest'
import { serializeBlockDocument, type BlockDocument } from '@estiva-app/protocol'
import { passageStates } from './passageStates'

const p = (id: string, text: string) => ({ type: 'paragraph', id, content: [{ type: 'text', text }] })
const page = (...content: unknown[]) => serializeBlockDocument({ type: 'doc', content } as BlockDocument)
const marked = { start: 'reading list to twenty items', blocks: ['h8marked0001'] }

describe('a signal’s passage on its page now', () => {
  it('is here while its words are on its block, edited once they changed, and gone once its block is cut', () => {
    expect(passageStates([marked], page(p('h8marked0001', 'Me: We keep the reading list to twenty items.')), 'blocks')).toEqual(['here'])
    expect(passageStates([marked], page(p('h8marked0001', 'Me: We keep the reading list to thirty items.')), 'blocks')).toEqual(['reworded'])
    expect(passageStates([marked], page(p('other', 'Me: We keep the reading list to twenty items.')), 'blocks')).toEqual(['gone'])
  })

  it('says nothing against a page whose text is not a block document, or a passage with no blocks', () => {
    expect(passageStates([marked], 'plain words', 'marker')).toEqual(['here'])
    expect(passageStates([{ start: 'reading list' }], page(p('other', 'x')), 'blocks')).toEqual(['here'])
  })
})
