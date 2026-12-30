/**
 * Estiva Ship's NIP-89 manifest — build-order step 3.
 *
 * This is the part that is genuinely new protocol, and the reason the app
 * exists (RFC_UPDATES.md §3). NIP-89's `kind:31990` already says how to *open*
 * an object in its owning app; it says nothing about how to **render** one
 * inline, or what another app may **do** to it. This adds both.
 *
 * The principle it encodes: **the owner defines the projection.** Ship
 * decides which fields of a Ship issue matter; the consumer decides how
 * they look. That inverts normal integration, where every consumer picks fields
 * itself and each gets it wrong differently.
 *
 * ## Two additions to the shape in LINEAR_LITE_SPEC.md §2
 *
 * Both surfaced from writing a consumer rather than from reading the spec.
 *
 * **1. `fold` slots.** §2 declares the issue's status slot as
 * `{"tag": "status"}` — but §1.2 is explicit that the Issue root carries no
 * status tag, because status has to be settable by someone who is not the
 * author. A consumer following that literally renders an empty status forever.
 * So a slot may name a *folded field* instead of a tag.
 *
 * **2. `records`.** If status comes from folding change events, a consumer
 * cannot fold without knowing which kind carries changes and how to order them.
 * Leaving that to convention means every consumer invents its own rule and they
 * disagree the first time two changes land in one second — which is the common
 * case, not the rare one (FRICTION.md A6). So the fold rule is declared, not
 * assumed.
 *
 * **3. A slot may be *both* `fold` and `tag`.** A project's lead starts life as
 * a tag on the root event and is then overridden by change events — exactly
 * what `fold.ts` does with `fields.lead?.value ?? tag(event, 'lead')`. Declaring
 * it as a tag alone was true only until somebody reassigned it, at which point
 * a consumer kept rendering the original author's choice forever; declaring it
 * as a fold alone loses the value the project was created with. Surfaced by
 * PEEK-24, where Peek offers the reassignment and then has to show the result.
 */
import { BLOCK_DOCUMENT_FORMAT, toNostrSeconds, type NostrTag, type UnsignedEvent } from '@estiva-app/protocol'
import {
  ARCHIVED_STATES,
  DELETED_STATES,
  DEFAULT_ISSUE_STATUS,
  DEFAULT_PROJECT_STATUS,
  ISSUE_STATUSES,
  KIND,
  PROJECT_STATUSES,
} from './kinds'

/** Where a slot's value comes from. Exactly one of these is set. */
export type SlotSource =
  /**
   * A tag on the root event, or a list of them meaning **first that resolves**.
   *
   * A list exists because a tag can be renamed and the events already
   * published cannot be, so an app's history spans both spellings
   * permanently. Same reason as `emits.alsoRead`, one level down: the owning
   * app is the only party that knows what it used to write.
   *
   * Not a `SlotSource[]`, which means "render all of these as meta". This is
   * one slot with several places to look.
   */
  | { tag: string | string[]; map?: string; as?: 'pubkey'; label?: string; truncate?: number }
  /**
   * A top-level event field — in practice only `content`.
   *
   * **No `truncate` here, and that is deliberate (PRO-8).** `truncate` is a
   * plain-text operation, and Ship's `content` is a structured field: 76 of 89
   * descriptions on production carry markdown. Cutting one at 120 characters
   * yields raw markup, not a summary. RFC 0.4 §13.3 states the rule; removing
   * the option is what stops it being re-added by somebody who has not read it.
   *
   * `truncate` stays on the `tag` variant above, where a value is a plain
   * string by construction.
   */
  | { field: 'content'; label?: string }
  /**
   * A field produced by folding change events.
   *
   * `default` is what to show when nobody has set it yet. `tag` names a tag on
   * the root event to seed the field from — see addition 3 below.
   */
  | {
      fold: string
      /*
        `string[]` here for the same reason the tag-only variant above takes
        one, and it was missing: a slot may need both a fold *and* several tag
        spellings to seed it from. `title` on a project is exactly that — the
        field a rename writes, plus the two tag spellings REW-11 left behind.
        Narrower than the vocabulary it publishes (interop's `SlotSpec` has
        always allowed both), so this could declare something it could not type.
      */
      tag?: string | string[]
      /**
       * Seed the fold from the event's own body when no change has set it and
       * no seed tag resolves — the chain is fold, tag, content.
       *
       * Added by PRO-2, because a description is the one field an app puts in
       * `content` and neither of Ship's could be declared without it.
       * `fold.ts` read an issue's as `fields.description?.value ??
       * event.content` and a project's as that with a `description` tag in
       * between; a manifest could express neither. Same argument as the `tag`
       * seed above, one field along.
       *
       * The asymmetry is gone: both now read change, then tag, then content
       * (`recordDescription`), because `add-issue` takes a description and the
       * runtime delivers it on a tag.
       */
      field?: 'content'
      map?: string
      as?: 'pubkey'
      label?: string
      default?: string
    }
  /**
   * **Child objects, found by the tag on the child that names this one.**
   *
   * The `list` slot (RFC 0.4 §13.3), and the only source here that does not
   * read the root event. Every other variant answers "what does this event
   * say?"; this one answers "what points at it?", which is why it is named
   * `children` and `via` rather than reusing `tag`. A reader who confuses the
   * two writes a query in the wrong direction and gets an empty list rather
   * than an error.
   *
   * The inversion is forced by the data, not chosen. A project cannot carry a
   * tag listing its issues: a `kind:30850` is replaceable **only by its
   * author**, so every issue anyone else filed would need the project's author
   * to republish, and REW-11 established that republishing stamps a
   * `created_at` the relay will not backdate. The link therefore lives on the
   * child, where the child's own author can write it.
   *
   * `limit` is the producer saying how many children are worth fetching, not a
   * guarantee. **Recursion depth is the consumer's business and is not declared
   * here** — a child resolved through its own projection may declare a `list`
   * too, and the app at risk of the render loop is the one drawing it. §13.4's
   * honour-system rule cuts this way: a producer that could set the consumer's
   * recursion budget could hang it.
   *
   * `movedBy` names the field whose change moves a child to another parent
   * (SPEC §7.2, MAN-1): the `via` tag is written once, on a root only its
   * author may replace, so a move is a change and a consumer folds it over the
   * tag.
   */
  | { children: { kind: number; via: string; limit?: number; movedBy?: string }; label?: string }

export interface Projection {
  /**
   * One of the predefined widget types. The consumer owns the layout.
   *
   * **Narrower than the protocol allows, deliberately.** SPEC §7.5 lets a
   * manifest declare any widget name as an ordered chain terminating in one of
   * these — `["profile", "card"]` — and Ship has no use for one: a project is a
   * card and an issue is a row, both closed types. Keeping the union means the
   * compiler makes an unpublishable declaration unwritable here, which is a
   * stronger guarantee than the runtime check in `publish-manifest.ts` and the
   * reason that check reads as belt-and-braces for this app.
   *
   * Widen it to `string | string[]` the day Ship needs a chain; the publish
   * script already validates the wire shape either way.
   */
  widget: 'card' | 'row' | 'table' | 'stat'
  slots: Record<string, SlotSource | SlotSource[]>
  /**
   * What one of these is called, lower case and singular (SPEC §7.9, PEE-41).
   * Peek's file menu said "Delete topic" on an issue until it could read this.
   */
  noun?: string
}

/** The manifest's `content`, parsed. */
export interface ManifestContent {
  name: string
  about: string
  records: {
    /** The kind carrying field changes. */
    changeKind: number
    /** Tag names on a change event: what it targets, and the assignment. */
    targetTag: string
    fieldTag: string
    valueTag: string
    /**
     * How to order changes before applying them, most significant first.
     * `ts` is epoch-ms and MUST be ignored unless it agrees with `created_at`
     * to the second — see `orderingTrust`.
     */
    order: string[]
    rule: 'last-write-wins-per-field'
    orderingTrust: string
    /** A folded field whose value means "do not show this object". */
    hiddenWhen?: { field: string; equals: string }
  }
  projections: Record<string, Projection>
  /**
   * `stage` is what a status *means* (PRO-2) — see `Stage` in `kinds.ts`.
   * Optional here because a manifest published before PRO-2 has no `stage` and
   * cannot be given one, so a consumer must handle its absence.
   */
  vocabularies: Record<string, { value: string; label: string; colour: string; stage?: string }[]>
  actions: unknown[]
}

export const MANIFEST_D_TAG = 'estiva-ship'

export function manifestContent(): ManifestContent {
  return {
    name: 'Estiva Ship',
    about: 'Projects and issues',

    // ── How to read a Ship record ─────────────────────────────────────────
    // Without this a consumer can fetch an Issue and still not know its
    // status, because the status is not on the Issue.
    records: {
      changeKind: KIND.CHANGE,
      targetTag: 'a',
      fieldTag: 'field',
      valueTag: 'value',
      order: ['ts', 'created_at', 'id'],
      rule: 'last-write-wins-per-field',
      orderingTrust:
        'Honour `ts` (epoch ms) only when Math.floor(ts/1000) equals created_at exactly; ' +
        'otherwise use created_at*1000. On a tie the highest event id wins (replay oldest first by id, last write wins). ' +
        'The relay validates created_at, so a ts pinned inside that second inherits that check ' +
        'and cannot move an event outside it.',
      /**
       * Archiving, said out loud.
       *
       * Archived is a *folded field*, not a deletion, so an archived project is
       * still perfectly readable — it comes back from every query and renders
       * fine. Ship drops it from its own lists; a consumer with no way to
       * know that shows it as though it were live, which is what PEEK-24 found:
       * a Peek topic whose Folder held three archived projects showed one of
       * them, chosen by nothing.
       *
       * A rule rather than a field name so it says what the value *means*.
       * Nothing here is specific to archiving — an app with a "hidden" or
       * "deleted" field declares its own, and a consumer honours it without
       * knowing what the word means.
       */
      hiddenWhen: { field: 'archived', equals: 'true' },
    },

    // ── How MY objects look in YOUR app ───────────────────────────────────
    projections: {
      [KIND.PROJECT]: {
        widget: 'card',
        noun: 'project',
        slots: {
          // `name` first, `title` behind it. REW-11 renamed this tag on the
          // record, and a record published before that keeps `title` forever —
          // it is replaceable only by its author, and rewriting it would stamp
          // a `created_at` the relay will not backdate. Naming one spelling
          // renders half the workspace blank, and which half depends only on
          // which one you name. The issue below is untouched: REW-11 did not
          // rename anything there.
          /*
            And `fold: 'title'`, which was missing and is not cosmetic.
            Consumers default the folded field to the *first* tag name, so
            without this they folded `name` — a field nothing writes — and fell
            back to the root tag. A project renamed in Ship therefore showed its
            **original** name in every other app, for ever: 6 of 19 on
            production, 3 of them with no root `name` at all, which renders as
            "Untitled".
            Ship never noticed because its own fold reads the field directly and
            never consults this manifest. The smoke test could not notice
            either: nothing is renamed during a run, so the root tag is right.
          */
          title: { tag: ['name', 'title'], fold: 'title' },
          /*
           * No `subtitle` declared, on purpose. Interop gives every file kind
           * one, read from its `summary` field (SPEC §6.12, §7.2), and a
           * manifest MUST NOT point it anywhere else — so a project's card
           * shows its summary without a line here.
           *
           * Never the description — PRO-8. This slot used to be `{ field: 'content', truncate: 120 }`. Against
           * the descriptions production actually holds — 76 of 89 carrying
           * markdown structure, the longest 5,706 characters — that renders the
           * first 120 characters of *raw markup* as an object's subtitle. A
           * description beginning `# Goal` projected as the literal text
           * "# Goal" followed by a sentence fragment.
           *
           * RFC 0.4 §13.3 draws the line this crossed: `truncate` is a
           * plain-text operation and MUST NOT be applied to a structured field.
           * `subtitle` carries a plain-text summary; `body` carries structure.
           * An app whose description is structured owes the consumer the
           * summary rather than expecting it to flatten a grammar it does not
           * know.
           *
           * The summary is that plain-text line, written by whoever writes the
           * file rather than flattened from its description.
           */
          status: { fold: 'status', map: 'statuses', default: DEFAULT_PROJECT_STATUS },
          // Seeded by the root's `lead` tag, overridden by a change — the same
          // rule `fold.ts` applies, now stated where a consumer can read it.
          // The key, folded the same way (SHI-4, SPEC §6.1): the root's `key`
          // tag, overridden by the change Ship writes when it pins one.
          meta: [
            { label: 'Lead', fold: 'lead', tag: 'lead', as: 'pubkey' },
            { label: 'Key', fold: 'key', tag: 'key' },
          ],
          /*
           * The issues in this project — PRO-2.
           *
           * "A project card with its issues underneath" is the layout most
           * cited as proof this mechanism works, and until now it was the one
           * layout the mechanism could not express: a consumer had to infer the
           * relation from the `add-issue` action's `toAddressOf: "self"`, which
           * is reading a *write* declaration to answer a *read* question. It
           * worked, and it was a guess. This says it outright.
           *
           * `via: 'a'` is the tag `buildIssue` writes (`src/events.ts`), and it
           * is optional there — an issue may name no project. Such an issue is
           * simply not in anyone's list, which is correct and is why the query
           * is by tag rather than by folder: a Folder holds the conversation,
           * the `a` tag holds the containment, and REW-11 made them different
           * questions when it made the project record global.
           *
           * `movedBy: 'project'` since MAN-4: an issue moves by a `kind:1851`
           * on `project` (`setIssueField`), which `fold.ts` already reads over
           * the tag, so a consumer that folds the same field lists a moved
           * issue under the project it was moved to. It is also what tells a
           * consumer that `move-issue`'s value is a project's address, to be
           * picked rather than typed.
           */
          list: { children: { kind: KIND.ISSUE, via: 'a', limit: 200, movedBy: 'project' } },
          /*
           * The description — PRO-2's third slot, unblocked by RIC-1.
           *
           * The chain is exactly `projectDescription()` in `fold.ts`: a change
           * event, else the `description` tag, else `.content`. Declaring any
           * shorter version renders something wrong — the tag alone loses every
           * edit, the fold alone renders blank for a project nobody has edited.
           *
           * **No `truncate`.** SPEC §13.5 makes rendering a body as plain text
           * conformant, so a consumer can show this today; what it cannot do
           * is flatten marker text into a one-line summary without a parser.
           * The one-line summary is its own field (SPEC §6.12), above.
           */
          body: { fold: 'description', tag: 'description', field: 'content' },
        },
      },
      [KIND.ISSUE]: {
        widget: 'row',
        noun: 'issue',
        slots: {
          /*
            Folded, seeded from the tag — the project's shape. `rename-issue`
            writes a `title` change and `fold.ts` reads it over the tag, but
            this slot said only `tag`, so every manifest reader showed a renamed
            issue's first title: 30 of 171 issues in the conformance fixture
            (PER-21, found folding it through interop).
          */
          title: { fold: 'title', tag: 'title' },
          // No `subtitle` declared — as the project above: interop reads it
          // from the issue's `summary` field (SPEC §6.12), never from the
          // description (PRO-8). A consumer drawing the issue as a `row` may
          // leave it out; on a card or the issue's own page it shows.
          status: { fold: 'status', map: 'issueStatuses', default: DEFAULT_ISSUE_STATUS },
          meta: [
            // Folded, seeded from the tag — see `fold.ts`. Declared this way so
            // a consumer reading the slot gets the assigned key rather than the
            // absence the root carries when somebody else created the issue.
            { fold: 'ref', tag: 'ref' },
            { label: 'Assignee', fold: 'assignee', as: 'pubkey' },
          ],
          // No `tag` seed here, unlike the project: `buildIssue` writes the
          // description straight to `.content` and an issue root carries no
          // `description` tag at all (`events.ts`). Declaring one would be a
          // spelling nothing has ever written.
/*
            `tag` added with `add-issue`'s description field: an issue filed by a
            foreign consumer carries the body on a `description` tag, and the
            chain without it renders blank for exactly the issues this app did
            not create. Now identical to the project's above.
          */
          body: { fold: 'description', tag: 'description', field: 'content' },
        },
      },
    },

    // ── Vocabularies, so a consumer can render and validate ───────────────
    // Declared once and used for both. Ship's UI draws which statuses there
    // are, their order and colour from these arrays, and their words from this
    // manifest as published (`statusWords.ts`): reword one, publish it too.
    vocabularies: {
      statuses: PROJECT_STATUSES,
      issueStatuses: ISSUE_STATUSES,
      /*
        Not a status, and deliberately without `stage` — MAN-4. It exists so
        `archive-project` resolves as a select: a consumer draws a picker only
        for an input naming a vocabulary, and a free-text box asking for
        `'true'` is not a control. The two values are the ones `store.ts`
        writes and SPEC §6.5 defines; `''` is a real option, as Peek's person
        picker already treats it.
      */
      archived: ARCHIVED_STATES,
      // `delete-project`'s two values, for the same reason (ALO-6).
      deleted: DELETED_STATES,
    },

    // ── What another app may DO ───────────────────────────────────────────
    // The consumer publishes the event itself; this says what to publish.
    // Note every action emits a CHANGE, never a rewrite — that is what lets
    // someone who is not the author act at all.
    /*
      Every action carries `description` and `effect` (PRO-5, RFC 0.4 §13.4).

      `label` is a button caption — "Change status" tells a person which control
      to press and tells a caller choosing *between* actions nothing. The
      description is prose aimed at a machine, and each one here carries a fact
      the label cannot: that a status lives on the change stream rather than on
      the issue, that a project's lead is not an issue's assignee, that an
      issue's root event holds immutable facts only.

      **Two are `destructive`: `delete-issue` and `delete-project`** (MAN-4).
      Until then Ship offered no destructive action to anyone else, on the
      grounds that a delete is a NIP-09 request only its author could make. That
      stopped being the reason when the relay began accepting a deletion from
      the owner of an authoring agent too (SPEC §6.5, SHI-14) — no client can
      evaluate that half, so every app offers the control and reports the
      relay's answer, which is exactly what a declared action lets a consumer
      do. A project's delete is a change since ALO-6, `true` or empty like
      archive, so it can be restored; still `destructive`, since it takes the
      project out of every list for everyone.

      Archive is `writes`, not `destructive`: it is a folded field, reversible
      by anyone in the Folder, and nothing is removed.

      Never declared: the `ref` change. A display key is derived from the
      project's title and a count of its issues, which only Ship can work out
      (RFC 0.4 §13.9) — a consumer offered it could only write a wrong one.

      Nothing reads either field yet. They are here because adding a field costs
      a line and adding one after several apps have published manifests is a
      migration across every one of them, and a manifest is republished by its
      owner alone.
    */
    actions: [
      {
        id: 'set-issue-status',
        label: 'Change status',
        description:
          'Move an issue through its lifecycle by setting its status to one of the issueStatuses values. ' +
          'The status is not on the issue \u2014 it lives on the change stream \u2014 so this is the only way to move it, ' +
          'and every move stays attributable to whoever made it.',
        effect: 'writes',
        appliesTo: String(KIND.ISSUE),
        emits: { kind: KIND.CHANGE, field: 'status' },
        input: { type: 'string', enum: 'issueStatuses' },
      },
      {
        id: 'assign-issue',
        label: 'Assign',
        description:
          'Say who is doing an issue, by public key. An empty value clears the assignment. ' +
          'Distinct from a project lead, which is accountability for a whole project rather than for this one issue.',
        effect: 'writes',
        appliesTo: String(KIND.ISSUE),
        emits: { kind: KIND.CHANGE, field: 'assignee' },
        input: { type: 'pubkey' },
      },
      /**
       * The same two operations, on a project.
       *
       * Absent until PEEK-24 asked a consumer to render a project's properties
       * as controls rather than as text, and their absence was the whole answer
       * to why it could not: a consumer may only offer what the owner declares.
       * Nothing in Ship had to change to support them — `fold.ts` already
       * reads both fields off the change stream. They were simply never said out
       * loud, which is the failure mode this manifest exists to prevent.
       */
      {
        id: 'set-project-status',
        label: 'Change status',
        description:
          'Set a whole project\u2019s status to one of the statuses values \u2014 use when the project itself starts, ' +
          'finishes or is abandoned. Not for the state of the issues inside it, which each carry their own status.',
        effect: 'writes',
        appliesTo: String(KIND.PROJECT),
        emits: { kind: KIND.CHANGE, field: 'status' },
        input: { type: 'string', enum: 'statuses' },
      },
      {
        id: 'assign-project',
        label: 'Assign',
        description:
          'Say who is accountable for a project, by public key. An empty value clears it. ' +
          'The tag is `lead` rather than `assignee`; they are the same idea at two levels and not interchangeable.',
        effect: 'writes',
        appliesTo: String(KIND.PROJECT),
        emits: { kind: KIND.CHANGE, field: 'lead' },
        input: { type: 'pubkey' },
      },
      {
        id: 'comment',
        label: 'Comment',
        description:
          'Say something about a project or an issue that is not a change to one of its fields. ' +
          'The comment lands in the team both apps read, so it appears in that team’s conversation as well as on the object.',
        effect: 'writes',
        /**
         * Emits NIP-22 `kind:1111`. Ship moved to it because scoping a threaded
         * comment to an *addressable* event is exactly what lets two apps
         * comment on the same object without either owning the comment kind —
         * and because it is the standard version of what Ship was already
         * doing with a bare `a` tag.
         *
         * **No `alsoRead: [9]` any more.** It told a consumer to keep fetching
         * the `kind:9` comments Ship used to write. CON-20 (2026-09-30)
         * republished every one on production as a `kind:1111`, and SHI-28
         * made Ship's last `kind:9` writer — the reply button — write a
         * `1111`, so nothing comment-shaped is a `kind:9` to fetch
         * (`protocol/SPEC.md` §6.4, §7.3).
         *
         * This manifest does not describe Ship so much as instruct Peek. Peek
         * publishes under `kind` and reads the union of `kind` and `alsoRead`
         * (`commentKindsOf`), so this event and Ship's writer change together:
         * republish it only once the writer is deployed, or a Ship reply
         * written as a `kind:9` in between is one Peek no longer asks for.
         *
         * The conversation stays shared either way, which was the original
         * point of declaring `kind:9`: a project is a Folder, a Peek topic is
         * that Folder, and a comment lands in the container both apps read. A
         * `1111` carrying `h` is in that same container.
         */
        appliesTo: [String(KIND.PROJECT), String(KIND.ISSUE)],
        emits: { kind: KIND.COMMENT, scope: 'address' },
        input: { type: 'string' },
      },
      {
        id: 'add-issue',
        label: 'Add issue',
        description:
          'File a new issue under a project. Only a title is required; a description is optional and becomes the ' +
          'issue body. Status and assignee are not set here — they are their own actions afterwards, because only ' +
          'what the issue *is* belongs on the root event.',
        effect: 'writes',
        appliesTo: String(KIND.PROJECT),
        emits: { kind: KIND.ISSUE, setTag: 'a', toAddressOf: 'self' },
        /*
          A title alone was a worse capture than the context switch it replaced:
          the whole point of filing from a conversation is carrying what was said
          into the issue, and there was nowhere to put it.

          `description` is optional, so a title-only capture still works exactly
          as before. It is not `required`, and it must not be — a person who has
          a title and no more should not be blocked.

          **Adding it here alone would have published descriptions nothing
          renders.** The runtime writes each declared property to a tag of its
          own name, so this arrives as `["description", …]` with empty content,
          and both of Ship's readers wanted `.content`: `fold.ts` (now
          `recordDescription`) and the issue projection's `body` slot below,
          which needed the same `tag: 'description'` a project's already had.
          Three places, all of which had to agree.

          **Since MAN-1 it is the issue's body, as a block document** (RIC-13).
          `target: 'content'` puts it where Ship's own composer puts it
          (`buildIssue`), and `format: 'estiva-blocks-1'` (SPEC §7.3) tells a
          consumer the owner accepts §13.3's document there — so Peek draws its
          editor and the runtime writes `content-format`, which is what
          `descriptionFormat` folds (`contentFormatOf`). The wire value is a
          string either way: a consumer that ignores the format still publishes
          correct marker text, untagged. Issues filed before this carry the
          `description` tag and still read through `recordDescription`.
        */
        input: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            description: { type: 'string', target: 'content', format: BLOCK_DOCUMENT_FORMAT },
            // The root's `summary` tag, the seed `summarize-issue` folds over
            // (SPEC §6.12). Plain text, so no `format`; last, as `buildIssue` writes it.
            summary: { type: 'string' },
          },
          required: ['title'],
        },
      },
      /*
        Rename, archive and delete — MAN-4, the first slice of Ship's full set.

        Each is something Ship's own UI already does, published the way Ship
        publishes it: a rename is a `kind:1851` on `title`, which both title
        slots above already fold, so a rename by anyone in the Folder lands for
        every reader. Peek finds the rename by that field rather than by id, and
        offers it on the file page, not as a box under every card.
      */
      {
        id: 'rename-issue',
        label: 'Rename',
        description:
          'Give an issue a new title. A change event, so anyone in the team may; the issue root keeps the title ' +
          'it was filed with, and every app reading the issue folds the new one over it.',
        effect: 'writes',
        appliesTo: String(KIND.ISSUE),
        emits: { kind: KIND.CHANGE, field: 'title' },
        input: { type: 'string' },
      },
      {
        id: 'rename-project',
        label: 'Rename',
        description:
          'Give a whole project a new name. A change event on `title`, whichever of `name` or `title` the project ' +
          'record carries, so anyone in the team may, and every app reading the project folds it over the root.',
        effect: 'writes',
        appliesTo: String(KIND.PROJECT),
        emits: { kind: KIND.CHANGE, field: 'title' },
        input: { type: 'string' },
      },
      {
        id: 'archive-project',
        label: 'Archive',
        description:
          'Take a project out of every list once nobody needs to see it, or bring it back: `true` archives, an ' +
          'empty value restores. Nothing is deleted — the project and its issues stay readable, hidden through ' +
          'hiddenWhen.',
        effect: 'writes',
        appliesTo: String(KIND.PROJECT),
        emits: { kind: KIND.CHANGE, field: 'archived' },
        input: { type: 'string', enum: 'archived' },
      },
      /*
        The same field on an issue (FOL-46): archive is one concept for every
        file. A project's issues are archived with it when read, so this is for
        the one issue that is finished with while its project is not.
      */
      {
        id: 'archive-issue',
        label: 'Archive',
        description:
          'Take one issue out of every list once nobody needs to see it, or bring it back: `true` archives, an ' +
          'empty value restores. Nothing is deleted — a link still opens it — and its project stays where it is.',
        effect: 'writes',
        appliesTo: String(KIND.ISSUE),
        emits: { kind: KIND.CHANGE, field: 'archived' },
        input: { type: 'string', enum: 'archived' },
      },
      {
        id: 'delete-issue',
        label: 'Delete',
        /*
          A `deleted` change, as `delete-project` (SPEC §6.5, ISS-5): the relay
          refuses a `kind:5` of an issue from the issues switch
          (`delete-by-field`), so the action is the field. Republished at the
          switch, not before: until then a consumer's `deleted` change on a
          relay that keeps no order would be read by Ship alone.
          why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-is-its-fields-each-kept-in-order-by-the-relay.md
        */
        description:
          'Delete an issue, or bring a deleted one back: `true` deletes, an empty value restores. Anyone in its ' +
          'team may. A deleted issue leaves every list and search but keeps its id, its number and its history, ' +
          'so a link to it says who deleted it and when; its comments stay where they are.',
        effect: 'destructive',
        appliesTo: String(KIND.ISSUE),
        emits: { kind: KIND.CHANGE, field: 'deleted' },
        input: { type: 'string', enum: 'deleted' },
      },
      /*
        The rest of Ship's set — MAN-4's second slice, declarable since MAN-1
        (SPEC §7.2–7.3, interop 0.36.0).

        Each is written exactly as Ship's own UI writes it, so an object changed
        from another app is indistinguishable from one changed here:

        - **describe-*** is `setProjectField` / `setIssueField` on
          `description`: a `kind:1851` whose value is a block document tagged
          `content-format` (RIC-14). `format` says the owner accepts one; a
          plain value is still correct, written untagged as marker text.
        - **move-issue** is `setIssueField(…, 'project', addr)`, the field the
          issue list above declares as `movedBy`. Empty is "No project", as
          Ship's own picker offers. It never rewrites `ref`, which stays the
          owner's (RFC 0.4 §13.9).
        - **add-project** is `createProject`: a `kind:30850` naming its Folder
          in `buzz-channel` (REW-11), then a `kind:1852 add` when the Folder has
          state (FOL-2). It applies to the Folder — the NIP-29 channel record,
          `kind:39000` — because a project hangs under nothing else; the
          runtime reads the Folder off that record's own `d`. **No consumer
          reaches it yet**: a consumer resolves one manifest per kind, and a
          Folder's is Peek's, so an action one app declares on a kind another
          app owns is found by nobody until interop collects them.
        - **delete-project** is `setProjectDeleted` (ALO-6): a change setting
          `deleted` to `true`, or to the empty value to restore, after the one
          it follows. It stays listed in its Folders and keeps its id, record
          and changes; readers leave it out (SPEC §6.5). It was the `kind:5`
          and a `kind:1852 remove` from every Folder naming it (FOL-48), which
          nobody could undo. Ship's own Delete writes this change too, with
          the switch on or off.
          why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-is-its-fields-each-kept-in-order-by-the-relay.md
      */
      {
        id: 'describe-issue',
        label: 'Edit description',
        description:
          'Replace the body of an issue with new text. A change event, so anyone in the team may, and every app ' +
          'reading the issue folds it over the body it was filed with; a block document keeps its headings and lists.',
        effect: 'writes',
        appliesTo: String(KIND.ISSUE),
        emits: { kind: KIND.CHANGE, field: 'description' },
        input: { type: 'string', format: BLOCK_DOCUMENT_FORMAT },
      },
      {
        id: 'describe-project',
        label: 'Edit description',
        description:
          'Replace the description of a whole project — what it is for and what done means. A change event, so ' +
          'anyone in the team may, folded over the description the record was created with.',
        effect: 'writes',
        appliesTo: String(KIND.PROJECT),
        emits: { kind: KIND.CHANGE, field: 'description' },
        input: { type: 'string', format: BLOCK_DOCUMENT_FORMAT },
      },
      /*
        The one-line summary beside the title (SPEC §6.12, §7.3): a `kind:1851`
        on `summary`, which is `setIssueField` / `setProjectField` on that field.
        Its input declares no `format` — a summary is plain text, never a
        document — and a consumer finds it by `emits.field`, not by id. An empty
        value clears it; the root's seed does not come back.
      */
      {
        id: 'summarize-issue',
        label: 'Edit summary',
        description:
          'Set the one- or two-sentence summary shown under an issue\'s title in lists and on cards, about 240 ' +
          'characters of plain text; an empty value clears it. A change event, so anyone in the team may.',
        effect: 'writes',
        appliesTo: String(KIND.ISSUE),
        emits: { kind: KIND.CHANGE, field: 'summary' },
        input: { type: 'string' },
      },
      {
        id: 'summarize-project',
        label: 'Edit summary',
        description:
          'Set the one- or two-sentence summary shown under a project\'s name in lists and on cards, about 240 ' +
          'characters of plain text; an empty value clears it. A change event, so anyone in the team may.',
        effect: 'writes',
        appliesTo: String(KIND.PROJECT),
        emits: { kind: KIND.CHANGE, field: 'summary' },
        input: { type: 'string' },
      },
      {
        id: 'move-issue',
        label: 'Move to project',
        description:
          'Put an issue under another project, by the project’s address, or under none with an empty value. The ' +
          'issue keeps its team, its conversation and its reference; only the project it is listed under changes.',
        effect: 'writes',
        appliesTo: String(KIND.ISSUE),
        emits: { kind: KIND.CHANGE, field: 'project' },
        input: { type: 'string' },
      },
      {
        id: 'add-project',
        label: 'New project',
        description:
          'Start a project in a team: a name, and optionally a description of what it is for and a key. Issues are filed ' +
          'under it afterwards with add-issue; its status and lead are their own actions. The key is 3–6 letters A–Z, ' +
          'the prefix of its issues\' refs (KEY-1, KEY-2…), and must be one no project you can see holds; it is fixed ' +
          'once the project exists. Left out, Ship gives the project one the first time it numbers an issue in it.',
        effect: 'writes',
        // NIP-29's channel record — a Folder, as `folderOf` reads one (interop's KIND_CHANNEL_METADATA).
        appliesTo: '39000',
        emits: { kind: KIND.PROJECT, placement: 'buzz-channel', listed: true },
        input: {
          type: 'object',
          properties: {
            // `name`, the tag `buildProject` writes since REW-11 — the title slot reads it first.
            name: { type: 'string' },
            /*
              The new project's text, so `content`: SPEC §7.3 ("A creation's
              text is its first change") has a consumer write the root with
              none and the text as its `description` change after it, as Ship's
              own `createProject` does where projects are kept in order. Never
              the root's `description` tag, which the relay refuses from the
              issues switch (`text-is-a-change`). Marker text, as before, so no
              `format`; rich text arrives by `describe-project` afterwards.
              why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-new-files-text-is-its-first-change.md
            */
            description: { type: 'string', target: 'content' },
            // SHI-4: written as `["key", …]`, the tag `buildProject` writes after `lead`.
            key: { type: 'string' },
            // The root's `summary` tag (SPEC §6.12), after `key` as `buildProject`
            // writes it. Readable across the workspace, like `name`.
            summary: { type: 'string' },
          },
          required: ['name'],
        },
      },
      {
        id: 'delete-project',
        label: 'Delete',
        description:
          'Delete a project, or bring a deleted one back: `true` deletes, an empty value restores. Anyone in its ' +
          'team may. A deleted project leaves every list and search but keeps its id, its issues and its history, ' +
          'so a link to it says who deleted it and when.',
        effect: 'destructive',
        appliesTo: String(KIND.PROJECT),
        emits: { kind: KIND.CHANGE, field: 'deleted' },
        input: { type: 'string', enum: 'deleted' },
      },
    ],
  }
}

/**
 * kind:31990 handler information.
 *
 * `k` tags are NIP-89's own mechanism: they declare which kinds this app
 * handles, and they are what a consumer filters on to find this manifest
 * (`#k` = the kind of the object it is holding).
 *
 * No `h` tag: the relay stores 31990 globally. A manifest describes an
 * application, not a Folder's contents, and discovery has to work before the
 * reader is a member of anything.
 */
/**
 * kind:31989 handler recommendation — "for this kind, I use that app".
 *
 * Signed by **the user**, not by Ship, and that is the point. A `#k`
 * query for kind 30851 returns every manifest claiming to handle issues, and
 * nothing in NIP-89 ranks them (LINEAR_LITE_SPEC.md §7.3 — which stopped being
 * hypothetical the moment a throwaway probe published a competing manifest by
 * accident). The recommendation is the tie-break.
 *
 * The trust anchor it gives a consumer is a real one rather than configuration:
 * *the person who authored the object told you which app renders it.* Peek
 * holds an issue authored by Ana, looks for Ana's recommendation for kind
 * 30851, and follows it. Nobody has to pin an address into Peek's config, and
 * a workspace that switches trackers switches by republishing, not by
 * redeploying.
 *
 * `d` is the kind being recommended for, so one event per kind. Both are
 * addressable, so re-publishing replaces rather than accumulating.
 */
export function buildRecommendation(
  pubkey: string,
  createdAtMs: number,
  args: {
    /** The kind this recommendation is about. */
    kind: number
    /** Address of the `31990` being recommended. */
    manifestAddr: string
    /** Where to find it. NIP-19/NIP-89 both carry relay hints. */
    relayHint?: string
  },
): UnsignedEvent {
  return {
    pubkey,
    created_at: toNostrSeconds(createdAtMs),
    kind: 31989,
    tags: [
      ['d', String(args.kind)],
      // NIP-89's `a` tag carries a relay hint and a platform marker.
      ['a', args.manifestAddr, args.relayHint ?? '', 'web'],
    ],
    content: '',
  }
}

/**
 * Where Ship is served.
 *
 * Only ever used to build the `web` tag below. It is a *hint* for other apps,
 * not something this app reads — Ship never needs to know its own URL to
 * function, and hardcoding a port into the data layer would be a lie the first
 * time somebody deploys it anywhere else.
 */
export const DEFAULT_APP_URL = 'http://localhost:5190/ship/'

export function buildManifest(
  pubkey: string,
  createdAtMs: number,
  appUrl = DEFAULT_APP_URL,
): UnsignedEvent {
  const tags: NostrTag[] = [
    ['d', MANIFEST_D_TAG],
    ['k', String(KIND.PROJECT)],
    ['k', String(KIND.ISSUE)],
    /**
     * NIP-89's `web` tag: how to open one of these objects in the app that owns
     * it. `<bech32>` is substituted by the consumer with the entity it is
     * holding — here always an `naddr`, since both kinds are addressable.
     *
     * This is the return leg of the roundtrip, and until it existed the loop was
     * one-directional: Peek could render a Ship issue and change its
     * status, and the only way back to the issue itself was to alt-tab and hunt
     * for the row. A reference you cannot follow is a screenshot.
     *
     * It points at `/o/…` rather than a direct issue route on purpose — the
     * naddr does not carry the Folder, so the app has to resolve the object
     * before it knows which container, and therefore which URL, it belongs to.
     *
     * The hash came off with SHI-16, along with the rest of Ship's routes. A
     * consumer holding an old `#/o/<naddr>` link still resolves it: `parse`
     * reads both shapes, for the same reason `urls` declares both below.
     */
    ['web', `${appUrl.replace(/\/+$/, '')}/o/<bech32>`, 'naddr'],
    /*
      RFC 0.5 §7.5's `urls` — the inbound half.

      `web` is outbound: given an object, build a link that opens it. These are
      inbound: given a link somebody pasted, recover which object it names. They
      are different questions, which is why §7.5 makes them different fields,
      and an app that changes its routes still has to read the links it
      published under the old ones.

      The third element is the kind. §7.2 says the kind comes from the path
      segment — but `/issue/` means 30851 only *to Ship*, and a consumer has
      never heard of "issue". Naming it here is what lets an app that knows
      nothing about Ship resolve one of its links.

      The hash form is declared too, and deliberately. Every link Ship published
      before SHI-16 is `#/issue/<kind>:<pubkey>:<d>`, those are in other
      people's messages, and a consumer matching only the current shape would
      render them as plain links for ever.

      `#block-<block>` (SPEC §7.7, COM-2): the block menu's Copy link names one
      block of the description, and a consumer reading this fragment draws that
      block where the link was pasted. The fragment is optional to the matcher,
      so a link without it still names the whole object.
    */
    ['urls', `${appUrl.replace(/\/+$/, '')}/project/<slug>-<d>#block-<block>`, String(KIND.PROJECT)],
    ['urls', `${appUrl.replace(/\/+$/, '')}/issue/<slug>-<d>#block-<block>`, String(KIND.ISSUE)],
    ['urls', `${appUrl.replace(/\/+$/, '')}/#/project/<d>`, String(KIND.PROJECT)],
    ['urls', `${appUrl.replace(/\/+$/, '')}/#/issue/<d>`, String(KIND.ISSUE)],
  ]
  return {
    pubkey,
    created_at: toNostrSeconds(createdAtMs),
    kind: 31990,
    tags,
    content: JSON.stringify(manifestContent()),
  }
}

/**
 * A slot's value, resolved the way a consumer resolves it.
 *
 * **Here rather than in `scripts/publish-manifest.ts`**, which is where it
 * lived, because that script calls `main()` at import and so nothing could test
 * it. It was wrong, and had been since PRO-11 (see the ordering note inside).
 * Next to the `SlotSource` type it interprets, it is `manifest-slots.test.ts`'s
 * subject instead.
 *
 * It stays a second implementation of what `@estiva-app/interop` already does,
 * which is the drift SHA-19 is about. The reason it exists at all is that the
 * publish check must be able to say "this declaration resolves against a real
 * object" without the consumer runtime agreeing that it does — a check that
 * shares an implementation with the thing it checks cannot catch that
 * implementation being wrong. That argument justifies the copy; it does not
 * justify the copy having *different* semantics, which is what this fixes.
 */
export function resolveSlotValue(
  slot: SlotSource,
  event: { tags: string[][]; content: string },
  folded: Record<string, { value: string }>,
): string | undefined {
  // A `children` slot is a query, not a value on this event. It is resolved
  // separately, against the relay, by `checkListSlot` — returning undefined
  // here would report the flagship slot as an empty optional and prove nothing.
  if ('children' in slot) return undefined

  /*
    **The fold first**, then the seed tag, then content, then the default.

    This used to branch on `'tag' in slot` before anything else, under a comment
    claiming it mirrored consumers "so the check and the rendering cannot
    disagree". It did not: a slot that is *both* fold and tag — `{fold: "ref",
    tag: "ref"}` has been declared here since PRO-11 — took the tag branch and
    returned the seed, or undefined, without ever reading the fold. The check
    reported the value the object was created with while every consumer rendered
    the current one, which is the disagreement the comment ruled out.

    Invisible because it was only ever wrong for a *changed* field, and this
    script builds a fresh object and changes one thing: the status, which is
    declared as a bare fold and so never entered the tag branch.
  */
  if ('fold' in slot) {
    const changed = folded[slot.fold]?.value
    if (changed !== undefined) return changed
  }
  if ('tag' in slot && slot.tag) {
    // `tag` may name several spellings, meaning first that resolves — a slot
    // whose tag was renamed has to reach records written under both. An empty
    // value is skipped rather than accepted: it is the absence of an answer,
    // and stopping there would report a blank slot with a good fallback behind
    // it.
    for (const name of Array.isArray(slot.tag) ? slot.tag : [slot.tag]) {
      const value = event.tags.find((t) => t[0] === name)?.[1]
      if (value !== undefined && value !== '') return value
    }
  }
  if ('field' in slot && slot.field && event.content !== '') return event.content
  return 'fold' in slot ? slot.default : undefined
}
