import type { ForeignObject } from '@estiva-app/interop'
import { Chip, KindIcon, PageHeader, thingKindOf } from '@estiva-app/ui'
import { EmptyState } from '@/components/ui/EmptyState'
import { typeOf } from '@/lib/typeOf'

/** The page of a file no app the workspace added opens (fb6e45f8): its title and type, and one line that says so. No action, no way out to a removed app. */
export function PlainFile({ file }: { file: ForeignObject }) {
  const icon = <KindIcon kind={thingKindOf(file.kind, file.namedType)} tone="inherit" />
  return (
    <div data-surface="plain-file" className="flex min-h-0 flex-1 flex-col">
      <PageHeader title={file.slots.title?.value || 'Untitled'} leading={icon} after={<Chip label={typeOf(file)} />} />
      <EmptyState scope="page" icon={icon} message="No app here opens this file." />
    </div>
  )
}
