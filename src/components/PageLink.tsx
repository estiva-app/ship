import { useEffect, useState } from 'react'
import { Link } from '@estiva-app/ui'
import { useReadForApps } from '@/api/appsVersion'
import { resolveForeign } from '@/api/foreign'
import { safeLink } from '@/lib/handoff'
import { SourceName } from '@/components/SourceName'

/**
 * The page a signal was marked in, opening in the app that draws it: its `openUrl`, the link its app's manifest gives
 * (Leaf's `/document/…`), `https:` only. Ship's own `/o/<naddr>` is no link to a page: Ship reads a page as one of its
 * topics and lands on Topics (HIGH-7 production check). Until the page is read, and when it has no link, its title alone.
 */
export function PageLink({ address, title, hash }: { address: string; title: string; hash?: string }) {
  const [url, setUrl] = useState<string>()
  const { again, answered, failed } = useReadForApps()
  // Another page: the last one's link goes at once. Not when an app changed (ANE-4), which keeps it until the read answers.
  useEffect(() => setUrl(undefined), [address, hash])
  useEffect(() => {
    let live = true
    resolveForeign(address)
      .then((object) => {
        const link = safeLink(object?.openUrl)
        // Lands on a passage when asked (`#highlight-<d>`, HIGH-8): the page's own link, its hash replaced.
        if (!live) return
        answered()
        setUrl(link && hash ? `${link.split('#')[0]}${hash}` : link)
      })
      .catch((error: unknown) => {
        if (live) failed(error)
      })
    return () => {
      live = false
    }
  }, [address, hash, again, answered, failed])
  // An Artifact's icon before its title, as on the cards (CLAUD-7).
  const shown = <SourceName page={{ title, address }} />
  return url ? (
    <Link href={url} target="_blank" rel="noreferrer">
      {shown}
    </Link>
  ) : (
    <>{shown}</>
  )
}
