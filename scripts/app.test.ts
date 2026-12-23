/**
 * Unit tests for the parts that fail silently.
 *
 * What goes wrong without an error here: an event written with the wrong `h` —
 * accepted into a container nobody reads, which is what measuring it against
 * production actually showed rather than the ingest rejection assumed here — a
 * manifest that misdescribes what the app can do, and a `kind:0` from another
 * app that costs a whole directory rather than one name. None of them are
 * visible in a screenshot, so they are pinned here.
 *
 * Two more used to be: a route that does not survive a round trip through the
 * URL bar, and an issue whose status is outside the vocabulary and vanishes from
 * every list. Both subjects moved into `web/` with the rewrite, so their checks
 * moved with them (REW-9) — routing to `src/router.test.tsx`, grouping to
 * `src/components/batch2.test.tsx`. They are not gone, and this note is here
 * because a deleted test and a relocated one look identical in a diff.
 *
 * No DOM: everything below is pure. Rendering is checked by `smoke.ts`.
 *
 *   npx tsx scripts/app.test.ts
 */
import { buildChange, buildConversationMessage, buildIssue, buildProject } from '../src/nostr/events'
import { buildManifest, manifestContent } from '../src/nostr/manifest'
import { KIND } from '../src/nostr/kinds'
import { readState } from '../src/nostr/read'
import { foldAttachments, messageReference } from '@estiva-app/conversation'
import { addrToNaddr, encodeNpub, toRenderTree } from '@estiva-app/protocol'
import { directoryFrom, initials, parseProfile } from '../src/nostr/profiles'
import type { SignedEvent } from '@estiva-app/protocol'
import { actionProblems, buildActionEvent, linkTagsOf } from '@estiva-app/interop'

let failures = 0
function check(label: string, condition: boolean, detail = '') {
  console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` — ${detail}` : ''}`)
  if (!condition) failures++
}

const PK = 'a'.repeat(64)
const CONTENT = '22222222-2222-4222-8222-222222222222'
const TOPIC = '33333333-3333-4333-8333-333333333333'
const tag = (event: { tags: string[][] }, name: string) =>
  event.tags.find((t) => t[0] === name)?.[1]

// ── Folder placement ────────────────────────────────────────────────────────

console.log('\n# which Folder each event lands in\n')

const project = buildProject(PK, Date.now(), {
  projectId: 'p1',
  title: 'Payment integration',
  description: 'Take card payments',
  folder: CONTENT,
})
check('a project record names its Folder without being filed in it', tag(project, 'buzz-channel') === CONTENT)
check('  …so it carries no h at all, which is what makes it discoverable', tag(project, 'h') === undefined)
check('  …and carries no separate index pointer', tag(project, 'folder') === undefined)
check('  …upstream vocabulary: name, not title', tag(project, 'name') === 'Payment integration' && tag(project, 'title') === undefined)
check('  …description is a tag, and content is empty', tag(project, 'description') === 'Take card payments' && project.content === '')

const issue = buildIssue(PK, Date.now(), {
  issueId: 'i1',
  title: 'Billing entry',
  folder: CONTENT,
  projectAddr: `30850:${PK}:p1`,
})
check('an issue lives in the project Folder', tag(issue, 'h') === CONTENT)
check('  …and still names its parent project', tag(issue, 'a') === `30850:${PK}:p1`)

const statusChange = buildChange(PK, Date.now(), {
  target: `30851:${PK}:i1`,
  field: 'status',
  value: 'done',
  folder: CONTENT,
})
check('a change to an issue carries the issue\'s Folder', tag(statusChange, 'h') === CONTENT)

const projectChange = buildChange(PK, Date.now(), {
  target: `30850:${PK}:p1`,
  field: 'status',
  value: 'completed',
  folder: CONTENT,
})
check('a change to a project carries that same Folder', tag(projectChange, 'h') === CONTENT)
check('  …and a status change names nobody', tag(statusChange, 'p') === undefined && tag(projectChange, 'p') === undefined)

// Every status change says what it means, last (SPEC §6.2, EAC-4): for every
// status the manifest offers, Ship writes the same `stage` the agent and Peek
// write through the declared action, so every app counts it without Ship's list.
{
  const manifest = manifestContent() as Parameters<typeof buildActionEvent>[0]['manifest']
  const statusActions = (manifest.actions ?? []).filter((action) => action.emits.field === 'status' && action.input?.enum)
  check('the manifest declares a status action for a project and an issue', statusActions.length >= 2, String(statusActions.length))
  for (const action of statusActions) {
    const kind = Number(Array.isArray(action.appliesTo) ? action.appliesTo[0] : action.appliesTo)
    for (const option of manifest.vocabularies?.[action.input!.enum!] ?? []) {
      const target = `${kind}:${PK}:x1`
      const ship = buildChange(PK, Date.now(), { target, field: 'status', value: option.value, folder: CONTENT })
      const declared = buildActionEvent({ manifest, kind, address: target, objectAuthor: PK, folder: CONTENT, actionId: action.id, value: option.value, pubkey: PK, createdAtMs: Date.now() })
      const last = ship.tags[ship.tags.length - 1]
      check(
        `a ${kind} set to ${option.value} ends with its stage, as the declared action writes it`,
        typeof declared !== 'string' && JSON.stringify(last) === JSON.stringify(['stage', 'status', option.stage]) && JSON.stringify(last) === JSON.stringify(declared.tags[declared.tags.length - 1]),
        JSON.stringify(last),
      )
    }
  }
  const stageOf = (event: { tags: string[][] }) => event.tags.find((t) => t[0] === 'stage')
  check('  …a cleared status carries no stage', stageOf(buildChange(PK, Date.now(), { target: `30851:${PK}:i1`, field: 'status', value: '', folder: CONTENT })) === undefined)
  check('  …nor one Ship does not offer, which it never guesses', stageOf(buildChange(PK, Date.now(), { target: `30851:${PK}:i1`, field: 'status', value: 'blocked', folder: CONTENT })) === undefined)
  check('  …nor a project status written on an issue', stageOf(buildChange(PK, Date.now(), { target: `30851:${PK}:i1`, field: 'status', value: 'completed', folder: CONTENT })) === undefined)
  check('  …nor a field that is not a status', stageOf(buildChange(PK, Date.now(), { target: `30851:${PK}:i1`, field: 'title', value: 'done', folder: CONTENT })) === undefined)
  check('  …nor a status on a file that is neither a project nor an issue', stageOf(buildChange(PK, Date.now(), { target: `30023:${PK}:doc1`, field: 'status', value: 'done', folder: CONTENT })) === undefined)
}

const WHO = 'c'.repeat(64)
const assign = buildChange(PK, Date.now(), { target: `30851:${PK}:i1`, field: 'assignee', value: WHO, folder: CONTENT })
const lead = buildChange(PK, Date.now(), { target: `30850:${PK}:p1`, field: 'lead', value: WHO, folder: CONTENT })
const unassign = buildChange(PK, Date.now(), { target: `30851:${PK}:i1`, field: 'assignee', value: '', folder: CONTENT })
check('assigning an issue names the assignee as a p tag (FOL-30)', tag(assign, 'p') === WHO)
check('  …and so does making someone a project lead', tag(lead, 'p') === WHO)
check('  …while clearing an assignment names nobody', tag(unassign, 'p') === undefined)

// Every person field the manifest declares, not a list kept beside it (SHI-35):
// interop names the person for any `input.type: "pubkey"` action (SPEC §7.3),
// so Ship writing the same change must too.
const personActions = (manifestContent().actions as { id: string; appliesTo: string | string[]; emits: { field?: string }; input?: { type?: string } }[])
  .filter((action) => action.input?.type === 'pubkey' && action.emits.field)
check('the manifest declares person fields to check', personActions.length >= 2, String(personActions.length))
for (const action of personActions) {
  // One target per kind the action applies to, whichever way it declares them.
  for (const kind of ([] as string[]).concat(action.appliesTo)) {
    const change = buildChange(PK, Date.now(), { target: `${kind}:${PK}:x1`, field: action.emits.field!, value: WHO, folder: CONTENT })
    check(`  …${action.id} on ${kind} names the person as p`, tag(change, 'p') === WHO)
  }
}

const led = buildProject(PK, Date.now(), { projectId: 'p2', title: 'Led', folder: CONTENT, lead: WHO })
check('a project created with a lead names them as p on its root (SPEC §7.3)', tag(led, 'p') === WHO && tag(led, 'lead') === WHO)
check('  …and one created without a lead names nobody', tag(project, 'p') === undefined)
for (const notAKey of ['npub1notakey', WHO.toUpperCase()]) {
  let refused = false
  try {
    buildProject(PK, Date.now(), { projectId: 'p3', title: 'Bad lead', folder: CONTENT, lead: notAKey })
  } catch {
    refused = true
  }
  check(`  …and a lead that is not a lower-case key is refused (${notAKey.slice(0, 8)}…)`, refused)
}
check('  …and the fixed tags keep their order ahead of it, O after a and the type after O (SPEC §6.2)', assign.tags.slice(0, 6).map((t) => t[0]).join(',') === 'a,O,K,field,value,h')
check('  …an issue’s change says osnova.issue, a project’s osnova.project', tag(statusChange, 'K') === 'osnova.issue' && tag(projectChange, 'K') === 'osnova.project')
check(
  '  …and a change to a team itself says no type',
  buildChange(PK, Date.now(), { target: `39000:${PK}:${CONTENT}`, field: 'archived', value: 'true', folder: CONTENT }).tags.every((t) => t[0] !== 'K'),
)

// A move names its new parent where a relay indexes it: `A`, never a second `a` (SPEC §7.2, FOL-45).
const P2 = `30850:${PK}:p2`
const moved = buildChange(PK, Date.now(), { target: `30851:${PK}:i1`, field: 'project', value: P2, folder: CONTENT })
const detached = buildChange(PK, Date.now(), { target: `30851:${PK}:i1`, field: 'project', value: '', folder: CONTENT })
check('moving an issue names its new project as an A tag (FOL-45)', tag(moved, 'A') === P2)
check('  …after ts, with the one `a` still the issue', moved.tags.at(-1)?.[0] === 'A' && moved.tags.filter((t) => t[0] === 'a').length === 1)
check('  …while a move to no project names nothing', tag(detached, 'A') === undefined)
check('  …and no other change carries it', tag(statusChange, 'A') === undefined && tag(assign, 'A') === undefined)

// Still one container — but the record now *names* it instead of sitting in it.
// Access to the Peek topic is access to the issues, the history and the
// conversation; the record itself is public and points at the same uuid.
check(
  'every event *inside* the project shares one h',
  new Set([issue, statusChange, projectChange].map((e) => tag(e, 'h'))).size === 1,
)
check(
  '  …and the record points at that same Folder from outside it',
  tag(project, 'buzz-channel') === tag(issue, 'h'),
)

// ── Folding across containers ───────────────────────────────────────────────

console.log('\n# folding one project Folder\n')

const sign = <T extends object>(event: T, id: string) => ({ ...event, id, sig: '' }) as never
const folded = readState([
  sign(project, 'e1'),
  sign(issue, 'e2'),
  sign(statusChange, 'e3'),
  sign(projectChange, 'e4'),
])

check('the project folds back', folded.projects.length === 1)
check('the issue folds back', folded.issues.length === 1)
check('the issue took its change', folded.issues[0]?.status === 'done')
check('the project took its change', folded.projects[0]?.status === 'completed')
check('the project reports its Folder', folded.projects[0]?.contentFolder === CONTENT)

// ── A ref can arrive after the issue does ───────────────────────────────────

/*
  An issue created by another app through the manifest carries no `ref`: a
  display key is the project title's first three letters and a count of its
  siblings, so only Ship can compute one. And Ship cannot add it to the root —
  a NIP-33 address is `(kind, pubkey, d)`, so the root belongs permanently to
  whoever signed it. A change event is the only move available.

  Measured on production when this was found: 168 of 170 issues carried a ref,
  and the one created from Peek showed a dash for ever while its status and
  assignee arrived normally — because those were folded and this was not. `ref`
  was the only field on an issue read from the root alone.
*/
console.log('\n# a ref can be assigned after the fact\n')

const unreffed = buildIssue(PK, Date.now(), {
  issueId: 'i2',
  title: 'Testing issue created directly from Peek',
  folder: CONTENT,
  projectAddr: `30850:${PK}:p1`,
})
check('an issue may be created with no ref at all', tag(unreffed, 'ref') === undefined)

const refChange = buildChange(PK, Date.now(), {
  target: `30851:${PK}:i2`,
  field: 'ref',
  value: 'PAY-7',
  folder: CONTENT,
})
const withLateRef = readState([sign(project, 'r1'), sign(unreffed, 'r2'), sign(refChange, 'r3')])
check('  …and take a ref from the change stream afterwards', withLateRef.issues[0]?.ref === 'PAY-7')

const refOnRoot = buildIssue(PK, Date.now(), {
  issueId: 'i3',
  title: 'Filed in Ship',
  folder: CONTENT,
  projectAddr: `30850:${PK}:p1`,
  ref: 'PAY-1',
})
const rootOnly = readState([sign(project, 's1'), sign(refOnRoot, 's2')])
check('  …while a ref written on the root still reads, as every existing issue does', rootOnly.issues[0]?.ref === 'PAY-1')

// ── The parent is the project `a`, not the first `a` ────────────────────────

/*
  Ship, the agent and the manifest runtime (`buildActionEvent`) each write one
  `a` on an issue root today: the project's. But `a` is also how an event points
  at any other addressable thing — a Leaf document it is about, another issue —
  and a writer from outside the suite may put such a link first. The issue must
  still be listed under its project, not orphaned under a document.
*/
console.log('\n# an issue that links a document before its project\n')

const LEAF_DOC = `30842:${PK}:the-spec`
const linksFirst = sign(
  { ...buildIssue(PK, Date.now(), { issueId: 'i4', title: 'Follow the spec', folder: CONTENT }), tags: [['d', 'i4'], ['title', 'Follow the spec'], ['h', CONTENT], ['a', LEAF_DOC], ['a', `30850:${PK}:p1`]] },
  'l2',
)
const underProject = readState([sign(project, 'l1'), linksFirst]).issues.find((i) => i.id === 'i4')
check('an issue whose first `a` names a document still folds under its project', underProject?.projectAddr === `30850:${PK}:p1`, String(underProject?.projectAddr))

const linksAfter = sign(
  { ...buildIssue(PK, Date.now(), { issueId: 'i5', title: 'Then the spec', folder: CONTENT }), tags: [['d', 'i5'], ['title', 'Then the spec'], ['h', CONTENT], ['a', `30850:${PK}:p1`], ['a', LEAF_DOC]] },
  'l3',
)
const projectFirst = readState([sign(project, 'l1'), linksAfter]).issues.find((i) => i.id === 'i5')
check('…and one that names its project first and a document after it too', projectFirst?.projectAddr === `30850:${PK}:p1`, String(projectFirst?.projectAddr))

// ── The order two changes to one field are replayed in ──────────────────────

/*
  SPEC §6.2–6.3, as `@estiva-app/interop` folds the same changes for every
  manifest reader (PER-21). Two rules this fold used to read differently: a `ts`
  is trusted only inside its own `created_at` second — not ±1 s — and a tie goes
  to the higher id, because replay is oldest first and the last write wins.
*/
console.log('\n# two changes to one field, ordered as every reader orders them\n')

const T = 1_790_000_000_000
const titleTo = (value: string, id: string, atMs: number, createdAt = Math.floor(atMs / 1000)) =>
  sign({ ...buildChange(PK, atMs, { target: `30851:${PK}:i2`, field: 'title', value, folder: CONTENT }), created_at: createdAt }, id)
const titleOf = (...changes: SignedEvent[]) => readState([sign(project, 'o1'), sign(unreffed, 'o2'), ...changes]).issues[0]?.title

check('a same-millisecond tie goes to the higher id', titleOf(titleTo('low', 'a1', T), titleTo('high', 'f9', T)) === 'high')
check('  …whichever order they arrive in', titleOf(titleTo('high', 'f9', T), titleTo('low', 'a1', T)) === 'high')
check(
  'a ts claiming the next second is ignored, so created_at decides',
  // `early` claims T+1999 ms from inside second T; `late` is honestly at T+1000.
  titleOf(titleTo('early', 'b1', T + 1999, T / 1000), titleTo('late', 'b2', T + 1000)) === 'late',
)
check('  …while a ts inside its own second still orders within it', titleOf(titleTo('second', 'c1', T + 900), titleTo('first', 'c2', T + 100)) === 'second')

// Two versions of one *root* are a replaceable event, not a change: NIP-01 and
// the relay keep the lower id on a created_at tie, and so must the fold.
const rootTitled = (title: string, id: string) => sign({ ...unreffed, created_at: 1_790_000_000, tags: unreffed.tags.map((t: string[]) => (t[0] === 'title' ? ['title', title] : t)) }, id)
const rootTie = (...roots: SignedEvent[]) => readState([sign(project, 'o1'), ...roots]).issues[0]?.title
check('two versions of one root at the same second keep the lower id, as the relay does', rootTie(rootTitled('kept', 'a1'), rootTitled('dropped', 'f9')) === 'kept')
check('  …whichever order they arrive in', rootTie(rootTitled('dropped', 'f9'), rootTitled('kept', 'a1')) === 'kept')

// ── Two project wire shapes, read together ──────────────────────────────────

/*
  REW-11 moves the project record off its channel: `h` → `buzz-channel`,
  `title` → `name`, and the description out of `.content` into a tag. Records
  written before that keep the old shape **forever** — a replaceable event can
  only be rewritten by its author, and rewriting stamps a fresh `created_at`
  the relay will not let us backdate past ±15 minutes.

  So the two shapes coexist permanently, and the failure they would cause is
  silent: a reader that stops understanding `h` does not error, it renders a
  project whose Folder is the empty string and whose issues have all vanished.
  These pin both directions.
*/

console.log('\n# a project record in either wire shape\n')

const globalProject: SignedEvent = sign(
  {
    pubkey: PK,
    created_at: Math.floor(Date.now() / 1000),
    kind: 30850,
    tags: [
      ['d', 'p2'],
      ['name', 'Payment integration'],
      ['description', 'Take card payments'],
      ['buzz-channel', CONTENT],
      ['lead', PK],
    ],
    content: '',
  },
  'g1',
)

const bothShapes = readState([sign(project, 'e1'), globalProject])
const legacy = bothShapes.projects.find((p) => p.id === 'p1')
const global_ = bothShapes.projects.find((p) => p.id === 'p2')

check('both shapes fold', bothShapes.projects.length === 2)
check('the global record keeps its name', global_?.title === 'Payment integration')
check('  …reads its description from the tag', global_?.description === 'Take card payments')
check('  …resolves buzz-channel as its Folder', global_?.contentFolder === CONTENT)
check('  …and still reports its lead', global_?.lead === PK)
check('the h-shaped record is unaffected', legacy?.contentFolder === CONTENT)
check('  …and still reads title, not name', legacy?.title === 'Payment integration')

// The one that would be invisible: a record carrying `h` reads as channel-scoped
// whatever else it says, because that is what the relay actually did with it.
const transitional = sign(
  {
    pubkey: PK,
    created_at: Math.floor(Date.now() / 1000),
    kind: 30850,
    tags: [['d', 'p3'], ['name', 'Both'], ['h', CONTENT], ['buzz-channel', TOPIC]],
    content: '',
  },
  't1',
)
check(
  'a record carrying both tags is read as channel-scoped',
  readState([transitional]).projects[0]?.contentFolder === CONTENT,
)

// An empty description tag is a statement, not an absence — otherwise clearing
// a description would silently resurrect whatever `.content` still held.
const clearedDescription = sign(
  {
    pubkey: PK,
    created_at: Math.floor(Date.now() / 1000),
    kind: 30850,
    tags: [['d', 'p4'], ['name', 'Cleared'], ['description', ''], ['buzz-channel', CONTENT]],
    content: 'stale prose nobody removed',
  },
  'c1',
)
check(
  'an empty description tag wins over leftover content',
  readState([clearedDescription]).projects[0]?.description === '',
)

// A change still overrides the record, whichever shape the record is in.
const globalRename: SignedEvent = sign(
  buildChange(PK, Date.now(), {
    target: `30850:${PK}:p2`,
    field: 'title',
    value: 'Renamed by someone else',
    folder: CONTENT,
  }),
  'g2',
)
check(
  'a rename change still beats the record\'s own name tag',
  readState([globalProject, globalRename]).projects[0]?.title === 'Renamed by someone else',
)

// ── NIP-22 comments read alongside kind:9 ───────────────────────────────────

/*
  REW-10's reader half. A `kind:9` comment is not replaceable at all — unlike a
  project record it cannot be rewritten even by its author — so the two shapes
  coexist permanently and both must land in the same thread.

  The case of the tags is the whole of NIP-22 and the easiest thing to get
  wrong: uppercase names the thread root, lowercase the immediate parent.
*/

console.log('\n# NIP-22 kind:1111 comments\n')

const ISSUE_ADDR = `30851:${PK}:i1`
const [C1, C2, C3, C4] = ['1', '2', '3', '4'].map((digit) => digit.repeat(64)) as [string, string, string, string]

const nip22Root: SignedEvent = sign(
  {
    pubkey: PK,
    created_at: Math.floor(Date.now() / 1000),
    kind: 1111,
    tags: [
      ['A', ISSUE_ADDR], ['K', '30851'], ['P', PK],
      ['a', ISSUE_ADDR], ['k', '30851'],
      ['h', CONTENT],
    ],
    content: 'A standard comment',
  },
  C1,
)
const nip22Reply: SignedEvent = sign(
  {
    pubkey: PK,
    created_at: Math.floor(Date.now() / 1000) + 1,
    kind: 1111,
    tags: [
      ['A', ISSUE_ADDR], ['K', '30851'], ['P', PK],
      ['e', C1], ['k', '1111'],
      ['h', CONTENT],
    ],
    content: 'A reply to it',
  },
  C2,
)
// The shape Ship writes today, which must keep working forever.
const legacyComment: SignedEvent = sign(
  {
    pubkey: PK,
    created_at: Math.floor(Date.now() / 1000),
    kind: 9,
    tags: [['h', CONTENT], ['a', ISSUE_ADDR]],
    content: 'An old kind:9 comment',
  },
  'm1',
)

const convo = readState([sign(issue, 'e2'), legacyComment, nip22Root, nip22Reply])
check('a 1111 comment is read at all', convo.conversations.length > 0)
check('  …it lands under the issue it names', convo.conversations.some((c) => c.about.includes(ISSUE_ADDR)))
check('  …and so does the old kind:9, in the same workspace',
  convo.conversations.filter((c) => c.about.includes(ISSUE_ADDR)).length === 2)

const thread = convo.conversations.find((c) => c.root.id === C1)
check('a top-level 1111 is its own conversation root', !!thread)
check('  …and its reply is grouped under it, not beside it', thread?.replies.length === 1 && thread?.replies[0]?.id === C2)
check('  …the reply keeps the thread anchor from the uppercase A', thread?.replies[0]?.about.includes(ISSUE_ADDR) === true)
check('the comment stays in its Folder', thread?.root.folder === CONTENT)

// A reply copies its comment's `block` (SPEC §13.6): the comment shows the place, the reply does not show it again.
const onBlock = sign({ ...nip22Root, tags: [...nip22Root.tags, ['block', 'b1']] }, C3)
const copied = sign({ ...nip22Reply, tags: [['A', ISSUE_ADDR], ['K', '30851'], ['P', PK], ['e', C3], ['k', '1111'], ['block', 'b1'], ['h', CONTENT]] }, C4)
const placed = readState([sign(issue, 'e2'), onBlock, copied]).conversations.find((c) => c.root.id === C3)
check('a comment on a block keeps its block', placed?.root.blockId === 'b1')
check('  …and a reply that copied it carries none of its own', placed?.replies[0]?.id === C4 && placed?.replies[0]?.blockId === undefined)
const orphaned = readState([sign(issue, 'e2'), copied]).conversations.find((c) => c.root.id === C4)
check('  …and once the comment is deleted, its reply keeps the thread on its block', orphaned?.root.blockId === 'b1')

// Case is the trap: reading lowercase `a` as the root would put a reply in its
// own thread, and reading uppercase `E` as the parent would lose the ordering.
const miscased = readState([nip22Reply])
check('a reply whose root is an address still parses', miscased.conversations.length === 1)
check('  …with the parent it names, not the root', miscased.conversations[0]?.root.parentId === C1)

// ── Writing a NIP-22 comment ────────────────────────────────────────────────

/*
  The writer half. Two things here are load-bearing and neither would fail a
  build: an `h` that is missing makes the comment world-readable, and a reply
  without a root would be a malformed 1111 rather than an old kind:9.
*/

console.log('\n# writing comments\n')

const ISSUE_ADDR2 = `30851:${PK}:i1`
const comment = buildConversationMessage(PK, Date.now(), {
  folder: CONTENT,
  body: 'A comment',
  about: ISSUE_ADDR2,
})

check('a comment about an object is a NIP-22 kind:1111', comment.kind === 1111)
check('  …with the object as its uppercase thread root', tag(comment, 'A') === ISSUE_ADDR2)
check('  …and the same object as the parent, being top-level', tag(comment, 'a') === ISSUE_ADDR2)
check('  …K and P derived from the address, not restated', tag(comment, 'K') === '30851' && tag(comment, 'P') === PK)
check('  …lowercase k and p mirror them', tag(comment, 'k') === '30851' && tag(comment, 'p') === PK)

// The one that is invisible if it breaks: no `h` means the relay stores it
// globally and world-readable, whatever the privacy of the issue.
check('a comment ALWAYS carries h, or it is published world-readable', tag(comment, 'h') === CONTENT)
check('  …and keeps ts, so a thread reads back in order', !!tag(comment, 'ts'))

// A message with nothing to anchor to has no NIP-22 root and must not pretend.
const plain = buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: 'Just talking' })
check('a message about nothing stays a kind:9', plain.kind === 9)
check('  …and carries no A tag to be malformed by', tag(plain, 'A') === undefined)

// A reply in chat stays a kind:9, threaded by Buzz's tags (SPEC §6.4).
const reply = buildConversationMessage(PK, Date.now(), {
  folder: CONTENT,
  body: 'Replying',
  replyTo: { rootId: 'r1', parentId: 'r1' },
})
check('a reply in chat stays a kind:9', reply.kind === 9)
check('  …and threads by e, as it always did', tag(reply, 'e') === 'r1')

// A reply to a comment is a flat 1111 — SHI-28. It was a kind:9 until then,
// which a NIP-22 client that is not Ship does not see.
const OTHER = 'c'.repeat(64)
const commentReply = buildConversationMessage(PK, Date.now(), {
  folder: CONTENT,
  body: 'Replying to the comment',
  replyToComment: { id: C1, anchor: ISSUE_ADDR2, author: OTHER },
})
check('a reply to a comment is a kind:1111', commentReply.kind === 1111)
check(
  '  …uppercase copied from the comment, lowercase naming it, in interop’s order',
  JSON.stringify(commentReply.tags.map((t) => t[0])) === JSON.stringify(['A', 'K', 'P', 'e', 'k', 'p', 'h', 'ts']),
)
check('  …A/K/P are the object', tag(commentReply, 'A') === ISSUE_ADDR2 && tag(commentReply, 'K') === '30851' && tag(commentReply, 'P') === PK)
check('  …e/k/p are the comment', tag(commentReply, 'e') === C1 && tag(commentReply, 'k') === '1111' && tag(commentReply, 'p') === OTHER)
check('  …no lowercase a, which NIP-22 would read as the parent', tag(commentReply, 'a') === undefined)
check('  …and the Folder, or it is world-readable', tag(commentReply, 'h') === CONTENT)
const standIn = buildConversationMessage(PK, Date.now(), {
  folder: CONTENT,
  body: 'x',
  replyToComment: { id: C1, anchor: ISSUE_ADDR2 },
})
check('  …no p when the comment’s author is not known', tag(standIn, 'p') === undefined)

// A pasted block link's tags — COM-2, SPEC §13.6.1: `part` always, its `a`
// only when no other tag already names that object. The link reader resolves
// them (`linkTags`); the builder writes them, never the object it is on twice.
const PARTED = `30851:${PK}:p9`
const partTags = [['a', PARTED], ['part', PARTED, 'b1']]
const partChat = buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: 'see link', linkTags: partTags })
check('a block link carries its part', JSON.stringify(partChat.tags.filter((t) => t[0] === 'part')) === JSON.stringify([['part', PARTED, 'b1']]))
check('  …and its a', partChat.tags.filter((t) => t[0] === 'a' && t[1] === PARTED).length === 1)
const partOnOwn = buildConversationMessage(PK, Date.now(), {
  folder: CONTENT,
  body: 'see link',
  replyToComment: { id: C1, anchor: PARTED },
  linkTags: [['part', PARTED, 'b1']],
})
check('  …a reply about that object keeps no lowercase a', tag(partOnOwn, 'a') === undefined && tag(partOnOwn, 'part') === PARTED)
const partNamedTwice = buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: 'see link', about: PARTED, linkTags: partTags })
check('  …and one a, not two, when the message is about it', partNamedTwice.tags.filter((t) => t[0] === 'a' && t[1] === PARTED).length === 1)

// A pasted app link's tags — OPT-19, SPEC §13.1: an `a` or a `q` per object a
// link names, as a `nostr:` reference earns, never the object it is on twice.
const LINKED = `30851:${PK}:l1`
const LINKED_MSG = 'e'.repeat(64)
const linkTags = [['a', LINKED], ['q', LINKED_MSG]]
const linkChat = buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: 'see https://ship.estiva.app/i/x-l1', linkTags })
check('a pasted app link earns its a and its q', linkChat.tags.some((t) => t[0] === 'a' && t[1] === LINKED) && linkChat.tags.some((t) => t[0] === 'q' && t[1] === LINKED_MSG))
const linkOnOwn = buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: 'see link', replyToComment: { id: LINKED_MSG, anchor: LINKED }, linkTags })
check('  …a reply about that object adds no a for it, and quotes not the comment it answers', tag(linkOnOwn, 'a') === undefined && linkOnOwn.tags.every((t) => !(t[0] === 'q' && t[1] === LINKED_MSG)))
const linkAndPart = buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: `nostr:${addrToNaddr(LINKED)} link`, linkTags: [...linkTags, ['a', LINKED], ['part', LINKED, 'b1']] })
check('  …one a, when a nostr: reference and a block link name it too', linkAndPart.tags.filter((t) => t[0] === 'a' && t[1] === LINKED).length === 1)

// The card a message asks for — SPEC §13.6.2, WBM-7: `["embed", V, "detailed"]` on all three paths.
const embeds = [{ value: LINKED, layout: 'detailed' as const }]
const embedOn = (event: { tags: string[][] }) => JSON.stringify(event.tags.filter((t) => t[0] === 'embed'))
const CARD = JSON.stringify([['embed', LINKED, 'detailed']])
check('a comment carries its card as an embed', embedOn(buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: 'x', about: ISSUE_ADDR2, embeds })) === CARD)
check('  …a reply to a comment too', embedOn(buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: 'x', replyToComment: { id: C1, anchor: ISSUE_ADDR2 }, embeds })) === CARD)
check('  …and chat', embedOn(buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: 'x', embeds })) === CARD)
check('  …and a message with no card carries none', embedOn(buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: 'x', about: ISSUE_ADDR2 })) === '[]')

// What the body earns — CON-25: a `p` per person, an `urgent` per urgent one,
// an `a` per other address, a `q` per message, on all three paths.
const BOB = 'b'.repeat(64)
const MSG = 'd'.repeat(64)
const ADDR_ELSEWHERE = `30851:${PK}:i2`
const earning = `nostr:${encodeNpub(BOB)} see ${messageReference(MSG, 9)} and nostr:${addrToNaddr(ADDR_ELSEWHERE)}`
const values = (event: { tags: string[][] }, name: string) => event.tags.filter((t) => t[0] === name).map((t) => t[1])
// The `a`/`q` half is the link reader's (PEEKM-7), read here with no app link answered; the builder writes it.
const earnedLinks = linkTagsOf(toRenderTree(earning, 'marker'), {}, () => undefined)
const chatEarns = buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: earning, urgent: [BOB, OTHER], linkTags: earnedLinks })
check('a chat message names who it mentions as p (§13.1)', JSON.stringify(values(chatEarns, 'p')) === JSON.stringify([BOB]))
check('  …urgent only for an urgent pick its body names', JSON.stringify(values(chatEarns, 'urgent')) === JSON.stringify([BOB]))
check('  …an a for the address it names, a q for the message it references', JSON.stringify(values(chatEarns, 'a')) === JSON.stringify([ADDR_ELSEWHERE]) && JSON.stringify(values(chatEarns, 'q')) === JSON.stringify([MSG]))
const commentEarns = buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: earning, about: ISSUE_ADDR2, urgent: [BOB], linkTags: earnedLinks })
check('a comment keeps the object’s p first, then the people its body names', JSON.stringify(values(commentEarns, 'p')) === JSON.stringify([PK, BOB]))
check('  …its own a, then every other address the body names (§6.4)', JSON.stringify(values(commentEarns, 'a')) === JSON.stringify([ISSUE_ADDR2, ADDR_ELSEWHERE]))
check('  …and a q and an urgent, as chat does', JSON.stringify(values(commentEarns, 'q')) === JSON.stringify([MSG]) && JSON.stringify(values(commentEarns, 'urgent')) === JSON.stringify([BOB]))
const replyEarns = buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: earning, replyToComment: { id: MSG, anchor: ISSUE_ADDR2, author: OTHER }, linkTags: earnedLinks })
check('a reply does not quote the comment it answers: that is its e', values(replyEarns, 'q').length === 0 && tag(replyEarns, 'e') === MSG)
check('  …and still names the people and the other address', values(replyEarns, 'p').includes(BOB) && JSON.stringify(values(replyEarns, 'a')) === JSON.stringify([ADDR_ELSEWHERE]))
check('a message that names nothing earns nothing', ['q', 'urgent', 'a'].every((name) => values(plain, name).length === 0) && values(plain, 'p').length === 0)

// The round trip: the reply folds into the comment's thread, and the comment
// carries the anchor the reply was built from.
const topComment = sign(buildConversationMessage(PK, 1_000_000, { folder: CONTENT, body: 'Top', about: ISSUE_ADDR2 }), C1)
const replied = readState([topComment, sign(commentReply, 'r2')]).conversations
check('  …folds under the comment', replied.length === 1 && replied[0]?.id === C1 && replied[0]?.replies[0]?.id === 'r2')
check('  …whose root carries the anchor a reply copies', replied[0]?.root.anchor === ISSUE_ADDR2)
check('a kind:9 carries no anchor, so its thread gets a kind:9 reply', convo.conversations.find((c) => c.root.id === 'm1')?.root.anchor === undefined)

/*
  Attaching a file — SHI-2, the other end of `attachmentsInDocument`.

  Checked as a round trip rather than by reading the tag back by hand: the
  producer and the reader are two halves of the same feature and this is the
  only place both are in scope. A tag that serialises fine and folds to nothing
  is exactly the failure this pins — Ship would draw a message with no
  attachment on it and say nothing about why.
*/
const FILE_SHA = 'f'.repeat(64)
const SECOND_SHA = 'e'.repeat(64)
const file = { url: `/media/${FILE_SHA}.png`, m: 'image/png', x: FILE_SHA, size: 4096 }
const second = { url: `/media/${SECOND_SHA}.png`, m: 'image/png', x: SECOND_SHA, size: 8192 }
/* The fold takes signed events. Nothing here verifies a signature, so an id is
   all these need to be indexable. */
const asSigned = (event: { tags: string[][]; kind: number; content: string; pubkey: string; created_at: number }, id: string): SignedEvent =>
  ({ ...event, id, sig: '0'.repeat(128) }) as SignedEvent

const withFile = buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: 'Here it is', files: [file] })
check('a message can carry a file', foldAttachments([asSigned(withFile, 'm1')]).m1?.[0]?.x === FILE_SHA)

const commentWithFile = buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: 'Look', about: ISSUE_ADDR2, files: [file] })
check('a comment carries one too, on the 1111 branch', commentWithFile.kind === 1111 && foldAttachments([asSigned(commentWithFile, 'm2')]).m2?.[0]?.x === FILE_SHA)
check('  …and the comment keeps its NIP-22 root', tag(commentWithFile, 'A') === ISSUE_ADDR2)

const two = buildConversationMessage(PK, Date.now(), { folder: CONTENT, body: 'Both', files: [file, second] })
check('several files keep the order they were attached in', foldAttachments([asSigned(two, 'm3')]).m3?.map((f) => f.x).join() === `${FILE_SHA},${SECOND_SHA}`)

// A message that attached nothing must carry no `imeta` at all. An empty tag
// would be a claim about a blob the relay does not hold, and ingest refuses the
// whole message for it.
check('a message with no files carries no imeta', plain.tags.every((t) => t[0] !== 'imeta'))

/*
  A description's files reach the change event as tags — SPEC §13.3, SHI-2.

  The point of the requirement, and so of these checks: ingest verifies `imeta`
  **tags** and never parses `content`. Without the tag a description could name
  a blob the relay does not hold and nothing would refuse it — where a message
  physically cannot. `buildChange` derives them from the document so that no
  caller can leave them off.
*/
const BLOCKS_FORMAT = 'estiva-blocks-1'
const descriptionWith = (...attachments: Record<string, unknown>[]) =>
  JSON.stringify({
    type: 'doc',
    content: [
      { type: 'paragraph', id: 'b1', content: [{ type: 'text', text: 'here it is' }] },
      ...attachments.map((attrs, i) => ({ type: 'attachment', id: `b${i + 2}`, attrs })),
    ],
  })
const descFile = { url: `/media/${FILE_SHA}.png`, m: 'image/png', x: FILE_SHA, size: 4096 }

const described = buildChange(PK, Date.now(), {
  target: ISSUE_ADDR2,
  field: 'description',
  value: descriptionWith(descFile),
  folder: CONTENT,
  contentFormat: BLOCKS_FORMAT,
})
const imetaTags = described.tags.filter((t) => t[0] === 'imeta')
check('a description with a file names it in an imeta tag', imetaTags.length === 1)
check('  …carrying the blob hash ingest will look for', imetaTags[0]?.some((part) => part === `x ${FILE_SHA}`) === true)
check('  …and the value tag still holds the document', tag(described, 'value') === descriptionWith(descFile))
check('  …with the content-format the reader needs', tag(described, 'content-format') === BLOCKS_FORMAT)

const twoFiles = buildChange(PK, Date.now(), {
  target: ISSUE_ADDR2,
  field: 'description',
  value: descriptionWith(descFile, { ...descFile, x: SECOND_SHA, url: `/media/${SECOND_SHA}.png` }),
  folder: CONTENT,
  contentFormat: BLOCKS_FORMAT,
})
check('two files become two tags', twoFiles.tags.filter((t) => t[0] === 'imeta').length === 2)

// Every other field goes through the same builder, and a scalar has no
// document to read. A `status` change growing an imeta tag would be nonsense
// the relay would then try to verify.
const scalarChange = buildChange(PK, Date.now(), {
  target: ISSUE_ADDR2,
  field: 'status',
  value: 'in_progress',
  folder: CONTENT,
})
check('a scalar change carries no imeta', scalarChange.tags.every((t) => t[0] !== 'imeta'))

const plainDescription = buildChange(PK, Date.now(), {
  target: ISSUE_ADDR2,
  field: 'description',
  value: 'just words, no blocks',
  folder: CONTENT,
})
check('  …and neither does a marker-text description', plainDescription.tags.every((t) => t[0] !== 'imeta'))

// The manifest is not a description of Ship, it is an instruction to Peek.
const shipManifest = buildManifest(PK, Date.now())
const commentAction = (JSON.parse(shipManifest.content) as {
  actions: { id: string; emits: { kind: number; alsoRead?: number[] } }[]
}).actions.find((a) => a.id === 'comment')!
check('the manifest tells consumers to publish 1111', commentAction.emits.kind === 1111)
check('  …and nothing else: no comment is a kind:9 since CON-20 and SHI-28', commentAction.emits.alsoRead === undefined)

// ── Every action says what it does and what it costs (PRO-5) ───────────────

/*
  `ManifestContent.actions` is `unknown[]` on purpose: Ship is the *producer*
  here, and typing its manifest against the consumer runtime's `ManifestAction`
  would point the data layer at `@estiva-app/interop`, which is the wrong
  direction — that package exists to read other apps' manifests, not to
  constrain Ship's own.

  That still holds, and it never applied to a *test*. The rules these three
  checks enforced were right and lived in the wrong place: the field they are
  about is read across every app's manifest, and one app's private test cannot
  cover that. So they moved into the package as `actionProblems` (PRO-16) and
  this now runs the shared one — one rule, not two that can drift, and the next
  app gets it on day one instead of discovering it by having its actions matched
  badly.

  `actionProblems` is advisory and nothing in resolution calls it, so importing
  it here does not point the data layer anywhere. It reports what a producer
  should fix before signing, which is exactly what this file is for.
*/
console.log('\n# every action carries description and effect\n')

const allActions = (JSON.parse(buildManifest(PK, Date.now()).content) as {
  // `id` to name a failure and `effect` for the destructive inventory below.
  // Everything the three checks used to read now belongs to `actionProblems`.
  actions: { id: string; effect?: string }[]
}).actions

// Eleven since FOL-46 added archive-issue: archive is one field for every kind.
// Sixteen since MAN-4 added describe-*, move-issue, add-project and delete-project.
// Eighteen since SUM-4 added summarize-issue and summarize-project (SPEC §6.12).
check('the manifest declares eighteen actions', allActions.length === 18, allActions.map((a) => a.id).join(', '))
for (const action of allActions) {
  // The problems are sentences naming the action, so a failure here says what
  // to write rather than which assertion index went red.
  const problems = actionProblems(action)
  check(`  ${action.id} is publishable`, problems.length === 0, problems.join(' '))
}

/*
  The destructive inventory is exactly two: deleting an issue and deleting a
  project (MAN-4). Asserted as a list, not a count, so adding another is a
  deliberate act with a failing test in front of it.
*/
const destructive = allActions.filter((a) => a.effect === 'destructive').map((a) => a.id)
check('the destructive actions are delete-issue and delete-project', destructive.join() === 'delete-issue,delete-project', destructive.join(', '))

/*
  The shapes a consumer turns into controls — MAN-4. Peek finds Rename by the
  field the title slot folds, draws a select only for an input naming a
  vocabulary, and a confirm for a `kind:5`. Each of those is a property of the
  declaration, so each is checked here rather than trusted.
*/
const declared = JSON.parse(buildManifest(PK, Date.now()).content) as {
  actions: { id: string; appliesTo: string | string[]; emits: { kind: number; field?: string }; input?: { enum?: string } }[]
  vocabularies: Record<string, { value: string }[]>
}
const byId = (id: string) => declared.actions.find((a) => a.id === id)
check('rename-issue and rename-project both set `title`', byId('rename-issue')?.emits.field === 'title' && byId('rename-project')?.emits.field === 'title')
check(
  'archive-project names a vocabulary holding exactly true and empty',
  declared.vocabularies[byId('archive-project')?.input?.enum ?? '']?.map((v) => v.value).sort().join('|') === '|true',
)
// ISS-5: a `deleted` change, as delete-project, since the relay refuses a kind:5 of an issue once issues are kept in order (SPEC §6.5).
check(
  'delete-issue sets an issue\'s `deleted` field, never a kind:5',
  byId('delete-issue')?.emits.kind === KIND.CHANGE && byId('delete-issue')?.emits.field === 'deleted' && byId('delete-issue')?.appliesTo === String(KIND.ISSUE),
)
check(
  'add-project\'s description is the new project\'s text, written as its first change (SPEC §7.3)',
  (byId('add-project')?.input as { properties?: Record<string, { target?: string }> } | undefined)?.properties?.description?.target === 'content',
)
// RFC 0.4 §13.9: the display key is derived by its owner alone.
check('no action sets `ref`', declared.actions.every((a) => a.emits.field !== 'ref'))

// ── The manifest still projects a renamed tag ───────────────────────────────

/*
  REW-11 renamed the project record's title tag from `title` to `name`. Records
  published before that keep `title` permanently, so the projection has to name
  both — and the order matters, because the first that resolves wins.

  This is what actually broke: the record shape, the fold and the relay were all
  verified, and the *other app's rendering* was not. Four production records
  rendered untitled in Peek before anyone noticed.
*/

console.log('\n# the manifest projects both title spellings\n')

const manifestJson = JSON.parse(buildManifest(PK, Date.now()).content) as {
  projections: Record<string, { slots: Record<string, { tag?: string | string[]; fold?: string }> }>
}
const projectTitle = manifestJson.projections['30850'].slots.title
const issueTitle = manifestJson.projections['30851'].slots.title

check('the project title slot names the new spelling first', Array.isArray(projectTitle.tag) && projectTitle.tag[0] === 'name')
check('  …and keeps the old one behind it, for records that predate REW-11', Array.isArray(projectTitle.tag) && projectTitle.tag.includes('title'))
check('the issue title slot is untouched — REW-11 renamed nothing there', issueTitle.tag === 'title')
// rename-issue writes a `title` change; a slot that only reads the tag shows a
// manifest reader the first title for ever (PER-21: 30 of 171 fixture issues).
check('both title slots fold the `title` change a rename writes', projectTitle.fold === 'title' && issueTitle.fold === 'title')

// What the builder actually writes has to match what the projection looks for,
// or the manifest is describing an app that does not exist.
const projForManifest = buildProject(PK, Date.now(), { projectId: 'p9', title: 'Named', folder: CONTENT })
check(
  'and the record really does carry the tag the projection names first',
  tag(projForManifest, 'name') === 'Named',
)

// ── The retired `folder` field ──────────────────────────────────────────────

console.log('\n# a `folder` change no longer re-points a project (MAN-5)\n')

const repoint = buildChange(PK, Date.now(), { target: `30850:${PK}:p1`, field: 'folder', value: TOPIC, folder: CONTENT })
check(
  'the project keeps the Folder its record names',
  readState([sign(project, 'e1'), sign(repoint, 'e5')]).projects[0]?.contentFolder === CONTENT,
)

// ── Profiles ────────────────────────────────────────────────────────────────

// A kind:0 is a JSON blob written by another app, and a malformed one must cost
// a name rather than a screen: `parseProfile` throwing anywhere would take the
// whole directory — and with it every author line — down with it.

console.log('\n# who a pubkey is\n')

const PK2 = 'b'.repeat(64)
const profileEvent = (
  pubkey: string,
  content: string,
  createdAt = 1000,
  id = 'p',
): SignedEvent => ({ id, pubkey, kind: 0, created_at: createdAt, tags: [], content, sig: '' })

check(
  'display_name wins over name',
  parseProfile(profileEvent(PK, '{"name":"ana-ll","display_name":"Ana"}'))?.name === 'Ana',
)
check(
  'name is used when there is no display_name',
  parseProfile(profileEvent(PK, '{"name":"ana-ll"}'))?.name === 'ana-ll',
)
check(
  'picture and nip05 come through',
  parseProfile(profileEvent(PK, '{"picture":"http://x/a.png","nip05":"ana@relay"}'))?.nip05 ===
    'ana@relay',
)
check('empty strings are not names', parseProfile(profileEvent(PK, '{"name":"  "}'))?.name === undefined)
check('malformed JSON is dropped, not thrown', parseProfile(profileEvent(PK, '{"name":')) === null)
check('a non-object profile is dropped', parseProfile(profileEvent(PK, '"Ana"')) === null)
check(
  'a number where a name should be is ignored',
  parseProfile(profileEvent(PK, '{"name":42}'))?.name === undefined,
)
check(
  'a non-profile event is not a profile',
  parseProfile({ ...profileEvent(PK, '{}'), kind: 9 }) === null,
)

const directory = directoryFrom([
  profileEvent(PK, '{"name":"Old"}', 1000, 'e1'),
  profileEvent(PK, '{"name":"New"}', 2000, 'e2'),
  profileEvent(PK2, 'not json', 1000, 'e3'),
])
check('the newest profile per key wins', directory.get(PK)?.name === 'New')
check('one bad profile does not lose the good ones', directory.size === 1)

check('initials come from a two-word name', initials({ pubkey: PK, name: 'Ana Silva', createdAt: 0 }, PK) === 'AS')
check('initials fall back to the key', initials(undefined, PK) === 'AA')

console.log(failures === 0 ? '\nApp logic OK.' : `\n${failures} check(s) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
