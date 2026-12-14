/**
 * Members — the pill and the dialog on an issue or project page (SHI-31).
 *
 * What is pinned: nothing is drawn before the first read; "You" leads the
 * roster; somebody with a part who left is still listed, "· not following";
 * Join for a non-member and Leave for a member, each sending the right value
 * once; "Add members" only for a member; no control where membership cannot
 * change.
 */
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Members, type MembersProps } from './Members'

const ME = 'c'.repeat(64)
const ANA = 'a'.repeat(64)
const RAVI = 'b'.repeat(64)

const fixture = (props: Partial<MembersProps> = {}) => (
  <Members
    members={new Map([[ME, {}], [ANA, {}]])}
    me={ME}
    people={[{ value: ANA, name: 'Ana Duarte' }, { value: RAVI, name: 'Ravi Mehta' }, { value: ME, name: 'Miky' }]}
    nameOf={(pubkey) => pubkey.slice(0, 8)}
    personOf={() => ({})}
    standing={(pubkey) => pubkey}
    roles={[{ pubkey: ANA, role: 'Author' }]}
    onSetMine={vi.fn(async () => true)}
    onAdd={vi.fn(async () => true)}
    {...props}
  />
)

const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: /members?$/ }))
  return screen.findByRole('dialog', { name: /Members/ })
}

describe('Members', () => {
  it('draws nothing until membership has been read', () => {
    const { container } = render(fixture({ members: undefined }))
    expect(container.textContent).toBe('')
  })

  it('counts the members on the pill and lists You first, with their part', async () => {
    const user = userEvent.setup()
    render(fixture())
    expect(screen.getByRole('button', { name: '2 members' })).toBeTruthy()
    const dialog = await open(user)
    const text = dialog.textContent ?? ''
    expect(text.indexOf('You')).toBeLessThan(text.indexOf('Ana Duarte'))
    expect(text).toContain('Author')
  })

  it('keeps somebody with a part who left, saying they are not following', async () => {
    const user = userEvent.setup()
    render(fixture({ roles: [{ pubkey: RAVI, role: 'Assignee' }] }))
    expect(within(await open(user)).getByText('Assignee · not following')).toBeTruthy()
  })

  it('draws no row for an agent that holds a part: its person stands for it (NOA-4)', async () => {
    const user = userEvent.setup()
    const CLAUDE = 'd'.repeat(64)
    render(fixture({ roles: [{ pubkey: CLAUDE, role: 'Assignee' }], standing: (k) => (k === CLAUDE ? ME : k), nameOf: (k) => (k === CLAUDE ? 'Claude (steered by Miky)' : k.slice(0, 8)) }))
    const dialog = await open(user)
    expect(dialog.textContent).not.toContain('Claude')
    expect(dialog.textContent).not.toContain('not following')
  })

  it("lists and counts people only, when a member list still holds a person's agent or a bot nobody owns (NOA-6)", async () => {
    const user = userEvent.setup()
    const CLAUDE = 'd'.repeat(64)
    const SERVICE = 'e'.repeat(64)
    const names: Record<string, string> = { [CLAUDE]: 'Claude (steered by Miky)', [SERVICE]: 'Importer' }
    render(
      fixture({
        members: new Map([[ME, {}], [ANA, {}], [CLAUDE, {}], [SERVICE, {}]]),
        people: [{ value: ANA, name: 'Ana Duarte' }, { value: RAVI, name: 'Ravi Mehta' }, { value: ME, name: 'Miky' }, { value: CLAUDE, name: names[CLAUDE] }, { value: SERVICE, name: names[SERVICE] }],
        nameOf: (k) => names[k] ?? k.slice(0, 8),
        standing: (k) => (k === CLAUDE ? ME : k === SERVICE ? null : k),
      }),
    )
    // The pill counts the two people, and draws no agent's face.
    const pill = screen.getByRole('button', { name: '2 members' })
    expect(within(pill).queryByRole('img', { name: names[CLAUDE] })).toBeNull()
    expect(within(pill).queryByRole('img', { name: names[SERVICE] })).toBeNull()
    const dialog = await open(user)
    expect(dialog.textContent).not.toContain('Claude')
    expect(dialog.textContent).not.toContain('Importer')
    // Nor are they offered under Add members.
    await user.click(within(dialog).getByRole('button', { name: 'Add members' }))
    await user.type(await screen.findByRole('combobox'), 'Claude')
    expect(screen.queryByRole('option', { name: /Claude/ })).toBeNull()
  })

  it('offers somebody with a part who left under Add members, to be added back', async () => {
    const user = userEvent.setup()
    const onAdd = vi.fn(async () => true)
    render(fixture({ roles: [{ pubkey: RAVI, role: 'Assignee' }], onAdd }))
    await open(user)
    await user.click(screen.getByRole('button', { name: 'Add members' }))
    await user.type(await screen.findByRole('combobox'), 'Ravi')
    await user.click(await screen.findByRole('option', { name: /Ravi Mehta/ }))
    await user.click(screen.getByRole('button', { name: 'Invite' }))
    expect(onAdd).toHaveBeenCalledExactlyOnceWith([RAVI])
  })

  it("leaves a person's agent out of Add members, since the relay never takes it as a member (CLAU-7)", async () => {
    const user = userEvent.setup()
    const AGENT = 'd'.repeat(64)
    render(fixture({ people: [{ value: ANA, name: 'Ana Duarte' }, { value: RAVI, name: 'Ravi Mehta' }, { value: AGENT, name: 'Claude', bot: true }, { value: ME, name: 'Miky' }], standing: (k) => (k === AGENT ? ME : k) }))
    await open(user)
    await user.click(screen.getByRole('button', { name: 'Add members' }))
    // "a" is in both names, so both would be offered if the agent were.
    await user.type(await screen.findByRole('combobox'), 'a')
    expect(await screen.findByRole('option', { name: /Ravi Mehta/ })).toBeTruthy()
    expect(screen.queryByRole('option', { name: /Claude/ })).toBeNull()
  })

  it('offers Leave to a member and sends false, once', async () => {
    const user = userEvent.setup()
    const onSetMine = vi.fn(async () => true)
    render(fixture({ onSetMine }))
    await open(user)
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    expect(onSetMine).toHaveBeenCalledExactlyOnceWith(false)
    expect(screen.getByRole('button', { name: 'Add members' })).toBeTruthy()
  })

  it('offers Join to a non-member and sends true, with nothing to add yet', async () => {
    const user = userEvent.setup()
    const onSetMine = vi.fn(async () => true)
    render(fixture({ members: new Map([[ANA, {}]]), onSetMine }))
    await open(user)
    await user.click(screen.getByRole('button', { name: 'Join' }))
    expect(onSetMine).toHaveBeenCalledExactlyOnceWith(true)
    expect(screen.queryByRole('button', { name: 'Add members' })).toBeNull()
  })

  it('offers no Join, Leave or Add where membership cannot change', async () => {
    const user = userEvent.setup()
    render(fixture({ readOnlyReason: 'Signed out' }))
    await open(user)
    expect(screen.queryByRole('button', { name: /^(Join|Leave|Add members)$/ })).toBeNull()
  })
})
