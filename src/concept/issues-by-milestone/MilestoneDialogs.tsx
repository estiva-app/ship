import { useState } from 'react'
import { ConfirmDialog, FormDialog } from '@estiva-app/ui'
import { Field } from '@/components/ui/Field'
import { TextInput } from '@/components/ui/TextInput'
import { Textarea } from '@/components/ui/Textarea'
import type { Milestone } from './fixtures'

/*
  CONCEPT — adding, editing and removing a milestone, each in the kit's dialog: FormDialog for its name and note
  (as New project and New issue are), ConfirmDialog before a removal (as Delete is). A milestone has no page, so the
  dialog is where its note is written and read.
*/

const NOTE_MAX = 240

/** New milestone, or Edit… from its ⋯: its name and a short note of what a person can do when it lands. */
export function MilestoneDialog({ milestone, onSave, onClose }: { milestone?: Milestone; onSave: (name: string, note: string) => void; onClose: () => void }) {
  const [name, setName] = useState(milestone?.name ?? '')
  const [note, setNote] = useState(milestone?.note ?? '')
  return (
    <FormDialog
      title={milestone ? 'Edit milestone' : 'New milestone'}
      submitLabel={milestone ? 'Save' : 'Add milestone'}
      ready={name.trim().length > 0 && note.length <= NOTE_MAX}
      onSubmit={() => onSave(name.trim(), note.trim())}
      onClose={onClose}
    >
      <Field label="Name" required>
        <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Miky reads a project’s plan in Ship" autoFocus />
      </Field>
      <Field label="Note" helper={note.length > NOTE_MAX ? undefined : 'What a person can do when it lands.'} {...(note.length > NOTE_MAX ? { error: `${note.length - NOTE_MAX} characters too long.` } : {})}>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" className="h-[80px]" />
      </Field>
    </FormDialog>
  )
}

/** Remove…: said once before it happens, with where its issues go (Decided, 7 Dec). Nothing is lost. */
export function RemoveMilestoneDialog({ title, issues, onRemove, onClose }: { title: string; issues: number; onRemove: () => void; onClose: () => void }) {
  return (
    <ConfirmDialog title={`Remove “${title}”?`} confirmLabel="Remove" destructive onConfirm={onRemove} onClose={onClose}>
      {issues === 0
        ? 'It has no issues. The milestones after it move up one.'
        : `${issues === 1 ? '1 issue' : `${issues} issues`} will wait in Scope to decide until someone places ${issues === 1 ? 'it' : 'them'}. The milestones after it move up one.`}
    </ConfirmDialog>
  )
}
