import { IconTrash } from '@tabler/icons-react'
import { ListTable, ListTableRow } from '@estiva-app/ui'
import { Button } from '@/components/ui/Button'

/** A deleted project or issue in the Archived view's Deleted filter: its title, who deleted it and when, and Restore (story "Deleted, in the Archived view", ALO-4). */
export interface DeletedProjectRowProps {
  href: string
  title: string
  /** "Deleted by <who> · <when>", in the app's words. */
  deleted: string
  /** Bring it back; the button waits for it. */
  onRestore: () => Promise<unknown>
}

/**
 * One deleted file as the kit's list row: the trash for its kind's icon, its title opening it, who deleted it and when
 * in the line under it, and Restore at its end, where Explore's rows hold Join.
 */
function DeletedProjectRow({ href, title, deleted, onRestore }: DeletedProjectRowProps) {
  return (
    <ListTableRow
      href={href}
      label={title || 'Untitled project'}
      description={deleted}
      icon={<IconTrash size={16} stroke={1.5} aria-hidden />}
      cells={[]}
      end={
        <Button variant="outlined" size="small" onClick={onRestore}>
          Restore
        </Button>
      }
    />
  )
}

/** Deleted projects or issues for restoring: the kit's list rows, who deleted each and when under its title, Restore at the end. */
export function DeletedList({ 'aria-label': label, rows }: { 'aria-label': string; rows: DeletedProjectRowProps[] }) {
  return (
    <ListTable aria-label={label} columns={[]} end>
      {rows.map((row) => (
        <DeletedProjectRow key={row.href} {...row} />
      ))}
    </ListTable>
  )
}
