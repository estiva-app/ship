/**
 * Four times the workspace is about four times the work, for what Ship works out per file on every live update (EVE-10).
 *
 * The answers were right while each file walked every change or conversation, so no test noticed. This counts how often
 * the lists are looked at, at one size and at four times that size, not time: a walk per file makes it about sixteen.
 */
import { describe, expect, it, vi } from 'vitest'
import { conversationsAbout, type Conversation } from '@/nostr/conversations'
import { archivesOf } from './archive'
import { topicPageOf } from './topics'

vi.mock('@/api/foreign', () => ({ topicAsDrawn: () => ({ title: 'A topic', meta: [] }) }))

const ME = 'a'.repeat(64)
const won = (value: string, id: string) => ({ value, by: ME, at: 10, id })

/** `size` projects of four archived issues each, every issue with one conversation. `reads` counts looks at the lists. */
function workspace(size: number) {
  const work = { reads: 0 }
  const counted = <T extends object, K extends keyof T>(item: T, key: K): T => {
    const value = item[key]
    return Object.defineProperty(item, key, { enumerable: true, get: () => (work.reads++, value) })
  }
  const projects = [...Array(size)].map((_, i) => ({ addr: `30850:${ME}:p${i}`, id: `p${i}`, title: `Project ${i}`, status: 'in_progress', fields: {} }))
  const of = projects.flatMap((project) => [0, 1, 2, 3].map((n) => ({ project: project.addr, d: `${project.id}-${n}` })))
  const issues = of.map(({ project, d }) =>
    counted({ addr: `30851:${ME}:${d}`, id: d, title: d, status: 'todo', projectAddr: project, fields: { archived: won('true', `c-${d}`) } }, 'projectAddr'),
  )
  const activity = of.map(({ d }) => counted({ id: `c-${d}`, target: `30851:${ME}:${d}`, field: 'archived', value: 'true', note: `Done with ${d}` }, 'id'))
  const conversations = of.map(({ d }) => counted({ id: `t-${d}`, about: [`30851:${ME}:${d}`] } as Conversation, 'about'))
  return { projects, issues, activity, conversations, work }
}

const nothingArchived = { ofIssue: () => undefined, ofProject: () => undefined }
/** Each answer, as how many files it answered for: all of them, or the count would measure nothing. */
const asked: Record<string, (w: ReturnType<typeof workspace>) => number> = {
  'what is archived, with each resolution': (w) => {
    const archives = archivesOf(w as never)
    return w.issues.filter((issue) => archives.ofIssue(issue)?.resolution === `Done with ${issue.id}`).length
  },
  'each issue’s count of conversations': (w) => w.issues.filter((issue) => conversationsAbout(w.conversations, issue.addr).length === 1).length,
  'a topic’s projects, each with its progress': (w) => {
    const listed = w.projects.map((project) => ({ address: project.addr, file: project.id }))
    const page = topicPageOf({ address: `30840:${ME}:t`, folder: 'f', listed, object: { slots: {} } } as never, w as never, nothingArchived)
    return page.live.reduce((sum, row) => sum + (row.kind === 'project' ? (row.progress?.total ?? 0) : 0), 0)
  },
}

describe('four times the workspace is not sixteen times the work', () => {
  it.each(Object.entries(asked))('%s', (_, ask) => {
    const readsOf = (size: number) => {
      const w = workspace(size)
      expect(ask(w)).toBe(w.issues.length)
      return w.work.reads
    }
    expect(readsOf(80)).toBeLessThan(readsOf(20) * 6)
  })
})
