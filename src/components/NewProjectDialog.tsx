import { useState } from 'react'
import { FormDialog, RadioGroup } from '@estiva-app/ui'
import { Field } from '@/components/ui/Field'
import { Select } from '@/components/ui/Select'
import { TextInput } from '@/components/ui/TextInput'
import { Textarea } from '@/components/ui/Textarea'
import { heldFields, releaseHeld, useHeldTyping } from '@/auth/heldTyping'
import { summaryText } from '@/nostr/summary'
import { SummaryField } from './SummaryField'

/**
 * Production's "New project" form (apps/ship/views/projects.ts) in the kit's
 * FormDialog: a title, an optional description, and the team it is filed
 * into (FOL-2, SPEC §6.7). A project no longer gets a Folder of its own or
 * pairs with a pasted one: its issues and conversation live in the team's.
 *
 * **The team is required and starts unchosen.** A default would be a guess,
 * and a project filed into the wrong team is listed there for everyone. On a
 * team's own Projects it is no guess, so it starts on that team (SHIPS-5).
 *
 * **The key is prefilled and editable** (SHI-4, Miky 2026-10-13): it follows
 * the title — the shortest free 3–6 letters — until the person types their
 * own, and one another project holds is refused here, before anything is
 * published. It is fixed once the project exists.
 *
 * **In a private team it asks who can see it** (PRI-7, PRI-1's story "Choosing who reads a new project"): the team's
 * members only, already chosen, or Everyone, which stores it on the team's front. It stays where it is made. No line
 * explains a field (PRI-1: no explaining lines in create dialogs).
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-team-has-a-front-room-and-an-inside-room.md
 */
export interface NewProjectTeam {
  id: string
  name: string
  /** From the Folder read — whether the team lists by state, which the listing command needs. */
  hasState: boolean
  /** A private team: the dialog asks who can see the project. */
  private?: boolean
  /** A private team's front, where a project everyone sees is stored. */
  front?: string
}

/** Who can see a project in a private team: its members, or everyone in the company. */
type Readers = 'team' | 'everyone'

export interface NewProjectDraft {
  title: string
  /** Optional; empty creates the project with no summary (no root tag). */
  summary: string
  description: string
  key: string
  team: { folder: string; hasState: boolean }
}

export interface NewProjectDialogProps {
  /** The teams a project can be filed into (`topLevelFolders`); `undefined` while they are read. */
  teams: NewProjectTeam[] | undefined
  /** The team it starts on: the one whose Projects it was opened from. */
  team?: string
  /** The name it starts with: the one Claude suggested for a follow-up project (SCO-7, story 7b). */
  title?: string
  /** The shortest free key for a title (`suggestKey` over what is visible). */
  suggestKey: (title: string) => string
  /** Why a key cannot be used, or undefined when it can (`keyProblem`). */
  keyProblem: (key: string) => string | undefined
  onClose: () => void
  /** Resolve `false` to keep the dialog open (the caller has said why). */
  onCreate: (draft: NewProjectDraft) => Promise<boolean | void> | boolean | void
  /** Where its unsaved fields are held when the sign-in ends while it is open (AUT-4); the page reopens it from there. */
  holdKey?: string
}

/** What a New project dialog holds through the passkey trip (AUT-4). */
interface HeldProject {
  title: string
  summary: string
  description: string
  typedKey: string
  teamId: string
  readers?: Readers
}

export function NewProjectDialog({ teams, team: startTeam, title: startTitle, suggestKey, keyProblem, onClose, onCreate, holdKey }: NewProjectDialogProps) {
  // What was typed here when the sign-in last ended, back after the passkey tap (AUT-4).
  const [held] = useState(() => heldFields<HeldProject>(holdKey))
  const [title, setTitle] = useState(held?.title ?? startTitle ?? '')
  const [summary, setSummary] = useState(held?.summary ?? '')
  const [description, setDescription] = useState(held?.description ?? '')
  // Undefined until the person types one: until then the key follows the title.
  const [typedKey, setTypedKey] = useState<string | undefined>(held?.typedKey)
  const [teamId, setTeamId] = useState(held?.teamId ?? startTeam ?? '')
  const [readers, setReaders] = useState<Readers>(held?.readers ?? 'team')

  useHeldTyping(holdKey, () =>
    title.trim() || summary.trim() || description.trim() || typedKey ? JSON.stringify({ title, summary, description, typedKey, teamId, readers }) : undefined,
  )
  const close = () => {
    if (holdKey) releaseHeld(holdKey)
    onClose()
  }
  const team = teams?.find((candidate) => candidate.id === teamId)
  const key = typedKey ?? (title.trim() ? suggestKey(title) : '')
  const problem = key ? keyProblem(key) : undefined
  const canSubmit = title.trim().length > 0 && key.length > 0 && !problem && team !== undefined
  // A private team whose front is not read offers no Everyone, rather than filing it inside under that word.
  const asks = !!team?.private && !!team.front
  const folder = !team ? undefined : asks && readers === 'everyone' ? team.front! : team.id

  return (
    // The kit's FormDialog owns the send: everything waits, a refusal keeps it open, a create closes it.
    <FormDialog
      title="New project"
      submitLabel="Create project"
      ready={canSubmit}
      onSubmit={() => team && folder !== undefined && onCreate({ title: title.trim(), summary: summaryText(summary), description: description.trim(), key, team: { folder, hasState: team.hasState } })}
      onClose={close}
    >
      <Field label="Title" required>
        <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New project title" autoFocus />
      </Field>
      <SummaryField value={summary} onChange={setSummary} />
      <Field label="Key" required helper={problem ? undefined : `Its issues are ${key || 'KEY'}-1, ${key || 'KEY'}-2, …`} error={problem}>
        <TextInput
          value={key}
          onChange={(e) => setTypedKey(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6))}
          placeholder="ABC"
        />
      </Field>
      <Field label="Description">
        <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" className="h-[80px]" />
      </Field>
      <Field
        label="Team"
        required
        helper={teams?.length === 0 ? 'No teams to file into — the server did not answer, or there are none yet.' : undefined}
      >
        <Select
          value={teamId}
          onChange={setTeamId}
          options={(teams ?? []).map((candidate) => ({ value: candidate.id, label: candidate.name }))}
          placeholder="Choose a team"
          disabled={!teams?.length}
          disabledReason={teams === undefined ? 'Reading the teams…' : teams.length === 0 ? 'No teams to file into' : undefined}
        />
      </Field>
      {asks && team && (
        <Field label="Who can see it">
          <RadioGroup value={readers} onChange={setReaders} options={readersChoices(team.name)} />
        </Field>
      )}
    </FormDialog>
  )
}

/** PRI-1's words: the team's members only, already chosen, or Everyone. */
const readersChoices = (team: string): { value: Readers; label: string; description: string }[] => [
  { value: 'team', label: `${team} only`, description: 'Only members see it.' },
  { value: 'everyone', label: 'Everyone', description: 'Anyone can see it and comment.' },
]
