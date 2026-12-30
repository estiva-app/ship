import { IconLink } from '@tabler/icons-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useKeptLauncher } from '@estiva-app/launcher'
import { captureOpenFile } from '@/launcher/openFile'

// The box's code stays out of the cold open, but is fetched as soon as the app is idle, and the box is drawn the moment
// its code is here. Not through `lazy`: a lazy box suspended on the first ⌘K, and React shows suspended content no
// sooner than ~300 ms after its fallback even when the code is already loaded, so what was typed in that time went
// nowhere (Peek and Leaf, which load the box with the app, keep every key).
type ShipLauncherPart = typeof import('@/launcher/ShipLauncher').ShipLauncher
let loadedShipLauncher: ShipLauncherPart | null = null
let loadingShipLauncher: Promise<ShipLauncherPart> | null = null
const loadShipLauncher = () =>
  (loadingShipLauncher ??= import('@/launcher/ShipLauncher').then(
    (m) => (loadedShipLauncher = m.ShipLauncher),
    (error: unknown) => {
      loadingShipLauncher = null // the next ⌘K asks again
      throw error
    },
  ))
/** Ship's ⌘K box, drawn as soon as its code is here (at once, once the app has been idle). */
function ShipLauncherWhenLoaded(props: Parameters<ShipLauncherPart>[0]) {
  const [Launcher, setLauncher] = useState<ShipLauncherPart | null>(() => loadedShipLauncher)
  const [failed, setFailed] = useState<unknown>(null)
  useEffect(() => {
    if (Launcher) return
    let live = true
    loadShipLauncher().then(
      (part) => live && setLauncher(() => part),
      (error: unknown) => live && setFailed(() => error ?? new Error('The ⌘K box could not load')),
    )
    return () => {
      live = false
    }
  }, [Launcher])
  // Fails as `lazy` did: to the error boundary, which shows it and reports it (a new version's reload hides it).
  if (failed) throw failed
  return Launcher ? <Launcher {...props} /> : null
}
/** Fetches the box's code once the app is idle after it draws. */
function usePreloadedLauncher() {
  useEffect(() => {
    if (loadedShipLauncher) return
    const load = () => void loadShipLauncher().catch(() => {})
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(load, { timeout: 3000 })
      return () => window.cancelIdleCallback(id)
    }
    const id = setTimeout(load, 1500)
    return () => clearTimeout(id)
  }, [])
}
import { AppProvider, ErrorBoundary } from '@estiva-app/ui'
import { CrashOnPurpose, ScreenSteps, errorReporter } from '@/lib/errorReports'
import { useReportFailure } from '@/lib/failureReports'
import { createFolder, me, peopleIn, projectStatus, resolveInbound, noteRefs, settleClaims, useDirectory, useWorkspace, type DirectoryView, type FolderState, type WorkspaceState, installReadStateFlush } from '@/api'
import { AppShell } from '@/components/AppShell'
import { Banner } from '@/components/Banner'
import { ToastProvider, useToast, type ToastOptions } from '@/components/ui/Toast'
import { TooltipProvider } from '@/components/ui/Tooltip'
import { PageSkeleton, skeletonFor } from '@/components/PageSkeleton'
import { IdentityMenu } from '@/components/IdentityMenu'
import { ShipSidebar, type SidebarEntry, type SidebarFolder, type SidebarPlace } from '@/components/ShipSidebar'
import { placedIn } from '@/lib/placement'
import { isSiblingHost } from '@/lib/topicLinks'
import { EmptyState } from '@/components/ui/EmptyState'
import { reloadFolders, topLevelFolders, useFolders } from '@/api/useFolders'
import { useTeamsYouAreIn } from '@/api/useTeamsYouAreIn'
import { NewFolderDialog, type TeamVisibility } from '@/components/NewFolderDialog'
import { FolderPage } from '@/pages/FolderPage'
import { HandoffPage } from '@/pages/HandoffPage'
import { IssuePage } from '@/pages/IssuePage'
import { DrawnFromCopy, TeamsYouAreIn } from '@/pages/useHeldPick'
import { IssuesPage } from '@/pages/IssuesPage'
import { ProjectPage } from '@/pages/ProjectPage'
import { act, type Say } from '@/pages/act'
import { ProjectsPage, storedLayout } from '@/pages/ProjectsPage'
import { TopicPage } from '@/pages/TopicPage'
import { TopicsPage } from '@/pages/TopicsPage'
import { ensureTopics, prefetchTopics } from '@/api/topics'
import { useSidebarTopics } from '@/api/useSidebarTopics'
import { isTopicAddress } from '@/lib/topicLinks'
import { ID_CONFIG, RELAY_URL } from './config'
import { beginSignIn, beginSignOut, noteSignOut, signInAvailable, signedIn } from './auth/estivaId'
import { forgetKeyAnswered, useSignerSilent } from './auth/deviceKeys'
import { clearDeviceCopy } from './nostr/deviceCopy'
import { type FolderSummary, type ForeignObject } from '@estiva-app/interop'
import { PlainFile } from '@/components/PlainFile'
import { OpenedElsewhere } from '@/components/OpenedElsewhere'
import { safeLink } from '@/lib/handoff'
import { useAppsVersion } from '@/api/appsVersion'
import { loadLinkWords } from '@/api/fileLinks'
import { followApps } from '@/api/followApps'
import { useStatusWords } from '@/nostr/statusWords'
import { fileIdOfAddress } from '@/lib/fileLinks'
import { naddrToAddr } from '@estiva-app/protocol'
import type { Opened } from '@/api/useWorkspace'
import { ThreadsContext } from '@/api/useThreads'
import { archivesOf, type Archives } from '@/lib/archive'
import { useSidebarFold } from '@/lib/sidebarFold'
import { pageTitleOf, useTabTitle } from '@/lib/tabTitle'
import { MentionPeopleProvider, WorkspacePeopleProvider, mentionPeople, workspacePeople } from '@/components/editing/mentionables'
import { useRoster } from '@/api/useRoster'
import { failedOnTheWay, isRelayBusy } from '@/lib/relayBudget'
import { useAnyStillLoading } from '@/lib/stillLoading'
import { COULD_NOT_LOAD, loadFailure, refusalReason, refusalSentence, WAITING_LINE } from '@estiva-app/conversation'
import { HOME, go, href, navigateTo, replace, useRoute, type Route } from './router'

/**
 * The app: the shell around whichever page the hash names, fed from the
 * relay through the seam. The pages themselves are the reviewed view
 * components; this file only decides which one is on screen and hands it
 * the fold's data.
 */
export default function App() {
  return (
    /*
      The providers the package asks for, outside everything else: tooltips
      share one delay across a row (B6, D23), the toast has one place to live
      (D35), and every link changes page through Ship's router rather than
      reloading (AppProvider, 0.60.0 — Ship's own NavItem existed only for
      that). Here rather than in main.tsx so that a test which renders <App />
      gets them too.
    */
    <AppProvider navigate={navigateTo}>
      <TooltipProvider>
        <ToastProvider>
          <Shell />
        </ToastProvider>
      </TooltipProvider>
    </AppProvider>
  )
}

function Shell() {
  const route = useRoute()
  const { state: read, partial, error, clock, loading, busy, refresh, wantThreads, fromCopy } = useWorkspace(openedBy(route))
  // A status worded anew (ANE-4): every list made from the workspace is made again with the new word.
  const words = useStatusWords()
  const state = useMemo(() => (read && words ? { ...read } : read), [read, words])
  const signerSilent = useSignerSilent()
  const stillLoading = useAnyStillLoading()
  // The two banners drawn here rather than said: the workspace could not be read (PROD-5).
  useReportFailure(clock || error ? 'not-loaded' : undefined)
  const folders = useFolders()
  // The teams: what the sidebar lists, what a new project is filed into (FOL-2).
  const teams = useMemo(() => (folders ? topLevelFolders(folders) : undefined), [folders])
  // Which of them you are in, for the sidebar's Other teams (Katerina, 23 November, as Peek's Teams column).
  const yours = useTeamsYouAreIn(useMemo(() => teams?.map((team) => team.id), [teams]))
  // The last answer while the listing's next set of teams is asked: still the relay's rosters, and without it every
  // link card from the copy would drop the moment the copied listing gives way to the relay's (8f26f67d).
  const [lastYours, setLastYours] = useState(yours)
  if (yours && yours !== lastYours) setLastYours(yours)
  const teamsYouAreIn = yours ?? lastYours
  // What is archived, and what with (FOL-46): read against every Folder, archived teams included.
  const archives = useMemo(() => (state ? archivesOf(state, folders ?? []) : undefined), [state, folders])
  // Your five newest topics (TOPI-9), each folding to the work it lists once the workspace is read.
  const topicWork = useMemo(() => (state && !partial ? { projects: state.projects, issues: state.issues } : undefined), [state, partial])
  const sidebarTopics = useSidebarTopics(topicWork, archives, route)
  useTabTitle(pageTitleOf(route, state))
  const { showToast } = useToast()
  const { banner, say, clear } = useBanner(showToast)
  const [creatingFolder, setCreatingFolder] = useState(false)

  /*
    "New folder" (FOL-8): the write, then the Folder listing read again — a new
    Folder is a channel and a state, neither of which is in the fold — and the
    new Folder's page, which is where it is renamed.
  */
  const newFolder = useCallback(
    async (name: string, visibility?: TeamVisibility) => {
      let id: string | undefined
      let unlisted: string | undefined
      const ok = await act(
        'New team',
        async () => {
          const result = await createFolder(name, visibility)
          if (result.ok) ({ id, unlisted } = result)
          return result
        },
        say,
        reloadFolders,
        // The dialog stays, with what was typed and chosen (PRI-1's story "fails"), in Peek's words.
        () => `Couldn't create ${name}. Try again.`,
      )
      if (!ok || !id) return false
      // Created and not listed: opened anyway, so the one Folder that exists is the one on screen rather than a retry's second.
      if (unlisted) console.warn('[ship] team not listed', unlisted)
      say(unlisted ? `Created ${name}, but it could not be listed, so it is in no sidebar: ${refusalReason(unlisted)}.` : `Created ${name}`, unlisted ? 'error' : 'ok', 'not-added')
      go({ name: 'folder', id })
      return true
    },
    [say],
  )

  // Names and faces for everyone in the snapshot; re-read in full on navigation.
  // `@` offers the workspace's members, so their names are looked up too (CON-25); with no roster, the people in the snapshot.
  const roster = useRoster()
  const people = useMemo(() => (state ? peopleIn(state, me, roster) : [me]), [state, roster])
  const mentionKeys = useMemo(() => [...(roster ?? people)], [roster, people])
  const named = useMemo(() => [...new Set([...people, ...mentionKeys])], [people, mentionKeys])
  const directory = useDirectory(named, href(route))
  // By its two lookups, which change only when a profile arrives: the view itself is a new object every render.
  const { nameOf, personOf, profileOf } = directory
  const mentionable = useMemo(() => mentionPeople(mentionKeys, me, { nameOf, personOf, profileOf }), [mentionKeys, nameOf, personOf, profileOf])
  // Whom a linked issue's card offers as its assignee: the people the issue page's own picker draws from.
  const cardPeople = useMemo(() => workspacePeople(people, { profileOf }), [people, profileOf])

  useCanonicalPath(route)
  // Whole: the relay's own read of every team, not the device's copy nor the opened page's read alone.
  const inbound = useInbound(route, say, state, !!state && !partial && !fromCopy)
  /* Read markers are debounced, so the last few of a session would be lost when
     the tab goes away. `visibilitychange` is the one mobile browsers reliably
     fire when a tab is backgrounded or killed (CRO-8). */
  useEffect(() => installReadStateFlush(), [])

  // A number this tab has seen is never given again, though its issue is deleted or turned back meanwhile (SHI-101).
  useEffect(() => {
    if (state) noteRefs(state.issues)
  }, [state])

  // A key or ref this tab just claimed — on any page — that an earlier claim
  // holds moves to the next free one (SPEC §6.1, SHI-4). A no-op until this tab
  // has claimed something.
  useEffect(() => {
    if (!state || partial || !signedIn()) return
    void settleClaims(state).then((results) => {
      if (results.length) void refresh()
    })
  }, [state, partial, refresh])

  // The words a file's link is handed out with (LIN-4), read once the workspace is drawn, so a cold open does not
  // wait on them and Copy link rarely does.
  useEffect(() => {
    if (state && !partial) void loadLinkWords()
  }, [state, partial])

  // The apps are followed from the same moment, so the read above is the one it starts from.
  const drawn = !!state && !partial
  useEffect(() => (drawn ? followApps() : undefined), [drawn])

  const [navOpen, setNavOpen] = useSidebarFold()

  // ⌘K (KIN-6): one box for the whole app, about the issue or project open when it was opened, hidden rather than
  // thrown away while it holds a sentence or an answer; the top bar's search opens it and carries its dot. The box's
  // code loads on its first opening, so a cold open of Ship carries only the search.
  const launcherPeople = useMemo(
    () => mentionable.flatMap((p) => (p.pubkey ? [{ id: p.pubkey, name: p.name, ...(personOf(p.pubkey).picture ? { avatarSrc: personOf(p.pubkey).picture } : {}) }] : [])),
    [mentionable, personOf],
  )
  usePreloadedLauncher()
  const kept = useKeptLauncher(captureOpenFile, (box) => (
    <ShipLauncherWhenLoaded {...box} people={launcherPeople} say={(text) => say(text, 'error', null)} />
  ))

  const copyKey = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(me)
      say('Public key copied')
    } catch {
      window.prompt('Copy your public key:', me)
    }
  }, [say])

  return (
    <AppShell
      logo="Estiva Ship"
      onSearch={kept.toggle}
      searchPlaceholder="Search Ship..."
      {...(kept.searchStatus ? { searchStatus: kept.searchStatus, searchStatusLabel: kept.searchStatusLabel } : {})}
      navOpen={navOpen}
      onNavOpenChange={setNavOpen}
      identity={
        <IdentityMenu
          me={{ name: directory.nameOf(me), picture: directory.personOf(me).picture }}
          signedIn={signedIn()}
          relayUrl={RELAY_URL}
          idBase={ID_CONFIG?.base}
          onCopyKey={copyKey}
          {...(signInAvailable
            ? {
                // Signed in: end the session at Estiva ID, because clearing the
                // local token is not signing out (PEEK-122). Signed out: a loud
                // attempt, since the person just asked.
                // The copy on the device goes first, waiting at most a second, so a stuck IndexedDB never keeps
                // anyone signed in (SPD-4).
                // The key is expected to go with the sign-in: a later lock on this browser is no loss (PEEKS-7).
                onSignOut: signedIn()
                  ? () => {
                      noteSignOut()
                      forgetKeyAnswered()
                      void clearDeviceCopy().then(beginSignOut)
                    }
                  : () => void beginSignIn(),
              }
            : {})}
        />
      }
      banner={
        clock ? (
          <Banner tone="error">{clock}</Banner>
        ) : error ? (
          /* Never the server's own words ("query failed: NIP-98: replay detected", 1 Dec): those go to the console. */
          <LoadFailed
            line={loadFailure(error)}
            onRetry={() => {
              inbound.retry()
              void refresh()
            }}
          />
        ) : inbound.failed ? (
          <LoadFailed line={inbound.failed} onRetry={inbound.retry} />
        ) : busy || (signerSilent && (!state || stillLoading || route.name === 'inbound')) ? (
          /*
            The one case where a quota refusal is worth saying — SHI-12's rule
            is right whenever there is a workspace on screen and wrong before
            there is one. Without this the page is simply empty: no projects,
            no issues, no explanation, and nothing to distinguish it from an
            app that has stopped. A signer being asked again is the same wait
            (PEEKS-26).
          */
          <Banner tone="info">{WAITING_LINE}</Banner>
        ) : banner ? (
          /* An error stays until it is read, and the reader says when (D21's dismiss). */
          <Banner tone={banner.tone} onDismiss={clear}>
            {banner.text}
          </Banner>
        ) : undefined
      }
      /* The sidebar waits on the same read the page does, so it says so the
         same way — SHI-20. Before this it drew nothing at all while a full
         workspace read ran, beside a page already showing its shape.

         Folders are read separately and are not part of `state`, so they do
         not gate `loading`: the folder list arrives on its own schedule and an
         empty one is not the workspace still coming.

         While only the opened page is read (APP-4) the sidebar is still
         waiting, so it draws as it does with no state: its counts are of the
         whole workspace. */
      nav={
        <ShipSidebar
          {...sidebarProps(
            partial ? null : state,
            route,
            (teams ?? []).map((f) => ({ id: f.id, name: f.name, addresses: f.addresses, ids: f.ids, ...(f.private ? { private: true } : {}) })),
            archives,
          )}
          {...sidebarTopics}
          onNewFolder={() => setCreatingFolder(true)}
          loading={(!state && loading) || partial}
          foldersLoading={folders === undefined}
          {...(yours ? { yours } : {})}
        />
      }
    >
      {/* Everyone `@` and `!@` offer in any message box on the page (CON-25). */}
      <MentionPeopleProvider value={mentionable}>
        <WorkspacePeopleProvider value={cardPeople}>
          {/* Each page asks for the conversations it draws (APP-5). */}
          <ThreadsContext.Provider value={wantThreads}>
            <ScreenSteps />
            {/* A page that crashes shows "Something went wrong … try again" in
                its place, and the sidebar keeps working (PROD-4). Keyed by the
                page and what it shows, so opening any other page draws it
                afresh; a tab or view inside the same page does not. */}
            <ErrorBoundary key={pageKey(route)}>
              <CrashOnPurpose />
              {/* Waiting out the person's minute (busy) is still loading: the page's shape, not a blank page (SHI-61). */}
              <DrawnFromCopy.Provider value={!!fromCopy}>
                <TeamsYouAreIn.Provider value={teamsYouAreIn}>
                  {inbound.plain ? inbound.plain.unclaimed ? <PlainFile file={inbound.plain} nameOf={directory.nameOf} /> : <OpenedElsewhere file={inbound.plain} openUrl={safeLink(inbound.plain.openUrl)} /> : <Page route={route} state={partial && !opens(route, state) ? null : state} loading={loading || busy || partial} partial={partial} directory={directory} teams={teams} folders={folders} archives={archives} say={say} refresh={refresh} />}
                </TeamsYouAreIn.Provider>
              </DrawnFromCopy.Provider>
            </ErrorBoundary>
          </ThreadsContext.Provider>
        </WorkspacePeopleProvider>
      </MentionPeopleProvider>
      {creatingFolder && <NewFolderDialog onCreate={newFolder} onClose={() => setCreatingFolder(false)} />}
      {kept.launcher}
    </AppShell>
  )
}


/**
 * The project or issue the route opens, read before the whole workspace (APP-4):
 * its own page, or a `/o/<naddr>` — Peek's Open link — whose address already
 * names it while `useInbound` resolves it.
 */
/** Which page is open, as the page boundary's key: the kind of page and the object or team it shows. */
function pageKey(route: Route): string {
  const which =
    'd' in route ? route.d : 'id' in route ? route.id : 'naddr' in route ? route.naddr : 'ref' in route ? route.ref : (route.folder ?? '')
  return `${route.name}:${which}`
}

function openedBy(route: Route): Opened | undefined {
  if (route.name === 'project' || route.name === 'issue') return { kind: route.name, d: route.d }
  if (route.name !== 'inbound') return undefined
  try {
    const addr = naddrToAddr(route.naddr)
    const d = fileIdOfAddress(addr)
    if (d && addr.startsWith('30850:')) return { kind: 'project', d }
    if (d && addr.startsWith('30851:')) return { kind: 'issue', d }
  } catch {
    // A malformed link: `useInbound` says so.
  }
  return undefined
}

/** The opened page's own read holds what this route shows; any other route waits for the whole workspace (APP-4). */
function opens(route: Route, state: WorkspaceState | null): boolean {
  if (route.name === 'project') return !!state?.projects.some((project) => project.id === route.d)
  if (route.name === 'issue') return !!state?.issues.some((issue) => issue.id === route.d)
  return false
}

/** Which page the route names; an inbound reference shows nothing until it resolves. */
function Page({ route, state, loading, partial, directory, teams, folders, archives, say, refresh }: { route: Route; state: WorkspaceState | null; loading: boolean; partial: boolean; directory: DirectoryView; teams: FolderSummary[] | undefined; folders: FolderSummary[] | undefined; archives: Archives | undefined; say: Say; refresh: (folders?: string[]) => Promise<void> }) {
  // Topics reads its topics beside the workspace, not after it: the page itself waits for both. A topic's page
  // draws from the read Topics already holds, and reads only when there is none (SHIPS-4).
  useEffect(() => {
    if (route.name === 'topics') void prefetchTopics()
    if (route.name === 'topic') void ensureTopics()
  }, [route.name])
  /*
    The first read has not landed. This used to render nothing at all, which is
    what "Ship sometimes does not load the projects and issues" was: a full read
    takes ~1.1 s against production and longer when the relay is busy, and for
    all of it the page was blank with no indication anything was coming.

    A skeleton rather than a spinner, because the shape of what arrives is
    known — Skeleton's own page: "data is on its way and the shape of what
    arrives is known, show that shape". Each route's own shape (UIG-14): it
    was six rows everywhere, and the projects route arrives as a grid.

    A Folder first, before either: it is not handed `state` — its contents are
    not Ship's fold, they are resolved through whichever app owns each file —
    so it never waits for the workspace, and draws its own rows while its
    files load (UIG-14 C8). The workspace's skeleton used to sit there first.
  */
  if (route.name === 'folder') return <FolderPage id={route.id} folders={folders} directory={directory} state={state} archives={archives} say={say} />
  // Another app's file is not Ship's fold either: it resolves on its own (PRO-22).
  if (route.name === 'elsewhere') return <HandoffPage word={route.word} fileRef={route.ref} query={route.query} nameOf={directory.nameOf} />
  if (!state && loading) return <PageSkeleton {...skeletonFor(route, storedLayout() === 'cards')} />
  if (!state || !archives) return null
  // A Folder's Projects and Issues are placed by the Folders' listing: until it lands, what is in the Folder is unknown, not nothing (SHIPS-5).
  if ((route.name === 'projects' || route.name === 'issues') && route.folder && !teams) return <PageSkeleton {...skeletonFor(route, storedLayout() === 'cards')} />
  switch (route.name) {
    case 'topics':
      return <TopicsPage folders={folders} folder={route.folder} say={say} directory={directory} />
    case 'topic':
      return <TopicPage key={route.d} d={route.d} state={state} folders={folders} archives={archives} directory={directory} say={say} refresh={refresh} />
    case 'projects':
      return <ProjectsPage key={route.folder} state={state} directory={directory} teams={teams} archives={archives} tab={route.tab ?? 'active'} folder={route.folder} say={say} refresh={refresh} />
    case 'issues':
      return <IssuesPage key={route.folder} state={state} directory={directory} teams={teams} archives={archives} folder={route.folder} say={say} refresh={refresh} />
    case 'project':
      return <ProjectPage state={state} partial={partial} directory={directory} teams={teams} archives={archives} d={route.d} view={route.view} tab={route.tab ?? 'overview'} entry={route.entry} say={say} refresh={refresh} />
    case 'issue':
      return <IssuePage state={state} directory={directory} teams={teams} archives={archives} d={route.d} say={say} refresh={refresh} />
    default:
      return <EmptyState icon={<IconLink size={16} stroke={1.5} />} message="Resolving reference…" />
  }
}

/**
 * The sidebar's numbers, on the old app's rules (`renderSidebar`): Issues
 * counts open issues outside archived projects; Projects counts the projects
 * not archived.
 *
 * Archived is FOL-46's rule (`archivesOf`): an issue archived itself or with
 * its project is not counted, and a project archived itself or with its team
 * is not listed. Without `archives` only a project's own flag is read.
 */
export function sidebarProps(
  state: FolderState | null,
  route: Route,
  folders: SidebarFolder[] = [],
  archives: Archives | undefined = state ? archivesOf(state) : undefined,
) {
  const projects = state?.projects ?? []
  // Open work by what its status means (EAC-3), so a status Ship does not list still counts.
  const isOpen = (stage: string | undefined) => stage !== 'done' && stage !== 'dropped'
  const issues = (state?.issues ?? []).filter((i) => !archives?.ofIssue(i))
  const openIssues = issues.filter((i) => isOpen(i.stage)).length
  // The number on Projects' Active tab, the one the entry opens (SHIPS-7). A deleted project is in no list (SPEC §6.5).
  const activeProjects = projects.filter((p) => !p.deleted && !archives?.ofProject(p.addr) && p.stage === 'started').length
  // The team a project is in, by its state's listing and then its own Folder (FOL-5); the first, if two list it.
  const teamOf = (projectAddr: string | undefined) => {
    const project = projectAddr ? projects.find((p) => p.addr === projectAddr) : undefined
    return project ? placedIn({ addr: project.addr, folder: project.contentFolder }, folders)[0]?.id : undefined
  }
  /*
    A project or an issue marks its team's Projects or Issues and opens that
    team's fold (Miky, 2 November); one in no team marks the top entry. A
    topic's page is under Topics (SHIPS-4). Another app's file is none of the
    sidebar's places, so none is lit.
  */
  const current: SidebarPlace | undefined =
    route.name === 'project'
      ? { entry: 'projects', folder: teamOf(projects.find((p) => p.id === route.d)?.addr) }
      : route.name === 'issue'
        ? { entry: 'issues', folder: teamOf(state?.issues.find((i) => i.id === route.d)?.projectAddr) }
        : route.name === 'folder'
          ? { folderId: route.id }
          : route.name === 'topics' || route.name === 'projects' || route.name === 'issues'
            ? { entry: route.name, folder: route.folder }
            : undefined
  // A topic's page lights its own row among your topics (`openTopic`); a project or an issue is lit under the initiative it was
  // clicked under, else under its team: the sidebar keeps one place lit (Katerina, 23 November).
  const openFile =
    route.name === 'project' ? projects.find((p) => p.id === route.d)?.addr : route.name === 'issue' ? state?.issues.find((i) => i.id === route.d)?.addr : undefined
  return {
    openIssues,
    activeProjects,
    hrefFor: (entry: SidebarEntry, folder?: string) =>
      href({ name: entry, folder }),
    folders,
    current,
    ...(openFile ? { openFile } : {}),
  }
}

/**
 * The old app's `say`, split the way D14 and D35 rule: an "ok" note is a
 * toast that fades on its own (the package's, bottom-left, five seconds), and
 * an error is a banner under the top bar that stays until it is dismissed or
 * the next one replaces it. Before 0.10.0 both were the banner, the "ok" kind
 * on a four-second timer of this file's own.
 */
function useBanner(showToast: (options: ToastOptions) => void) {
  const [banner, setBanner] = useState<{ tone: 'error'; text: string } | null>(null)
  const say = useCallback<Say>(
    (text, tone = 'ok', failure) => {
      if (tone === 'ok') showToast({ label: text, type: 'success' })
      else {
        setBanner({ tone, text })
        if (failure !== null) errorReporter.failure(failure ?? 'unnamed')
      }
    },
    [showToast],
  )
  const clear = useCallback(() => setBanner(null), [])
  return { banner, say, clear }
}

/**
 * Give the bare app URL a route, so `/` becomes `/issues`.
 *
 * **Only the bare URL.** This used to normalise the address bar to
 * `href(route)` for *any* route, which SHI-16 made wrong twice over.
 *
 * It looped. The old comment said "`replace` does not fire `hashchange`, so
 * this cannot loop" — true of a hash router, and no longer true: `replace` now
 * dispatches `popstate` because the browser does not fire one for a
 * `history` call the app made. Each dispatch re-parsed the location into a
 * fresh route object, `[route]` saw a new identity, and the effect ran again.
 * The test suite hung rather than failed, which is how it announced itself.
 *
 * And it would have eaten the slug. A route parsed from
 * `/issue/billing-entry-<uuid>` carries no slug — §7.2 says nothing resolves
 * through one — so `href` rebuilds the path without it, the strings differ, and
 * the address bar loses the human-readable half of every link somebody follows.
 *
 * A misspelt path is left alone deliberately: it renders the issue list, and
 * rewriting the URL would hide that the link was broken rather than fix it.
 */
function useCanonicalPath(route: Route) {
  useEffect(() => {
    if (route.name === 'inbound') return
    // `/app` too: the root of Ship's own pages, which has none of its own (PRO-22).
    if (location.pathname === '/' || location.pathname === '' || /^\/app\/?$/.test(location.pathname)) replace(route)
  }, [route])
}

/**
 * Land an inbound `#/o/<naddr>` — a reference pasted from Peek — on the
 * right surface, or on the issue list with a reason. `replace`, not `go`:
 * Back should not bounce off a route that immediately redirects again.
 */
function useInbound(route: Route, say: Say, state: WorkspaceState | null, whole: boolean): { failed?: string; plain?: ForeignObject; retry: () => void } {
  // A file no app here opens, with the link it is for: its page is this route's own (fb6e45f8).
  const [plain, setPlain] = useState<{ naddr: string; file: ForeignObject } | null>(null)
  const plainOf = useRef<string>(undefined)
  const [pendingEntry, setPendingEntry] = useState<{ naddr: string; about: string; d: string; todo?: true }>()
  /* Bumped to ask a busy relay again. Tied to the link it is for, so another
     link starts at 0 without a reset that would run the read twice. */
  const [attempt, setAttempt] = useState<{ naddr: string; n: number } | null>(null)
  const naddr = route.name === 'inbound' ? route.naddr : null
  const n = attempt && attempt.naddr === naddr ? attempt.n : 0
  // The link that did not load and its line: drawn while that link is still the page, so it goes when the person does.
  const [failure, setFailure] = useState<{ naddr: string; line: string } | null>(null)
  const failed = failure && failure.naddr === naddr ? failure.line : undefined
  useReportFailure(failed ? 'not-loaded' : undefined)
  const retry = useCallback(() => {
    if (naddr === null) return
    setFailure(null)
    setAttempt((was) => ({ naddr, n: (was?.naddr === naddr ? was.n : 0) + 1 }))
  }, [naddr])
  // An app was added or removed (ANE-4): who opens this file is asked again, its plain page staying until that answers.
  const apps = useAppsVersion()
  const seenApps = useRef(apps)
  useEffect(() => {
    if (seenApps.current === apps) return
    seenApps.current = apps
    retry()
  }, [apps, retry])
  useEffect(() => {
    if (naddr === null) return
    // A topic has its page here (SHIPS-4): it reads the topic itself, and says when the reader cannot.
    const topic = topicOfNaddr(naddr)
    if (topic) return replace({ name: 'topic', d: topic })
    let cancelled = false
    let retry: ReturnType<typeof setTimeout> | undefined
    resolveInbound(naddr)
      .then((found) => {
        if (cancelled) return
        // The relay answered: the line is no longer true (SHI-12 — no red over a correct page).
        setFailure(null)
        // Its plain page is open and an app was added that opens it (ANE-4): the page says which app, and stays.
        if (found?.kind === 'claimed' && plainOf.current === naddr) return setPlain({ naddr, file: found.file })
        if (!found || found.kind === 'claimed') {
          say('Could not resolve that reference — you may not have access to its team.', 'error', 'not-resolved')
          return replace(HOME)
        }
        // A highlight marked on a page, in no project: it opens on its page, in the app that draws it (HIGH-4). The
        // link comes from a manifest any member may publish, so the tab goes there by itself only on a host beside
        // this one, never on this one (a link back here would load forever) — as TopicPage sends a reader to Peek.
        if (found.kind === 'elsewhere') {
          if (found.url && isSiblingHost(found.url, window.location.hostname)) return window.location.replace(found.url)
          say('Couldn’t open the page this signal is on.', 'error', 'not-resolved')
          return replace(HOME)
        }
        if (found.kind === 'plain') {
          plainOf.current = naddr
          return setPlain({ naddr, file: found.file })
        }
        // The resolved object's `d`, whole: an id a file can have, or no page (LIN-4).
        const d = fileIdOfAddress(found.addr)
        if (!d) {
          say('That reference resolved to something without an identifier.', 'error', 'not-resolved')
          return replace(HOME)
        }
        // A Journal entry opens beside its project's Journal (THE-28): which project, once the workspace has it.
        if (found.kind === 'entry') return setPendingEntry({ naddr, about: found.about, d, ...(found.todo ? { todo: true as const } : {}) })
        replace(found.kind === 'project' ? { name: 'project', d, view: 'table' } : { name: 'issue', d })
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        /*
          A relay that stayed busy through protocol's quiet retries has not
          judged the address (APP-9): keep the route, say so once, and ask
          again. Declaring a good link invalid would send the person to the
          issue list with a false reason. A read that failed on the way has
          not judged it either (PEEKS-26).
        */
        // A plain page is drawn: it is only asked again for an app that changed (ANE-4), so it stays and says nothing of this.
        const drawn = plainOf.current === naddr
        if (drawn || isRelayBusy(reason) || failedOnTheWay(reason)) {
          if (!drawn) setFailure({ naddr, line: loadFailure(reason) })
          retry = setTimeout(() => setAttempt({ naddr, n: n + 1 }), INBOUND_BUSY_RETRY_MS)
          return
        }
        setFailure(null)
        say('That reference is not a valid nostr address.', 'error', 'link-not-valid')
        replace(HOME)
      })
      .finally(() => {
        // `replace` does not fire hashchange; tell the router by hand.
        if (!cancelled && retry === undefined) dispatchEvent(new HashChangeEvent('hashchange'))
      })
    return () => {
      cancelled = true
      clearTimeout(retry)
    }
  }, [naddr, say, n])
  useEffect(() => {
    /* Only while its own link is still the page (SHI-85): once it has landed, or the person has gone elsewhere, a
       later change to the workspace would otherwise send them back to the entry. */
    if (!pendingEntry || pendingEntry.naddr !== naddr || !state) return
    const { about, d, todo } = pendingEntry
    const projectAddr = state.issues.find((issue) => issue.id === about)?.projectAddr
    const project = state.projects.find((p) => p.id === about) ?? state.projects.find((p) => p.addr === projectAddr)
    if (!project) {
      /* The device's copy, saved before the issue was made, or one page's own read does not hold it yet (SHI-85):
         only the relay's whole read can say it is not there for this person. */
      if (!whole) return
      say('Could not find the project that entry is about — you may not have access to its team.', 'error', 'not-resolved')
      replace(HOME)
    } else {
      // A To-do beside its project's Issues tab, in Scope to decide (SCO-5); a Journal entry beside the Journal.
      replace({ name: 'project', d: project.id, view: 'table', tab: todo ? 'issues' : 'journal', entry: d })
    }
    dispatchEvent(new HashChangeEvent('hashchange'))
  }, [pendingEntry, naddr, state, whole, say])
  return { failed, ...(plain && plain.naddr === naddr ? { plain: plain.file } : {}), retry }
}

/** The banner of a read that gave up: "Try again" beside it when asking again may help, so not for a wrong clock or a spent minute. */
function LoadFailed({ line, onRetry }: { line: string; onRetry: () => void }) {
  return (
    <Banner tone="error" {...(line === COULD_NOT_LOAD ? { action: { label: 'Try again', onClick: onRetry } } : {})}>
      {line}
    </Banner>
  )
}

/** The `d` of the topic an inbound `/o/<naddr>` names, or undefined for any other file or a malformed link. */
function topicOfNaddr(naddr: string): string | undefined {
  try {
    const addr = naddrToAddr(naddr)
    return isTopicAddress(addr) ? (fileIdOfAddress(addr) ?? undefined) : undefined
  } catch {
    return undefined
  }
}

/** How long an inbound link waits before asking a busy relay again (APP-9). */
const INBOUND_BUSY_RETRY_MS = 10_000
