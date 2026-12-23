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
import './auth/forgetFirst'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { bootAuth, enterFromShell } from './auth/boot'
import { AuthShell } from './auth/AuthShell'
import { SessionGate } from './auth/SessionGate'
import { checkKeyWhileSignedOut } from './auth/deviceKeys'
import { comeBack, followOtherTabs, keepOwnDrafts } from './auth/estivaId'
import { ErrorBoundary } from '@estiva-app/ui'
import { startErrorReports } from './lib/errorReports'
import { startPageTimings } from './lib/pageTimings'
import { reloadForNewVersion } from './lib/reloadForNewVersion'
import { readCopyEarly } from './nostr/deviceCopy'
import { keepScreenPictures, revealLiveScreen, watchScreenPicture } from './lib/screenPicture'

// The copy on the device is read while sign-in settles and the app's code loads (SPD-5): it is most of the wait.
readCopyEarly()
// The screen as it was last seen, if index.html showed it, gives way to the live one once that has drawn (Miky, 3 Dec).
watchScreenPicture()

// A crash anywhere in Ship is reported to Estiva ID, built from a fixed list (PROD-4).
startErrorReports()
// So is how long each page took to open: from here for this load, then each open in place.
startPageTimings()
// A tab on an old version reloads once when a part it needs was replaced by a deploy (SHIP-T).
reloadForNewVersion()

/*
  An async IIFE rather than top-level await. TLA works in a `type="module"`
  script in every browser this targets, and Vite emits it happily — but it ties
  this file to the build target for no benefit, and the failure if that target is
  ever lowered is a bundle that does not run rather than a build that complains.
*/
void (async () => {
  const root = createRoot(document.getElementById('root')!)
  const boot = await bootAuth()

  // No Ship screen will draw: the sign-in page never sits under a saved screen. (A page on its way out keeps it.)
  if (boot.kind === 'shell') revealLiveScreen()

  if (boot.kind === 'leaving') {
    // A navigation is in flight. Rendering now would flash a frame of something
    // the person never asked to see.
    return
  }

  if (boot.kind === 'shell') {
    // Back by itself once its person signs in again in any app (PEEKS-32); on Safari, a sign-out wipes the key in Ship's
    // frame too (PEEKS-7).
    checkKeyWhileSignedOut('reason' in boot.state ? comeBack(boot.state.reason) : undefined)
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
  keepOwnDrafts()
  const app = await import('./App.tsx')
  if (!app) return
  const App = app.default
  followOtherTabs()
  // Each screen is kept as it is seen, for the next tab, for the person this page entered the app as.
  keepScreenPictures()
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
