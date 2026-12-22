import { createContext, useContext, useMemo, useRef, useState } from 'react'
import { Extension } from '@tiptap/core'
import type { JSONContent } from '@tiptap/react'
import { boxReadOf, composerDocument, composerDraft, composerText, embedsToSend, namedBefore, withoutNewUrgency, type ComposerLabels } from '@estiva-app/conversation'
import { referenceOfLink, type EditorDocument, type Embed, type Imeta } from '@estiva-app/protocol'
import { Kbd } from '@estiva-app/ui'
import { CommentBox, commentBoxRows, LinkChips, type BoxFile, type BoxSentUnder, type BoxUnder, type ReferenceViewProps, type SendAnswer, type UploadAnswer } from '@estiva-app/ui/editor'
import type { ForeignObject } from '@/api/foreign'
import { signer } from '@/api/store'
import { askLinkValues, isWebLink, knownBlockOf, knownLinkValue, linksChanged, useLinkNames } from '@/api/linkCards'
import { subscribeReferences, type ReferenceSection } from '@/api/references'
import { uploadAttachment } from '@/api/blobs'
import { useForeignObjects } from '@/api/useForeignObjects'
import { heldText, releaseHeld, useHeldTyping } from '@/auth/heldTyping'
import { appDrafts, type DraftStore } from '@/lib/drafts'
import { useMentionPeople } from '@/components/editing/mentionables'
import { MessageCard, MessageChip } from '@/components/ui/MessageLinks'
import { PartCard } from '@/components/ui/PartCard'
import { referenceOfValue, sameFiles, type Answer, type Picks } from './shared'
import { BoxReadersContext } from './readers'

/**
 * Ship's comment box: estiva-ui's `CommentBox`, the one box every app writes a
 * comment, a reply, a chat line and an edit in (COMM-7). What Ship adds is only
 * what Ship knows: its people for `@` and `!@`, its `[` sections, its `/`
 * Insert rows, its upload, its drafts, its lookups for the kit's chips, and a
 * send through its own `buildConversationMessage` that answers whether the
 * relay took it.
 *
 * - **Not optimistic**: the box holds the words, shut, until the relay answers;
 *   a refusal is said under it with the words still in it — no toast (record
 *   a-refused-action-is-undone-and-your-text-comes-back).
 * - **In the box**, under the text with its files, while a message is written:
 *   the one file it names as the card it will be sent with, ✕ to take it off,
 *   and the live part of a pasted block link (COMM-8), read as Peek and Leaf
 *   read their boxes. An edit shows the message's own card, or a file it names
 *   first, and its ✕ leaves it off the save (Katerina, 30 Oct).
 * - **An edit opens with chips**, not `nostr:` text (SHI-49): people by name,
 *   a message or file `[` knows by its caption, any other by the kit's chip.
 * - **Closed** (an archived file, signed out): a line saying why takes the
 *   box's place (Decided 2026-10-17).
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/every-app-writes-and-reacts-with-one-shared-box.md
 */

export type BoxKind = 'conversation' | 'reply' | 'edit'

/** The box's accessible name: what it is for. */
const LABEL: Record<BoxKind, string> = { conversation: 'Start a conversation…', reply: 'Reply…', edit: 'Edit message' }

// Ship's `/` Insert rows (Miky, 16 October), after the shared Format section. An edit drops File and Urgent itself.
const INSERT = [commentBoxRows.file, commentBoxRows.mention, commentBoxRows.urgent, commentBoxRows.reference]

/** How many of a box's links are asked about — `LinkChips`' default `limit`, and the send's. */
const MAX_LINKS_ASKED = 24

const DEFAULT_DRAFTS = appDrafts

/** A file's card in the box, under the text, drawn as a sent message draws it. */
function BoxCard({ uri }: { uri: string }) {
  const [object] = useForeignObjects([uri]) ?? []
  return <MessageCard uri={uri} object={object} />
}

/**
 * What shows in the box while a message is written, read as it will be sent (why:
 * https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-link-on-words-counts-toward-the-card.md). In an edit,
 * `before` is the message as it stands and `folded` its cards: the box shows the message's own card while the edit
 * still names its file, with its ✕, else a file the edit names first; a card taken off before never comes back
 * (Katerina, 30 Oct, widget review 36) — the package's rule, as the save reads it (`editMessage`).
 */
function boxUnder(here: string | undefined, nameOf?: (pubkey: string) => string, edit?: { before: string; folded?: readonly Embed[] }): BoxUnder {
  const context = { resolveLink: knownLinkValue, blockOf: knownBlockOf, here }
  return {
    read: (body) => {
      // Read again each time, so a link of the message's answered since counts as named before.
      const links = boxReadOf(body as EditorDocument, edit ? { ...context, previous: namedBefore(edit.before, context), folded: edit.folded ?? [] } : context)
      // Each read asks about the links not answered yet; an answer coming back reads again (`linksChanged`).
      void askLinkValues(links.urls.slice(0, MAX_LINKS_ASKED)).catch(() => {})
      const uri = links.card ? referenceOfValue(links.card) : undefined
      return {
        card: links.card && uri ? { value: links.card, view: <BoxCard uri={uri} /> } : undefined,
        parts: links.parts.map((part) => ({
          key: `${part.address}#${part.block}`,
          view: <PartCard address={part.address} block={part.block} nameOf={nameOf} />,
        })),
        names: [...links.values, ...links.parts.map((part) => part.address)],
      }
    },
    changed: linksChanged,
  }
}

export interface ConversationBoxProps {
  kind: BoxKind
  /** The trimmed marker text, the files already on the relay, and the picks; answers `true`, or why not. */
  onSend: (text: string, files: readonly Imeta[], picks: Picks) => Promise<Answer>
  /** What `[` offers for what was typed. Omitted, `[` opens nothing. */
  references?: (query: string) => readonly ReferenceSection[]
  /** The caption `[` gave a message or file reference, so an edit or a draft opens it as that chip. */
  captions?: ComposerLabels['referenceCaption']
  nameOf?: (pubkey: string) => string
  /** The page's resolved references, for the chips an edit opens with. */
  resolved?: Record<string, ForeignObject | null | undefined>
  /** The file this conversation is on: it gets no card here, and its blocks no part. */
  here?: string
  draftKey?: string
  drafts?: DraftStore
  upload?: (file: File) => Promise<Imeta>
  /** Why nothing can be written here: the line in the box's place. */
  closed?: string
  autoFocus?: boolean
  /** Editing a sent message: its text, urgent tags and files, where its unsaved words are held through a sign-in ending (AUT-4), and how to stop. */
  editing?: { body: string; urgent?: readonly string[]; files?: readonly Imeta[]; embeds?: readonly Embed[]; holdKey?: string; onCancel: () => void }
  className?: string
}

export function ConversationBox({ kind, onSend, references, captions, nameOf, resolved, here, draftKey, drafts = DEFAULT_DRAFTS, upload = uploadAttachment, closed, autoFocus, editing, className }: ConversationBoxProps) {
  const people = useMentionPeople()
  // Only a private team's members read it: the kit's box warns of a mention of anyone else (PRI-12).
  const readers = useContext(BoxReadersContext)
  // The latest people and captions, for the labels a draft or an edit opens with: the directory may land after the box.
  const latest = useRef({ people, nameOf, captions })
  latest.current = { people, nameOf, captions }
  const labels = useMemo<ComposerLabels>(
    () => ({
      personLabel: (pubkey) => latest.current.people.find((p) => p.pubkey === pubkey)?.name ?? latest.current.nameOf?.(pubkey),
      referenceCaption: (uri) => latest.current.captions?.(uri),
    }),
    [],
  )
  const draft = useMemo(() => (draftKey && !editing ? composerDraft(drafts, draftKey, labels) : undefined), [draftKey, drafts, editing, labels])
  // An edit shows a card too: the message's own with its ✕, or a file it names first (Katerina, 30 Oct, as in Peek and Leaf).
  const before = editing?.body
  const folded = editing?.embeds
  const under = useMemo(() => boxUnder(here, nameOf, before === undefined ? undefined : { before, folded }), [before, folded, here, nameOf])

  // An edit opens with the words held through a sign-in ending, else the message's; a re-read while editing does not reset them.
  const holdKey = editing?.holdKey
  const [opened] = useState(() => {
    if (!editing) return undefined
    const held = holdKey ? heldText(holdKey) : undefined
    return composerDocument(held ?? editing.body, labels, editing.urgent) as JSONContent
  })
  // What the edit says now, for an ending to hold (AUT-4): only once it differs from the message.
  const typed = useRef<string | undefined>(undefined)
  useHeldTyping(holdKey, () => (editing && typed.current !== undefined && typed.current !== editing.body.trim() ? typed.current : undefined))
  const [extensions] = useState(() => [
    // Every app link reads as its chip, pasted, typed or inside a passage, and is sent as the URL it was (OPT-19).
    LinkChips.configure({ referenceOf: (url) => referenceOfLink(url, knownLinkValue), ask: askLinkValues }),
    ...(holdKey
      ? [
          Extension.create({
            name: 'keepTypedEdit',
            onUpdate() {
              typed.current = composerText(this.editor.getJSON() as EditorDocument).text
            },
          }),
        ]
      : []),
  ])

  // The upload's error as it came, `upload failed: <status> <body>` or any other: the file's card says it in the kit's
  // words, and the kit stops a file over the server's limit before this is called (ONE-4).
  const uploadOne = async (file: File): Promise<UploadAnswer> => {
    try {
      return { accepted: true, value: await upload(file) }
    } catch (error) {
      return { accepted: false, reason: error }
    }
  }

  const send = async (body: JSONContent, files: readonly BoxFile[] = [], shown: BoxSentUnder = {}): Promise<SendAnswer> => {
    const { text, urgent } = composerText(body as EditorDocument)
    const attached = files.flatMap((f) => (f.value ? [f.value as Imeta] : []))
    // An edit makes nobody urgent (CON-24), and keeps the message's cards by its own rule (`cardEditOf`).
    // An unchanged one closes with nothing published. One whose words are gone but that keeps a file saves, as in Peek
    // and Leaf: an edit is the whole new message, and files alone are one; the kit's Save is off while it holds neither.
    // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-edit-is-the-whole-new-message.md
    // A file can be added or taken off while editing (Miky, 26 Oct, PEEKM-4): the whole set rides the edit as `imeta`,
    // and an edit with none takes every file off (SPEC §6.8).
    // The card the edit box read, gone from what it saved: its ✕ took it off, and the save leaves it off (the message's
    // own set none), even with the words unchanged.
    const read = editing ? under.read(body).card?.value : undefined
    const dropped = read && read !== shown.card ? read : undefined
    const unchanged = editing && text === editing.body.trim() && sameFiles(attached, editing.files ?? []) && !dropped
    const answer = unchanged
      ? true
      : editing
        ? await onSend(withoutNewUrgency(text, editing.body), attached, dropped ? { dropped } : {})
        : await onSend(text, attached, { urgent, embeds: embedsToSend({ card: shown.card }, new Set()) })
    // The refusal as it came: the box says it in the shared words ("Not sent: <reason>. Your text is back in the box.").
    if (answer !== true) return { accepted: false, reason: answer }
    if (editing) {
      if (holdKey) releaseHeld(holdKey)
      editing.onCancel()
    }
    return { accepted: true }
  }

  const chipContext = useMemo(() => ({ resolved, nameOf }), [resolved, nameOf])
  // The message's own files show in the edit box, and can be taken off; more can be added, since the save writes them.
  const [editFiles] = useState<BoxFile[] | undefined>(() =>
    // Named as a sent message names it (`Attachment`).
    editing?.files?.map((file, i) => ({ id: `kept-${i}`, name: file.filename ?? file.alt ?? 'file', size: file.size, contentType: file.m, state: 'ready', value: file })),
  )
  const edit = editing && opened
    ? {
        body: opened,
        files: editFiles,
        writesFiles: true,
        onCancel: () => {
          if (holdKey) releaseHeld(holdKey)
          editing.onCancel()
        },
        onSave: (body: JSONContent, files: BoxFile[], shown: BoxSentUnder) => send(body, files, shown),
      }
    : undefined

  return (
    <BoxReferences.Provider value={chipContext}>
      <CommentBox
        label={LABEL[kind]}
        placeholder={<Placeholder kind={kind} />}
        reply={kind === 'reply'}
        people={people}
        references={references}
        referencesChanged={subscribeReferences}
        referenceView={BoxReference}
        insert={INSERT}
        draft={draft}
        sendKey={editing || !draftKey ? undefined : `${signer.pubkey}:${draftKey}`}
        edit={edit}
        extensions={extensions}
        upload={uploadOne}
        send={send}
        under={under}
        closed={closed ? { reason: closed } : undefined}
        {...(readers ? { readers } : {})}
        autoFocus={autoFocus}
        className={className}
      />
    </BoxReferences.Provider>
  )
}

/** What the empty box says. */
function Placeholder({ kind }: { kind: BoxKind }) {
  if (kind === 'conversation') {
    return (
      <span className="flex flex-wrap items-center gap-1">
        <span>Start a conversation or type</span>
        <Kbd>/</Kbd>
        <span>for commands</span>
      </span>
    )
  }
  return <span>{kind === 'reply' ? 'Reply…' : 'Edit message'}</span>
}

/** What a `nostr:` reference in the box draws by: the page's resolved objects, and the directory's names. */
interface BoxReferenceContext {
  resolved?: Record<string, ForeignObject | null | undefined>
  nameOf?: (pubkey: string) => string
}

const BoxReferences = createContext<BoxReferenceContext>({})

/**
 * A `nostr:` reference or an app link the box holds, as the kit's chip — the
 * one a sent message draws: its key, its title cut short, its status as its
 * mark, its kind's icon (Katerina, 30 Oct) — resolved from the page, or asked
 * for when the page has not (an edit's reference to a message elsewhere:
 * SHI-49). While written it follows no click and shows no hover card. A person
 * is the directory's chip.
 */
function BoxReference(props: ReferenceViewProps) {
  return isWebLink(props.uri) ? <BoxLinkReference {...props} /> : <BoxObjectReference {...props} />
}

function BoxObjectReference({ uri, href }: ReferenceViewProps) {
  const { resolved, nameOf } = useContext(BoxReferences)
  const known = resolved?.[uri]
  const [asked] = useForeignObjects(known === undefined ? [uri] : []) ?? []
  // The kit keeps a click in the draft; a URL whose file cannot be shown stays the URL it was written as (WBM-11).
  return <MessageChip uri={uri} object={known ?? asked} nameOf={nameOf} preview={false} opensAt={href} />
}

/**
 * A file `[` picked once the relay keeps its type in order: its app link by id (ALO-8), drawn by the `nostr:`
 * reference the link reader answers for it, and opening at the link. A link the reader names nothing for is the
 * URL as written, not a chip loading for ever.
 */
function BoxLinkReference({ uri, href }: ReferenceViewProps) {
  const { resolved, nameOf } = useContext(BoxReferences)
  const reference = useLinkNames([uri]).get(uri)
  const known = reference ? resolved?.[reference] : undefined
  const [asked] = useForeignObjects(reference && known === undefined ? [reference] : []) ?? []
  const object = reference === null ? null : (known ?? asked)
  return <MessageChip uri={reference ?? uri} object={object} nameOf={nameOf} preview={false} opensAt={href ?? uri} />
}

/** Loaded on first use (see ThreadList): the editor is its own chunk. */
export default ConversationBox
