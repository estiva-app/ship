/**
 * The workspace's apps, followed while Ship is open (ANE-4; SPEC §2.1, §7): one that is added, removed or publishes its
 * manifest again is drawn as it is now, with no reload. One request on the tab's own connection, so an idle tab asks nothing.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-counts-only-once-the-workspace-adds-it.md
 */
import { followManifests } from '@estiva-app/interop'
import { RELAY_URL } from '@/config'
import { takeStatusWords } from '@/nostr/statusWords'
import { sayAppsChanged } from './appsVersion'
import { linkWordsChanged } from './fileLinks'
import { dropCardReads, manifestCaches } from './foreign'
import { declaredManifests, onManifestsRead, takeManifests } from './handoff'
import { links } from './linkCards'
import { getLiveClient } from './liveWorkspace'
import { forgetBlockLinks } from './part'
import { relay } from './store'

/**
 * The first read of a page load may be the copy on the device with what is newer, which cannot see a manifest that was
 * taken back while the tab was closed. The same question asked again is compared in full, so it is, once the open is over.
 */
const RECHECK_MS = 30_000

/**
 * Follow the apps until the returned function is called. Once per tab, when the workspace is drawn: it reads the
 * manifests then, the read Copy link's words come from, so a word Ship's own manifest gives a status is drawn on every open.
 */
export function followApps(): () => void {
  const client = getLiveClient(RELAY_URL)
  if (!client) return () => {}
  const follower = followManifests({
    subscribe: (filters, onEvent, options) => client.relay.subscribe(filters, onEvent, options),
    connected: () => client.state() === 'live',
    query: (filters) => relay.query(filters as never),
    caches: manifestCaches,
    changed: (manifests) => {
      takeManifests(manifests)
      linkWordsChanged(manifests)
      takeStatusWords(manifests)
      dropCardReads()
      forgetBlockLinks()
      links.askAgain(manifests)
      sayAppsChanged()
    },
  })
  const stopHearing = onManifestsRead((manifests) => {
    takeStatusWords(manifests)
    follower.heard(manifests)
  })
  void declaredManifests().then(
    // An answer with none did not really answer: the follower asks until it has one.
    (found) => (found.length ? undefined : follower.check()),
    () => follower.check(),
  )
  const recheck = setTimeout(() => void follower.check(), RECHECK_MS)
  return () => {
    clearTimeout(recheck)
    stopHearing()
    follower.stop()
  }
}
