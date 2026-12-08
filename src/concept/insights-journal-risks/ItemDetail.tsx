/**
 * CONCEPT — Insights, Journal and Risks (prototype issue 009bc509). An item's detail, beside its list or on its own
 * page, drawn from the same parts as the list it was opened from (Miky, 16 Nov: the details felt "out of touch").
 *
 * Ship's panel, redesigned (Katerina, 29 Nov, Q1: "take the inspiration from the Peek and Leaf improvements we made and
 * bring them into Jan's panel in Ship"): Jan's 27 Nov content, every row of it, laid out as Peek's rebuilt panel is —
 * - what it is first: the title, a byline in place of the Marked row, its words, then its pickers in one look;
 * - what waits on you next, in the one notice look: answer it (with when it fades), a loop's change, no source left;
 * - its details as label and value rows under the kit's section header: who reads it, when it comes up, what replaced it;
 * - what it holds, kind by kind (a Question's phase and options, a Blocker's wait, a tool's picture, a Journal entry's
 *   extras), then Used in and History, each a section, not an outlined box. 24px between them.
 * Peek and Leaf are unchanged.
 */
import { useState, type ReactNode } from 'react'
import { IconArchive, IconExternalLink, IconHourglass, IconSparkles, IconX } from '@tabler/icons-react'
import { Button, Card, Link, LinkPickers, Property, Select } from '@estiva-app/ui'
import { STATUSES, type Status } from './MarkAs'
import { AcceptReject, JournalExtras, acceptedStatus } from './ItemParts'
import { Brief, DecideDialog, InsightVisual, QuestionOptions, needs, waited } from './ItemKinds'
import { Disagrees, FADE_DAYS, History, NeedsYou, Readers, Replaced, Uses, bylineOf, comesUp, fadesIn, settledHistory, type Settled } from './Memory'
import { HighlightNotice, PanelSection, Quiet } from './PanelParts'
import { FoundWrong, KeptBy, Thumbs } from './Feedback'
import { CATEGORIES, SEVERITIES, PEOPLE, type Item } from './fixtures'

/** An Insight sent by another tool on the protocol: its chart or quote is the source, live. */
export const fromTool = (item: Item) => item.source?.app === 'PostHog' || item.source?.app === 'Intercom'

/** An item's words under its title: its summary, then its details (an Update's measures stand for its summary). */
export function ItemWords({ item }: { item: Item }) {
  const quote = item.visual?.kind === 'quote'
  return (
    <>
      {item.summary && !quote && !(item.word === 'Update' && item.details) && <span className="text-body-2 text-text-secondary">{item.summary}</span>}
      {item.details && <span className="whitespace-pre-line text-body-2 text-text-secondary">{item.details}</span>}
    </>
  )
}

/**
 * While it is Proposed (Jan's "Waiting for your answer" and his "Fades in … · Still useful", one notice as Peek's): when
 * it fades, and at the end of that line Jan's answer (Katerina, 29 Nov, second look, 14). "Still useful" only when you
 * cannot answer, because it waits on someone else: then it is the one way you can keep it; whoever can answer keeps it by
 * adding it. Once faded: Restore.
 */
function Proposed({ item, waitingOn, onAnswer }: { item: Item; waitingOn?: string; onAnswer: (accept: boolean) => void }) {
  const [kept, setKept] = useState(false)
  // A highlight another app made fades only from this project's suggestions, never for other apps (8 Dec).
  const elsewhere = !!item.source && item.source.app !== 'Ship'
  const left = kept ? FADE_DAYS : fadesIn(item)
  if (left <= 0)
    return (
      <HighlightNotice
        icon={<IconArchive size={16} stroke={1.5} />}
        title={`Faded ${-left} days ago`}
        action={
          <Button variant="outlined" size="small" onClick={() => setKept(true)}>
            Restore
          </Button>
        }
      >
        <span className="text-caption text-text-muted">
          {elsewhere ? `Nobody added it to this project in ${FADE_DAYS} days, so it left this project's suggestions. It stays in ${item.source!.app}.` : `Nobody used or added it in ${FADE_DAYS} days, so agents no longer read it.`}
        </span>
      </HighlightNotice>
    )
  // Jan's answer, as the list draws it: his words and his pair (Katerina, 29 Nov, Q3: no change).
  const answer = <AcceptReject onAnswer={onAnswer} />
  const keep = (
    <Button variant="muted" size="small" onClick={() => setKept(true)}>
      Still useful
    </Button>
  )
  return (
    <HighlightNotice icon={<IconHourglass size={16} stroke={1.5} />} title={elsewhere ? `Suggested here for ${left} more days` : kept ? `Kept: fades in ${left} days` : `Fades in ${left} days`} {...(waitingOn ? (kept ? {} : { action: keep }) : { action: answer })}>
      {waitingOn && <span className="text-caption text-text-muted">Waiting for {waitingOn} to add it</span>}
    </HighlightNotice>
  )
}

/**
 * An item's head and what waits on you (Katerina, 29 Nov: layout, spacing and hierarchy, as Peek's); its details come
 * after its content (ItemContent). The page passes no title (its own header draws it); the panel passes it at h4.
 */
export function ItemFields({ item, title, words, me = 'miky', settled, onSettle }: { item: Item; title?: ReactNode; words?: ReactNode; me?: string; settled?: Settled; onSettle?: (s: Settled | undefined) => void }) {
  const [status, setStatus] = useState<Status>(item.status)
  const [ownSettled, setOwnSettled] = useState<Settled>()
  const person = item.word === 'Decision' ? { p: item.decidedBy, label: 'Decided by' } : item.word === 'Question' ? { p: item.decider, label: 'Decides' } : item.word === 'Blocker' ? { p: item.waitingOn, label: 'Waiting on' } : undefined
  const [who, setWho] = useState(person?.p?.key)
  const [category, setCategory] = useState<string>(item.category ?? '')
  const [severity, setSeverity] = useState<string>(item.severity ?? '')
  const people = PEOPLE.map((p) => ({ value: p.key, label: p.name, ...(p.bot ? { bot: true } : {}) }))
  const waitingOn = status === 'proposed' && item.decidedBy && item.decidedBy.key !== me ? item.decidedBy.name : undefined
  return (
    <div className="flex flex-col gap-6">
      {/* What it is: the title, who marked it and when, its words, its pickers. */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          {title}
          <span className="min-w-0 truncate">
            <Quiet>{bylineOf(item)}</Quiet>
          </span>
        </div>
        {/* 8 Dec: right or wrong, on what an AI wrote, once it is in. */}
        <Thumbs item={{ ...item, status }} me={me} />
        {words}
        <div className="flex flex-wrap items-center gap-2">
          {/* A highlight made elsewhere has no status here until this project adds it: Add and ✕ are its only answer (8 Dec). */}
          {!(item.source && item.source.app !== 'Ship' && (status === 'proposed' || status === 'rejected')) && <LinkPickers
            status={{ value: status, options: STATUSES[item.type], onChange: (v) => setStatus(v as Status) }}
            {...(person ? { owner: { value: who, options: people, onChange: setWho }, ownerLabel: person.label } : {})}
          />}
          {/* The kit's small Select on the wash, at its own width, so every picker in the row is drawn alike (finding 16). */}
          {item.type === 'insight' && <Select size="small" fill="wash" className="w-auto" ariaLabel="Category" placeholder="Category" value={category} onChange={setCategory} options={CATEGORIES.map((c) => ({ value: c, label: c }))} />}
          {item.type === 'risk' && item.word !== 'Blocker' && <Select size="small" fill="wash" className="w-auto" ariaLabel="Severity" placeholder="Severity" value={severity} onChange={setSeverity} options={SEVERITIES.map((s) => ({ value: s, label: s }))} />}
        </div>
      </div>
      {/* What waits on you: one notice each, Jan's words and answers in them. */}
      {(status === 'proposed' || status === 'rejected' || item.changed) && (
        <div className="flex flex-col gap-2">
          {status === 'proposed' && <Proposed item={item} waitingOn={waitingOn} onAnswer={(yes) => setStatus(yes ? acceptedStatus(item) : 'rejected')} />}
          {status === 'rejected' && item.source && item.source.app !== 'Ship' && (
            // ✕ on a highlight made elsewhere is this project's answer only (8 Dec): it stays where it was made.
            <HighlightNotice icon={<IconX size={16} stroke={1.5} />} title="Not for this project" action={<Button variant="muted" size="small" onClick={() => setStatus('proposed')}>Undo</Button>}>
              <span className="text-caption text-text-muted">{`It stays in ${item.source.app}, for any other project or app.`}</span>
            </HighlightNotice>
          )}
          <NeedsYou item={item} />
        </div>
      )}
      {status !== 'proposed' && !item.changed && <NeedsYou item={item} />}
      <FoundWrong item={{ ...item, status }} me={me} />
      {/* PROPOSED (29 Nov): it and another can't both be true. The panel holds how it was settled; on its own page, here. */}
      <Disagrees item={item} settled={onSettle ? settled : ownSettled} onSettle={onSettle ?? setOwnSettled} />
    </div>
  )
}

/**
 * Jan's Properties that are not pickers, as Peek's Details: the kit's Property, its row layout, 8px apart. After the
 * item's content (Katerina, 29 Nov, second look, 1: what an item says comes before facts about it).
 */
function Details({ item }: { item: Item }) {
  const when = comesUp(item)
  return (
      <PanelSection title="Details">
        <div className="flex flex-col gap-2">
          <Property label="Readers" className="items-start">
            <Readers item={item} />
          </Property>
          <KeptBy item={item} />
          {when && (
            <Property label="Comes up" className="items-start">
              <span className="min-w-0 text-caption text-text-primary">{when}</span>
            </Property>
          )}
          {(item.supersededBy || item.replaces) && (
            <Property label={item.supersededBy ? 'Replaced' : 'Replaces'} className="items-start">
              <Replaced item={item} />
            </Property>
          )}
          {/* Why the AI marked it, in its own words: the black box opened (Miky, 19 Nov). */}
          {item.why && (
            <Property label="Why" className="items-start">
              <span className="flex min-w-0 items-start gap-1.5 text-caption text-text-secondary">
                <IconSparkles size={12} stroke={1.5} className="mt-px shrink-0 text-text-muted" />
                {item.why}
              </span>
            </Property>
          )}
        </div>
      </PanelSection>
  )
}

/**
 * A Question's phase and next step, as its box's footer says it (Miky, 16 Nov), with Decide for its decider, in the
 * notice's card, as Peek's. Once decided, the Decision it ended in.
 */
function QuestionPhase({ item, me, onDecide, deciding = false }: { item: Item; me: string; onDecide?: (choice: number, why: string) => void; deciding?: boolean }) {
  const [open, setOpen] = useState(deciding)
  if (item.decidedIn)
    return (
      <Card fill="none" className="flex flex-col gap-0.5 p-3">
        <span className="text-body-2 text-text-muted">Decided, in the Journal</span>
        <Link href="#" variant="quiet">
          {item.decidedIn}
        </Link>
      </Card>
    )
  return (
    // A hairline and no fill (Katerina, 29 Nov, second look, 2): it says where the question stands, it is not a notice.
    <Card fill="none" className="flex items-center justify-between gap-3 p-3">
      <span className="text-body-2-strong text-text-primary">{needs(item, me)}</span>
      {item.step === 'decide' && item.decider?.key === me && (
        <Button variant="primary" size="small" onClick={() => setOpen(true)}>
          Decide
        </Button>
      )}
      {(item.step ?? 'raised') === 'raised' && (
        <Button variant="outlined" size="small" leadingIcon={<IconSparkles size={14} stroke={1.5} />} onClick={() => undefined}>
          Research options
        </Button>
      )}
      {open && <DecideDialog item={item} onDecide={(c, why) => onDecide?.(c, why)} onClose={() => setOpen(false)} />}
    </Card>
  )
}

/**
 * An open Question's options (Miky, 27 Nov: "weirdly squeezed in"), as the redesign draws them (Katerina, 29 Nov): the
 * one options card at the panel's whole width, who researched them and when under it, then the brief they were
 * researched in, to read whole before deciding.
 */
function Options({ item }: { item: Item }) {
  const by = item.optionsBy
  return (
    <PanelSection title="Options" {...(item.options ? { count: item.options.length } : {})}>
      <div className="flex flex-col gap-2">
        {item.options ? (
          <>
            <QuestionOptions options={item.options} />
            <Quiet>
              {by ? `Options by ${by.name}` : 'Options'}
              {item.brief ? ` · ${item.brief.at}` : ''}
            </Quiet>
          </>
        ) : (
          <Quiet>No options yet.</Quiet>
        )}
        {item.brief && <Brief title={item.brief.title} by={by?.name ?? 'Claude'} at={item.brief.at} />}
      </div>
    </PanelSection>
  )
}

/** A Blocker's wait: what stops, and who has to act, for how long. */
function BlockerWait({ item }: { item: Item }) {
  return (
    <Card fill="inset" className="flex flex-col gap-1 p-3">
      {item.blocks && (
        <span className="text-body-2">
          <span className="text-text-muted">Stops: </span>
          {item.blocks}
        </span>
      )}
      {item.waitingOn && <span className="text-body-2 text-text-muted">Waiting {waited(item.day)}</span>}
    </Card>
  )
}

/**
 * The item's own content under its fields, kind by kind, as its list shows it; then Used in and History. `words`: draw
 * the summary and details here; the panel and the page draw them above, with the title.
 */
export function ItemContent({ item, me = 'miky', words = true, onDecide, deciding, here, settled }: { item: Item; me?: string; words?: boolean; onDecide?: (choice: number, why: string) => void; deciding?: boolean; here?: string; settled?: Settled }) {
  const tool = fromTool(item)
  const quote = item.visual?.kind === 'quote'
  return (
    <div className="flex flex-col gap-6">
      {item.word === 'Question' && item.status !== 'proposed' && <QuestionPhase item={item} me={me} onDecide={onDecide} deciding={deciding} />}
      {item.word === 'Blocker' && item.status !== 'proposed' && <BlockerWait item={item} />}
      {item.visual && (
        <Card fill="inset" className="flex flex-col p-3">
          <InsightVisual visual={item.visual} />
        </Card>
      )}
      {words && item.summary && !quote && !(item.word === 'Update' && item.details) && <span className="text-body-2 text-text-primary">{item.summary}</span>}
      {words && item.details && <span className="whitespace-pre-line text-body-2 text-text-secondary">{item.details}</span>}
      <JournalExtras item={item} />
      {item.word === 'Question' && item.status !== 'proposed' && !item.decidedIn && <Options item={item} />}
      {/* A tool's insight: its chart or quote is the source, so a link to it, not a copy as marked. */}
      {tool && item.source && (
        <Quiet>
          <span className="inline-flex items-center gap-1">
            {item.source.app} · {item.source.place}
            {!quote && ' · Updated 5 min ago'}
            <IconExternalLink size={12} stroke={1.5} />
          </span>
        </Quiet>
      )}
      <Details item={item} />
      <Uses item={item} here={here} />
      <History item={item} extra={settledHistory(settled)} />
    </div>
  )
}
