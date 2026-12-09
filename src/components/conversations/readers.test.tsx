/**
 * A box on something only a private team reads warns of a mention of someone outside it, and still sends (PRI-12,
 * as Peek's since PRI-6); on its front, in an open team, or before its members are read, it says nothing.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import type { Editor } from '@tiptap/react'

const MEMBER = 'b'.repeat(64)
const OUTSIDER = 'c'.repeat(64)

vi.mock(import('@/api/foreign'), async (importOriginal) => ({
  ...(await importOriginal()),
  readTeamMembers: vi.fn(async () => [{ pubkey: MEMBER }] as never),
}))

import { readTeamMembers } from '@/api/foreign'
import { ConversationBox } from './ConversationBox'
import { BoxReadersContext, forgetBoxReaders, useBoxReaders } from './readers'

/* ProseMirror asks for rects jsdom does not draw, as `ThreadList.edit.test.tsx` says. */
beforeAll(() => {
  const rects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList
  const empty = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
  for (const proto of [Element.prototype, Range.prototype] as { getClientRects?: unknown; getBoundingClientRect?: unknown }[]) {
    proto.getClientRects = rects
    proto.getBoundingClientRect = empty
  }
})

beforeEach(() => {
  forgetBoxReaders()
  vi.mocked(readTeamMembers).mockClear()
})

const TEAMS = [
  { id: 'leadership', name: 'Leadership', private: true, front: 'leadership-front' },
  { id: 'qa', name: 'QA' },
]

/** A page whose things are stored in `folder`, with its comment box. */
function Page({ folder, onSend = async () => true as const }: { folder: string; onSend?: () => Promise<true> }) {
  const readers = useBoxReaders(TEAMS, folder)
  return (
    <BoxReadersContext.Provider value={readers}>
      <ConversationBox kind="conversation" onSend={onSend} />
    </BoxReadersContext.Provider>
  )
}

type EditorBox = HTMLElement & { editor: Editor }
const ready = async () => {
  const box = (await screen.findByRole('textbox')) as EditorBox
  await waitFor(() => expect(box.editor.isInitialized).toBe(true))
  return box
}
const mention = (box: EditorBox, pubkey: string, label: string) =>
  act(() => void box.editor.chain().focus('end').insertContent([{ type: 'mention', attrs: { id: label, label, pubkey } }, { type: 'text', text: ' ' }]).run())
const line = () => screen.queryByText(/won't see this\./)?.textContent ?? null

describe("a private team's inside", () => {
  it('warns of a mention of someone outside the team, not of a member, and still sends', async () => {
    const onSend = vi.fn(async () => true as const)
    render(<Page folder="leadership" onSend={onSend} />)
    const box = await ready()
    await waitFor(() => expect(readTeamMembers).toHaveBeenCalledWith('leadership'))
    await mention(box, MEMBER, 'Ana Duarte')
    expect(line()).toBeNull()
    await mention(box, OUTSIDER, 'Juan Foley')
    await waitFor(() => expect(line()).toBe("Juan Foley isn't in Leadership and won't see this."))
    await act(async () => void box.editor.commands.keyboardShortcut('Enter'))
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1))
  })
})

describe('where the whole company reads', () => {
  it.each([
    ["a private team's front", 'leadership-front'],
    ['an open team', 'qa'],
  ])('%s: no line, and no members read', async (_, folder) => {
    render(<Page folder={folder} />)
    const box = await ready()
    await mention(box, OUTSIDER, 'Juan Foley')
    expect(line()).toBeNull()
    expect(readTeamMembers).not.toHaveBeenCalled()
  })
})

describe('members not read', () => {
  it('a failed read warns of nobody', async () => {
    vi.mocked(readTeamMembers).mockRejectedValueOnce(new Error('relay down'))
    render(<Page folder="leadership" />)
    const box = await ready()
    await waitFor(() => expect(readTeamMembers).toHaveBeenCalled())
    await mention(box, OUTSIDER, 'Juan Foley')
    expect(line()).toBeNull()
  })
})
