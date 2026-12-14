import { useState } from 'react'
import type { PersonOf } from '@estiva-app/conversation'
import { MembersDialog, MembersPill, type MembersDialogCandidate, type MembersDialogMember } from '@estiva-app/ui'
import type { WorkspacePerson } from './PageFields'

/** How many faces the pill draws; the count says the rest. */
const PILL_FACES = 3

export interface MembersProps {
  /** The file's members by key (SPEC §11.8). `undefined` until the first read: nothing is drawn rather than a wrong count. */
  members: ReadonlyMap<string, unknown> | undefined
  /** The viewer's key. */
  me: string
  /** Names and faces by key — the workspace's people, who are also who "Add members" offers. */
  people: WorkspacePerson[]
  /** A key's name when it is not among `people`. */
  nameOf: (pubkey: string) => string
  /** A key's face when it is not among `people`. */
  personOf: (pubkey: string) => { picture?: string }
  /** Whom a key stands for (the directory's `standing`): only a key that stands for itself is a person, listed or offered. */
  standing: PersonOf
  /** Who holds a part in the file — "Assignee", "Author", "Lead" — drawn as the row's second line, and listed "· not following" once they have left. */
  roles: { pubkey: string; role: string }[]
  /** One line under the roster. */
  note?: string
  /** Why the viewer cannot change membership here: no Join, Leave or Add is offered. */
  readOnlyReason?: string
  /** Join (`true`) or leave (`false`). Resolves `true` once the relay has taken it. */
  onSetMine: (member: boolean) => Promise<boolean>
  /** Add these people. Resolves `true` once the relay has taken every one. */
  onAdd: (pubkeys: string[]) => Promise<boolean>
}

/**
 * Who is in an issue or a project: the members pill for the page's header, and
 * the Members dialog it opens, with Join or Leave for the viewer and "Add
 * members" (SHI-31; the old Peek design, Miky 2026-10-06). Ship's part is which
 * people, what their second line says, and the writes.
 */
export function Members({ members, me, people, nameOf, personOf, standing, roles, note, readOnlyReason, onSetMine, onAdd }: MembersProps) {
  const [open, setOpen] = useState(false)
  if (!members) return null

  const byKey = new Map(people.map((p) => [p.value, p]))
  const person = (pubkey: string): WorkspacePerson => byKey.get(pubkey) ?? { value: pubkey, name: nameOf(pubkey), picture: personOf(pubkey).picture }
  // A person's agent, and an agent nobody owns, is never a row, a face or someone to add: its person stands for it (NOA-4, NOA-6).
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-persons-agent-is-with-them-wherever-they-are-and-is-never-a-member-beside-them.md
  const isPerson = (pubkey: string) => standing(pubkey) === pubkey
  const rolesOf = (pubkey: string) => roles.filter((r) => r.pubkey === pubkey).map((r) => r.role)
  const named = (pubkey: string) => (pubkey === me ? 'You' : person(pubkey).name)

  // You first, then by name; then whoever holds a part but has left, so a missed comment has its reason on screen.
  // The shared fold already counts an agent's acts for its person; a key it still lists that is no person is not drawn.
  const keys = [...members.keys()].filter(isPerson).sort((a, b) => Number(b === me) - Number(a === me) || named(a).localeCompare(named(b)))
  const left = [...new Set(roles.map((r) => r.pubkey))].filter((pubkey) => !members.has(pubkey) && isPerson(pubkey)).sort((a, b) => named(a).localeCompare(named(b)))
  const rows: MembersDialogMember[] = [
    ...keys.map((pubkey) => ({ id: pubkey, name: named(pubkey), picture: person(pubkey).picture, caption: rolesOf(pubkey).join(' · ') || undefined })),
    // Their own id, so the picker (which leaves out rows by id) still offers them: anyone may add back somebody who left (Miky, 2026-10-07).
    ...left.map((pubkey) => ({ id: `left:${pubkey}`, name: named(pubkey), picture: person(pubkey).picture, caption: `${rolesOf(pubkey).join(' · ')} · not following` })),
  ]
  // People only, and the relay refuses an agent's Add (Miky, CLAU-7).
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/naming-a-persons-agent-places-its-person.md
  const candidates: MembersDialogCandidate[] = people.filter((p) => isPerson(p.value)).map((p) => ({ id: p.value, label: p.value === me ? 'You' : p.name, picture: p.picture }))
  const isMember = members.has(me)
  const canChange = !readOnlyReason

  return (
    <>
      <MembersPill
        members={keys.slice(0, PILL_FACES).map((pubkey) => ({ name: named(pubkey), picture: person(pubkey).picture }))}
        count={keys.length}
        onClick={() => setOpen(true)}
      />
      {open && (
        <MembersDialog
          members={rows}
          count={keys.length}
          self={canChange ? { action: isMember ? 'leave' : 'join', onToggle: () => onSetMine(!isMember), id: me } : undefined}
          candidates={candidates}
          onAdd={canChange && isMember ? async (chosen) => onAdd(chosen.map((c) => c.id)) : undefined}
          note={note}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
