import { useMemo } from 'react'
import type { BlockAnchor, Embed, Imeta, PartPointer, Quote, SignedEvent } from '@estiva-app/protocol'
import type { RootState } from '@estiva-app/conversation'
import type { AgentOf } from '@estiva-app/ui'
import { referencesIn, toRenderTree } from '@estiva-app/protocol'
import type { ForeignObject as ForeignObjectData } from '@/api/foreign'
import { byReference, useForeignObjects } from '@/api/useForeignObjects'
import { links, useAskLinks } from '@/api/linkCards'
import { referenceOfValue } from '@/components/conversations/shared'
import { linksNamingCards } from '@/lib/linksNamingCards'
import { useReactions } from '@/api'
import type { Reaction, Resolution } from '@/api'
import type { Answer, Picks } from '@/components/conversations/shared'

/**
 * Conversations as production shows them: a composer to start one, then
 * each thread as its own CARD — a hairline border, the surface background,
 * 10×12 padding (Katerina, 2026-08-27: "production has a different
 * background") — holding its root, its replies one level in behind a left
 * rule, and a reply line. Flat within a thread, as Peek shows them; never
 * deeper. Cards sit 10px apart.
 *
 * A message is a face and a name, the time, the body. The body is untrusted
 * text from other people and other apps, and it is drawn the way every other
 * body in this app is drawn — `toRenderTree` then `RichText`, safe by
 * construction (SPEC §13.5), never as markup. Ship-only: it knows what a
 * thread is.
 *
 * ## What SHI-1 was
 *
 * Katerina: *"Screenshots and reference widgets aren't rendered in conversation
 * or replies. Avatar + name + timestamp only."* The body reached here as a
 * plain `<p>`, and the caller had already deleted every `nostr:naddr…` from it
 * — so a comment whose whole content was a pointer at another object rendered
 * as an empty paragraph under a name and a time. Descriptions had had the
 * answer since PRO-7 and RIC-10; conversations had never been given it.
 *
 * A message's links now draw by the rule Peek's do (`MessageText`, WBM-5): a
 * chip in a sentence, a row alone on its line, the card its author chose under
 * the message.
 *
 * **The screenshots half is answered too, now that there is something to
 * draw.** It could not be, at first: Peek's outbox published `content` and
 * nothing else, so an attachment stayed in Convex storage and never reached the
 * relay. peek#177 puts an `imeta` tag on the message (CON-12), `foldAttachments`
 * reads it back, and `Attachment` fetches the bytes — which it must, because
 * media GET is authenticated and an `<img src>` answers 401.
 */
export interface MessageData {
  id: string
  /** The event as read: what the shared fold reads again with the page's reactions and resolutions (ONE-9). */
  event?: SignedEvent
  /** `9` for chat, `1111` for a comment — what a `[` reference to it carries (CON-25). */
  kind?: number
  /**
   * Which block of the object this comment is about, already resolved against
   * the description as it is now — SPEC §13.6. Resolved by the caller because
   * only the page holds the description; see `threadFor`.
   */
  anchor?: BlockAnchor
  /**
   * Who the message is drawn as. `bot` is the profile flag, undefined when none was read; `agent` set means a person's
   * agent wrote it, and `name` and `picture` are the person's, with `bot` false (WHA-6). For drawing only: Edit and
   * Delete read `by` (§6.5).
   */
  author: { name?: string; picture?: string; bot?: boolean; agent?: AgentOf }
  /** Seconds. */
  at: number
  /**
   * The body as it stands, every reference in it: a line that is only a link
   * to the file the comment is on draws nothing (`MessageText`'s `ownFile`,
   * ONE-11), and every other is drawn as the object it names.
   *
   * **This is the edited text where there is one** (CON-4). An edit changes
   * the body and its attachments (§7.2.1, amended 2026-09-23), and `threadFor`
   * applies both, so nothing below has to know an edit happened in order to
   * draw the message correctly.
   */
  body: string
  /**
   * When it was last edited, in seconds — CON-4.
   *
   * Present only for an edited message, because "edited" is a thing a reader
   * MUST be told (RFC 0.4 §7.2.1): the original event is immutable and still on
   * the relay, so a body that quietly changed would leave two readers
   * disagreeing with no way to tell which is current. An edit that changes only
   * the attachments, under byte-identical text, does not set it (CON-5).
   */
  editedAt?: number
  /** Author pubkey. Only used to decide unread — your own writing is never new. */
  by?: string
  /**
   * Files attached to this message, from its `imeta` tags — CON-12, SHI-1.
   *
   * Read beside the fold (`foldAttachments`) rather than off `Message`, for the
   * same reason as `editedAt`: `readState` is a two-repo contract and a new
   * field on `Message` turns both repos red. `threadFor` supplies it.
   */
  files?: Imeta[]
  /**
   * Whom the body names urgently, by pubkey — the message's `urgent` tags
   * (SPEC §13.1, CON-24), read beside the fold for the same reason as `files`.
   */
  urgent?: string[]
  /**
   * The blocks of other objects it shows — its `part` tags (SPEC §13.6.1,
   * COM-2), read beside the fold for the same reason as `files`.
   */
  parts?: PartPointer[]
  /**
   * The cards it asks for — its `embed` tags, folded over its edits like
   * `files` (SPEC §13.6.2, OPT-16). Which of them draw is `cardsOf`'s answer.
   */
  embeds?: Embed[]
  /**
   * The block of its own object a comment is anchored to (SPEC §13.6), drawn
   * above the text with the same card as a part — Decided 2026-10-07, as Peek
   * draws it. Undefined for a comment about the whole object.
   */
  anchorPart?: PartPointer
  /** The words it quotes, when it was written on a selection in Leaf (LEAF-7): drawn as its subject. */
  quote?: Quote
}

/** Messages are marker text (SPEC §13.2); only a rich text *field* is a block document. */
const MESSAGE_FORMAT = 'marker' as const

/**
 * Every `nostr:` pointer in a set of messages, deduplicated, in the order they
 * appear. A card (SPEC §13.6.2) resolves under the reference the body wrote, so
 * these are its objects too.
 */
export function referencesInMessages(messages: readonly MessageData[]): string[] {
  const seen = new Set<string>()
  for (const message of messages) {
    for (const reference of referencesIn(toRenderTree(message.body, MESSAGE_FORMAT))) seen.add(reference)
  }
  return [...seen]
}

/**
 * Resolve every reference on a surface, once — for whoever is drawing threads.
 *
 * Both surfaces that draw threads need this and neither may do it per message:
 * `startConversation` appends the same pointer to every comment on an issue, so
 * a twelve-message thread would fetch one object twelve times, and because
 * `useForeignObjects` re-resolves on the page's own cadence two copies could
 * legitimately land in different states and draw the same object two ways on
 * one screen. RIC-10 extracted the hook for exactly that reason; this is the
 * thread-shaped caller of it, shared so `Conversations` and `Activity` cannot
 * drift into two answers.
 */
export function useThreadReferences(threads: readonly ThreadData[]): {
  resolved: Record<string, ForeignObjectData | null | undefined>
  resolving: boolean
} {
  const messages = useMemo(() => threads.flatMap((thread) => [thread.root, ...thread.replies]), [threads])
  /*
    An app link reads as the chip of what it names (OPT-18), and a link on words
    can carry a card (SPEC §13.6.2, OPT-17): what each link names is asked once
    (`useAskLinks`), and the objects named are resolved with the rest, under
    the reference their value spells. A link no manifest claims is answered
    from the manifests alone, so an ordinary link costs no query.
  */
  const written = useMemo(() => messages.map((message) => ({ urls: [...linksNamingCards(message.body)], tags: message.event?.tags ?? [] })), [messages])
  useAskLinks(useMemo(() => [...new Set(written.flatMap(({ urls }) => urls))], [written]))
  // By each message's own tags too, so a removed app's link still names its file (fb6e45f8).
  const linkedKey = [...new Set(written.flatMap(({ urls, tags }) => urls.flatMap((url) => links.knownIn(tags)(url) ?? [])))].join('\n')
  const references = useMemo(() => {
    const pointers = referencesInMessages(messages)
    const extra = linkedKey ? linkedKey.split('\n').flatMap((value) => referenceOfValue(value) ?? []) : []
    return [...new Set([...pointers, ...extra])]
  }, [messages, linkedKey])
  const objects = useForeignObjects(references)
  return { resolved: byReference(references, objects), resolving: objects === undefined }
}

/**
 * The reactions on every message of a set of threads — SPEC §6.6, CON-2.
 *
 * Once per surface, not once per message: a `kind:7` is fetched addressed by
 * target, so one query covers a whole page (`#e` ORs — measured against
 * production, unlike `#h`, which does not). Asking per message would be one
 * round trip per line of conversation.
 *
 * Oldest first, because the horizon keeps the recent end when a page exceeds it
 * and the caller's order is what decides which end that is.
 *
 * Shared by `Conversations` and `Activity` for the same reason
 * `useThreadReferences` is: two copies of this would be two horizons and two
 * answers about the same messages on one screen.
 */
export function useThreadReactions(threads: readonly ThreadData[]): {
  reactionsBy: Record<string, readonly Reaction[]>
  omitted: number
  cut: boolean
  /** By thread id, each one that stands resolved, by the resolution Peek or Leaf wrote: Ship shows it and writes none. */
  resolvedBy: Record<string, Resolution>
  /** By thread id, each one whose comment is gone: deleted, or not readable here (SPEC §6.5, ONE-9). */
  goneBy: Record<string, Exclude<RootState, 'present'>>
  refresh: () => void
} {
  // Every root and reply with its `created_at`: the horizon is the newest 100
  // by time across both (SPEC §6.6), so the order passed no longer matters.
  const read = useMemo(
    () => threads.map((thread) => ({ id: thread.id, gone: thread.rootMissing === true, messages: [thread.root, ...thread.replies].map(({ id, at, event }) => ({ id, at, event })) })),
    [threads],
  )
  const { reactions, omitted, cut, resolved, gone, refresh } = useReactions(read)
  return { reactionsBy: reactions, omitted, cut, resolvedBy: resolved, goneBy: gone, refresh }
}

export interface ThreadData {
  id: string
  root: MessageData
  replies: MessageData[]
  /**
   * Its comment was not in the read (SPEC §6.5): `root` is then the earliest reply, standing in for it, and the one
   * conversation draws "This comment was deleted." or "This comment can't be shown." (`useThreadReactions`' `goneBy`)
   * with every message under it and no new reply, as Peek and Leaf do.
   */
  rootMissing?: true
  /**
   * Gone from the read while its reply box held text (ONE-10, Decided 9 November): kept on screen as "This comment was
   * deleted." with the box, so the text is not lost. `root` is then the comment as last read, not a reply, and is not
   * drawn. Set only by `ThreadListView`, never by a read.
   */
  held?: true
}

/** Thread id → the ids of its unread messages, oldest first. Omitted threads have nothing new. */
export type UnreadByThread = Readonly<Record<string, readonly string[]>>

export interface ConversationsProps {
  threads: ThreadData[]
  /** The threads are still on the way (APP-5): drawn as loading, never as "No conversations yet". */
  loading?: boolean
  /**
   * Which messages were new to the reader when the page opened: the divider goes
   * above each thread's first, and a thread holding a new reply opens by itself.
   * Held for the visit, so the divider stays while it is read (99557309).
   * Undefined while read state loads: nothing is new yet.
   */
  unread?: UnreadByThread
  /** Which are still unread now: "N new" counts these, and leaves once they are read (SHI-38). Defaults to `unread`. */
  stillUnread?: UnreadByThread
  /** The text and the files already on the relay — SHI-2. `blockId` when it starts from a block's menu — RIC-18. Answers `true`, or why not. */
  onStart: (text: string, files: readonly Imeta[], picks?: Picks, blockId?: string) => Promise<Answer>
  /**
   * The block the next conversation is about — chosen from a block's menu
   * (RIC-18). Drawn above the composer, as the comment will show it; posting
   * sends its id, and `onDropAnchor` takes it away.
   */
  anchor?: BlockAnchor
  onDropAnchor?: () => void
  /** Bumped when ⌘K put a draft in the new conversation's box (KIN-6): the box is drawn anew, holding it. */
  drafted?: number
  onReply: (threadId: string, text: string, files: readonly Imeta[], picks?: Picks) => Promise<Answer>
  /** A thread's replies were drawn (`open`) or hidden: drawing them is what reads them, SPEC §11.2 (CON-34). */
  onThreadShown?: (threadId: string, open: boolean) => void
  /**
   * Why nothing can be written here — an archived file, or signed out. Every box
   * becomes a line saying it, and React, Edit and Delete are not offered
   * (Decided 2026-10-17).
   */
  disabledReason?: string
  /**
   * The viewer's pubkey. Edit and Delete are offered only on the viewer's own
   * messages — not on another person's or an agent's (SPEC §6.5, SHI-29).
   * Omitted, they are offered on nothing.
   */
  viewer?: string

  /** Resolve a mentioned key to a name — SPEC §13.1. The workspace directory's. */
  nameOf?: (pubkey: string) => string
  /**
   * The address of the object this surface is about — CON-10.
   *
   * Only the "start a conversation" composer needs it: a reply is keyed by its
   * own thread, which is the same destination wherever the thread is read.
   * Absent means no draft is kept for starting one, which is correct for a
   * surface that has no single object.
   */
  about?: string
  /**
   * Add or take back a reaction on one message — CON-2.
   *
   * Resolves when the relay has answered, so this surface can re-read rather
   * than assume; a refusal's words are said under the row. Omitted where nobody
   * may write, which removes the controls instead of disabling them.
   */
  onReact?: (messageId: string, emoji: string, mine?: string) => Promise<Answer>
  /**
   * Resolve a thread, with the note from the dialog, or reopen it (SPEC §6.4,
   * ONE-8). Answers why not on a refusal, said in the dialog that stays open.
   * Omitted where nobody may write; a thread whose comment is gone offers neither.
   */
  onResolve?: (threadId: string, resolved: boolean, note?: string) => Promise<Answer>
  /**
   * Publish a deletion for one message — CON-3.
   *
   * Resolves `false` on a refusal, which is what keeps the confirm dialog open
   * so the page's banner can carry the relay's own words. Omitted where nobody
   * may write, and the control is then absent rather than disabled.
   */
  onDeleteMessage?: (messageId: string) => Promise<boolean | void> | boolean | void
  /**
   * Publish an edit of one message — CON-4.
   *
   * Answers why not on a refusal, which keeps the editor open with the text
   * still in it and the words under it. Omitted where nobody may write, and the
   * control is then absent rather than disabled.
   */
  onEditMessage?: (messageId: string, body: string, removeCard?: string, files?: readonly Imeta[], dropped?: string) => Promise<Answer>
  className?: string
}

