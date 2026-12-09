import { describe, expect, it } from 'vitest'
import { highlightLinkOn } from './highlightLink'

/*
  HIGH-4. A link to a highlight marked on a Leaf page, opened in Ship while no project has added it, goes on to the
  page's own app with the highlight's naddr where the page's stood (Miky, 9 Dec 2026: "Open it in Leaf").
*/
describe('a highlight in no project, opened from its link in Ship', () => {
  const PAGE = 'naddr1qqjxxetx89jngetp94jrzceh956ryenr95ukzctx956nqdpsv3skywfcxejxgq3qkw8ay6rmz7aaut5q09thewnqrym2elsmwvwj62a8ehhjngrrmdrqxpqqqpugg9h628e'
  const HIGHLIGHT = 'naddr1qqjrveryvv6nvce394nryvek956xgdmy95urqvmr95ukyv3kxd3rqvf38quxxq3qkw8ay6rmz7aaut5q09thewnqrym2elsmwvwj62a8ehhjngrrmdrqxpqqqpugg9mgj3k'

  it('goes to the page’s app, at its own link shape, naming the highlight', () => {
    expect(highlightLinkOn(`https://leaf.estiva.app/o/${PAGE}`, HIGHLIGHT)).toBe(`https://leaf.estiva.app/o/${HIGHLIGHT}`)
  })

  it('goes nowhere when the page’s app gives a link with no address in it', () => {
    expect(highlightLinkOn('https://leaf.estiva.app/', HIGHLIGHT)).toBeUndefined()
  })
})
