// @vitest-environment jsdom
/**
 * What you were typing when your sign-in ends is still there after the passkey
 * tap, not yet saved (AUT-4; Decided 17 Oct). Each test types, lets Estiva ID
 * refuse a renewal, then comes back as the tap does: a new page load, signed in
 * again as the same person.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import type { Editor } from '@tiptap/react'
import { beforeAll, beforeEach, expect, it, onTestFinished, vi } from 'vitest'

vi.mock('../config', () => ({
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-ship' },
  RELAY_URL: 'wss://estiva.estiva.app',
  workspaceLabel: () => 'estiva.estiva.app',
}))
vi.mock('@/api/blobs', () => ({ blobObjectUrl: vi.fn(async () => 'blob:fetched'), uploadAttachment: vi.fn() }))

const KEY = 'ship.estiva-id.token'
const PERSON = 'b3'.repeat(32)
const signIn = (pubkey = PERSON) =>
  localStorage.setItem(KEY, JSON.stringify({ accessToken: 'at', pubkey, expiresAt: Date.now() + 3_600_000, refreshToken: 'rt-1' }))

/* jsdom has no layout; ProseMirror asks for rects on every change (as LiveDescription.test). */
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {}
  const rects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList
  const empty = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
  for (const proto of [Element.prototype, Range.prototype] as { getClientRects?: unknown; getBoundingClientRect?: unknown }[]) {
    proto.getClientRects = rects
    proto.getBoundingClientRect = empty
  }
})

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.restoreAllMocks()
})

/** A page load: fresh modules, the app entered as whoever the store holds. */
async function load() {
  vi.resetModules()
  const id = await import('./estivaId')
  const stop = id.followOtherTabs()
  const { SessionGate } = await import('./SessionGate')
  const { LiveDescription } = await import('@/components/editing/LiveDescription')
  const { NewIssueDialog } = await import('@/components/NewIssueDialog')
  const { useReopenHeld, useHeldChoice } = await import('./heldTyping')
  const { ConversationBox } = await import('@/components/conversations/ConversationBox')
  return { id, stop, SessionGate, LiveDescription, NewIssueDialog, ConversationBox, useReopenHeld, useHeldChoice }
}

/** Estiva ID refuses the next renewal: the sign-in has ended. */
async function signInEnds(id: Awaited<ReturnType<typeof load>>['id']) {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) } as Response)
  await act(async () => void (await id.renew()))
  expect(screen.getByRole('button', { name: 'Continue with passkey' })).toBeTruthy()
}

type EditorBox = HTMLElement & { editor: Editor }
const description = async () => {
  const box = (await screen.findByRole('textbox', { name: 'Description' })) as EditorBox
  await waitFor(() => expect(box.editor.isInitialized).toBe(true))
  return box
}

it('keeps an issue description typed when the sign-in ends, and puts it back unsaved after the tap', async () => {
  signIn()
  const commit = vi.fn(async () => true)
  let page = await load()
  const issue = (p: typeof page) => (
    <p.SessionGate>
      <p.LiveDescription value="The plan" format="marker" onCommit={commit} holdKey="description:30851:x:issue" />
    </p.SessionGate>
  )
  render(issue(page))
  const box = await description()
  act(() => void box.editor.chain().focus('end').insertContent(' is to ship on Friday').run())

  await signInEnds(page.id)
  // Leaving the page did not try to save: that save would be refused with nothing on screen to say so.
  expect(commit).not.toHaveBeenCalled()

  page.stop()
  cleanup()
  signIn()
  page = await load()
  render(issue(page))
  expect((await description()).textContent).toContain('The plan is to ship on Friday')
  expect(commit).not.toHaveBeenCalled()
  page.stop()
})

/** A message, as `ThreadList`'s: Edit opens the box, and it opens again when it holds text. */
function MessageHarness({ p, onSubmit }: { p: Awaited<ReturnType<typeof load>>; onSubmit: () => Promise<true | string> }) {
  const [editing, setEditing] = useState(false)
  p.useReopenHeld('edit:m1', () => setEditing(true))
  return editing ? (
    <p.ConversationBox kind="edit" editing={{ body: 'See you at 10', holdKey: 'edit:m1', onCancel: () => setEditing(false) }} onSend={onSubmit} />
  ) : (
    <button onClick={() => setEditing(true)}>Edit message</button>
  )
}

it('keeps a message being edited open through the passkey trip, with the new words, not yet saved', async () => {
  signIn()
  const onSubmit = vi.fn(async (): Promise<true | string> => true)
  let page = await load()
  const thread = (p: typeof page) => (
    <p.SessionGate>
      <MessageHarness p={p} onSubmit={onSubmit} />
    </p.SessionGate>
  )
  render(thread(page))
  fireEvent.click(screen.getByRole('button', { name: 'Edit message' }))
  const box = (await screen.findByRole('textbox', { name: 'Edit message' })) as EditorBox
  await waitFor(() => expect(box.editor.isInitialized).toBe(true))
  act(() => void box.editor.chain().focus('end').insertContent(':30').run())

  await signInEnds(page.id)

  page.stop()
  cleanup()
  signIn()
  page = await load()
  render(thread(page))
  expect((await screen.findByRole('textbox', { name: 'Edit message' })).textContent).toContain('See you at 10:30')
  expect(onSubmit).not.toHaveBeenCalled()
  page.stop()
})

/** The page that owns the dialog, as `IssuesPage` does: a button, and the dialog opened again when it holds text. */
function IssuesHarness({ p }: { p: Awaited<ReturnType<typeof load>> }) {
  const [adding, setAdding] = useState(false)
  p.useReopenHeld('new-issue', () => setAdding(true))
  return (
    <>
      <button onClick={() => setAdding(true)}>New issue</button>
      {adding && (
        <p.NewIssueDialog
          projects={[{ value: '30850:x:login', label: 'Login' }]}
          holdKey="new-issue"
          onClose={() => setAdding(false)}
          onCreate={create}
        />
      )}
    </>
  )
}
const create = vi.fn(async () => true)

it('keeps a New issue dialog open through the passkey trip, with what was typed in it, not yet created', async () => {
  signIn()
  let page = await load()
  render(
    <page.SessionGate>
      <IssuesHarness p={page} />
    </page.SessionGate>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'New issue' }))
  fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), { target: { value: 'Sign-in keeps my text' } })
  fireEvent.change(screen.getByRole('textbox', { name: /Description/ }), { target: { value: 'Seen on 18 Aug' } })

  await signInEnds(page.id)

  page.stop()
  cleanup()
  signIn()
  page = await load()
  render(
    <page.SessionGate>
      <IssuesHarness p={page} />
    </page.SessionGate>,
  )
  expect(((await screen.findByRole('textbox', { name: /Title/ })) as HTMLInputElement).value).toBe('Sign-in keeps my text')
  expect((screen.getByRole('textbox', { name: /Description/ }) as HTMLTextAreaElement).value).toBe('Seen on 18 Aug')
  expect(create).not.toHaveBeenCalled()
  page.stop()
})

/** A project's plan, as `ProjectPage` wires it (ISSU-3): "+" on milestone m2 opens New issue filed there. */
function PlanHarness({ p, filed }: { p: Awaited<ReturnType<typeof load>>; filed: (milestone: string) => void }) {
  const [adding, setAdding] = useState(false)
  const into = p.useHeldChoice('new-issue-in:p', adding)
  p.useReopenHeld('new-issue:p', () => {
    into.restore()
    setAdding(true)
  })
  return (
    <>
      <button onClick={() => (into.set('m2'), setAdding(true))}>New issue in this milestone</button>
      {adding && (
        <p.NewIssueDialog
          projects={[{ value: '30850:x:p', label: 'Plan' }]}
          holdKey="new-issue:p"
          onClose={() => (into.set(''), setAdding(false))}
          onCreate={() => (filed(into.value), true)}
        />
      )}
    </>
  )
}

it('keeps a New issue opened by "+" on a milestone filing into that milestone after the passkey trip', async () => {
  signIn()
  const filed = vi.fn()
  let page = await load()
  const plan = (p: typeof page) => (
    <p.SessionGate>
      <PlanHarness p={p} filed={filed} />
    </p.SessionGate>
  )
  render(plan(page))
  fireEvent.click(screen.getByRole('button', { name: 'New issue in this milestone' }))
  fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), { target: { value: 'Placed in two' } })

  await signInEnds(page.id)

  page.stop()
  cleanup()
  signIn()
  page = await load()
  render(plan(page))
  expect(((await screen.findByRole('textbox', { name: /Title/ })) as HTMLInputElement).value).toBe('Placed in two')
  fireEvent.click(screen.getByRole('button', { name: 'Create issue' }))
  await waitFor(() => expect(filed).toHaveBeenCalledWith('m2'))
  page.stop()
})

it('does not open the New issue dialog by itself again once it was walked away from after the tap', async () => {
  signIn()
  let page = await load()
  const issues = (p: typeof page) => (
    <p.SessionGate>
      <IssuesHarness p={p} />
    </p.SessionGate>
  )
  render(issues(page))
  fireEvent.click(screen.getByRole('button', { name: 'New issue' }))
  fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), { target: { value: 'Half a thought' } })
  await signInEnds(page.id)

  page.stop()
  cleanup()
  signIn()
  page = await load()
  render(issues(page))
  expect(await screen.findByRole('textbox', { name: /Title/ })).toBeTruthy()
  // Off to another page by the sidebar: the dialog goes with the page, not by Cancel.
  page.stop()
  cleanup()

  page = await load()
  render(issues(page))
  expect(screen.queryByRole('textbox', { name: /Title/ })).toBeNull()
  page.stop()
})

it('keeps nothing on the device when another tab signs out: that is a sign-out, not an ending', async () => {
  signIn()
  let page = await load()
  render(
    <page.SessionGate>
      <IssuesHarness p={page} />
    </page.SessionGate>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'New issue' }))
  fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), { target: { value: 'Private plans' } })
  // What Sign out in the other tab leaves: its moment, then no token.
  localStorage.setItem('ship.estiva-id.signed-out', String(Date.now()))
  localStorage.removeItem(KEY)
  act(() => void window.dispatchEvent(new StorageEvent('storage', { key: KEY, storageArea: localStorage })))
  expect(screen.getByRole('button', { name: 'Continue with passkey' })).toBeTruthy()
  expect(Object.keys(localStorage).join(' ')).not.toContain('Private plans')
  expect(JSON.stringify({ ...localStorage })).not.toContain('Private plans')

  page.stop()
  cleanup()
  signIn()
  page = await load()
  render(
    <page.SessionGate>
      <IssuesHarness p={page} />
    </page.SessionGate>,
  )
  expect(screen.queryByRole('textbox', { name: /Title/ })).toBeNull()
  page.stop()
})

it('keeps nothing on the device when a tab the browser put to sleep hears of the sign-out a minute later', async () => {
  signIn()
  const page = await load()
  render(
    <page.SessionGate>
      <IssuesHarness p={page} />
    </page.SessionGate>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'New issue' }))
  fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), { target: { value: 'Private plans' } })
  // What Sign out in the other tab leaves: its moment, then no token.
  localStorage.setItem('ship.estiva-id.signed-out', String(Date.now()))
  localStorage.removeItem(KEY)
  onTestFinished(() => void vi.useRealTimers())
  vi.setSystemTime(Date.now() + 60_000)
  act(() => void window.dispatchEvent(new StorageEvent('storage', { key: KEY, storageArea: localStorage })))
  expect(screen.getByRole('button', { name: 'Continue with passkey' })).toBeTruthy()
  expect(Object.keys(localStorage).join(' ')).not.toContain('Private plans')
  expect(JSON.stringify({ ...localStorage })).not.toContain('Private plans')

  page.stop()
})

it('keeps nothing on the device when the sign-in ends after a sign-out with no network, which only the note told of', async () => {
  signIn()
  const page = await load()
  render(
    <page.SessionGate>
      <IssuesHarness p={page} />
    </page.SessionGate>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'New issue' }))
  fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), { target: { value: 'Private plans' } })
  onTestFinished(() => void (document.cookie = 'estiva_signed_out=; Max-Age=0; Path=/'))
  document.cookie = `estiva_signed_out=${Date.now()}.unheard; Path=/`
  await signInEnds(page.id)
  expect(JSON.stringify({ ...localStorage })).not.toContain('Private plans')
  page.stop()
})

it('keeps what was typed here when the sign-in ends in another tab, whose renewal Estiva ID refused', async () => {
  signIn()
  let page = await load()
  const issues = (p: typeof page) => (
    <p.SessionGate>
      <IssuesHarness p={p} />
    </p.SessionGate>
  )
  render(issues(page))
  fireEvent.click(screen.getByRole('button', { name: 'New issue' }))
  fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), { target: { value: 'Typed in the other tab' } })
  // The other tab renewed under the lock and was refused: the package cleared the shared token, and nothing else.
  localStorage.removeItem(KEY)
  act(() => void window.dispatchEvent(new StorageEvent('storage', { key: KEY, storageArea: localStorage })))
  expect(screen.getByText('Your Estiva ID session ended. Continue with your passkey.')).toBeTruthy()

  page.stop()
  cleanup()
  signIn()
  page = await load()
  render(issues(page))
  expect(((await screen.findByRole('textbox', { name: /Title/ })) as HTMLInputElement).value).toBe('Typed in the other tab')
  page.stop()
})

it('removes what one person held once somebody else signs in on this device', async () => {
  signIn()
  let page = await load()
  render(
    <page.SessionGate>
      <IssuesHarness p={page} />
    </page.SessionGate>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'New issue' }))
  fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), { target: { value: 'Not for the next person' } })
  await signInEnds(page.id)
  expect(JSON.stringify({ ...localStorage })).toContain('Not for the next person')

  page.stop()
  cleanup()
  signIn('c4'.repeat(32))
  page = await load()
  expect(JSON.stringify({ ...localStorage })).not.toContain('Not for the next person')
  page.stop()
})

it('gives what was typed back only to the person who typed it', async () => {
  signIn()
  let page = await load()
  render(
    <page.SessionGate>
      <IssuesHarness p={page} />
    </page.SessionGate>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'New issue' }))
  fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), { target: { value: 'Mine only' } })
  await signInEnds(page.id)

  page.stop()
  cleanup()
  signIn('c4'.repeat(32))
  page = await load()
  render(
    <page.SessionGate>
      <IssuesHarness p={page} />
    </page.SessionGate>,
  )
  expect(screen.queryByRole('textbox', { name: /Title/ })).toBeNull()
  page.stop()
})
