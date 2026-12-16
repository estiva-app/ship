import { KindIcon } from '@estiva-app/ui'

/** A signal's page is an Artifact when it is a named file (`sourcePages` keeps only Artifacts of those), else a Leaf document. */
const isArtifactAddress = (address: string): boolean => address.startsWith('30852:')

/**
 * The page a signal was marked on, as a card's source line names it: its title, and an Artifact's own icon before it
 * (CLAUD-7; the project's Decision "An Artifact has its own icon in lists and chips"). A Leaf document, the usual
 * page, keeps its title alone.
 */
export function SourceName({ page }: { page: { title: string; address: string } }) {
  const title = page.title || 'Untitled page'
  if (!isArtifactAddress(page.address)) return <>{title}</>
  return (
    <span className="inline-flex items-center gap-1 align-bottom">
      <KindIcon kind="artifact" size={14} tone="inherit" />
      {title}
    </span>
  )
}
