import { useEffect, useState } from 'react'
import { Link } from '@estiva-app/ui'
import { resolveForeign } from '@/api/foreign'
import { safeLink } from '@/lib/handoff'

/**
 * The page a signal was marked in, opening in the app that draws it: its `openUrl`, the link its app's manifest gives
 * (Leaf's `/document/…`), `https:` only. Ship's own `/o/<naddr>` is no link to a page: Ship reads a page as one of its
 * topics and lands on Topics (HIGH-7 production check). Until the page is read, and when it has no link, its title alone.
 */
export function PageLink({ address, title }: { address: string; title: string }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    let live = true
    setUrl(undefined)
    resolveForeign(address)
      .then((object) => live && setUrl(safeLink(object?.openUrl)))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [address])
  const shown = title || 'Untitled page'
  return url ? (
    <Link href={url} target="_blank" rel="noreferrer">
      {shown}
    </Link>
  ) : (
    <>{shown}</>
  )
}
