/**
 * Boot: settle who this load belongs to, then render.
 *
 * The order is load-bearing and not incidental. `api/store.ts` builds its signer
 * at module scope from whatever session exists, so the session has to be settled
 * before that module first evaluates — which means `App` is imported
 * *dynamically*, after `bootAuth()` resolves. A static import at the top of this
 * file would evaluate the store while the callback was still being redeemed, and
 * the app would come up anonymous immediately after a successful sign-in.
 *
 * That failure is silent: everything renders, the relay answers what an
 * anonymous reader may see, and the only symptom is that you are not who you
 * just signed in as.
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { bootAuth, enterFromShell } from './auth/boot'
import { AuthShell } from './auth/AuthShell'
import { SessionGate } from './auth/SessionGate'
import { followOtherTabs } from './auth/estivaId'
import { ErrorBoundary } from '@estiva-app/ui'
import { startErrorReports } from './lib/errorReports'
import { startPageTimings } from './lib/pageTimings'
import { reloadForNewVersion } from './lib/reloadForNewVersion'
import { readCopyEarly } from './nostr/deviceCopy'

// The copy on the device is read while sign-in settles and the app's code loads (SPD-5): it is most of the wait.
readCopyEarly()

// A crash anywhere in Ship is reported to Estiva ID, built from a fixed list (PROD-4).
startErrorReports()
// So is how long each page took to open: from here for this load, then each open in place.
startPageTimings()
// A tab on an old version reloads once when a part it needs was replaced by a deploy (SHIP-T).
reloadForNewVersion()

/**
 * The parts a project, an issue or a topic page draws with, loaded beside the app's own code rather than once the page
 * has drawn from the copy, when they used to start (0.54–0.95 s into a reopen, 2 Dec). Only after sign-in has
 * settled: they reach the store, like `App`. Topics, Projects and Issues load nothing extra.
 */
function preloadPageParts(path: string): void {
  const page = path.split('/')[1]
  if (page !== 'project' && page !== 'issue' && page !== 'topic') return
  const ignore = () => undefined
  void import('./components/conversations/ConversationBox').catch(ignore)
  if (page !== 'topic') void import('./components/editing/HeaderEditing').catch(ignore)
}

/*
  An async IIFE rather than top-level await. TLA works in a `type="module"`
  script in every browser this targets, and Vite emits it happily — but it ties
  this file to the build target for no benefit, and the failure if that target is
  ever lowered is a bundle that does not run rather than a build that complains.
*/
void (async () => {
  const root = createRoot(document.getElementById('root')!)
  const boot = await bootAuth()

  if (boot.kind === 'leaving') {
    // A navigation is in flight. Rendering now would flash a frame of something
    // the person never asked to see.
    return
  }

  if (boot.kind === 'shell') {
    root.render(
      <StrictMode>
        <ErrorBoundary label="app" fallbackClassName="h-screen flex flex-col">
          <AuthShell state={boot.state} onContinue={() => void enterFromShell()} />
        </ErrorBoundary>
      </StrictMode>,
    )
    return
  }

  // Imported here, not at the top: see the note above on boot order.
  // Nothing comes back when the app's own file was replaced by a deploy: the page is already reloading (SHIP-T).
  const loading = import('./App.tsx')
  preloadPageParts(location.pathname)
  const app = await loading
  if (!app) return
  const App = app.default
  followOtherTabs()
  root.render(
    <StrictMode>
      {/* The last line of defence: a crash outside the page (the frame, the
          sidebar, the session gate) shows the message full-screen instead of
          a blank page. The page itself has its own, inside the frame (App). */}
      <ErrorBoundary label="app" fallbackClassName="h-screen flex flex-col">
        <SessionGate>
          <App />
        </SessionGate>
      </ErrorBoundary>
    </StrictMode>,
  )
})()
