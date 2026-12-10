import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { hashRedirect, href, movedRedirect, parse, useRoute } from './router'

const UUID = '9c69f247-be6a-4ae7-9703-71cb971f5f93'
const OTHER = 'a5f99f8b-d480-4439-8e3c-8fa915422809'

/**
 * Navigate the way the app does — `pushState` plus the event, because the
 * browser fires `popstate` only for history the *user* moved through and never
 * for a `pushState` the app made.
 */
const goTo = (path: string) => {
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}

afterEach(() => {
  goTo('/')
})

describe('useRoute', () => {
  it('starts on the current path and follows changes', () => {
    goTo('/projects?tab=archived')
    const { result } = renderHook(() => useRoute())
    expect(result.current).toEqual({ name: 'projects', tab: 'archived' })

    act(() => goTo(`/issue/billing-entry-${UUID}`))
    expect(result.current).toEqual({ name: 'issue', d: UUID })

    act(() => goTo('/o/naddr1xyz'))
    expect(result.current).toEqual({ name: 'inbound', naddr: 'naddr1xyz' })
  })

  it('every route survives an href → parse round trip', () => {
    // The slug is dropped on the way back, which is the contract rather than a
    // loss: §7.2 says it is decoration and nothing resolves through it.
    const routes = [
      [{ name: 'issues' }, { name: 'issues' }],
      [{ name: 'projects' }, { name: 'projects' }],
      [{ name: 'projects', tab: 'archived' }, { name: 'projects', tab: 'archived' }],
      [{ name: 'projects', tab: 'planned' }, { name: 'projects', tab: 'planned' }],
      // Active is what a bare link opens, so it is written as one.
      [{ name: 'projects', tab: 'active' }, { name: 'projects' }],
      [{ name: 'project', d: UUID, slug: 'payments', view: 'table' }, { name: 'project', d: UUID, view: 'table' }],
      // The board is on the Issues tab, so a link that asks for it opens that tab (Katerina, 30 September).
      [{ name: 'project', d: UUID, view: 'board' }, { name: 'project', d: UUID, view: 'board', tab: 'issues' }],
      [{ name: 'project', d: UUID, view: 'table', tab: 'issues' }, { name: 'project', d: UUID, view: 'table', tab: 'issues' }],
      [{ name: 'issue', d: UUID, slug: 'billing-entry' }, { name: 'issue', d: UUID }],
      [{ name: 'inbound', naddr: 'naddr1xyz' }, { name: 'inbound', naddr: 'naddr1xyz' }],
      [{ name: 'folder', id: UUID }, { name: 'folder', id: UUID }],
      [{ name: 'topics' }, { name: 'topics' }],
      [{ name: 'topics', folder: UUID }, { name: 'topics', folder: UUID }],
      [{ name: 'topic', d: UUID, slug: 'Level 2' }, { name: 'topic', d: UUID }],
      [{ name: 'elsewhere', word: 'document', ref: `plan-${UUID}` }, { name: 'elsewhere', word: 'document', ref: `plan-${UUID}` }],
    ] as const
    for (const [route, expected] of routes) expect(parse(href(route))).toEqual(expected)
  })

  /*
    Changed on purpose (ONE-6, step 4d; Katerina, 2 November): the Activity tab went, its Mentioned in and History to
    the Overview panel. A link written before still opens the page, on Overview, its comments beside it, where the
    conversation it meant is now.
  */
  it('an old Activity link opens the page itself', () => {
    expect(parse(`/project/payments-${UUID}?tab=activity`)).toEqual({ name: 'project', d: UUID, view: 'table' })
    expect(parse(`/issue/billing-entry-${UUID}?tab=activity`)).toEqual({ name: 'issue', d: UUID })
  })
})

/**
 * Moved here from `scripts/app.test.ts` in REW-9, with the router itself.
 *
 * That file imported `href` and `parse` from `apps/ship/router` and asserted
 * these five cases; deleting the old app would have deleted them, which is the
 * failure REW-9 names — coverage lost because the subject moved, not because
 * anyone decided the behaviour no longer mattered. The round trip above already
 * lived here; these did not.
 */
describe('parse, at the edges', () => {
  it('falls back to Topics, where Ship opens, for anything unrecognised (SHIPS-5)', () => {
    // Both of these reach a person: a typo'd link, and the bare app URL with no
    // fragment at all. Neither may render nothing.
    expect(parse('/nonsense')).toEqual({ name: 'topics' })
    expect(parse('')).toEqual({ name: 'topics' })
    expect(parse('/')).toEqual({ name: 'topics' })
    expect(parse('/issues')).toEqual({ name: 'issues' })
  })

  it("serves a Folder's Projects and Issues under its Folder, as its Topics (SHIPS-5)", () => {
    const UUID5 = 'b59fbb9c-0cd4-43c1-9f5b-3b5704072e6f'
    expect(href({ name: 'projects', folder: UUID5 })).toBe(`/app/teams/${UUID5}/projects`)
    expect(href({ name: 'projects', tab: 'completed', folder: UUID5 })).toBe(`/app/teams/${UUID5}/projects?tab=completed`)
    expect(href({ name: 'issues', folder: UUID5 })).toBe(`/app/teams/${UUID5}/issues`)
    expect(parse(`/app/teams/${UUID5}/projects?tab=completed`)).toEqual({ name: 'projects', tab: 'completed', folder: UUID5 })
    expect(parse(`/app/teams/${UUID5}/issues`)).toEqual({ name: 'issues', folder: UUID5 })
  })

  it('a Projects link from before the tabs still opens Archived, on the whole list and in a Folder (SHIPS-7)', () => {
    const UUID5 = 'b59fbb9c-0cd4-43c1-9f5b-3b5704072e6f'
    expect(parse('/projects?archived')).toEqual({ name: 'projects', tab: 'archived' })
    expect(parse(`/app/teams/${UUID5}/projects?archived`)).toEqual({ name: 'projects', tab: 'archived', folder: UUID5 })
    expect(parse('/projects?tab=nonsense')).toEqual({ name: 'projects' })
  })

  it('opens a block link on its own page, and still reads an old #/ link from its hash (RIC-18)', () => {
    // A block link is the page plus `#block-<id>`. Read as a route, the fragment sent it to the issue list.
    expect(parse(`/issue/${UUID}#block-b2`)).toEqual({ name: 'issue', d: UUID })
    expect(parse(`/project/${UUID}#block-b2`)).toMatchObject({ name: 'project', d: UUID })
    expect(parse(`/#/issue/${UUID}`)).toEqual({ name: 'issue', d: UUID })
    expect(hashRedirect(`/issue/${UUID}#block-b2`)).toBeNull()
  })

  it('recognises an inbound naddr', () => {
    // The route Peek's "open in Ship" links carry. It cannot be rendered
    // directly — an naddr has no Folder — so being *recognised* is the whole job.
    expect(parse('/o/naddr1abc')).toEqual({ name: 'inbound', naddr: 'naddr1abc' })
  })

  it('falls back to the default project view rather than trusting the query', () => {
    expect((parse(`/project/x-${UUID}?view=nonsense`) as { view: string }).view).toBe('table')
  })

  it('leaves the default view out of the URL', () => {
    // A shared link should be the short one unless the sender meant a toggle.
    expect(href({ name: 'project', d: UUID, view: 'table' })).not.toContain('view=')
    expect(href({ name: 'project', d: UUID, view: 'board' })).toContain('view=board')
  })
})

/**
 * RFC 0.5 §7.2, and the links that were published before it.
 *
 * Ship's URLs were `#/issue/<kind>:<pubkey>:<d>` until SHI-16. Those are in
 * other people's messages and in every browser history that has opened one, so
 * they resolve rather than landing on the issue list — and the address bar is
 * corrected once, so the next person who copies it gets the shareable shape.
 */
describe('the §7.2 grammar', () => {
  it('builds a path with the slug in front of the identity', () => {
    expect(href({ name: 'issue', d: UUID, slug: 'billing-entry' })).toBe(`/issue/billing-entry-${UUID}`)
  })

  it('omits the slug when there is no title to build one from', () => {
    expect(href({ name: 'issue', d: UUID })).toBe(`/issue/${UUID}`)
  })

  it('reads the identity off the tail, whatever the slug says', () => {
    // The property that keeps an old link working after a rename.
    expect(parse(`/issue/a-completely-different-title-${UUID}`)).toEqual({ name: 'issue', d: UUID })
  })

  it('falls back to the list for a path carrying no identity', () => {
    // Rather than rendering a page for an object that cannot exist.
    expect(parse('/issue/no-uuid-here').name).toBe('topics')
  })

  it('still resolves an old hash link, address and all', () => {
    expect(parse(`#/issue/30851:pk:${UUID}`)).toEqual({ name: 'issue', d: UUID })
    expect(parse(`#/project/30850:pk:${OTHER}?view=board`)).toEqual({ name: 'project', d: OTHER, view: 'board', tab: 'issues' })
  })

  it('a Journal entry’s link opens it beside its project’s Journal, and reads back as written (THE-28)', () => {
    const route = parse(`/project/the-journal-${UUID}?tab=journal&entry=${OTHER}`)
    expect(route).toEqual({ name: 'project', d: UUID, view: 'table', tab: 'journal', entry: OTHER })
    expect(href(route)).toContain(`tab=journal&entry=${OTHER}`)
    expect(parse(`/project/${UUID}?tab=journal&entry=not-an-id`)).toEqual({ name: 'project', d: UUID, view: 'table', tab: 'journal' })
  })

  it('a To-do opened from Scope to decide sits beside the Issues tab, and its link reads back as written (SCO-5)', () => {
    const route = parse(`/project/the-journal-${UUID}?tab=issues&entry=${OTHER}`)
    expect(route).toEqual({ name: 'project', d: UUID, view: 'table', tab: 'issues', entry: OTHER })
    expect(href(route)).toContain(`tab=issues&entry=${OTHER}`)
  })

  it('a signal opened beside Insights or Risks & questions keeps its link, and reads back as written (HIGH-7)', () => {
    for (const tab of ['insights', 'risks'] as const) {
      const route = parse(`/project/the-journal-${UUID}?tab=${tab}&entry=${OTHER}`)
      expect(route).toEqual({ name: 'project', d: UUID, view: 'table', tab, entry: OTHER })
      expect(href({ name: 'project', d: UUID, view: 'table', tab, entry: OTHER })).toContain(`tab=${tab}&entry=${OTHER}`)
    }
  })

  it('rewrites an old hash link to the path form, once', () => {
    expect(hashRedirect(`https://ship.estiva.app/#/issue/30851:pk:${UUID}`)).toBe(`/issue/${UUID}`)
  })

  it('leaves a path URL alone, so a normal navigation is not rewritten', () => {
    expect(hashRedirect(`https://ship.estiva.app/issue/billing-${UUID}`)).toBe(null)
  })

  it('does not rewrite an unrecognised hash to Topics, even one that starts like it', () => {
    // That would hide a broken link by pretending it pointed somewhere. Render
    // the fallback, but leave the URL saying what the person actually followed.
    expect(hashRedirect('https://ship.estiva.app/#/nonsense')).toBe(null)
    expect(hashRedirect('https://ship.estiva.app/#/topicsx')).toBe(null)
    expect(hashRedirect('https://ship.estiva.app/#/topics')).toBe('/topics')
  })
})

/**
 * RFC 0.5 §7.7 (PRO-22): the root is for files, whichever app owns them, and
 * Ship's own pages are under `/app/`.
 */
describe('the §7.7 root', () => {
  it('sends another app’s word to the hand-off, as written', () => {
    expect(parse(`/document/plan-${UUID}`)).toEqual({ name: 'elsewhere', word: 'document', ref: `plan-${UUID}` })
    expect(href({ name: 'elsewhere', word: 'topic', ref: `x-${UUID}`, query: 'thread=abc' })).toBe(`/topic/x-${UUID}?thread=abc`)
  })

  it('opens a topic on its page here, but hands a link to one message in it to Peek with its thread (SHIPS-4)', () => {
    expect(parse(`/topic/level-2-${UUID}`)).toEqual({ name: 'topic', d: UUID })
    expect(href({ name: 'topic', d: UUID, slug: 'Level 2' })).toBe(`/topic/level-2-${UUID}`)
    expect(parse(`/topic/level-2-${UUID}?thread=abc`)).toEqual({ name: 'elsewhere', word: 'topic', ref: `level-2-${UUID}`, query: 'thread=abc' })
  })

  it('keeps Ship’s own words, and a broken one of them, off the hand-off', () => {
    expect(parse('/issue/no-uuid-here').name).toBe('topics')
    expect(parse('/project/no-uuid-here').name).toBe('topics')
    expect(parse('/app/nonsense').name).toBe('topics')
  })

  it('serves Topics at /topics and a Folder’s Topics under its Folder, at the old Folder path too (SHIPS-3)', () => {
    expect(href({ name: 'topics' })).toBe('/topics')
    expect(href({ name: 'topics', folder: UUID })).toBe(`/app/teams/${UUID}/topics`)
    expect(parse(`/folder/${UUID}/topics`)).toEqual({ name: 'topics', folder: UUID })
    // Not another app's word: `/topics/<x>` is no hand-off.
    expect(parse(`/topics/${UUID}`)).toEqual({ name: 'topics' })
  })

  it('opens a team’s page and views from its old folder links, and rewrites the bar to the teams address once', () => {
    expect(parse(`/app/folder/${UUID}`)).toEqual({ name: 'folder', id: UUID })
    expect(parse(`/app/folder/${UUID}/issues`)).toEqual({ name: 'issues', folder: UUID })
    expect(movedRedirect(`/app/folder/${UUID}`)).toBe(`/app/teams/${UUID}`)
    expect(movedRedirect(`/app/folder/${UUID}/issues`)).toBe(`/app/teams/${UUID}/issues`)
    expect(movedRedirect(`/app/folder/${UUID}/projects?tab=completed`)).toBe(`/app/teams/${UUID}/projects?tab=completed`)
    expect(movedRedirect(`https://ship.estiva.app/app/folder/${UUID}/topics#block-x`)).toBe(`/app/teams/${UUID}/topics#block-x`)
    expect(movedRedirect(`/folder/${UUID}/topics`)).toBe(`/app/teams/${UUID}/topics`)
    expect(movedRedirect(`/app/teams/${UUID}/issues`)).toBe(null)
  })

  it('serves the Folder page under /app/', () => {
    expect(href({ name: 'folder', id: UUID })).toBe(`/app/teams/${UUID}`)
    expect(parse(`/app/teams/${UUID}`)).toEqual({ name: 'folder', id: UUID })
  })

  it('still opens the Folder page at its old path, and rewrites the bar once', () => {
    expect(parse(`/folder/${UUID}`)).toEqual({ name: 'folder', id: UUID })
    expect(movedRedirect(`/folder/${UUID}`)).toBe(`/app/teams/${UUID}`)
    expect(movedRedirect(`https://ship.estiva.app/folder/${UUID}`)).toBe(`/app/teams/${UUID}`)
    expect(movedRedirect(`/app/teams/${UUID}`)).toBe(null)
    expect(movedRedirect(`/issue/x-${UUID}`)).toBe(null)
  })

  it('rewrites the address bar off the old Folder path on load', () => {
    goTo(`/folder/${UUID}`)
    const { result } = renderHook(() => useRoute())
    expect(result.current).toEqual({ name: 'folder', id: UUID })
    expect(location.pathname).toBe(`/app/teams/${UUID}`)
  })
})
