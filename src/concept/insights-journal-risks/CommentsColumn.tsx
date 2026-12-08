/**
 * CONCEPT — Ship's comments column, on the kit's ConversationLayout and ConversationCard as ThreadList draws it, with
 * Mark as… in each comment's ⋯. A marked comment wears its word as Peek's and Leaf's do (Katerina, 29 Nov, finding 13):
 * the small chip after the time, which opens the item; Open <word> in its menu, Delete highlight in its last rows, before
 * Delete, only when it is marked. The real ThreadList wires the relay; this draws only what a person sees.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ConversationCard, ConversationLayout } from '@estiva-app/ui'
import { ConversationBox } from '@/components/conversations/ConversationBox'
import { MarkAfterRows, MarkAsRows, MarkChip, MarkedNotice, TYPE_OF, drawsLine, type Mark, type MarkWord } from './MarkAs'
import { CommentWords } from './PanelParts'
import type { Person } from './fixtures'

export interface StoryComment {
  id: string
  author: Person
  time: string
  text: string
  mark?: Mark
  /** The item its mark made, which its chip and Open open. */
  item?: string
  /** A source whose readers differ from any team's: no Mark offered. */
  privateSource?: boolean
}

/**
 * Puts `label` into the card's head row as its own item, after the time, where the kit card puts Resolved, as Peek's and
 * Leaf's InHeader do. The kit card has no slot there yet and this prototype makes no kit release.
 */
function InHeader({ label, children }: { label: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [host, setHost] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const head = ref.current?.querySelector('[data-head]')
    if (!head || !label) return
    const el = document.createElement('span')
    el.style.display = 'flex'
    el.style.flexShrink = '0'
    head.appendChild(el)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- concept only: the host exists only once the card has drawn.
    setHost(el)
    return () => el.remove()
  }, [label])
  // @estiva-escape(no-rebuilt-behaviour): concept only, not a layer: it puts the chip into the kit card's head row, where the kit card has no slot yet
  const placed = host && label ? createPortal(label, host) : null
  return (
    <div ref={ref}>
      {children}
      {placed}
    </div>
  )
}

export function CommentsColumn({ comments, team, about, onOpenItem, startMenuOn }: { comments: StoryComment[]; team: string; about?: string; onOpenItem?: (id: string) => void; startMenuOn?: string }) {
  const [marks, setMarks] = useState<Record<string, Mark | undefined>>(() => Object.fromEntries(comments.map((c) => [c.id, c.mark])))
  const [notice, setNotice] = useState<{ word: MarkWord; id: string; title: string }>()
  const mark = (c: StoryComment, word: MarkWord) => {
    // Marks at once: the title starts from the comment's first line and is edited in the notice; the source's team,
    // what it is about (Decided, kickoff).
    const title = c.text.split(/(?<=[.!?])\s/)[0].slice(0, 80)
    setMarks((m) => ({ ...m, [c.id]: { type: TYPE_OF[word], word, title, href: '#', status: 'accepted' } }))
    setNotice({ word, id: c.id, title })
  }
  const retitle = (id: string, title: string) => setMarks((m) => (m[id] ? { ...m, [id]: { ...m[id], title } } : m))
  const open = (c: StoryComment) => (c.item && onOpenItem ? () => onOpenItem(c.item!) : undefined)
  const items = comments.map((c) => {
    const m = marks[c.id]
    const opens = open(c)
    return {
      id: c.id,
      card: (
        <InHeader label={m && drawsLine(m) ? <MarkChip word={m.word} tooltip={`${m.word} · ${m.title}`} {...(opens ? { onOpen: opens } : {})} /> : null}>
          <ConversationCard
            author={{ name: c.author.name, bot: c.author.bot }}
            time={c.time}
            menuLabel="Message actions"
            editLabel="Edit message"
            deleteLabel="Delete message"
            onDelete={() => {}}
            onReply={() => {}}
            onResolve={() => true}
            menu={<MarkAsRows mark={m} refused={c.privateSource} onMark={(w) => mark(c, w)} {...(opens ? { onOpen: opens } : {})} />}
            // Only a marked comment has rows there: an unmarked one's menu ends at its last row, with no line under it.
            {...(m && drawsLine(m) ? { menuAfter: <MarkAfterRows mark={m} refused={c.privateSource} onUnmark={() => setMarks((ms) => ({ ...ms, [c.id]: undefined }))} /> } : {})}
          >
            {/* Words as the panel draws them: a named person is the kit's tag (third look, 25). */}
            <CommentWords text={c.text} />
          </ConversationCard>
        </InHeader>
      ),
    }
  })
  return (
    <div className="flex w-96 min-h-0 flex-1 flex-col" data-start-menu={startMenuOn}>
      {/* Ship's own comment box under the comments (Miky, 27 Nov: so it is clear you can comment right there). */}
      <ConversationLayout threads="under" items={items} title="Comments" box={<ConversationBox kind="conversation" onSend={async () => true} />} />
      {notice && <MarkedNotice word={notice.word} team={team} about={about} title={notice.title} onTitle={(t) => retitle(notice.id, t)} onClose={() => setNotice(undefined)} />}
    </div>
  )
}
