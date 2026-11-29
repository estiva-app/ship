/**
 * The Journal's box (Miky, 17 Nov): a box to write an update or a decision in, not a +; and, from Linear's project
 * update box, the toggle inside the box itself, at its top, with the text under it.
 *
 * Drawn as our writing box (Katerina, 29 Nov, Q4: "redesign it so it looks like our writing box, but keep Jan's
 * functionality"): the kit's CommentBox itself, the box every comment is written in — its frame, its hint and its send
 * button. Jan's Update / Decision switch sits inside it (Katerina, 29 Nov: "keep it inside"), once you are in the box or
 * it holds words: in the kit box's own row inside its frame, under the text and over its hint and send button (`under`;
 * its "about" line would have stood over the box as a card of its own). No kit release. The first line is the entry's
 * title, the rest its summary; sending puts it at the top of the Journal, added by whoever wrote it.
 */
import { useEffect, useState } from 'react'
import { Tabs } from '@estiva-app/ui'
import { CommentBox } from '@estiva-app/ui/editor'
import type { Editor } from '@tiptap/react'
import { MIKY, PROJECT, TEAM, type Item } from './fixtures'

type Word = 'Update' | 'Decision'
const WORDS: { id: Word; label: string }[] = [
  { id: 'Update', label: 'Update' },
  { id: 'Decision', label: 'Decision' },
]

/** The lines a sent body holds, each paragraph's text. */
type Node = { type?: string; text?: string; content?: Node[] }
const linesOf = (body: Node): string[] => (body.content ?? []).map((block) => (block.content ?? []).map((n) => n.text ?? '').join('').trim()).filter(Boolean)

/** Update or Decision inside the box, then the text; sending adds it to the top of the Journal. */
export function JournalBox({ onAdd }: { onAdd: (item: Item) => void }) {
  const [word, setWord] = useState<Word>('Update')
  // One line until you are in it, so the log shows more (Miky, 17 Nov); in it, or holding words, the toggle shows.
  const [focused, setFocused] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [hasText, setHasText] = useState(false)
  useEffect(() => {
    if (!editor) return
    const read = () => setHasText(!editor.isEmpty)
    editor.on('update', read)
    return () => {
      editor.off('update', read)
    }
  }, [editor])
  const open = focused || hasText
  const send = async (body: Node) => {
    const [title, ...rest] = linesOf(body)
    if (!title) return { accepted: false as const, reason: 'empty' }
    onAdd({
      id: `typed-${Date.now()}`, type: 'journal', word, status: 'accepted', at: 'Today', day: '2026-11-17', team: TEAM, about: { kind: 'project', title: PROJECT },
      title, summary: rest.join(' ') || undefined, markedBy: MIKY, acceptedBy: MIKY, isNew: false,
    })
    setHasText(false)
    return { accepted: true as const }
  }
  return (
    // Focus inside the box, wherever it lands (its text, the toggle), opens it; leaving it whole closes it.
    <div
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false)
      }}
    >
      <CommentBox
        {...(open ? { under: { read: () => ({ parts: [{ key: 'word', view: <Tabs tabs={WORDS} active={word} onChange={setWord} size="small" /> }], names: [] }) } } : {})}
        people={[]}
        label={word === 'Update' ? 'Write an update' : 'Write a decision'}
        placeholder={open ? (word === 'Update' ? 'Write an update… the first line is its title' : 'Write a decision… the first line is its title') : 'Write an update or a decision…'}
        send={send}
        onEditor={setEditor}
      />
    </div>
  )
}
