import { useState } from 'react'
import { FormDialog, RadioGroup } from '@estiva-app/ui'
import { Field } from '@/components/ui/Field'
import { TextInput } from '@/components/ui/TextInput'

/** Open or private: what `kind:9007`'s `visibility` says for a new team. */
export type TeamVisibility = 'open' | 'private'

/**
 * "New team" from the sidebar (FOL-8): its name, and who can see it, Peek's `CreateFolderDialog` word for word where
 * the words apply. Open is already chosen; Private gives the team a front everyone reads beside its members-only inside,
 * which the relay mints (PRI-5). No line explaining the dialog (PRI-1: no explaining lines in create dialogs).
 *
 * It is made top-level, so it shows in everyone's sidebar at once, beside the teams; a private one with its lock.
 */
export interface NewFolderDialogProps {
  /**
   * The team's name today: the dialog renames it instead — "Rename team", Rename, the field filled — from a team page's
   * ⋮ (D6), word for word Peek's `CreateFolderDialog` in its rename. A rename to the name it already has is not offered.
   */
  rename?: string
  onClose: () => void
  /** Resolve `false` to keep the dialog open (the caller has said why). A rename passes no `visibility`. */
  onCreate: (name: string, visibility?: TeamVisibility) => Promise<boolean>
}

export function NewFolderDialog({ rename, onClose, onCreate }: NewFolderDialogProps) {
  const [name, setName] = useState(rename ?? '')
  const [visibility, setVisibility] = useState<TeamVisibility>('open')
  const trimmed = name.trim()
  // A rename to the name it already has would write and change nothing.
  const unchanged = rename !== undefined && trimmed === rename.trim()

  return (
    // The kit's FormDialog owns the send: its busy words, everything waiting, closing once it went through.
    <FormDialog
      title={rename !== undefined ? 'Rename team' : 'New team'}
      submitLabel={rename !== undefined ? 'Rename' : 'Create team'}
      busyLabel={rename !== undefined ? 'Renaming…' : 'Creating…'}
      ready={trimmed !== '' && !unchanged}
      onSubmit={() => (rename !== undefined ? onCreate(trimmed) : onCreate(trimmed, visibility))}
      onClose={onClose}
    >
      <Field label="Team name">
        <TextInput value={name} onChange={(event) => setName(event.target.value)} placeholder="What is it for?" autoFocus />
      </Field>
      {/*
        Who can see a new team: Open, already chosen, or Private (PRI-1's prototype, approved 7 December). A team never
        changes between the two (SPEC §3.3, visibility-kept), so a rename does not ask.

        why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-team-has-a-front-room-and-an-inside-room.md
        why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-teams-id-is-its-inside-room.md
      */}
      {rename === undefined && (
        <Field label="Who can see it">
          <RadioGroup value={visibility} onChange={setVisibility} options={TEAM_VISIBILITY} />
        </Field>
      )}
    </FormDialog>
  )
}

const TEAM_VISIBILITY = [
  { value: 'open', label: 'Open', description: 'Anyone can join.' },
  { value: 'private', label: 'Private', description: 'Only members see inside.' },
] as const satisfies readonly { value: TeamVisibility; label: string; description: string }[]
