import type { LinkState, Linked, LinkedConversation, LinkedFromOptions, LinkedKind, LinkedProfile } from '@estiva-app/ui'
import { linkStateFrom, linkedFrom } from '@estiva-app/ui'
import type { ForeignObject, People } from '@estiva-app/interop'
import { openingWords } from '@estiva-app/conversation'
import { referenceToPointer } from '@estiva-app/protocol'
import { knownLinkValue } from '@/api/linkCards'
import { referenceLink } from './referenceLink'
import { safeLink } from './handoff'
import { thingKindOfUri } from './thingKind'
import { isKnownSpace } from './topicLinks'

/*
  What a link stands for, as the kit's link widgets draw it, built by the kit's
  one builder from interop's projection (`linkedFrom`, ui 0.86; 5ebf2756), so
  Peek, Ship and Leaf draw one file as one card (why:
  https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-link-on-words-counts-toward-the-card.md).
  Ship adds what only it knows: where its own files open, and a message's words.
*/

/** What a referenced address is, by its kind, before anything has been read: Peek's words. */
const REFERENCE_TYPE_WORDS: Record<number, string> = { 30850: 'Project', 30851: 'Issue', 30840: 'Initiative', 30842: 'Document' }

/** A reference's type word — what "not available" names it by when nothing more is known. */
export function referenceTypeWord(uri: string): string | undefined {
  if (/^nostr:naddr1/i.test(uri)) {
    try {
      return REFERENCE_TYPE_WORDS[referenceToPointer(uri).kind] ?? 'File'
    } catch {
      return 'File'
    }
  }
  if (/^nostr:(?:nevent1|note1)/i.test(uri)) return 'Message'
  return undefined
}

/** Whether a reference names a topic a team marks as its own, which wears # where an initiative wears ◎ (PEE-127). */
function namesSpace(uri: string): boolean {
  if (thingKindOfUri(uri) !== 'topic') return false
  const { kind, pubkey, identifier } = referenceToPointer(uri)
  return isKnownSpace(`${kind}:${pubkey}:${identifier}`)
}

/**
 * What a reference names, by its icon, before anything has been read. A component that draws it subscribes with
 * `useKnownSpaces`, as the topics may be read after it.
 */
export function linkedKindOf(uri: string): LinkedKind {
  return namesSpace(uri) ? 'space' : (thingKindOfUri(uri) ?? 'file')
}

/**
 * A message's words for a one-line preview, as every app reads them (the
 * conversation package's `openingWords`): marks stripped, a reference read as
 * its chip would say it, and a bare app URL Ship has an answer for read as
 * what it names, never the raw URL (Katerina, 30 Oct, widget review 20).
 */
function previewText(body: string, people: Record<string, LinkedProfile> | undefined): string {
  return openingWords(body, (pubkey) => people?.[pubkey]?.displayName, { resolveLink: knownLinkValue })
}

export interface LinkedContext {
  /** The workspace's people, for the owner picker's options. */
  directory?: People
  /**
   * Changes the file from its card. Without it the values read as words
   * (Decided 16 Oct: any reader may change a file from its card; words only in
   * a preview and for a file that cannot be read).
   */
  onAct?: (actionId: string, value: string) => void
  /** What was said about it, when the caller has read that. */
  conversation?: LinkedConversation
}

/**
 * What the link itself says, for when its file cannot be shown: the URL it was
 * written as, which then stays that URL, a plain link (SPEC §13.1, C21), and
 * whether a trusted deletion names its address, which says "deleted" rather
 * than "not available" (§13.6.1).
 */
export interface LinkWritten {
  url?: string
  deleted?: boolean
  /** Its read failed (the network, a busy relay): "Couldn't load", which is no answer about access. */
  failed?: boolean
}

/** Where a reference opens: Ship's own page for its own files, the owning app for anyone else's. */
export function hrefOf(object: ForeignObject): string {
  // Another app's address comes from a manifest anyone in the workspace may publish: https only (`safeLink`).
  return referenceLink(object)?.href ?? safeLink(object.openUrl) ?? ''
}

function optionsOf(context: LinkedContext = {}): LinkedFromOptions<ForeignObject> {
  return {
    // A row on the card is an interop child of the same object: the same rule finds where it opens.
    hrefOf: (object) => hrefOf(object),
    previewText,
    isSpace: isKnownSpace,
    ...context,
  }
}

/** The file a reference names, read from interop's projection of it. */
export function linkedOf(object: ForeignObject, context?: LinkedContext): Linked {
  return linkedFrom(object, optionsOf(context))
}

/** What the reference says it is, and what the link itself says: a URL to fall back on, or deleted. */
function unreadOf(uri: string, written: LinkWritten = {}) {
  const url = written.url && /^https?:\/\//i.test(written.url) ? written.url : undefined
  const kind = linkedKindOf(uri)
  return { kind, noun: kind === 'space' ? 'Topic' : (referenceTypeWord(uri) ?? 'Link'), ...(url ? { url } : {}), ...(written.deleted ? { deleted: true } : written.failed ? { failed: true } : {}) }
}

/** "Not available.", named by what the reference says it is; its written URL instead when it had one. */
export function notAvailable(uri: string, written?: LinkWritten): LinkState {
  return { state: 'unavailable', ...unreadOf(uri, written) }
}

/**
 * Where a reference's lookup stands, for the kit: `undefined` is still asked,
 * `null` an answer of nothing. Nothing, and a file the reader may not read,
 * draw alike: "not available." (Miky, 15 Oct) — unless the link was written as
 * a URL, which stays that URL, or a trusted deletion says it was deleted.
 */
export function linkStateOf(uri: string, object: ForeignObject | null | undefined, context?: LinkedContext, written?: LinkWritten): LinkState {
  return linkStateFrom(object, unreadOf(uri, written), optionsOf(context))
}
