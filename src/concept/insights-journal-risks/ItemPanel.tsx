/**
 * CONCEPT — an item opened beside its list, as Peek opens a thread beside its topic (Miky, 16 Nov: "it should not open
 * outside"), in the column beside the page: on top of the comments, which ✕ brings back (Katerina, 29 Nov: "the
 * highlight panel should be shown on top of the comments panel, because that's how we do it in Peek and Leaf now").
 *
 * Laid out as Peek's and Leaf's rebuilt panel (Katerina, 29 Nov, Q1): the kit's Panel at the column's 384px, the word's
 * small chip as its title, ✕; the item (ItemFields, ItemContent) 16px in, 24px between its parts; its comments under the
 * kit's labelled divider, each the kit's reply card; a comment box at the foot, 12px in. Jan's content, unchanged.
 */
import { useState } from 'react'
import { IconUnlink, IconX } from '@tabler/icons-react'
import type { Settled } from './Memory'
import { Button, Divider, IconButton, Panel, ReplyCard } from '@estiva-app/ui'
import { CommentBox } from '@estiva-app/ui/editor'
import { ItemContent, ItemFields, ItemWords, fromTool } from './ItemDetail'
import { UseDetail } from './UseDetail'
import { MarkChip } from './MarkAs'
import { CommentWords, Quiet } from './PanelParts'
import { CLAUDE, KATERINA, MIKY, type Item, type Person } from './fixtures'

export { ItemFields } from './ItemDetail'

/**
 * Each item's own conversation (third look, 4: one comment repeated under seven items read as copied, and agreed with a
 * Rejected one): a few words that fit what the item says and where it stands; none on a tool's insight or a personal one.
 */
const TALK: Record<string, { id: string; author: Person; time: string; text: string }[]> = {
  i1: [{ id: 'c1', author: KATERINA, time: '20m ago', text: 'Agreed, I hit this again today.' }],
  i2: [{ id: 'c1', author: KATERINA, time: '1d ago', text: 'Same for me on the first day: the three sidebars felt like three apps.' }],
  i3: [{ id: 'c1', author: MIKY, time: '3d ago', text: 'Muting an issue would cover most of it. Worth a Question?' }],
  i4: [{ id: 'c1', author: KATERINA, time: '2h ago', text: 'Search in Peek still misses Leaf pages for me.' }],
  i5: [{ id: 'c1', author: MIKY, time: '10 Nov', text: 'Main and All answered this, so it can stay Outdated.' }],
  i6: [{ id: 'c1', author: MIKY, time: '13 Oct', text: 'Measuring on my workspace from now on.' }],
  j0: [{ id: 'c1', author: KATERINA, time: '3h ago', text: 'Ship feels so much faster this week.' }],
  j1: [{ id: 'c1', author: KATERINA, time: '20m ago', text: '@Miky why not keep Folders under each team, folded?' }],
  j2: [{ id: 'c1', author: KATERINA, time: '1d ago', text: 'Initiative reads well in all three apps.' }],
  j3: [{ id: 'c1', author: MIKY, time: '10 Nov', text: 'Main is where a new topic opens now.' }],
  j4: [{ id: 'c1', author: KATERINA, time: '4 Nov', text: 'Checked Leaf too: the same order as Peek.' }],
  j5: [{ id: 'c1', author: MIKY, time: '2 Nov', text: 'Code names keep folder; every word a person reads says team.' }],
  j6: [{ id: 'c1', author: KATERINA, time: '10 Nov', text: 'Kept for the history: @Miky replaced it with Main and All.' }],
  r1: [{ id: 'c1', author: KATERINA, time: '12 Nov', text: 'I’ll answer on the prototype.' }],
  r2: [{ id: 'c1', author: KATERINA, time: '1h ago', text: 'Let’s list what counts as new first.' }],
  r3: [
    { id: 'q1', author: KATERINA, time: '2h ago', text: 'C keeps files where people already look for them. I’d start there.' },
    { id: 'q2', author: MIKY, time: '1h ago', text: 'B reads better for Bugs: Engineering leads it, everyone reads it.' },
  ],
  r4: [{ id: 'c1', author: KATERINA, time: '4 Nov', text: 'Teams answered it, so it’s resolved.' }],
  r5: [{ id: 'c1', author: MIKY, time: '14 Oct', text: 'Fine for now; we’ll look again once Initiatives land.' }],
  r6: [{ id: 'q1', author: CLAUDE, time: '1d ago', text: 'Still blocked: I can’t add Katerina to Design until this is done.' }],
  r7: [{ id: 'c1', author: CLAUDE, time: '16 Nov', text: 'The previews ask for a sign-in; a link with a token would let me read them.' }],
  r8: [{ id: 'c1', author: MIKY, time: '5h ago', text: 'Peek does B today. Worth trying A on the prototype.' }],
  r9: [{ id: 'c1', author: CLAUDE, time: '16 Nov', text: 'I lean A: a Blocker only works if every app reads it.' }],
  h1: [{ id: 'c1', author: MIKY, time: '16 Nov', text: 'Adding a Load cost line to the build issue template.' }],
}
export const commentsOn = (item: Item): { id: string; author: Person; time: string; text: string }[] => (fromTool(item) || item.layer === 'personal' ? [] : (TALK[item.id] ?? []))

/** The item in the column beside the page: what it is, the whole item, its comments and a box for one more. */
/** This project's use of a signal, drawn from what the item already says, for every signal no story gave one. */
function useOf(item: Item): NonNullable<Item['use']> {
  const by = item.markedBy
  const waiting = by.bot && item.status === 'proposed'
  return {
    // A signal Claude added that nobody accepted yet waits for Accept; anything else is taken as accepted.
    addedBy: waiting ? by : (item.acceptedBy ?? by),
    added: item.at,
    ...(item.severity ? { severity: item.severity } : {}),
    // Did it help here, as the signal's own count says so far (its life grows it, 15 Dec).
    ...(item.helps ? { helped: { up: item.helps.helped, down: item.helps.wrong } } : {}),
    history: [
      ...(item.acceptedBy && by.bot ? [{ by: item.acceptedBy.name, what: 'accepted it', ago: item.at }] : []),
      ...(item.severity ? [{ by: by.name, what: `set severity ${item.severity}`, ago: item.at }] : []),
      { by: by.name, what: by.bot ? 'added it to this project in a run' : 'added it to this project', ago: item.at },
    ],
  }
}

export function ItemPanel({ item: given, me = 'miky', here, onClose, onDecide, deciding }: { item: Item; me?: string; here?: string; onClose: () => void; onDecide?: (choice: number, why: string) => void; deciding?: boolean }) {
  // 14 Dec (Miky: "Yes, do Ship too"): every signal on a page opens as this place's use of it.
  const item = given.use ? given : { ...given, use: useOf(given) }
  const talk = commentsOn(item)
  // How a disagreement was settled (PROPOSED, 29 Nov), for its notice and its History alike.
  const [settled, setSettled] = useState<Settled>()
  // An Insight's chip says its category, as its box does; a Concern's or a Question's severity stands before it.
  const [accepted, setAccepted] = useState(!item.use?.addedBy.bot)
  const box = <CommentBox people={[]} label={`Comment on this ${item.word}`} placeholder={`Comment on this ${item.word}…`} send={async () => ({ accepted: true })} />
  return (
    <div className="flex w-96 min-h-0 shrink-0 flex-col border-l border-border-default" data-item-panel>
      <Panel
        className="min-h-0 flex-1"
        title={
          // One type, as Leaf's panel has it: no category (it left the signal, estiva-docs#618) and no severity beside it
          // (Ship's own property, set under In this project).
          <MarkChip word={item.word} />
        }
        actions={
          <span className="flex items-center gap-1">
            {/* A use Claude added waits for a person: Accept and Remove side by side (Miky, 14 Dec, on Leaf's panel). */}
            {item.use && !accepted && (
              <Button variant="outlined" size="small" onClick={() => setAccepted(true)}>
                Accept
              </Button>
            )}
            {item.use && (
              <IconButton variant="muted" tooltip="Remove from project" aria-label="Remove from project" onClick={onClose}>
                <IconUnlink size={16} stroke={1.5} />
              </IconButton>
            )}
            <IconButton variant="muted" tooltip="Close" aria-label="Close" onClick={onClose}>
              <IconX size={16} stroke={1.5} />
            </IconButton>
          </span>
        }
        // The box stays at the panel's foot, 12px in, as Peek's and Leaf's panels have it; on a use it follows the last
        // comment instead (Miky, 14 Dec, on Leaf's panel).
        {...(item.use ? {} : { footer: <div className="p-3">{box}</div> })}
      >
        {/* The panel's content its own positioning box (Katerina, 29 Nov: "when I scroll in the right panel the whole page
            scrolls"): a hidden label inside it is placed against this box, so it stays inside the panel's scroll. */}
        <div className="relative">
        <div className="flex flex-col gap-6 px-4 pb-6 pt-4">
          {/* 14 Dec: opened where it is used, the panel is about this place's use (UseDetail). */}
          {item.use ? (
            <UseDetail item={item} accepted={accepted} me={me} />
          ) : (
            <>
              <ItemFields key={item.id} item={item} me={me} title={<span className="text-h4 text-text-primary">{item.title}</span>} words={<ItemWords item={item} />} settled={settled} onSettle={setSettled} />
              <ItemContent key={`${item.id}-${item.status}`} item={item} me={me} here={here} words={false} onDecide={onDecide} deciding={deciding} settled={settled} />
            </>
          )}
        </div>
        {/* Its comments, as Peek's panel opens them: the kit's labelled divider, then the cards 8px apart. */}
        <Divider look="section" label={talk.length ? `Comments · ${talk.length}` : 'Comments'} className="px-4 py-2" />
        <div className="flex flex-col gap-2 px-4 pb-4">
          {talk.length ? (
            talk.map((c) => (
              <ReplyCard key={c.id} id={c.id} author={{ name: c.author.name, ...(c.author.bot ? { bot: true } : {}) }} time={c.time} readOnly>
                <CommentWords text={c.text} />
              </ReplyCard>
            ))
          ) : (
            <Quiet>No comments yet</Quiet>
          )}
          {item.use && box}
        </div>
        </div>
      </Panel>
    </div>
  )
}
