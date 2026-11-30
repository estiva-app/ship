/**
 * The Journal's box (THE-27; the approved story JournalBox): the kit's CommentBox, every comment's box, with an
 * Update | Decision switch inside it once you are in it or it holds words. The first line is the entry's title, the
 * rest its text; sending writes it accepted (Decided 16 Nov) and the Journal reads it back at the top.
 *
 * Changed from the story: the switch sits in the box's own row under the words, not moved to its top by a scoped
 * style; a top row needs a kit change (for Katerina to judge on production).
 */
import { useEffect, useState } from 'react'
import { Tabs } from '@estiva-app/ui'
import { CommentBox } from '@estiva-app/ui/editor'
import type { Editor } from '@tiptap/react'

export type JournalWord = 'update' | 'decision'
const WORDS: { id: JournalWord; label: string }[] = [
  { id: 'update', label: 'Update' },
  { id: 'decision', label: 'Decision' },
]

type Node = { type?: string; text?: string; content?: Node[] }
/** The lines a sent body holds, each paragraph's text. */
export const linesOf = (body: Node): string[] =>
  (body.content ?? []).map((block) => (block.content ?? []).map((n) => n.text ?? '').join('').trim()).filter(Boolean)

export interface JournalBoxProps {
  /** Write it; a refusal is said under the box, and the words stay. */
  onWrite: (entry: { word: JournalWord; title: string; text: string }) => Promise<{ ok: true } | { ok: false; reason: string }>
}

/** Update or Decision inside the box, then the words; sending puts it at the top of the Journal. */
export default function JournalBox({ onWrite }: JournalBoxProps) {
  const [word, setWord] = useState<JournalWord>('update')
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
  // One line until you are in it, so the Journal shows more (Miky, 17 Nov); in it, or holding words, the switch shows.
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
        {...(open ? { under: { read: () => ({ parts: [{ key: 'word', view: <Tabs tabs={WORDS} active={word} onChange={(id) => setWord(id as JournalWord)} size="small" /> }], names: [] }) } } : {})}
        people={[]}
        label={word === 'update' ? 'Write an update' : 'Write a decision'}
        placeholder={open ? (word === 'update' ? 'Write an update… the first line is its title' : 'Write a decision… the first line is its title') : 'Write an update or a decision…'}
        send={send}
        onEditor={setEditor}
      />
    </div>
  )
}
