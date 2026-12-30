import { byActivity, type FolderSummary, type ReadTopic, type TopicsRead } from '@estiva-app/interop'
import { topicAsDrawn } from '@/api/foreign'
import { progressOf, type Stage } from '@/nostr/kinds'
import { issueStatuses, projectStatus } from '@/nostr/statusWords'
import { href } from '@/router'
import type { Archives } from './archive'
import { groupedBy } from './grouped'
import { statusLabel } from './issues'
import { dOf } from './fileLinks'
import { placedIn } from './placement'
import { topicHref, topicInPeek } from './topicLinks'

/** One row on Ship's Topics, which is Explore topics (TOPI-9): the same columns in every app. */
export interface TopicRowData {
  address: string
  title: string
  /** The line under its name; absent, nothing is drawn there. */
  summary?: string
  /** Its page here (SHIPS-4): a route for `linkTo`. */
  href: string
  /** Its team's name; absent until the teams are read. */
  team?: string
  /** How many people it lists (record a-place-lists-who-chose-a-level-and-its-teams-members); `undefined` until read. */
  members?: number
  /** Who it lists, by key, in the listing's order: the first three are its row's faces. Absent until read. */
  people?: readonly string[]
  /** When anything last happened in it, Unix seconds (the shared rule, TOPI-10); `undefined` until read. */
  active?: number
  archived: boolean
  /** You are in it: no Join on it. */
  yours: boolean
}

export type TopicsTab = 'all' | 'yours' | 'others' | 'archived'

/** What the rows draw beside the topics read: each read on its own, `undefined` until it lands. */
export interface TopicFacts {
  /** Each topic's newest activity (interop's `readTopicActivity`). */
  at?: ReadonlyMap<string, number>
  /** Who each topic lists, by key; `undefined` for a topic whose people could not be judged. */
  members?: ReadonlyMap<string, readonly string[] | undefined>
  /** The teams, each with the list it keeps: which team a topic is in ({@link placedIn}), for its row and for `folder`. */
  folders?: readonly FolderSummary[]
}

const byTitle = (a: TopicRowData, b: TopicRowData) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })

/**
 * Whether a topic is yours, for the sidebar's five and the Your topics tab
 * alike: you follow it by the shared fold (interop's `following.in`: made,
 * joined, added or a level chosen since your last leave; writing in one is not
 * following it), it is not archived, and you did not mute it, as Peek's switch
 * shows a mute as Not following (`muted`, your `estiva:muted:v1`; until it is
 * read, nothing is taken out). Peek's column leaves out the same two, so the
 * two apps' orders agree.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/writing-in-a-place-never-follows-it.md
 */
const isYours = (topic: ReadTopic, archived: boolean, muted?: ReadonlySet<string>) => topic.yours && !archived && !muted?.has(topic.address)

/**
 * Which topics Ship's Topics draws on each tab: every topic you can open
 * (TOPI-9; Miky, 6 Nov — also those listing no project or issue), never a
 * space: Ship is project management, conversation is Peek's. It is under
 * Archived when it is archived in Peek, and only then. `folder` keeps only the
 * topics in that team.
 *
 * A topic is in the team whose list names it, as Peek shows it, never the one
 * it was made in: a move changes the list, and its record keeps the old team
 * (PEE-103).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-topic-lives-in-exactly-one-team.md
 *
 * Your topics come newest activity first, the order of the sidebar's five and
 * of Peek's list (`byActivity`); All, Other topics and Archived A to Z. Your
 * topics' order needs `facts.at`; without it they are A to Z too.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-space-is-the-teams-own-mark-on-a-topic-it-lists.md
 */
export function topicsByTab(read: TopicsRead, facts: TopicFacts = {}, folder?: string, muted?: ReadonlySet<string>): Record<TopicsTab, TopicRowData[]> {
  const lists: Record<TopicsTab, TopicRowData[]> = { all: [], yours: [], others: [], archived: [] }

  for (const topic of read.topics) {
    if (topic.space) continue
    // One team only: a topic an old double listing left on two lists is never under both.
    const [placed] = placedIn({ addr: topic.address, folder: topic.folder }, facts.folders ?? [])
    if (folder && placed?.id !== folder) continue
    const drawn = topicAsDrawn(topic.address, topic.folder, topic.object)
    const team = placed && (placed.name ?? 'Untitled team')
    const people = facts.members?.get(topic.address)
    const active = facts.at?.get(topic.address)
    const yours = isYours(topic, drawn.archived, muted)
    const row: TopicRowData = {
      address: topic.address,
      title: drawn.title,
      // A file's summary is its subtitle slot, built in for every kind (SPEC §6.12).
      ...(topic.object.slots.subtitle?.value ? { summary: topic.object.slots.subtitle.value } : {}),
      href: topicHref(topic.address, drawn.title),
      ...(team ? { team } : {}),
      ...(people !== undefined ? { members: people.length, people } : {}),
      ...(active ? { active } : {}),
      archived: drawn.archived,
      yours: topic.yours && !muted?.has(topic.address),
    }
    if (drawn.archived) {
      lists.archived.push(row)
      continue
    }
    lists.all.push(row)
    lists[yours ? 'yours' : 'others'].push(row)
  }
  for (const list of Object.values(lists)) list.sort(byTitle)
  if (facts.at) {
    const newest = byActivity(facts.at)
    lists.yours.sort((a, b) => newest(a.address, b.address))
  }
  return lists
}

/**
 * The tabs once you joined these here: each leaves Other initiatives and is in Your initiatives at once, in the order
 * Your initiatives keeps (newest activity first, with `at`; else A to Z), as Peek's and Leaf's Join move it (Miky, 10 Nov).
 */
export function joinedToYours(lists: Record<TopicsTab, TopicRowData[]>, joined: ReadonlySet<string>, at?: ReadonlyMap<string, number>): Record<TopicsTab, TopicRowData[]> {
  const arriving = lists.others.filter((row) => joined.has(row.address))
  if (arriving.length === 0) return lists
  const yours = [...lists.yours, ...arriving]
  if (at) {
    const newest = byActivity(at)
    yours.sort((a, b) => newest(a.address, b.address))
  } else yours.sort(byTitle)
  return { ...lists, yours, others: lists.others.filter((row) => !joined.has(row.address)) }
}

/** The topics yours by {@link isYours}, by address: what the sidebar and Your topics order. */
export function yourTopics(read: TopicsRead, muted?: ReadonlySet<string>): string[] {
  return read.topics
    .filter((topic) => !topic.space && isYours(topic, topicAsDrawn(topic.address, topic.folder, topic.object).archived, muted))
    .map((topic) => topic.address)
}

/** One of your topics in the sidebar: its page, and the projects and issues it lists, in its page's order. */
export interface SidebarTopic {
  /** Its address. */
  id: string
  title: string
  href: string
  work: { id: string; kind: 'project' | 'issue'; title: string; href: string }[]
}

/** How many of your topics the sidebar shows; the rest are on Explore topics, under Your topics (Miky, 6 Nov). */
export const TOPICS_SHOWN = 5

/**
 * The sidebar's topics (TOPI-9): your five newest, by the same rule and the
 * same "yours" as the Your topics tab, each with what its page lists that is
 * not archived, projects then issues, each in the order the topic lists them
 * ({@link topicPageOf}): the topic's one arranged order (TOPI-5).
 *
 * `topics` are your topics, already judged (ALO-17): interop's lean read on
 * most pages, {@link yourTopicsOf} the Topics page's read on Topics and a
 * topic's page; `at` orders them, newest first.
 */
export function sidebarTopicsOf(topics: readonly ReadTopic[], at: ReadonlyMap<string, number>, work: TopicPageWork, archives: Archives): SidebarTopic[] {
  const newest = byActivity(at)
  return [...topics]
    .sort((a, b) => newest(a.address, b.address))
    .slice(0, TOPICS_SHOWN)
    .map((topic) => {
      const page = topicPageOf(topic, work, archives)
      return {
        id: topic.address,
        title: page.title,
        href: topicHref(topic.address, page.title),
        work: page.live.map((row) => ({ id: row.address, kind: row.kind, title: row.title, href: row.href })),
      }
    })
}

/** Your topics in a read of every topic, by {@link yourTopics}: what the sidebar draws on Topics and a topic's page. */
export function yourTopicsOf(read: TopicsRead, muted?: ReadonlySet<string>): ReadTopic[] {
  const yours = new Set(yourTopics(read, muted))
  return read.topics.filter((topic) => yours.has(topic.address))
}

/** A Leaf document's kind: what a topic's Documents lists (interop's `LISTED_FILE_KINDS`). */
export const DOCUMENT_KIND = 30842

/** Ship's own kinds, a project and an issue: one Ship does not hold is not another app's file. */
const SHIP_KINDS = [30850, 30851]

/** The topic a `d` names among these: none when no topic holds it, or two do (§13.1, as the hand-off reads it). */
export function topicOfD(topics: readonly ReadTopic[], d: string): ReadTopic | undefined {
  const held = topics.filter((topic) => dOf(topic.address) === d)
  return held.length === 1 ? held[0] : undefined
}

/** One project or issue on a topic's page: a project with its issues done, an issue with its status and project. */
export interface TopicWorkRow {
  address: string
  kind: 'project' | 'issue'
  title: string
  href: string
  status: { value: string; label: string }
  /** A project's issues done of all, archived-with-it ones counting as its card counts them. */
  progress?: { done: number; total: number }
  /** An issue's project, by title. */
  project?: string
  /** Its last edit: who made its newest change, and when, in seconds (TOPI-8; a project's too, for the page's When, A4). */
  edited?: { by: string; at: number }
  /** An issue's assignee, by key: its row's face on the initiative's page (Katerina, 18 November, A4: the Issues list's facts). */
  assignee?: string
}

/** Who made a file's newest change and when: its root's author until a field change is newer (TOPI-8). */
export function lastEditOf(file: { author: string; createdAt: number; fields: Record<string, { by: string; at: number }> }): { by: string; at: number } {
  let newest = { by: file.author, at: file.createdAt }
  // Who is in it (`member:`, `follow:`) is not an edit to it: joining an issue does not make you its last editor.
  for (const [name, field] of Object.entries(file.fields)) {
    if (name.startsWith('member:') || name.startsWith('follow:')) continue
    if (field.at > newest.at) newest = { by: field.by, at: field.at }
  }
  return newest
}

export interface TopicPageData {
  address: string
  title: string
  summary?: string
  folder: string
  archived: boolean
  /** "Conversation in Peek". */
  peekUrl?: string
  /** Its projects then its issues that are not archived, each in the order the topic lists them. */
  live: TopicWorkRow[]
  /** The archived ones, archived with their project or team as well as by themselves (FOL-46). */
  archivedWork: TopicWorkRow[]
  /** The Leaf documents it lists, by address, for one read of their titles. */
  documents: string[]
  /** Every other app's file it lists (neither Ship's nor a Leaf document), by address, read with the documents (A10). */
  files: string[]
}

/** Ship's projects and issues, with what their rows say. */
export interface TopicPageWork {
  /** `author`, `createdAt` and `fields` give a project row its last change (the page's When, A4). */
  projects: readonly { addr: string; id: string; title: string; status: string; deleted?: unknown; author?: string; createdAt?: number; fields?: Record<string, { by: string; at: number }> }[]
  /** `author`, `createdAt` and `fields` give an issue row its last edit; the sidebar's fold leaves them out. */
  issues: readonly { addr: string; id: string; title: string; status: string; stage?: Stage; projectAddr?: string; assignee?: string; author?: string; createdAt?: number; fields?: Record<string, { by: string; at: number }> }[]
}

/** The issues a project is the parent of, by its address. */
const issuesUnder = groupedBy<TopicPageWork['issues'][number]>((issue) => (issue.projectAddr ? [issue.projectAddr] : []))

/**
 * A topic's page (SHIPS-4, the approved story `TopicPage`): what it lists that
 * Ship holds as a project or an issue, projects first, split by archive; the
 * Leaf documents it lists; and any other app's file, as Leaf's initiative page
 * lists them (review of 23 November, A10). A project or an issue Ship does not
 * hold (deleted, not read) is none of these. Judged by Ship's own fold, as
 * Topics is.
 */
export function topicPageOf(topic: ReadTopic, work: TopicPageWork, archives: Archives): TopicPageData {
  const drawn = topicAsDrawn(topic.address, topic.folder, topic.object)
  const projects = new Map(work.projects.filter((project) => !project.deleted).map((project) => [project.addr, project]))
  const issues = new Map(work.issues.map((issue) => [issue.addr, issue]))
  const rows: { row: TopicWorkRow; archived: boolean }[] = []
  const documents: string[] = []
  const files: string[] = []
  for (const { address } of topic.listed) {
    if (!address) continue
    const project = projects.get(address)
    const issue = issues.get(address)
    if (project) {
      const of = issuesUnder(work.issues, project.addr).filter((i) => {
        const archive = archives.ofIssue(i)
        return !archive || !!archive.with
      })
      rows.push({
        archived: !!archives.ofProject(project.addr),
        row: {
          address,
          kind: 'project',
          title: project.title,
          href: href({ name: 'project', d: project.id, slug: project.title, view: 'table' }),
          status: (({ value, label }) => ({ value, label }))(projectStatus(project.status)),
          progress: progressOf(of),
          ...(project.author && project.createdAt !== undefined ? { edited: lastEditOf({ author: project.author, createdAt: project.createdAt, fields: project.fields ?? {} }) } : {}),
        },
      })
    } else if (issue) {
      const parent = issue.projectAddr ? projects.get(issue.projectAddr) : undefined
      rows.push({
        archived: !!archives.ofIssue(issue),
        row: {
          address,
          kind: 'issue',
          title: issue.title,
          href: href({ name: 'issue', d: issue.id, slug: issue.title }),
          status: { value: issue.status, label: statusLabel(issue.status, issueStatuses()) },
          ...(parent ? { project: parent.title } : {}),
          ...(issue.assignee ? { assignee: issue.assignee } : {}),
          ...(issue.author && issue.createdAt !== undefined ? { edited: lastEditOf({ author: issue.author, createdAt: issue.createdAt, fields: issue.fields ?? {} }) } : {}),
        },
      })
    } else if (address.startsWith(`${DOCUMENT_KIND}:`)) documents.push(address)
    else if (!SHIP_KINDS.some((kind) => address.startsWith(`${kind}:`))) files.push(address)
  }
  const projectsFirst = (list: TopicWorkRow[]) => [...list.filter((row) => row.kind === 'project'), ...list.filter((row) => row.kind === 'issue')]
  const peekUrl = topicInPeek(topic.object.openUrl, topic.address, drawn.title)
  return {
    address: topic.address,
    title: drawn.title,
    ...(topic.object.slots.subtitle?.value ? { summary: topic.object.slots.subtitle.value } : {}),
    folder: topic.folder,
    archived: drawn.archived,
    ...(peekUrl ? { peekUrl } : {}),
    live: projectsFirst(rows.filter((item) => !item.archived).map((item) => item.row)),
    archivedWork: projectsFirst(rows.filter((item) => item.archived).map((item) => item.row)),
    documents,
    files,
  }
}
