import { useState } from 'react'
import { ConfirmDialog, FormDialog } from '@estiva-app/ui'
import type { Milestone } from '@estiva-app/interop'
import { Field } from '@/components/ui/Field'
import { TextInput } from '@/components/ui/TextInput'
import { Textarea } from '@/components/ui/Textarea'

/*
  Adding, editing and removing a milestone from the project's Milestones section (ISSU-4), each in the kit's dialog:
  FormDialog for its name and note (as New project and New issue are), ConfirmDialog before a removal (as Delete is).
  A milestone has no page, so the dialog is where its note is written and read. Drawn from the approved prototype's
  stories 7–9 (concept/issues-by-milestone).
*/

const NOTE_MAX = 240

/** The Milestones section's "+", or a milestone's Edit…: its name and a short note of what a person can do when it lands. */
export function MilestoneDialog({ milestone, onSave, onClose }: { milestone?: Milestone; onSave: (name: string, note: string) => Promise<boolean>; onClose: () => void }) {
  const [name, setName] = useState(milestone?.name ?? '')
  const [note, setNote] = useState(milestone?.note ?? '')
  const tooLong = note.length > NOTE_MAX
  return (
    <FormDialog
      title={milestone ? 'Edit milestone' : 'New milestone'}
      submitLabel={milestone ? 'Save' : 'Add milestone'}
      busyLabel={milestone ? 'Saving…' : 'Adding…'}
      ready={name.trim().length > 0 && !tooLong}
      onSubmit={() => onSave(name.trim(), note.trim())}
      onClose={onClose}
    >
      <Field label="Name" required>
        <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Miky reads a project’s plan in Ship" autoFocus />
      </Field>
      <Field label="Note" helper={tooLong ? undefined : 'What a person can do when it lands.'} {...(tooLong ? { error: `${note.length - NOTE_MAX} characters too long.` } : {})}>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" className="h-[80px]" />
      </Field>
    </FormDialog>
  )
}

/** A milestone's Remove…: asked once, saying where its issues go. Nothing is lost: they are under No milestone after. */
export function RemoveMilestoneDialog({ title, issues, onRemove, onClose }: { title: string; issues: number; onRemove: () => Promise<boolean>; onClose: () => void }) {
  return (
    <ConfirmDialog title={`Remove “${title}”?`} confirmLabel="Remove" destructive onConfirm={onRemove} onClose={onClose}>
      {issues === 0 ? 'It has no issues.' : `${issues === 1 ? 'Its issue moves' : `Its ${issues} issues move`} to No milestone.`}
    </ConfirmDialog>
  )
}
