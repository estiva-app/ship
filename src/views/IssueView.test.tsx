/**
 * An archived issue is read, not edited — and still discussed (SHI-36).
 *
 * `readOnlyReason` shuts every write on the page, the composer included, so the
 * archived case needed a second reason that shuts the issue's own fields and
 * nothing else (Miky, 2026-10-05: comments stay open, Unarchive and Delete
 * stay). This pins the split at the view, where the two meet.
 */
import { describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Editor } from '@tiptap/core'
import type { WriteResult } from '@/api'
import { leave, press, rewrite, stubLayout, typeAtEnd } from '@/test/inlineText'
import { actInField } from '@/pages/act'
import { IssueView, type IssueViewProps } from './IssueView'
import { ProjectView, type ProjectViewProps } from './ProjectView'
import type { PlanGroup } from '@estiva-app/interop'

const view = (extra: Partial<IssueViewProps> = {}) => (
  <IssueView
    crumbs={{ issuesHref: '/issues' }}
    title="Board columns out of order"
    description="The board draws its columns in the wrong order."
    descriptionFormat="marker"
    onRename={vi.fn()}
    onDescribe={vi.fn()}
    threads={[]}
    onStartConversation={vi.fn()}
    onReply={vi.fn()}
    activity={[]}
    history={[]}
    fields={{
      status: 'todo',
      statuses: [{ value: 'todo', label: 'Todo', colour: 'neutral' }],
      onStatusChange: vi.fn(),
      assignee: '',
      people: [],
      onAssigneeChange: vi.fn(),
      project: '',
      projects: [{ value: '', label: 'No project' }],
      onProjectChange: vi.fn(),
      archived: true,
    }}
    menu={{ archive: 'own', onArchive: vi.fn(), onDelete: vi.fn(), onCopyLink: vi.fn() }}
    comments={{ shown: true, onShownChange: vi.fn() }}
    overview={{ shown: false, onShownChange: vi.fn() }}
    {...extra}
  />
)

describe('IssueView, archived (SHI-36)', () => {
  it('draws the description without an editor and shuts its fields, leaving Unarchive and Delete in the ⋯', async () => {
    const user = userEvent.setup()
    render(view({ lockedReason: 'Unarchive to edit' }))
    expect(screen.getByText(/draws its columns in the wrong order/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull()
    expect(screen.getByRole('combobox', { name: 'Status' }).getAttribute('aria-disabled')).toBe('true')
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    for (const name of ['Unarchive issue', 'Delete issue']) expect((await screen.findByRole('menuitem', { name })).getAttribute('aria-disabled')).not.toBe('true')
  })

  /*
    Changed on purpose (COMM-7, Decided 2026-10-17, reversing SHI-36's
    "comments stay open"): an archived issue takes no new comment, and the box
    is a line in its place saying why. The box is its own chunk, so `findBy`.
  */
  it('shows a line saying it is archived where the box was, and no box', async () => {
    render(view({ lockedReason: 'Unarchive to edit', commentsClosed: 'Archived. Unarchive it to comment.' }))
    expect(await screen.findByText('Archived. Unarchive it to comment.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Start a conversation…' })).toBeNull()
    expect(screen.queryByText('Start a conversation or type')).toBeNull()
  })

  it('shows the same line, saying why, when nothing on the page may be written', async () => {
    render(view({ readOnlyReason: 'Sign in to reply.' }))
    expect(await screen.findByText('Sign in to reply.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Start a conversation…' })).toBeNull()
  })
})

const projectView = (tab: 'overview' | 'issues' | 'journal', extra: Partial<ProjectViewProps> = {}) => (
  <ProjectView
    crumbs={{ projectsHref: '/projects', title: 'Relay Migration' }}
    header={{ title: 'Relay Migration', description: 'Move every Folder to the new relay.', descriptionFormat: 'marker', archived: true, onRename: vi.fn(), onDescribe: vi.fn() }}
    onAddIssue={vi.fn()}
    tab={tab}
    onTab={vi.fn()}
    view="table"
    onView={vi.fn()}
    issues={[]}
    issueStatuses={[]}
    hrefFor={() => '#'}
    threads={[]}
    onStartConversation={vi.fn()}
    onReply={vi.fn()}
    activity={[]}
    history={[]}
    fields={{ status: 'planned', statuses: [{ value: 'planned', label: 'Planned', colour: 'neutral' }], onStatusChange: vi.fn(), lead: '', people: [], onLeadChange: vi.fn(), done: 0, total: 0 }}
    menu={{ archive: 'own', onArchive: vi.fn(), onDelete: vi.fn(), onCopyLink: vi.fn() }}
    comments={{ shown: true, onShownChange: vi.fn() }}
    overview={{ shown: false, onShownChange: vi.fn() }}
    {...extra}
  />
)

describe('ProjectView, archived (SHI-36)', () => {
  // Changed on purpose (PEEKM-2, Decided 2026-10-23): no new issue is offered under an archived project, so the page passes no onAddIssue.
  it('draws the description without an editor and offers no Add issue, leaving Unarchive and Delete in the ⋯', async () => {
    const user = userEvent.setup()
    // As the page passes it: archived, the comments column's box is a line too (COMM-7), so nothing on the page is written.
    render(projectView('overview', { lockedReason: 'Unarchive to edit', commentsClosed: 'Archived. Unarchive it to comment.', onAddIssue: undefined }))
    expect(screen.getByText(/Move every Folder to the new relay/)).toBeInTheDocument()
    // Changed on purpose (WBD-7): the description is the shared editor, only read, so nothing in it can be written.
    expect(document.querySelector('[contenteditable="true"]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add issue' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    for (const name of ['Unarchive project', 'Delete project']) expect((await screen.findByRole('menuitem', { name })).getAttribute('aria-disabled')).not.toBe('true')
  })

  // Changed on purpose (COMM-7, Decided 2026-10-17): an archived project's chat takes no new message either.
  it('shows a line saying it is archived where the chat box was', async () => {
    render(projectView('overview', { lockedReason: 'Unarchive to edit', commentsClosed: 'Archived. Unarchive it to comment.' }))
    expect(await screen.findByText('Archived. Unarchive it to comment.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Start a conversation…' })).toBeNull()
  })
})

/*
  Changed on purpose (ONE-6, step 4c): the comments left the Activity tab for a column beside the page (Katerina, 2
  November), so no tab lights for them (66b31c4b's dot). What is new is marked on its card.
*/
describe('the comments column (ONE-6, step 4c)', () => {
  const THREAD = { id: 't1', root: { id: 't1', body: 'Is the order the vocabulary order?', at: 1, author: { name: 'Ana' } }, replies: [] } as unknown as IssueViewProps['threads'][number]

  // Changed on purpose (Katerina, 2 November): the column's header is the kit's "Comments" alone, not whose they are.
  it('is beside the page, under the kit’s own "Comments" header and no line naming the issue', async () => {
    render(view({ threads: [THREAD], crumbs: { issuesHref: '/issues', ref: 'REL-1' } }))
    const column = document.querySelector('[data-comments-column]') as HTMLElement
    expect(column).not.toBeNull()
    expect(column.textContent).toContain('Comments')
    expect(column.textContent).not.toContain('REL-1')
    expect(await screen.findByText('Is the order the vocabulary order?')).toBeInTheDocument()
  })

  it('a project’s is there on its Issues tab too, and does not name the project', () => {
    render(projectView('issues'))
    const column = document.querySelector('[data-comments-column]')
    expect(column?.textContent).toContain('Comments')
    expect(column?.textContent).not.toContain('Relay Migration')
  })

  it('hidden, the header’s button carries the dot when a comment is new, and not when none is', () => {
    const { unmount } = render(view({ threads: [THREAD], stillUnread: { t1: ['t1'] }, comments: { shown: false, onShownChange: vi.fn() } }))
    expect(screen.getByRole('button', { name: 'Show comments, new' }).querySelector('[data-unread-dot]')).not.toBeNull()
    unmount()
    render(view({ threads: [THREAD], stillUnread: { t1: [] }, comments: { shown: false, onShownChange: vi.fn() } }))
    expect(screen.getByRole('button', { name: 'Show comments' })).toBeInTheDocument()
    expect(document.querySelector('[data-unread-dot], [data-unread]')).toBeNull()
  })

  it('the header’s button hides it and shows it again', async () => {
    const user = userEvent.setup()
    const onShownChange = vi.fn()
    const { rerender } = render(view({ comments: { shown: true, onShownChange } }))
    await user.click(screen.getByRole('button', { name: 'Hide comments' }))
    expect(onShownChange).toHaveBeenCalledWith(false)
    rerender(view({ comments: { shown: false, onShownChange } }))
    expect(document.querySelector('[data-comments-column]')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Show comments' }))
    expect(onShownChange).toHaveBeenLastCalledWith(true)
  })
})

/*
  Changed on purpose (ONE-6, step 4d; Katerina, 2 November): no Activity tab. An issue has one page and no tab row; a
  project's tabs are Overview and Issues. Mentioned in and History are the Overview panel's, which the header's
  side-panel button shows in the comments' place.
*/
describe('the Overview panel (ONE-6, step 4d)', () => {
  const HISTORY = [{ id: 'h1', by: { name: 'Ravi' }, at: 1_700_000_000, text: 'set status to In Progress' }]
  const MENTION = {
    relation: 'mention' as const,
    where: 'Design System',
    thread: { id: 'm1', root: { id: 'm1', body: 'Standup notes: REL-1 is next.', at: 1, author: { name: 'Mara' } }, replies: [] },
  } as unknown as IssueViewProps['activity'][number]

  it('an issue has no tab row; a project’s tabs are Overview, Issues and Journal (THE-28)', () => {
    const { unmount } = render(view())
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Activity' })).toBeNull()
    unmount()
    render(projectView('overview'))
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Overview', 'Issues', 'Insights', 'Journal', 'Risks & questions'])
  })

  it('the header’s side-panel button shows it, pressed while it is shown', async () => {
    const user = userEvent.setup()
    const onShownChange = vi.fn()
    const { rerender } = render(view({ overview: { shown: false, onShownChange } }))
    await user.click(screen.getByRole('button', { name: 'Show side panel' }))
    expect(onShownChange).toHaveBeenCalledWith(true)
    rerender(view({ overview: { shown: true, onShownChange }, comments: { shown: false, onShownChange: vi.fn() } }))
    const button = screen.getByRole('button', { name: 'Hide side panel' })
    expect(button.getAttribute('aria-pressed')).toBe('true')
    await user.click(button)
    expect(onShownChange).toHaveBeenLastCalledWith(false)
  })

  it('holds Activity, the mentions elsewhere with where they were said, then History, in the comments’ place', async () => {
    render(view({ activity: [MENTION], history: HISTORY, overview: { shown: true, onShownChange: vi.fn() }, comments: { shown: false, onShownChange: vi.fn() } }))
    const column = document.querySelector('[data-overview-column]') as HTMLElement
    expect(column).not.toBeNull()
    expect(document.querySelector('[data-comments-column]')).toBeNull()
    const text = column.textContent ?? ''
    expect(text.indexOf('Overview')).toBeLessThan(text.indexOf('Activity'))
    expect(text.indexOf('Activity')).toBeLessThan(text.indexOf('History'))
    expect(await screen.findByText('Standup notes: REL-1 is next.')).toBeInTheDocument()
    expect(column.querySelector('[data-relation="mention"]')?.textContent).toContain('Mentioned in')
    expect(column.querySelector('[data-relation="mention"]')?.textContent).toContain('Design System')
    expect(text).toContain('set status to In Progress')
  })

  it('a project’s holds its History too, on either tab', () => {
    render(projectView('issues', { history: HISTORY, overview: { shown: true, onShownChange: vi.fn() }, comments: { shown: false, onShownChange: vi.fn() } }))
    expect(document.querySelector('[data-overview-column]')?.textContent).toContain('set status to In Progress')
  })
})

/*
  A file's summary on its own page (SUM-4, part 2), as the short-summary
  prototype draws it (Miky, 15 Oct), edited where it stands as in a document
  (Miky, 16 Oct): under the title, all of it, the text itself editable, with
  no box and no button; "Add a summary" only to someone who can edit; text
  only when archived or read-only. A writer's tests wait for the editors'
  chunk first, so the header they act on is the one that stays.
*/
describe('the summary on an issue’s and a project’s page (SUM-4)', () => {
  stubLayout()
  const SUMMARY = 'Columns come back in the order they were made, not the order they were left.'
  const writer = async (extra: Partial<IssueViewProps>) => {
    render(view(extra))
    await screen.findByRole('textbox', { name: 'Description' })
    return screen.queryByRole('textbox', { name: 'Summary' })
  }
  const box = () => screen.getByRole('textbox', { name: 'Summary' })

  it('draws it under the title as editable text, no button to open it, and saves what is typed on Enter', async () => {
    const onSummarize = vi.fn().mockResolvedValue(true)
    const edit = await writer({ summary: SUMMARY, onSummarize })
    expect(edit?.textContent).toBe(SUMMARY)
    expect(edit?.getAttribute('contenteditable')).toBe('true')
    expect(screen.queryByRole('button', { name: 'Edit summary' })).toBeNull()
    // Under the title and above the description, in reading order.
    const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(screen.getByRole('textbox', { name: 'Title' }), edit!)).toBe(true)
    expect(follows(edit!, screen.getByRole('textbox', { name: 'Description' }))).toBe(true)
    await rewrite(box(), 'The board keeps the order you left it in.')
    await press(box(), 'Enter')
    await waitFor(() => expect(onSummarize).toHaveBeenCalledWith('The board keeps the order you left it in.'))
  })

  /* jsdom draws no format toolbar, so these read what opens it: a selection rather than a caret. */
  const caretInDescription = async () => {
    const description = screen.getByRole('textbox', { name: 'Description' })
    await waitFor(() => expect(document.activeElement).toBe(description))
    const { selection } = (description as HTMLElement & { editor: Editor }).editor.state
    return selection.empty && selection.$from.parent.isTextblock
  }

  it('goes on from Enter into an empty description with a caret, not the whole of it selected', async () => {
    await writer({ summary: SUMMARY, description: '', onSummarize: vi.fn().mockResolvedValue(true) })
    await typeAtEnd(box(), '!')
    await press(box(), 'Enter')
    expect(await caretInDescription()).toBe(true)
  })
  it('saves on Escape and on leaving it, keeping what was typed', async () => {
    const onSummarize = vi.fn().mockResolvedValue(true)
    await writer({ summary: SUMMARY, onSummarize })
    await typeAtEnd(box(), ' Again.')
    await press(box(), 'Escape')
    await waitFor(() => expect(onSummarize).toHaveBeenCalledWith(`${SUMMARY} Again.`))
    expect(box().textContent).toBe(`${SUMMARY} Again.`)
    await typeAtEnd(box(), ' Once more.')
    await leave(box())
    await waitFor(() => expect(onSummarize).toHaveBeenLastCalledWith(`${SUMMARY} Again. Once more.`))
  })

  it('writes a change straight back to the old summary, before the page has caught up with the first save', async () => {
    // The page's summary stays SUMMARY: the store has not refreshed after the first save.
    let answer: (ok: true) => void = () => {}
    const onSummarize = vi
      .fn()
      .mockImplementationOnce(() => new Promise<true>((r) => (answer = r)))
      .mockResolvedValue(true)
    await writer({ summary: SUMMARY, onSummarize })
    await rewrite(box(), 'A first try.')
    await press(box(), 'Enter')
    await waitFor(() => expect(onSummarize).toHaveBeenCalledWith('A first try.'))
    // A person's order, held rather than left to timing: Enter takes the caret into the description on the next
    // frame, long before the relay answers, and only then does the first save settle. Left to timing, that frame
    // sometimes came after the answer, and the box then took the page's older summary as newer (CI, 5 Dec).
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Description' })))
    await act(async () => answer(true))
    await rewrite(box(), SUMMARY)
    await press(box(), 'Enter')
    await waitFor(() => expect(onSummarize).toHaveBeenLastCalledWith(SUMMARY))
  })

  it('offers "Add a summary" to someone who can edit, and nothing to someone who cannot', async () => {
    const edit = await writer({ onSummarize: vi.fn() })
    expect(edit?.textContent).toBe('')
    expect(screen.queryByText('Add a summary')).not.toBeNull()
    cleanup()
    render(view({ onSummarize: vi.fn(), readOnlyReason: 'Sign in to edit.' }))
    expect(screen.queryByText('Add a summary')).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Summary' })).toBeNull()
  })

  it('shows an archived issue’s summary as text, not something to edit', () => {
    render(view({ summary: SUMMARY, onSummarize: vi.fn(), lockedReason: 'Unarchive to edit' }))
    expect(screen.queryByText(SUMMARY)).not.toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Summary' })).toBeNull()
  })

  it('counts past 240 characters and saves all of it, refusing nothing; the count goes when you leave it', async () => {
    const onSummarize = vi.fn().mockResolvedValue(true)
    await writer({ summary: SUMMARY, onSummarize })
    const long = 'b'.repeat(300)
    await rewrite(box(), long)
    expect(screen.queryByText('300 characters. A summary reads best in one or two sentences, under 240.')).not.toBeNull()
    await press(box(), 'Enter')
    await waitFor(() => expect(onSummarize).toHaveBeenCalledWith(long))
    await leave(box())
    expect(screen.queryByText(/300 characters/)).toBeNull()
  })

  /* The page's own refusal path, `actInField`, runs for real: only the write's answer is made up. */
  const refusedBy = (write: () => Promise<WriteResult>) => () => actInField('Summary', write)
  const refuse = async (onSummarize: (value: string) => Promise<true | string>) => {
    await writer({ summary: SUMMARY, onSummarize })
    await rewrite(box(), 'A new summary the relay did not take.')
    await press(box(), 'Enter')
    // Enter moves into the description a frame later (the editor's focus waits for one): wait for it, or under
    // CI's load it lands after the test has clicked back into the summary, and saves the summary from under it.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Description' })))
  }

  it('keeps your text where you wrote it with the reason when the relay refuses it, until you change it', async () => {
    const write = vi.fn(async (): Promise<WriteResult> => ({ ok: false, reason: 'rate-limited: quota exceeded; retry in 14s' }))
    await refuse(refusedBy(write))
    await waitFor(() => expect(screen.queryByText('Summary not saved. Wait a moment, then try again. Your text is still here.')).not.toBeNull())
    expect(box().textContent).toBe('A new summary the relay did not take.')
    // Coming back and leaving tries again, and is refused again: the text and the reason stay.
    const tries = write.mock.calls.length
    await act(async () => box().focus())
    await leave(box())
    await waitFor(() => expect(write).toHaveBeenCalledTimes(tries + 1))
    expect(box().textContent).toBe('A new summary the relay did not take.')
    expect(screen.queryByText(/Summary not saved/)).not.toBeNull()
    // Changing it is a new attempt: the old reason goes.
    await typeAtEnd(box(), '!')
    expect(screen.queryByText(/Summary not saved/)).toBeNull()
  })

  it('says nothing about a refusal that arrives after you changed the text', async () => {
    let answer: (result: WriteResult) => void = () => {}
    await refuse(refusedBy(() => new Promise<WriteResult>((resolve) => (answer = resolve))))
    await typeAtEnd(box(), ' More.')
    await act(async () => answer({ ok: false, reason: 'rate-limited: quota exceeded; retry in 14s' }))
    expect(box().textContent).toBe('A new summary the relay did not take. More.')
    expect(screen.queryByText(/Summary not saved/)).toBeNull()
  })

  it('says the relay’s own words for a refusal, as one sentence', async () => {
    await refuse(refusedBy(async () => ({ ok: false, reason: 'restricted: not a channel member' })))
    await waitFor(() => expect(screen.queryByText('Summary not saved. restricted: not a channel member. Your text is still here.')).not.toBeNull())
    expect(box().textContent).toBe('A new summary the relay did not take.')
  })

  it('says a reason even when the relay gave none, or the write threw, and keeps your text', async () => {
    await refuse(refusedBy(async () => ({ ok: false, reason: '' })))
    await waitFor(() => expect(screen.queryByText('Summary not saved. Try again. Your text is still here.')).not.toBeNull())
    cleanup()
    await refuse(refusedBy(async () => {
      throw new Error('network down')
    }))
    await waitFor(() => expect(screen.queryByText('Summary not saved. network down. Your text is still here.')).not.toBeNull())
    expect(box().textContent).toBe('A new summary the relay did not take.')
  })

  it('clears it when emptied, and saves pasted line breaks as spaces', async () => {
    const onSummarize = vi.fn().mockResolvedValue(true)
    await writer({ summary: SUMMARY, onSummarize })
    await rewrite(box(), '')
    await userEvent.paste('Two\nlines')
    await press(box(), 'Enter')
    await waitFor(() => expect(onSummarize).toHaveBeenCalledWith('Two lines'))
    cleanup()
    await writer({ summary: SUMMARY, onSummarize })
    await rewrite(box(), '')
    await press(box(), 'Enter')
    await waitFor(() => expect(onSummarize).toHaveBeenLastCalledWith(''))
  })

  it('draws a project’s summary under its title, editable', async () => {
    render(projectView('overview', { header: { title: 'Relay Migration', summary: SUMMARY, onSummarize: vi.fn(), description: 'Move every Folder.', descriptionFormat: 'marker', archived: false, onRename: vi.fn(), onDescribe: vi.fn() } }))
    await screen.findByRole('textbox', { name: 'Description' })
    expect(screen.queryByRole('textbox', { name: 'Summary' })?.textContent).toBe(SUMMARY)
  })
})

/* No details column (ONE-6, step 4b): the fields are a row under the summary (where: LiveHeader.fields.test), the actions the header's ⋯. */
describe('the page without its details column (ONE-6, step 4b)', () => {
  it('has no details column: no "Opened by", no action buttons on the page, the actions in the header’s ⋯', () => {
    render(view({}))
    expect(screen.queryByText(/Opened by/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Delete issue|Archive issue/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'More actions' })).toBeInTheDocument()
  })

  // Changed on purpose (ONE-6, step 4d): an issue has no other tab now; a project's Issues tab is the one without them.
  it('draws the fields on Overview only', () => {
    render(projectView('issues'))
    expect(document.querySelector('[data-page-fields]')).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Status' })).toBeNull()
  })
})

describe("ProjectView, the Issues tab as the project's plan (ISSU-3)", () => {
  const row = (n: number, status: string) => ({ addr: `30851:a:${n}`, id: `${n}`, ref: `REL-${n}`, title: `Issue ${n}`, status, openedBy: {}, at: 1 })
  const milestones = ['Shared package', 'Ship reads it', 'Nothing yet'].map((name, i) => ({ id: `m${i + 1}`, number: i + 1, name, listed: true, prev: { listed: '', name: '', note: '', order: '' }, prevAt: 0 }))
  // The plan as interop's planOf groups it (its own tests hold the rule): 1 finished, 2 being built with its open
  // issues first, 3 empty, then No milestone.
  const [one, two, three, four, five] = [row(1, 'done'), row(2, 'in_progress'), row(3, 'todo'), row(4, 'done'), row(5, 'todo')]
  const placed: [ReturnType<typeof row>][] = [[one!], [four!], [three!], [two!], [five!]]
  const plan: PlanGroup<ReturnType<typeof row>>[] = [
    { milestone: milestones[0], issues: [one!], closed: 1, state: 'finished' },
    { milestone: milestones[1], issues: [two!, three!, four!], closed: 1, state: 'building' },
    { milestone: milestones[2], issues: [], closed: 0 },
    { issues: [five!], closed: 0 },
  ]
  const open = { header: { title: 'Relay Migration', description: '', descriptionFormat: 'marker' as const, archived: false, onRename: vi.fn(), onDescribe: vi.fn() } }
  const bars = () => [...document.querySelectorAll('tbody[data-milestone] tr:first-child')].map((tr) => tr.textContent)
  const titles = () => [...document.querySelectorAll('tbody[data-milestone] a')].map((a) => a.textContent)

  it('lists each milestone in order, the one being built marked, open issues first, No milestone last, a finished one folded', async () => {
    render(projectView('issues', { ...open, issues: placed.map(([r]) => r), plan, onAddIssueIn: vi.fn() }))
    const drawn = bars()
    expect(drawn.map((text) => text?.match(/^(\d\. [\w ]+?|No milestone)(?=Building|\d|$)/)?.[1])).toEqual(['1. Shared package', '2. Ship reads it', '3. Nothing yet', 'No milestone'])
    expect(screen.getAllByText('Building now')).toHaveLength(1)
    expect(drawn[1]).toContain('Building now')
    // Milestone 1 is finished and starts folded; 2 lists open issues in the order they were put in, then the done one.
    expect(titles()).toEqual(['Issue 2', 'Issue 3', 'Issue 4', 'Issue 5'])
    expect(screen.getByText('No issues yet.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /1\. Shared package/ }))
    expect(titles()).toContain('Issue 1')
    cleanup()
  })

  it('"+" on a bar asks for a new issue in that milestone, and none is offered where Add issue is not', async () => {
    const onAddIssueIn = vi.fn()
    const { unmount } = render(projectView('issues', { ...open, issues: placed.map(([r]) => r), plan, onAddIssueIn }))
    const plus = screen.getAllByRole('button', { name: 'New issue in this milestone' })
    expect(plus).toHaveLength(3)
    await userEvent.click(plus[1]!)
    expect(onAddIssueIn).toHaveBeenCalledWith('m2')
    unmount()
    // An archived project takes no issue: the same plan, with no "+".
    render(projectView('issues', { issues: placed.map(([r]) => r), plan, onAddIssueIn, onAddIssue: undefined }))
    expect(bars()).toHaveLength(4)
    expect(screen.queryByRole('button', { name: /New issue/ })).toBeNull()
    cleanup()
  })

  it('a project with no milestones lists its issues flat, and the Board is unchanged', () => {
    const { unmount } = render(projectView('issues', { ...open, issues: placed.map(([r]) => r) }))
    expect(document.querySelector('tbody[data-milestone]')).toBeNull()
    expect(screen.getByText('Issue 1')).toBeInTheDocument()
    unmount()
    render(projectView('issues', { ...open, issues: placed.map(([r]) => r), plan, view: 'board' }))
    expect(document.querySelector('tbody[data-milestone]')).toBeNull()
    cleanup()
  })
})

describe('ProjectView, Add issue by tab', () => {
  // Changed on purpose (Katerina, 1 December): what is written on the Journal is an update or a decision, never an issue.
  it('offers Add issue on Overview and Issues, and not on the Journal', () => {
    for (const tab of ['overview', 'issues'] as const) {
      const { unmount } = render(projectView(tab, { header: { title: 'Relay Migration', description: '', descriptionFormat: 'marker', archived: false, onRename: vi.fn(), onDescribe: vi.fn() } }))
      expect(screen.getByRole('button', { name: 'Add issue' })).toBeInTheDocument()
      unmount()
    }
    render(projectView('journal', { journal: <p>The Journal</p> }))
    expect(screen.getByText('The Journal')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add issue' })).toBeNull()
  })
})

describe("ProjectView, a private team's project header (PRI-17)", () => {
  const team = { id: 'e71604c9-2d4c-4a23-a651-10ee6468d05f', name: 'Leadership' }

  it.each([
    ['its Everyone project', 'Everyone'],
    ['its inside project', 'Leadership only'],
  ])('on %s, the chip says who reads it and opens the team', (_, readers) => {
    render(projectView('overview', { team, readers }))
    expect(screen.getByRole('link', { name: readers }).getAttribute('href')).toContain(team.id)
    expect(screen.queryByText('Leadership', { exact: true })).toBeNull()
  })

  it("on an open team's project, the chip names the team and opens it", () => {
    render(projectView('overview', { team }))
    expect(screen.getByRole('link', { name: 'Leadership' }).getAttribute('href')).toContain(team.id)
  })
})
