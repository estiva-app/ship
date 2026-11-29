/**
 * CONCEPT — an item opened beside its list, as Peek opens a thread beside its topic (Miky, 16 Nov: "it should not open
 * outside"), in the column beside the page: on top of the comments, which ✕ brings back (Katerina, 29 Nov: "the
 * highlight panel should be shown on top of the comments panel, because that's how we do it in Peek and Leaf now").
 *
 * Laid out as Peek's and Leaf's rebuilt panel (Katerina, 29 Nov, Q1): the kit's Panel at the column's 384px, the word's
 * small chip as its title, ✕; the item (ItemFields, ItemContent) 16px in, 24px between its parts; its comments under the
 * kit's labelled divider, each the kit's reply card; a comment box at the foot, 12px in. Jan's content, unchanged.
 */
import { IconX } from '@tabler/icons-react'
import { Divider, IconButton, InlineChip, Panel, ReplyCard, RichText, type RichTextRun } from '@estiva-app/ui'
import { CommentBox } from '@estiva-app/ui/editor'
import { ItemContent, ItemFields, ItemWords, fromTool } from './ItemDetail'
import { MarkChip } from './MarkAs'
import { Quiet } from './PanelParts'
import { SeverityMark } from './ItemKinds'
import { CLAUDE, KATERINA, MIKY, type Item, type Person } from './fixtures'

export { ItemFields } from './ItemDetail'

/** Each item's conversation, in its own words: a Question's is about its options; a tool's insight has none yet. */
export const commentsOn = (item: Item): { id: string; author: Person; time: string; text: string }[] => {
  if (fromTool(item) || item.layer === 'personal') return []
  if (item.word === 'Question' && item.options)
    return [
      { id: 'q1', author: KATERINA, time: '2h ago', text: 'C keeps files where people already look for them. I’d start there.' },
      { id: 'q2', author: MIKY, time: '1h ago', text: 'B reads better for Bugs: Engineering leads it, everyone reads it.' },
    ]
  if (item.word === 'Blocker') return [{ id: 'q1', author: CLAUDE, time: '1d ago', text: 'Still blocked: I can’t add Katerina to Design until this is done.' }]
  if (item.word === 'Update') return [{ id: 'q1', author: KATERINA, time: '3h ago', text: 'Ship feels so much faster this week.' }]
  if (item.type === 'journal') return [{ id: 'q1', author: KATERINA, time: '20m ago', text: '@Miky why not keep Folders under each team, folded?' }]
  return [{ id: 'q1', author: KATERINA, time: '20m ago', text: 'Agreed, I hit this again today.' }]
}

/** A comment's words as the kit draws them: its RichText, a person named in them the kit's person tag, inside the sentence. */
function Words({ text }: { text: string }) {
  const inline: RichTextRun[] = text.split(/(@(?:Miky|Katerina|Claude)\b)/).flatMap((part, i): RichTextRun[] =>
    part ? [i % 2 ? { text: part, marks: [], reference: `person:${part.slice(1)}` } : { text: part, marks: [] }] : [],
  )
  return <RichText blocks={[{ type: 'paragraph', inline }]} renderReference={(reference) => <InlineChip tone="person">{`@${reference.slice('person:'.length)}`}</InlineChip>} />
}

/** The item in the column beside the page: what it is, the whole item, its comments and a box for one more. */
export function ItemPanel({ item, me = 'miky', here, onClose, onDecide, deciding }: { item: Item; me?: string; here?: string; onClose: () => void; onDecide?: (choice: number, why: string) => void; deciding?: boolean }) {
  const talk = commentsOn(item)
  // An Insight's chip says its category, as its box does; a Concern's or a Question's severity stands before it.
  const label = item.type === 'insight' ? (item.category ?? 'Insight') : undefined
  return (
    <div className="flex w-96 min-h-0 shrink-0 flex-col border-l border-border-default" data-item-panel>
      <Panel
        className="min-h-0 flex-1"
        title={
          <span className="flex items-center gap-2">
            {item.type === 'risk' && item.word !== 'Blocker' && item.severity && <SeverityMark severity={item.severity} />}
            <MarkChip word={item.word} {...(label ? { label } : {})} />
          </span>
        }
        actions={
          <IconButton variant="muted" tooltip="Close" aria-label="Close" onClick={onClose}>
            <IconX size={16} stroke={1.5} />
          </IconButton>
        }
        // The box stays at the panel's foot, 12px in, as Peek's and Leaf's panels have it.
        footer={
          <div className="p-3">
            <CommentBox people={[]} label={`Comment on this ${item.word}`} placeholder={`Comment on this ${item.word}…`} send={async () => ({ accepted: true })} />
          </div>
        }
      >
        {/* The panel's content its own positioning box (Katerina, 29 Nov: "when I scroll in the right panel the whole page
            scrolls"): a hidden label inside it is placed against this box, so it stays inside the panel's scroll. */}
        <div className="relative">
        <div className="flex flex-col gap-6 px-4 pb-6 pt-4">
          <ItemFields key={item.id} item={item} me={me} title={<span className="text-h4 text-text-primary">{item.title}</span>} words={<ItemWords item={item} />} />
          <ItemContent key={`${item.id}-${item.status}`} item={item} me={me} here={here} words={false} onDecide={onDecide} deciding={deciding} />
        </div>
        {/* Its comments, as Peek's panel opens them: the kit's labelled divider, then the cards 8px apart. */}
        <Divider look="section" label={talk.length ? `Comments · ${talk.length}` : 'Comments'} className="px-4 py-2" />
        <div className="flex flex-col gap-2 px-4 pb-4">
          {talk.length ? (
            talk.map((c) => (
              <ReplyCard key={c.id} id={c.id} author={{ name: c.author.name, ...(c.author.bot ? { bot: true } : {}) }} time={c.time} readOnly>
                <Words text={c.text} />
              </ReplyCard>
            ))
          ) : (
            <Quiet>No comments yet</Quiet>
          )}
        </div>
        </div>
      </Panel>
    </div>
  )
}
