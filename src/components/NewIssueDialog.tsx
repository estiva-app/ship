import { useState } from 'react'
import { FormDialog } from '@estiva-app/ui'
import { Button } from '@/components/ui/Button'
import { DialogShell } from '@/components/ui/DialogShell'
import { EmptyState } from '@/components/ui/EmptyState'
import { Field } from '@/components/ui/Field'
import { Select, type SelectOption } from '@/components/ui/Select'
import { TextInput } from '@/components/ui/TextInput'
import { Textarea } from '@/components/ui/Textarea'
import { heldFields, releaseHeld, useHeldTyping } from '@/auth/heldTyping'
import { summaryText } from '@/nostr/summary'
import { SummaryField } from './SummaryField'

/**
 * Production's "New issue" form (apps/ship/views/new-issue.ts) in the kit's
 * FormDialog. An issue lives in a project's Folder, so it always has a
 * project: preselected when opened from a project page, chosen from a
 * select when opened from the Issues page — and when there is no project
 * at all, the form says to create one first rather than offer a field that
 * cannot succeed.
 * @registry reusable: stays in Ship (Katerina, 18 September): Ship's issue form on estiva-ui's dialog
 */
export interface NewIssueDraft {
  title: string
  /** Optional; empty creates the issue with no summary (no root tag). */
  summary: string
  description: string
  projectAddr: string
}

export interface NewIssueDialogProps {
  /** Every project an issue could go in — value is the address. */
  projects: SelectOption[]
  /** Opened from a project page: that project, fixed. */
  project?: { addr: string; title: string }
  onClose: () => void
  /** Resolve `false` to keep the dialog open (the caller has said why). */
  onCreate: (draft: NewIssueDraft) => Promise<boolean | void> | boolean | void
  /** Where its unsaved fields are held when the sign-in ends while it is open (AUT-4); the page reopens it from there. */
  holdKey?: string
  /**
   * One line at its end for someone outside a private team filing on its front (PRI-7, PRI-1's story "Someone outside:
   * filing an issue"): who sorts it, "Leadership sets its status and owner." Opened from the Issues list, it follows
   * the project chosen: a function of that project's address.
   */
  note?: string | ((projectAddr: string) => string | undefined)
}

export function NewIssueDialog({ projects, project, onClose, onCreate, holdKey, note }: NewIssueDialogProps) {
  // What was typed here when the sign-in last ended, back after the passkey tap (AUT-4).
  const [held] = useState(() => heldFields<NewIssueDraft>(holdKey))
  const [title, setTitle] = useState(held?.title ?? '')
  const [summary, setSummary] = useState(held?.summary ?? '')
  const [description, setDescription] = useState(held?.description ?? '')
  const [projectAddr, setProjectAddr] = useState(project?.addr ?? (held?.projectAddr && projects.some((p) => p.value === held.projectAddr) ? held.projectAddr : projects[0]?.value ?? ''))
  const none = !project && projects.length === 0
  const canSubmit = title.trim().length > 0 && projectAddr !== ''
  const noteShown = typeof note === 'function' ? note(projectAddr) : note

  useHeldTyping(holdKey, () => (title.trim() || summary.trim() || description.trim() ? JSON.stringify({ title, summary, description, projectAddr }) : undefined))
  const close = () => {
    if (holdKey) releaseHeld(holdKey)
    onClose()
  }

  const heading = project ? `New issue in ${project.title}` : 'New issue'

  // No project to put it in: only the reason and Cancel, never a Create that cannot succeed.
  if (none) {
    return (
      <DialogShell
        title={heading}
        onClose={close}
        bodyClassName="flex flex-col gap-6"
        footer={
          <Button variant="muted" onClick={close}>
            Cancel
          </Button>
        }
      >
        <EmptyState scope="section" message="Create a project first." />
      </DialogShell>
    )
  }

  return (
    // The kit's FormDialog owns the send: everything waits, a refusal keeps it open, a create closes it.
    <FormDialog
      title={heading}
      submitLabel="Create issue"
      ready={canSubmit}
      onSubmit={() => onCreate({ title: title.trim(), summary: summaryText(summary), description: description.trim(), projectAddr })}
      onClose={close}
    >
      <Field label="Title" required>
        <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder={project ? `New issue in ${project.title}` : 'Issue title'} autoFocus />
      </Field>
      <SummaryField value={summary} onChange={setSummary} />
      <Field label="Description">
        <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" className="h-[80px]" />
      </Field>
      {!project && (
        <Field label="Project" required>
          <Select value={projectAddr} onChange={setProjectAddr} options={projects} ariaLabel="Project" />
        </Field>
      )}
      {noteShown && <p className="text-body-2 text-text-secondary">{noteShown}</p>}
    </FormDialog>
  )
}
