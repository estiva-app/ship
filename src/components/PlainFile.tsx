import { useEffect } from 'react'
import type { ForeignObject } from '@estiva-app/interop'
import { ArchivedNotice, Chip, DeletedNotice, KindIcon, PageHeader, thingKindOf } from '@estiva-app/ui'
import { EmptyState } from '@/components/ui/EmptyState'
import { tabTitle } from '@/lib/tabTitle'
import { ago, day } from '@/lib/time'
import { typeOf } from '@/lib/typeOf'

/**
 * The page of a file no app the workspace added opens (fb6e45f8): its title and type, and one line that says so. An
 * archived or a deleted one says that too, with no way back offered. No action, no way out to a removed app.
 */
export function PlainFile({ file, nameOf }: { file: ForeignObject; nameOf: (pubkey: string) => string }) {
  const icon = <KindIcon kind={thingKindOf(file.kind, file.namedType)} tone="inherit" />
  const title = file.slots.title?.value || 'Untitled'
  const { archived, deleted } = file
  // Its route names no page before the file is read, so the page names its own tab, and gives the name back.
  useEffect(() => {
    document.title = tabTitle(title)
    return () => {
      document.title = tabTitle(undefined)
    }
  }, [title])
  const notice = deleted ? (
    <DeletedNotice by={nameOf(deleted.by)} when={day(deleted.at)} />
  ) : archived ? (
    <ArchivedNotice
      by={nameOf(archived.by)}
      when={ago(archived.at)}
      {...(archived.resolution ? { resolution: archived.resolution } : {})}
      {...(archived.with ? { withWhat: thingKindOf(Number(archived.with.split(':')[0])) } : {})}
    />
  ) : null
  return (
    <div data-surface="plain-file" className="flex min-h-0 flex-1 flex-col">
      <PageHeader title={title} leading={icon} after={<Chip label={typeOf(file)} />} />
      {notice && <div className="shrink-0 px-4 pt-4">{notice}</div>}
      <EmptyState scope="page" icon={icon} message="No app here opens this file." />
    </div>
  )
}
