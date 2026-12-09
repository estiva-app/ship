/**
 * A highlight's link on the page it was marked on: the page's own link in the app that draws it (its manifest's
 * `web` template, filled with the page's `naddr1…`), with the highlight's `naddr` in that slot instead. Leaf opens
 * such a link on the page, with the highlight beside its passage. Undefined when the page's link names no `naddr`.
 * Miky, 9 Dec 2026 (HIGH-4 /land): a link to a highlight no project has added opens in Leaf from Ship.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-highlight-is-made-on-one-side-and-used-on-the-other-and-only-the-using-app-answers-for-itself.md
 */
export function highlightLinkOn(pageUrl: string, naddr: string): string | undefined {
  const slot = /naddr1[02-9ac-hj-np-z]+/
  return slot.test(pageUrl) ? pageUrl.replace(slot, naddr) : undefined
}
