/**
 * CONCEPT — an item as memory, in its detail (27 Nov, from the agent-memory research session): who reads it and why,
 * when it comes up, what it came from and whether that changed, where it was used, and what happened to it since.
 * Only what is new or needs the person is open; the rest is one line or folded.
 * Reuses: the kit's QuotedLine (the words a mark is on, as a comment's), SectionHeader, Card, Button, Avatar, Link;
 * LinkRow for the file it is used in, and MoveDialog to file it by hand.
 * Drawn as Peek's rebuilt panel draws its sections and notices (Katerina, 29 Nov, Q1): a section is the kit's header and
 * its rows, no outlined card; what waits on you is the one notice look. Jan's words and content are unchanged.
 */
import { useState, type ReactNode } from 'react'
import { IconArrowsExchange, IconBox, IconClockX, IconLock, IconPencil, IconReplace, IconScale, IconSparkles, IconUsers } from '@tabler/icons-react'
import { Avatar, Button, Form, Link, LinkRow, MoveDialog, QuotedLine, TextInput, type Linked, type LinkedKind, type MovePlace } from '@estiva-app/ui'
import { AcceptReject } from './ItemParts'
import { HighlightNotice, PanelSection, Quiet } from './PanelParts'
import { ITEMS, PROJECT, TEAM, type Item, type Source } from './fixtures'

const stay = (e: { preventDefault: () => void }) => e.preventDefault()
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** Every source of an item, the first one first (record an-item-goes-with-its-last-source-unless-a-person-accepted-it). */
export const sourcesOf = (item: Item): Source[] => [...(item.source ? [item.source] : []), ...(item.sources ?? [])]
/** Its last source is deleted. A person-accepted item stays and says so; one nobody accepted went with it. */
export const noSourceLeft = (item: Item) => sourcesOf(item).length > 0 && sourcesOf(item).every((s) => s.gone)
const personAccepted = (item: Item) => item.status !== 'proposed' && item.status !== 'rejected'

/**
 * Where an item was used (Miky, 19 Nov: "memory shows where it was used"): each answer, summary or loop run that read
 * it into what it did, newest first, so a person sees why the AI said what it said and can fix the memory behind it.
 */
/** `kind` and `noun` say what the AI wrote with it, so its row draws as any linked file does: a message, a page, an issue. */
export interface Use { by: string; what: string; where: string; days: number; kind?: LinkedKind; noun?: string }
export function usesOf(item: Item): Use[] {
  if (item.id.startsWith('peek-') || item.layer === 'personal') return item.layer === 'personal' ? [{ by: 'Claude', what: 'Who reads a topic', noun: 'Question', where: 'Claude Code', days: 2 }] : []
  if (item.status === 'proposed')
    return item.category === 'Customer' ? [{ by: 'Claude', what: 'Why the sidebar shows no team', noun: 'Answer', where: 'Peek · Design', days: 2 }] : []
  if (item.source?.app === 'PostHog' || item.source?.app === 'Intercom') return [{ by: 'Claude', what: 'Activation this month', noun: 'Answer', where: 'Peek · Direct messages', days: 1 }]
  if (item.type === 'journal')
    return [
      { by: 'Claude', what: 'Teams in Ship', noun: 'Plan', kind: 'page', where: 'Leaf · Teams stage', days: 3 },
      { by: 'Leaf’s review loop', what: 'Universal Navigation', noun: 'Review', kind: 'page', where: 'Leaf · Estiva HQ', days: 6 },
    ]
  if (item.type === 'risk') return [{ by: 'Claude', what: 'Friday summary', noun: 'Summary', where: 'Peek · Friday Meetings', days: 0 }]
  return [
    { by: 'Claude', what: 'Friday summary', noun: 'Summary', where: 'Peek · Friday Meetings', days: 1 },
    { by: 'Ship’s triage loop', what: 'Sidebar folders collapse', noun: 'Filed under it', kind: 'issue', where: 'Ship · Bugs', days: 4 },
  ]
}
const ago = (days: number) => (days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days}d ago`)

/**
 * A Proposed item fades after a time its team sets (Miky, 19 Nov, as Linear archives what nobody touches): out of every
 * list and of what agents read, until anyone restores it. A use, a comment, an edit or "Still useful" starts it again.
 * Accepted items never fade; a person or a loop marks them Outdated.
 */
export const FADE_DAYS = 30
const daysSince = (day: string) => Math.max(0, Math.floor((Date.parse('2026-11-19') - Date.parse(day)) / 86_400_000)) // the older stories' today; a December highlight is new
export const fadesIn = (item: Item) => FADE_DAYS - Math.min(daysSince(item.day), ...usesOf(item).map((u) => u.days))

/**
 * Who reads it, in one line, and which layer it is in (record a-loop-reads-only-shared-memory-and-your-own-agent-writes-
 * as-you): a place's shared memory, or your personal memory. When a source narrowed its readers (the most restricted
 * access among its sources, record #448), a second line says which.
 */
export function Readers({ item }: { item: Item }) {
  // The Details rows' values in the caption size, a 12px icon, as Peek's panel draws Team (Katerina, 29 Nov).
  const value = (icon: ReactNode, words: string) => (
    <span className="flex min-w-0 items-center gap-1.5 text-caption text-text-primary">
      <span className="flex shrink-0 text-text-secondary">{icon}</span>
      <span className="truncate">{words}</span>
    </span>
  )
  if (item.layer === 'personal') return value(<IconLock size={12} stroke={1.5} />, 'Only you and your Claude')
  const narrow = sourcesOf(item).find((s) => s.readers)
  if (narrow)
    return (
      <span className="flex min-w-0 flex-col">
        {value(<IconLock size={12} stroke={1.5} />, `Only ${narrow.readers}`)}
        <Quiet>{`A source is in ${narrow.place}`}</Quiet>
      </span>
    )
  return value(<IconUsers size={12} stroke={1.5} />, `Everyone in ${item.team}`)
}

/**
 * Who marked it and when, and who added it when that was someone else: the panel's byline under the title, as Peek's
 * (Katerina, 29 Nov), in place of Jan's Marked row. A Decision is written by one and decided by another (the picker).
 */
export function bylineOf(item: Item): string {
  const when = sourcesOf(item)[0]?.when ?? item.at
  const added = item.acceptedBy && item.status !== 'proposed' && item.acceptedBy.key !== item.markedBy.key ? ` · added by ${item.acceptedBy.name}` : ''
  // Someone else's words, marked: both people, each with their part, as the list names who said it (third look, 2).
  const author = item.source?.author
  if (author && author.key !== item.markedBy.key) return `${author.name}’s ${item.source!.what} · marked by ${item.markedBy.name}, ${when}${added}`
  return item.word === 'Decision' ? `Written by ${item.markedBy.name}, ${when}${added}` : `Suggested by ${item.markedBy.name}, ${when}${added}`
}

/** The History entry that ended it — Superseded or Outdated — whose Undo the notice at the top carries (third look, 18). */
export const endingOf = (item: Item) => (item.status === 'superseded' || item.status === 'outdated' ? item.history?.find((e) => /Superseded|Outdated/.test(e.what)) : undefined)

/** When it comes up (it is loaded by relevance, 27 Nov), in the loop's words, as a value. */
export const comesUp = (item: Item) => (item.mattersWhen ? `When ${lower(item.mattersWhen)}` : undefined)

/** The entry that replaced it, or that it replaced, linked both ways. */
export function Replaced({ item }: { item: Item }) {
  return (
    <span className="min-w-0 text-caption">
      <Link href="#" variant="quiet" onClick={stay}>
        {item.supersededBy ?? item.replaces}
      </Link>
    </span>
  )
}

/**
 * What waits on the person, above everything else: a loop's change to review and undo (record a-loop-may-change-an-
 * accepted-item-…), and an accepted item whose last source was deleted, which its loop proposes as Outdated for a
 * person to confirm (record an-item-goes-with-its-last-source-…). Nothing at all when nothing waits.
 */
export function NeedsYou({ item }: { item: Item }) {
  const [change, setChange] = useState<'open' | 'undone'>('open')
  const [outdated, setOutdated] = useState<'open' | 'yes' | 'no'>('open')
  const [ended, setEnded] = useState<'shown' | 'undone'>('shown')
  const [seeNow, setSeeNow] = useState(false)
  const orphan = noSourceLeft(item) && personAccepted(item) && item.status !== 'outdated'
  // Its state first, not at the end of History (third look, 17 and 18): what replaced it or made it Outdated, with Undo;
  // a source whose words changed since it was marked, with See it now.
  const ending = endingOf(item)
  const edited = sourcesOf(item).find((s) => s.now && !s.gone)
  if (!item.changed && !orphan && !ending && !edited) return null
  return (
    <div className="flex flex-col gap-2">
      {ending &&
        (ended === 'undone' ? (
          <span className="flex items-center justify-between gap-3">
            <Quiet>Undone: it is back as it was.</Quiet>
            <Button variant="muted" size="small" onClick={() => setEnded('shown')}>
              Redo
            </Button>
          </span>
        ) : (
          <HighlightNotice
            icon={item.status === 'superseded' ? <IconReplace size={16} stroke={1.5} /> : <IconClockX size={16} stroke={1.5} />}
            title={
              item.status === 'superseded' && item.supersededBy ? (
                <>
                  Replaced by{' '}
                  <Link href="#" onClick={stay}>
                    {item.supersededBy}
                  </Link>
                </>
              ) : (
                <>
                  {ending.by} <span className="text-body-2 text-text-secondary">{ending.what}</span>
                </>
              )
            }
            action={
              <Button variant="outlined" size="small" onClick={() => setEnded('undone')}>
                Undo
              </Button>
            }
          >
            <span className="text-caption text-text-muted">
              {[ending.why, ending.why?.includes(ending.ago) ? undefined : ending.ago].filter(Boolean).join(' · ')}
            </span>
          </HighlightNotice>
        ))}
      {edited && (
        <HighlightNotice
          icon={<IconPencil size={16} stroke={1.5} />}
          title={`The ${edited.what} changed since it was marked`}
          action={
            <Button variant="outlined" size="small" onClick={() => setSeeNow((v) => !v)}>
              {seeNow ? 'Hide' : 'See it now'}
            </Button>
          }
        >
          <span className="text-caption text-text-muted">{seeNow ? `Now: “${edited.now}”` : `${edited.author.name} edited it in ${edited.app} · ${edited.place}`}</span>
        </HighlightNotice>
      )}
      {item.changed &&
        (change === 'undone' ? (
          <Quiet>Undone: it is back as it was.</Quiet>
        ) : (
          <HighlightNotice
            icon={<IconSparkles size={16} stroke={1.5} />}
            title={
              <>
                {item.changed.by} <span className="text-body-2 text-text-secondary">{item.changed.what}</span>
              </>
            }
            action={
              <Button variant="outlined" size="small" onClick={() => setChange('undone')}>
                Undo
              </Button>
            }
          >
            <span className="text-caption text-text-muted">
              {item.changed.why}
              <span className="whitespace-nowrap">{' '}· {item.changed.ago}</span>
            </span>
          </HighlightNotice>
        ))}
      {orphan &&
        (outdated === 'open' ? (
          <HighlightNotice icon={<IconSparkles size={16} stroke={1.5} />} title="No source left" action={<AcceptReject label="Outdated" not="Still true" onAnswer={(yes) => setOutdated(yes ? 'yes' : 'no')} />}>
            <span className="text-caption text-text-muted">Its only source was deleted. The project’s loop proposes Outdated.</span>
          </HighlightNotice>
        ) : (
          <span className="flex items-center justify-between gap-3">
            <Quiet>{outdated === 'yes' ? 'Marked Outdated' : 'Kept as it is, with no source'}</Quiet>
            <Button variant="muted" size="small" onClick={() => setOutdated('open')}>
              Undo
            </Button>
          </span>
        ))}
    </div>
  )
}

/**
 * One source as it read when it was marked (record #448), checked before the item is used: whose, where and when; the
 * words as marked, which say so when they were edited since (with "See it now") or deleted. Opens in its app.
 */
/**
 * One entry of History, the one shape every entry takes (Miky, 27 Nov: "one coherent list"): a face (a loop's sparkle),
 * "who did what · when" on the first line, a muted second line (why, or where the source is, which opens it), then
 * what it holds and its one action under it.
 */
function Entry({ who, bot, did, when, meta, metaHref, struck, children, action }: { who: string; bot?: boolean; did: string; when?: string; meta?: string; metaHref?: boolean; struck?: boolean; children?: ReactNode; action?: ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <span className="mt-0.5 flex w-5 shrink-0 justify-center text-text-muted">{bot ? <IconSparkles size={16} stroke={1.5} /> : <Avatar name={who} size={20} {...(who === 'Claude' ? { bot: true } : {})} />}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 flex-col">
          <span className={struck ? 'text-body-2 text-text-muted line-through' : 'text-body-2 text-text-primary'}>
            {who} {did}
            {when && <span className="text-text-muted">{` · ${when}`}</span>}
          </span>
          {meta &&
            (metaHref ? (
              <span className="min-w-0 truncate">
                <Link href="#" variant="quiet" onClick={stay}>
                  <Quiet>{meta}</Quiet>
                </Link>
              </span>
            ) : (
              <Quiet>{meta}</Quiet>
            ))}
        </span>
        {children}
        {action && <span>{action}</span>}
      </span>
    </li>
  )
}

/** How a disagreement was settled, held by the panel so its History says so too. */
export type Settled = { how: 'kept'; kept: string; gone: string } | { how: 'both' } | { how: 'dismissed' }
const settledEvent = (s: Settled, me: string): Event => ({
  by: me,
  what: s.how === 'kept' ? `kept “${s.kept}”` : s.how === 'both' ? 'said both hold, each when it matters' : 'said they don’t disagree',
  ...(s.how === 'kept' ? { why: `“${s.gone}” is Superseded` } : {}),
  ago: 'now',
})
// Its Undo is on the settled notice above, the one place it is taken back.
export const settledHistory = (s: Settled | undefined, me = 'Miky') => (s ? [settledEvent(s, me)] : [])

const standing = (it: Item) => (personAccepted(it) && it.acceptedBy ? `Added by ${it.acceptedBy.name}` : `A guess: ${it.markedBy.name} suggested it, nobody added it`)
const whereFrom = (it: Item) => {
  const s = sourcesOf(it)[0]
  // A tool's own chart is its author and its app at once: "PostHog · Navigation dashboard", not "PostHog in PostHog".
  return s ? `${s.author.name === s.app ? s.app : `${s.author.name} in ${s.app}`} · ${s.place} · ${s.when ?? it.at}` : `${it.markedBy.name} · ${it.at}`
}

/**
 * PROPOSED, for Miky to judge (agent-memory research, 29 Nov; no record): two highlights that can't both be true, where
 * neither is plainly the later correction, so nothing is Superseded on a guess. Each side is a notice: what it says (the
 * other a link to it), where it came from and when, who stands behind it, and Keep this. A loop's guess never
 * overrules an accepted item. Settled three ways: keep one (the other is Superseded), both hold (each gets when it
 * matters, the "Comes up" it already has), or not a conflict; each lands in History, with Undo here. Drawn only for
 * someone who can read both: who reads one alone sees no mark and no hint of the other.
 * Reuses: PanelSection, HighlightNotice, Entry, Quiet, Avatar, Button, Link, Form, TextInput. New here: nothing.
 */
export function Disagrees({ item, settled, onSettle, me = 'Miky' }: { item: Item; settled?: Settled; onSettle: (s: Settled | undefined) => void; me?: string }) {
  const [both, setBoth] = useState(false)
  const other = item.disagrees && ITEMS.find((i) => i.id === item.disagrees?.with)
  if (!item.disagrees || !other) return null
  const d = item.disagrees
  if (settled) {
    const e = settledEvent(settled, me)
    return (
      <HighlightNotice
        icon={<IconScale size={16} stroke={1.5} />}
        title={
          <>
            {me} <span className="text-body-2 text-text-secondary">{e.what}</span>
          </>
        }
        action={
          <Button variant="outlined" size="small" onClick={() => onSettle(undefined)}>
            Undo
          </Button>
        }
      >
        <Quiet>{e.why ?? `It disagreed with “${other.title}”`}</Quiet>
      </HighlightNotice>
    )
  }
  const side = (it: Item, self: boolean) => (
    <HighlightNotice
      key={it.id}
      icon={<Avatar name={it.markedBy.name} size={16} {...(it.markedBy.bot ? { bot: true } : {})} />}
      title={
        self ? (
          it.title
        ) : (
          <Link href="#" onClick={stay}>
            {it.title}
          </Link>
        )
      }
      action={
        <Button variant="outlined" size="small" onClick={() => onSettle(self ? { how: 'kept', kept: item.title, gone: other.title } : { how: 'kept', kept: other.title, gone: item.title })}>
          Keep this
        </Button>
      }
    >
      <Quiet>{whereFrom(it)}</Quiet>
      <Quiet>{standing(it)}</Quiet>
    </HighlightNotice>
  )
  return (
    <PanelSection title="Disagrees with" trailing="Needs you">
      <ul className="flex flex-col">
        <Entry who={d.by} bot={/loop/i.test(d.by)} did="thinks these can’t both be true" when={d.ago} meta={[d.why, d.trust].filter(Boolean).join(' · ')} />
      </ul>
      {side(item, true)}
      {side(other, false)}
      {personAccepted(item) !== personAccepted(other) && <Quiet>A guess never replaces an accepted highlight on its own: a person keeps one.</Quiet>}
      {both ? (
        <Form onSubmit={() => onSettle({ how: 'both' })} layout="free" className="flex flex-col gap-2">
          {[item, other].map((it) => (
            <span key={it.id} className="flex flex-col gap-1">
              <Quiet>When does “{it.title}” matter?</Quiet>
              <TextInput aria-label={`When ${it.title} matters`} defaultValue={it.mattersWhen ?? ''} placeholder="When someone…" />
            </span>
          ))}
          <span className="flex justify-end gap-2">
            <Button size="small" variant="muted" onClick={() => setBoth(false)}>
              Cancel
            </Button>
            <Button size="small" variant="primary" type="submit">
              Save
            </Button>
          </span>
        </Form>
      ) : (
        <span className="flex gap-2">
          <Button size="small" variant="outlined" onClick={() => setBoth(true)}>
            Both hold
          </Button>
          <Button size="small" variant="muted" onClick={() => onSettle({ how: 'dismissed' })}>
            Not a conflict
          </Button>
        </span>
      )}
    </PanelSection>
  )
}

function SourceRow({ source }: { source: Source }) {
  const [now, setNow] = useState(false)
  const state = source.gone ? 'gone' : source.now && !now ? 'reworded' : 'here'
  return (
    <Entry
      who={source.author.name}
      did="wrote the source"
      when={source.when}
      // A page the reader can no longer read still shows the words the highlight keeps, and links nowhere (highlights-in-leaf).
      meta={source.hidden ? `In ${source.app} · a page not available to you` : `${source.what.charAt(0).toUpperCase() + source.what.slice(1)} in ${source.app} · ${source.place}`}
      metaHref={!source.gone && !source.hidden}
      action={
        source.now &&
        !source.gone && (
          <Button size="small" variant="muted" onClick={() => setNow((v) => !v)}>
            {now ? 'Show as marked' : 'See it now'}
          </Button>
        )
      }
    >
      <QuotedLine words={now && source.now ? source.now : source.quote} state={state} />
    </Entry>
  )
}


/**
 * Where it is used (Miky, 27 Nov): the file it is applied to first, then each AI session or loop run that read it, as
 * the same row. Its fading moved up into the notice at the panel's top, as Peek's panel says it (Katerina, 29 Nov, Q1).
 */
export function Uses({ item, here }: { item: Item; here?: string }) {
  const uses = usesOf(item)
  const [moving, setMoving] = useState(false)
  // Each AI session or loop run that read it as a source, drawn as the same row as the file above it (Miky, 27 Nov:
  // "should look similar"): what it wrote, by whom as a robot face, where and when.
  const list = uses.length > 0 && (
    <ul aria-label="AI sessions that used it" className="flex flex-col gap-1.5">
      {uses.map((u) => (
        <li key={u.what}>
          <LinkRow
            link={{
              state: 'ready',
              linked: { id: u.what, kind: u.kind ?? 'message', noun: u.noun, title: u.what, href: '#', subtitle: u.where, authors: [{ name: u.by, bot: true }], updated: ago(u.days) },
            }}
          />
        </li>
      ))}
    </ul>
  )
  return (
    <PanelSection
      title="Used in"
      // Said whole, and its one action in words, not an icon whose name shows only on hover (third look, 29). Filing it by
      // hand stays on Used in's own line (Miky, 27 Nov), so every row takes the whole width.
      trailing={
        <span className="flex items-center gap-2">
          {uses.length > 0 && <Quiet>{`Last used ${ago(uses[0].days)}`}</Quiet>}
          <Button variant="muted" size="small" leadingIcon={<IconArrowsExchange size={14} stroke={1.5} />} onClick={() => setMoving(true)}>
            File under…
          </Button>
        </span>
      }
    >
      <div className="flex flex-col gap-1.5">
        <Filing item={item} here={here} moving={moving} setMoving={setMoving} />
        {list}
      </div>
    </PanelSection>
  )
}

interface Event { by: string; trust?: string; what: string; why?: string; ago: string; undo?: boolean }
/** Everything that happened to it, newest first: changes, then who added it, then who marked it and why. */
export function historyOf(item: Item): Event[] {
  const ending = endingOf(item)
  const events: Event[] = (item.history ?? []).map((e) => (e === ending ? { ...e, undo: false } : e))
  if (item.changed) events.unshift({ by: item.changed.by, trust: 'Acts, with Undo', what: item.changed.what, why: item.changed.why, ago: item.changed.ago })
  const marked = { by: item.markedBy.name, what: !sourcesOf(item).length ? 'wrote it by hand, with no source' : item.markedBy.bot ? 'suggested it' : 'marked it', why: item.why, ago: sourcesOf(item)[0]?.when ?? item.at }
  const added = item.acceptedBy && item.status !== 'proposed' ? { by: item.acceptedBy.name, what: 'added it', ago: item.at } : undefined
  // One line when the same person marked and added it: a second says nothing new.
  if (added && added.by === marked.by && !item.markedBy.bot) events.push({ ...marked, what: `marked and ${added.what.replace(' it', '')} it` })
  else events.push(...(added ? [added] : []), marked)
  return events
}

function HistoryRow({ event }: { event: Event }) {
  const [undone, setUndone] = useState(false)
  return (
    <Entry
      who={event.by}
      bot={/loop/i.test(event.by)}
      did={event.what}
      when={event.ago}
      meta={[event.why, event.trust].filter(Boolean).join(' · ') || undefined}
      struck={undone}
      action={
        event.undo && (
          <Button size="small" variant="muted" onClick={() => setUndone((v) => !v)}>
            {undone ? 'Redo' : 'Undo'}
          </Button>
        )
      }
    />
  )
}

/**
 * Its history, folded unless something in it can still be undone: each change says who (a loop with its trust level),
 * what and why. The kit's CollapsibleSection with the count beside it.
 */
export function History({ item, extra = [] }: { item: Item; extra?: Event[] }) {
  const events = [...extra, ...historyOf(item)]
  // Its sources are where its history starts (Miky, 27 Nov): each written before it was marked, oldest last.
  const sources = sourcesOf(item).filter((s) => s.app !== 'PostHog' && s.app !== 'Intercom')
  return (
    <PanelSection title="History" count={events.length + sources.length}>
      <ul className="flex flex-col gap-3">
        {events.map((e) => (
          <HistoryRow key={`${e.by}-${e.what}`} event={e} />
        ))}
        {[...sources].reverse().map((s) => (
          <SourceRow key={`${s.place}-${s.quote}`} source={s} />
        ))}
      </ul>
    </PanelSection>
  )
}

/**
 * The files an item can be about, as the kit's link card draws them (Miky, 27 Nov: a concern raised in Peek or Leaf
 * that ends up in a Ship project shows that project, so you understand its context at once). Real titles; the counts
 * and keys are drawn for the picture.
 */
const FILES: Record<string, Linked> = {
  [PROJECT]: {
    id: 'p', kind: 'project', title: PROJECT, href: '#', subtitle: TEAM,
    summary: 'Teams and Topics at the top of every app’s sidebar, and no Folders.',
    status: { value: 'started', options: [{ value: 'started', label: 'In progress', colour: 'blue' }] },
    done: { done: 2, total: 7 },
  },
  'Ship and Leaf sidebar match Peek': {
    id: 'i', kind: 'issue', key: 'TEA-12', title: 'Ship and Leaf sidebar match Peek', href: '#', subtitle: PROJECT,
    summary: 'Ship’s and Leaf’s sidebars list Teams and Topics the way Peek does.',
    status: { value: 'started', options: [{ value: 'started', label: 'In progress', colour: 'blue' }] },
    owner: { value: 'claude', options: [{ value: 'claude', label: 'Claude', bot: true }] },
  },
}
const PLACES: MovePlace[] = [
  { id: '', path: [] },
  { id: PROJECT, path: [PROJECT] },
  { id: 'Ship and Leaf sidebar match Peek', path: [PROJECT, 'Ship and Leaf sidebar match Peek'] },
  { id: 'Sidebar folders collapse', path: ['Bugs', 'Sidebar folders collapse'] },
]

/**
 * The file it is applied to, first in Used in (Miky, 27 Nov: "About more represents where it's used"): the project or
 * issue as the kit's link card, or one line when it is the page you are on. ⇄ files it yourself with the kit's Move
 * dialog; loops usually file it, and a person filing it by hand is the strongest lesson they get.
 */
function Filing({ item, here, moving, setMoving }: { item: Item; here?: string; moving: boolean; setMoving: (v: boolean) => void }) {
  const [about, setAbout] = useState(item.about?.title ?? '')
  const [byHand, setByHand] = useState(false)
  const found = FILES[about] ?? (about ? { id: about, kind: 'issue' as const, title: about, href: '#', subtitle: TEAM } : undefined)
  // The page you are on says so in its row, instead of a second line.
  const file = found && about === here ? { ...found, subtitle: 'This project' } : found
  return (
    <div className="flex flex-col gap-1">
      {/* The kit's row widget, as a list draws a file (Miky, 27 Nov); hovering it shows its card. Filing it by hand is
          the group's own action, in its header (Miky, 27 Nov), so the row takes the whole width. */}
      {file ? (
        <LinkRow link={{ state: 'ready', linked: file }} />
      ) : (
        <div className="flex items-center gap-2">
          <span className="flex w-4 shrink-0 justify-center text-text-muted">
            <IconBox size={14} stroke={1.5} />
          </span>
          <span className="min-w-0 flex-1 text-caption text-text-muted">Not filed under a project or issue</span>
        </div>
      )}
      {byHand && <Quiet>Filed by you. The loop that files items learns from it.</Quiet>}
      {moving && (
        <MoveDialog
          heading="File under"
          title={item.title}
          description={`It stays in ${item.team}, and everyone who reads it now still does. Only what it is about changes.`}
          from={item.team}
          folders={[{ id: item.team, name: item.team }]}
          places={PLACES}
          topLabel="Nothing: the team’s own"
          onMove={(choice) => {
            setAbout(choice.parent ?? '')
            setByHand(true)
          }}
          onClose={() => setMoving(false)}
        />
      )}
    </div>
  )
}

/** The groups under the item's content: where it is used (its file, then AI sessions), its sources, its history. */
export function ItemTrail({ item, here }: { item: Item; here?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <Uses item={item} here={here} />
      <History item={item} />
    </div>
  )
}
