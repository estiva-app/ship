import type { ReactNode } from 'react'
import { linksAsReferences, toRenderTree, valueOfReference, valuesIn, type Embed, type PartPointer } from '@estiva-app/protocol'
import { RichText } from '@estiva-app/ui'
import type { ForeignObject } from '@/api/foreign'
import { links } from '@/api/linkCards'
import { placeLines, ROW_BLOCK, urlNames, type RowLine } from '@estiva-app/conversation'
import { MAX_PARTS_PER_MESSAGE } from '@/api/part'
import { linksIn } from '@estiva-app/interop'
import { MessageCard, MessageChip, MessageRow } from '@/components/ui/MessageLinks'
import { PartCard } from '@/components/ui/PartCard'
import { drawAttachment } from '@/components/ui/ShipRichText'
import { linkResolverFor } from '@/lib/linksNamingCards'
import { MESSAGE_FORMAT, cardsOf, referenceOfValue } from './shared'

/**
 * A message's text with its links, then the cards its author chose and the
 * parts it shows — drawn as Peek's `MessageBody` draws them, from the same kit
 * and by the same rule (SPEC §13.2, §13.6; why:
 * https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-link-on-words-counts-toward-the-card.md):
 * a link in a sentence is its chip, a line that is only a link to a file or a
 * message is that file's row, and the file whose card is under the message
 * draws nothing in the text, since the card stands for it.
 */
export function MessageText({
  body,
  embeds,
  parts: partTags,
  tags,
  urgent,
  resolved,
  nameOf,
  here,
  between,
  onRemoveCard,
  words = false,
  ownFile,
}: {
  body: string
  /** The cards its author asked for, after edits (SPEC §13.6.2). */
  embeds?: readonly Embed[]
  /** Its `part` tags (SPEC §13.6.1). */
  parts?: readonly PartPointer[]
  /** The message's own tags: a removed app's link keeps its chip by the file its `a` tag records (fb6e45f8). */
  tags?: readonly (readonly string[])[]
  urgent?: readonly string[]
  /** The conversation's one lookup of every reference, `undefined` while asked (RIC-10). */
  resolved?: Record<string, ForeignObject | null | undefined>
  nameOf?: (pubkey: string) => string
  /** The address of the file this conversation is on: no card for it there, its chip stays (WID-3). */
  here?: string
  /** Drawn between the text and the cards: the message's files. */
  between?: ReactNode
  /** ✕ on a sent card, by its file: offered on your own message only, as Edit is (Decided 19 Oct, WBM-7). */
  onRemoveCard?: (value: string) => void
  /** Its cards' values as words, no pickers: the reader cannot act here — an archived file's conversation, or signed out (Katerina, 30 Oct). */
  words?: boolean
  /** The file the comment is on (its `A` and `O`): a line that is only a link to it draws nothing (ONE-11; why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-comment-draws-no-line-for-the-file-it-is-on.md). */
  ownFile?: readonly string[]
}) {
  // What each app link names by §7.7; a link to one block names its file, so it is that file's chip, the block live under the message (WBM-11).
  const claimed = linkResolverFor(body, links.knownIn(tags ?? []))
  // A block of another object, live (SPEC §13.6.1, COM-2), while the latest words still name its file: by a `nostr:`
  // reference, or by a link whose path ends in its `d`, as Peek draws it — answered or not, since only a message's
  // first eight links are asked about. An edit carries no `part`, and taking the link out takes the block.
  const tree = !partTags?.length ? [] : toRenderTree(body, MESSAGE_FORMAT)
  const named = new Set(valuesIn(tree, () => undefined))
  const urls = linksIn(tree)
  const parts = (partTags ?? []).filter((part) => named.has(part.address) || urls.some((url) => urlNames(url, part.address))).slice(0, MAX_PARTS_PER_MESSAGE)
  // A bare link reads as that file's link once what it names has come back and can be read; until then, and for good
  // when it cannot, it stays the URL it was written as (OPT-18).
  const resolveLink = (url: string) => {
    const value = claimed(url)
    const reference = value ? referenceOfValue(value) : undefined
    const object = reference ? resolved?.[reference] : undefined
    return object && !object.unreachable ? value : undefined
  }
  const blocks = linksAsReferences(toRenderTree(body, MESSAGE_FORMAT), resolveLink)
  const isHere = (value: string) => !!here && value.toLowerCase() === here.toLowerCase()
  const cards = cardsOf(blocks, embeds, parts, claimed).filter((card) => !isHere(card.value))
  const placed = placeLines(blocks, { cards, parts, resolveLink, stayChip: isHere, ...(ownFile?.length ? { ownFile } : {}) })
  const shown = cards.filter((card) => card.layout !== 'none')
  // A chip whose file's card is already under the message shows no hover card: it would cover that card (Katerina, 30 Oct).
  const carded = new Set(shown.map((card) => card.value.toLowerCase()))
  const hasCard = (reference: string) => carded.has(valueOfReference(reference)?.toLowerCase() ?? '')
  // A link to one block opens at the block (`opensAt`, the URL as written); any other where its file opens.
  const chip = (reference: string, written?: string) => <MessageChip uri={reference} object={resolved?.[reference]} nameOf={nameOf} urgent={urgent} preview={!hasCard(reference)} opensAt={written} />
  const row = (line: RowLine) => <MessageRow uri={line.reference} object={resolved?.[line.reference]} unreadable={line.unreadable} opensAt={line.url} />
  return (
    <>
      {blocks.length > 0 && (
        <div className="break-words" data-message-text>
          <RichText
            blocks={placed.blocks}
            renderReference={(reference, run) => {
              const line = placed.rowRuns.get(run)
              return line ? row(line) : chip(reference, run.text)
            }}
            renderBlock={(block) => {
              const line = block.type === ROW_BLOCK ? placed.rowOf(block) : undefined
              return line ? row(line) : drawAttachment(block)
            }}
          />
        </div>
      )}
      {between}
      {shown.length > 0 && (
        <div className="flex flex-col gap-2" data-cards={String(shown.length)}>
          {shown.map((card) => (
            <MessageCard
              key={card.value}
              uri={card.reference}
              object={resolved?.[card.reference]}
              compact={card.layout !== 'detailed'}
              onRemove={onRemoveCard && card.layout === 'detailed' ? () => onRemoveCard(card.value) : undefined}
              opensAt={card.opensAt}
              words={words}
            />
          ))}
        </div>
      )}
      {parts.map((part) => (
        <PartCard key={part.address} address={part.address} block={part.block} nameOf={nameOf} />
      ))}
    </>
  )
}
