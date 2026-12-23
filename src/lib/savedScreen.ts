/**
 * A Ship screen as it was last seen, shown the moment the page arrives, before the app has loaded, and replaced by the
 * live one once that has drawn (Miky, 3 Dec: "a reopened Ship screen shows as it was last seen within ~0.2 s, then the
 * live screen replaces it"). The rules are the shared package's, the same as Leaf's (LEAFO-5). `vite.config.ts` writes
 * the script that shows it into `index.html`; `nostr/deviceCopy.ts` clears it with the copy.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/ship-shows-a-reopened-screen-as-it-was-last-seen-while-the-sign-in-can-still-be-used.md
 */
import { createSavedScreen } from '@estiva-app/platform/saved-screen'

declare global {
  interface Window {
    /** What the page notes while a saved screen stands in: when it showed, for the page-open timing. */
    __shipPicture?: { shownAt: number; path?: string }
  }
}

/** A Ship screen: each view marks itself (`data-surface`), the hand-off page aside. */
const SCREEN = '#root [data-surface]:not([data-surface=handoff])'

export const savedScreen = createSavedScreen({ app: 'ship', isScreen: () => document.querySelector(SCREEN) !== null })
