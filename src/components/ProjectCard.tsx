import { Avatar, Card, KindIcon, ProgressRing } from '@estiva-app/ui'
import { cn } from '@/lib/cn'
import type { ProjectRowData } from '@/lib/projects'
import { StatusLabel } from '@/components/ui/StatusLabel'
import { linkTo } from '@/router'

/**
 * One project on Projects' cards, with the facts its list row has: its name, its lead's face at the right of the
 * name's line (where the kit's card puts its faces), its team on the whole workspace's list, then at its foot, on one
 * line, its issues done as the list row's ring, its status where a tab mixes them, and who changed it last and when.
 * The foot sits at the card's bottom, so the facts of a line of cards line up whatever their names' length. The whole
 * card is the link.
 */
export function ProjectCard({ project, showFolder, showStatus }: { project: ProjectRowData; showFolder: boolean; showStatus: boolean }) {
  return (
    <Card {...linkTo(project.href)} data-project={project.addr} className="flex h-full flex-col gap-3 p-3">
      <span className="flex flex-col gap-0.5">
        <span className="flex items-start gap-2">
          <KindIcon kind="project" />
          <span className={cn('line-clamp-2 min-w-0 flex-1 text-body-2 font-medium', project.archived ? 'text-text-muted' : 'text-text-primary')}>{project.title}</span>
          {project.lead && <Avatar name={project.lead.name} src={project.lead.picture} bot={project.lead.bot} size={20} label={project.lead.name ? `Lead: ${project.lead.name}` : 'Lead'} />}
        </span>
        {/* Under the name, past the icon: what it is in, as a list row's line. */}
        {showFolder && project.folder && <span className="pl-6 text-caption text-text-secondary">{project.folder}</span>}
      </span>
      <span className="mt-auto flex items-center gap-3 pl-6">
        <ProgressRing done={project.progress.done} total={project.progress.total} />
        {showStatus && <StatusLabel value={project.status.value} label={project.status.label} size="small" />}
        {project.edited && <span className="ml-auto truncate text-caption text-text-muted">{project.edited}</span>}
      </span>
    </Card>
  )
}
