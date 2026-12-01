/**
 * The Journal's box (THE-27; the approved story JournalBox): the kit's CommentBox, every comment's box, with an
 * Update | Decision switch at its top, inside it, once you are in it or it holds words (Katerina, 29 Nov: "keep it
 * inside", at the top). The first line is the entry's title, drawn as one, and the rest its text; sending writes it
 * accepted (Decided 16 Nov) and the Journal reads it back at the top.
 *
 * Send says what it does, "Post update" or "Post decision", not the arrow: the entry lands under the box, so an arrow
 * pointing up points away from it. Each empty line says what it is for: "Title", then the details (Katerina, 1 Dec: C).
 */
import { useEffect, useState } from 'react'
import { Tabs } from '@estiva-app/ui'
import { CommentBox, type BoxTitled } from '@estiva-app/ui/editor'
import type { Editor } from '@tiptap/react'

export type JournalWord = 'update' | 'decision'
const WORDS: { id: JournalWord; label: string }[] = [
  { id: 'update', label: 'Update' },
  { id: 'decision', label: 'Decision' },
]

/** What each empty line says: the title is "Title" for both (Katerina, 1 Dec); the text under it is the word's own. */
const LINES: Record<JournalWord, BoxTitled> = {
  update: { title: 'Title', text: 'Add details (optional)' },
  decision: { title: 'Title', text: 'Add why it was decided (optional)' },
}

type Node = { type?: string; text?: string; content?: Node[] }
/** The lines a sent body holds, each paragraph's text. */
export const linesOf = (body: Node): string[] =>
  (body.content ?? []).map((block) => (block.content ?? []).map((n) => n.text ?? '').join('').trim()).filter(Boolean)

export interface JournalBoxProps {
  /** Write it; a refusal is said under the box, and the words stay. */
  onWrite: (entry: { word: JournalWord; title: string; text: string }) => Promise<{ ok: true } | { ok: false; reason: string }>
}

/** Update or Decision at the top of the box, then the title and the text; sending puts it at the top of the Journal. */
export default function JournalBox({ onWrite }: JournalBoxProps) {
  const [word, setWord] = useState<JournalWord>('update')
  const [focused, setFocused] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [hasText, setHasText] = useState(false)
  useEffect(() => {
    if (!editor) return
    // Words, not lines: a titled box always holds a second, empty line.
    const read = () => setHasText(editor.state.doc.textContent.trim().length > 0)
    editor.on('update', read)
    return () => {
      editor.off('update', read)
    }
  }, [editor])
  // One line until you are in it, so the Journal shows more (Miky, 17 Nov); in it, or holding words, the switch and the two lines show.
  const open = focused || hasText
  const send = async (body: Node) => {
    const [title, ...rest] = linesOf(body)
    if (!title) return { accepted: false as const, reason: 'Write a first line: it is the title.' }
    const written = await onWrite({ word, title, text: rest.join('\n\n') })
    if (!written.ok) return { accepted: false as const, reason: written.reason }
    setHasText(false)
    return { accepted: true as const }
  }
  return (
    <div
      data-journal-box
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false)
      }}
    >
      <CommentBox
        {...(open ? { top: <Tabs tabs={WORDS} active={word} onChange={(id) => setWord(id as JournalWord)} size="small" />, titled: LINES[word] } : {})}
        people={[]}
        label={word === 'update' ? 'Write an update' : 'Write a decision'}
        placeholder="Write an update or a decision…"
        sendLabel={word === 'update' ? 'Post update' : 'Post decision'}
        send={send}
        onEditor={setEditor}
      />
    </div>
  )
}
