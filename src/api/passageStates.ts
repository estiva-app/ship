/**
 * Where each passage of a signal stands on its page now (HIGH-8): still there as marked, edited since it was marked, or
 * no longer on the page. Judged as Leaf judges it, by the protocol's anchor rule (SPEC §13, `resolveCommentAnchor`):
 * the passage's blocks and its quoted words against the page's text as it is now.
 */
import { blockRunTag, quoteTag, resolveCommentAnchor, type ContentFormat } from '@estiva-app/protocol'

export type PassageState = 'here' | 'reworded' | 'gone'

/** The passages to judge: their quoted words and the blocks they were marked on. */
export type Passage = { start: string; end?: string; prefix?: string; suffix?: string; blocks?: readonly string[] }

/**
 * Each passage's state against a page's text (`body`, in `format`). A passage with no blocks, or a page whose text is not
 * a block document, reads as here: nothing says otherwise.
 */
export function passageStates(passages: readonly Passage[], body: string, format: ContentFormat | undefined): PassageState[] {
  return passages.map((passage) => {
    if (!passage.blocks?.length || format !== 'blocks') return 'here'
    const anchor = resolveCommentAnchor({ tags: [blockRunTag([...passage.blocks]), quoteTag({ start: passage.start, ...(passage.end ? { end: passage.end } : {}), ...(passage.prefix ? { prefix: passage.prefix } : {}), ...(passage.suffix ? { suffix: passage.suffix } : {}) })] }, body, format)
    return anchor.state === 'detached' ? 'gone' : anchor.state === 'reworded' ? 'reworded' : 'here'
  })
}
