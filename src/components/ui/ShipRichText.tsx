import { RichText as PackageRichText, type RichTextBlock, type RichTextSize } from '@estiva-app/ui'
import type { ForeignObject } from '@/api/foreign'
import { imetaFromAttrs, referencesIn, toRenderTree, type ContentFormat } from '@estiva-app/protocol'
import { byReference, useForeignObjects } from '@/api/useForeignObjects'
import { Attachment } from './Attachment'
import { MessageChip } from './MessageLinks'

/**
 * A body, drawn — SPEC §13.
 *
 * **Ship's position has not moved.** The rule this app has always kept is
 * *"no template strings holding user data — a title goes through `textContent`,
 * never `innerHTML`, because on a shared relay the titles are written by other
 * people."* Nothing here relaxes that: `toRenderTree` hands over a resolved tree
 * rather than text to parse, and the package's `RichText` sets every string as
 * a React child.
 *
 * **The format comes from the event's tag, never from the body** (§13.4). The
 * caller reads it off the fold; a description that happens to begin with `{` is
 * marker text, because it carries no tag. Guessing here would silently
 * reclassify 731 published bodies.
 *
 * **The look is the package's** (UIG-30, Katerina, 28 September): Peek and Ship
 * had drawn the same tree two ways, and one design now draws both. What is
 * Ship's is what a word points at — a file or a message, as the kit's chip
 * (`MessageChip`, read once for the whole body), a person by the directory's
 * name — and a file (`Attachment`). Inside it every reference is its chip,
 * never a row or a card: two objects that card each other would nest forever
 * (§13.3).
 */
export function ShipRichText({
  value,
  format,
  size,
  nameOf,
  resolved: given,
}: {
  value: string
  format: ContentFormat
  /** The package's size: `small` for another app's text inside a card. */
  size?: RichTextSize
  /** Resolve a mentioned key to a name — SPEC §13.1. The workspace directory's. */
  nameOf?: (pubkey: string) => string
  /** Its references already read, by URI: a story's or a test's seam. Otherwise it reads them itself. */
  resolved?: Record<string, ForeignObject | null | undefined>
}) {
  const blocks = toRenderTree(value, format)
  // Its files and messages, read once for the whole body, so one named twice is never drawn in two states (RIC-10). A person is the directory's.
  const references = given ? [] : referencesIn(blocks).filter((reference) => !/^nostr:npub1/i.test(reference))
  const read = useForeignObjects(references)
  const resolved = given ?? byReference(references, read)
  if (blocks.length === 0) return null
  return (
    <PackageRichText
      blocks={blocks}
      size={size}
      renderReference={(reference) => <MessageChip uri={reference} object={resolved[reference]} nameOf={nameOf} />}
      renderBlock={drawAttachment}
    />
  )
}

/**
 * A file in a description — SPEC §13.3, SHI-2. `attrs` are the `imeta` fields,
 * so this is the same component a message's attachment uses, including the
 * authenticated fetch, because media GET answers 401 to an `<img src>`.
 *
 * A block missing a REQUIRED field is left to the package, which draws its
 * words: §13.3 calls it malformed and asks for the inline text rather than a
 * broken file.
 *
 * `wide` is a description's own text, where a picture takes the whole width (LFB-36). A card's or a message's stays small.
 */
export function drawAttachment(block: RichTextBlock, { wide = false }: { wide?: boolean } = {}) {
  if (block.type !== 'attachment') return undefined
  const file = imetaFromAttrs(block.attrs)
  if (!file) return undefined
  return (
    <div key={block.id} data-block-id={block.id}>
      <Attachment file={file} wide={wide} />
    </div>
  )
}
