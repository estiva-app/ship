import { useEffect, useState } from 'react'
import { IconNotebook, IconX } from '@tabler/icons-react'
import { fileContext } from '@estiva-app/conversation'
import { openFile } from '@estiva-app/interop'
import type { ContentFormat } from '@estiva-app/protocol'
import { IconButton, MetaText, Panel, ScrollArea, SkeletonList, StatusMark, WithTooltip } from '@estiva-app/ui'
import type { WorkspaceState } from '@/api'
import { loadQuery } from '@/api/foreign'
import type { DirectoryView } from '@/api/useDirectory'
import { HIGHLIGHT_KIND, type JournalEntry } from '@/api/useJournal'
import { ThreadList } from '@/components/conversations/ThreadList'
import { ShipRichText } from '@/components/ui/ShipRichText'
import { ago, day } from '@/lib/time'
import { useMarkRead } from '@/lib/useMarkRead'
import type { Say } from '@/pages/act'
import { useTopicConversation } from '@/pages/topicConversation'

const STATUS: Record<string, { label: string; colour: 'neutral' | 'green' | 'muted' }> = {
  proposed: { label: 'Proposed', colour: 'neutral' },
  accepted: { label: 'Accepted', colour: 'green' },
  superseded: { label: 'Superseded', colour: 'muted' },
  rejected: { label: 'Rejected', colour: 'muted' },
}

/** The entry's text, opened with it: its current text only (§6.13), never its history. `undefined` while it reads. */
function useEntryText(entry: JournalEntry): { value: string; format: ContentFormat } | null | undefined {
  const [text, setText] = useState<{ address: string; text: { value: string; format: ContentFormat } | null }>()
  useEffect(() => {
    let live = true
    openFile(loadQuery(), { kind: HIGHLIGHT_KIND, pubkey: entry.author, d: entry.d }, { text: true })
      .then((file) => {
        const description = file?.fields.description
        if (live) setText({ address: entry.address, text: description?.value ? { value: description.value, format: (description.format ?? 'marker') as ContentFormat } : null })
      })
      .catch(() => {
        if (live) setText({ address: entry.address, text: null })
      })
    return () => {
      live = false
    }
  }, [entry.address, entry.author, entry.d])
  return text?.address === entry.address ? text.text : undefined
}

/**
 * A Journal entry opened beside its list (THE-28; the approved story ProjectJournalEntryOpen, as Peek opens a thread
 * beside its topic): the kit's Panel in the 384px column the Overview and the comments use, its ✕ closing it. Its
 * word and status, its title, who decided and who wrote it, when and why, its text, then its own conversation.
 *
 * Opening it is seeing it: the entry's own file marker is set (its address key), so its dot goes, here and in every app
 * (records a-files-unread-state-is-keyed-file-and-its-id, a-journal-entry-is-new-to-its-teams-readers-from-their-first-look).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-journal-entry-shows-who-decided-and-who-wrote-it-and-the-decider-is-told-once.md
 */
export function JournalEntryColumn({
  entry,
  state,
  directory,
  say,
  refresh,
  onClose,
}: {
  entry: JournalEntry
  state: WorkspaceState
  directory: DirectoryView
  say: Say
  refresh: (folders?: string[]) => Promise<void>
  onClose: () => void
}) {
  const text = useEntryText(entry)
  const conversation = useTopicConversation({ address: entry.address, folder: entry.team, createdAt: entry.createdAt }, state, directory, say, refresh)
  // A highlight is no base kind, so its file marker is its address key (§11.6; `fileIdFormOf` covers the four base kinds).
  useMarkRead([fileContext(entry.address)])
  const status = STATUS[entry.status]
  const writer = directory.nameOf(entry.author)
  const by = entry.word === 'decision' && entry.decider ? `Decided by ${directory.nameOf(entry.decider)} · written by ${writer}` : `Written by ${writer}`
  return (
    <div className="flex w-96 min-h-0 shrink-0 flex-col border-l border-border-default" data-journal-entry-column>
      <Panel
        title={
          <span className="flex items-center gap-2">
            <span className="flex items-center gap-1 text-info-default">
              <IconNotebook size={16} stroke={1.5} />
              {entry.word === 'decision' ? 'Decision' : 'Update'}
            </span>
            {status && <StatusMark status={status} />}
          </span>
        }
        actions={
          <IconButton variant="muted" tooltip="Close" aria-label="Close" onClick={onClose}>
            <IconX size={16} stroke={1.5} />
          </IconButton>
        }
        className="min-h-0 flex-1"
        bodyClassName="flex min-h-0 flex-1 flex-col"
      >
        <ScrollArea className="max-h-[65%] shrink-0" contentClassName="flex flex-col gap-3 px-4 pb-4">
          <span className="flex flex-col gap-1">
            <span className="text-h4 text-text-primary">{entry.title || 'Untitled entry'}</span>
            <MetaText tone="muted">{by}</MetaText>
            <MetaText tone="muted">
              <WithTooltip label={day(entry.createdAt)}>
                <span>{ago(entry.createdAt)}</span>
              </WithTooltip>
              {entry.why ? ` · ${entry.why}` : ''}
            </MetaText>
          </span>
          {text === undefined ? <SkeletonList rows={2} /> : text ? <ShipRichText value={text.value} format={text.format} nameOf={directory.nameOf} /> : null}
        </ScrollArea>
        <div className="flex min-h-0 flex-1 flex-col border-t border-border-default">
          <ThreadList {...conversation.list} className="min-h-0 flex-1" />
        </div>
      </Panel>
    </div>
  )
}
