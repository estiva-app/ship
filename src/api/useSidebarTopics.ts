import { useMemo } from 'react'
import type { Archives } from '@/lib/archive'
import { sidebarTopicsOf, topicOfD, yourTopicsOf, type SidebarTopic, type TopicPageWork } from '@/lib/topics'
import type { Route } from '@/router'
import { landedAt, topicsGaveUpBusy, topicsReadAgain, useMuted, useTopicActivity, useTopics, useTopicsOnReturn, useYourTopics } from './topics'

/** The sidebar's topics, and where the route is among them. */
export interface SidebarTopics {
  /**
   * `busy`: the read gave up on a busy server; `retrying`: it failed on the way and is asked again on its own;
   * `failed`: it did not land for any other reason.
   */
  topics: SidebarTopic[] | 'loading' | 'failed' | 'busy' | 'retrying'
  /** The open topic's address, when the route is a topic's page. */
  openTopic?: string
}

/**
 * Your five newest topics for the sidebar (TOPI-9), read on open and again
 * when you come back to the tab, never live, so the five stay put while you
 * work (Miky, 6 Nov). Until the workspace is read they draw without their
 * projects and issues.
 *
 * Where they come from depends on the page (ALO-17). On Topics and a topic's
 * page, which read every topic anyway, from that read, the page's activity
 * and the one mute list the tab holds: the sidebar reads nothing of its own
 * there. Everywhere else, from interop's lean read of only your topics, one
 * per tab: no read of every topic for five names. Whichever of the two the
 * tab holds and landed last is drawn, on any page, so moving between pages
 * never steps back to an older five and never blanks them.
 */
export function useSidebarTopics(work: TopicPageWork | undefined, archives: Archives | undefined, route: Route): SidebarTopics {
  const onTopics = route.name === 'topics' || route.name === 'topic'

  // Topics and a topic's page: what the page reads.
  useTopicsOnReturn(onTopics)
  const read = useTopics(onTopics)
  const held = read === 'failed' ? undefined : read
  const { muted, settled } = useMuted(onTopics)
  // Your five wait for the mute list's first answer, so a muted topic is never drawn and then taken out.
  const fromPage = useMemo(() => (held && settled ? yourTopicsOf(held, muted) : undefined), [held, settled, muted])
  const addresses = useMemo(() => fromPage?.map((topic) => topic.address), [fromPage])
  // Away from Topics only the activity the tab holds: no read, and none again on return to the tab.
  const order = useTopicActivity(onTopics ? held : undefined, addresses)

  // Every other page: the lean read.
  const lean = useYourTopics(!onTopics)
  const leanRead = lean.read === 'failed' ? undefined : lean.read

  // Each source the tab holds, read or not on this page, and the one that landed last: moving between
  // pages never steps back to an older five, nor blanks them until the page's own source lands
  // (Miky, 6 Nov: the five stay put while you work).
  const again = topicsReadAgain(onTopics) || (onTopics && order.retrying)
  const { topics, yours } = useMemo(() => {
    const drawn = work ?? { projects: [], issues: [] }
    const page = fromPage && order.values ? { at: Math.max(landedAt(held), landedAt(order.values)), topics: fromPage, order: order.values } : undefined
    // The lean read brings your spaces too, for links to them: the sidebar never draws one.
    const yourRead = leanRead ? { at: landedAt(leanRead), topics: leanRead.topics.filter((topic) => !topic.space), order: leanRead.at } : undefined
    const [own, other] = onTopics ? [page, yourRead] : [yourRead, page]
    // The one that landed last; on a tie, this page's own; failed only with no five held at all.
    const latest = own && other ? (other.at > own.at ? other : own) : own
    const failed = onTopics ? read === 'failed' || order.failed : lean.read === 'failed'
    const source = latest ?? other
    return {
      topics: source ? sidebarTopicsOf(source.topics, source.order, drawn, archives ?? NO_ARCHIVES) : failed ? (topicsGaveUpBusy(onTopics) ? ('busy' as const) : again ? ('retrying' as const) : ('failed' as const)) : ('loading' as const),
      // Only your topics can be open in the sidebar: the only ones it draws.
      yours: source?.topics,
    }
  }, [onTopics, read, held, fromPage, order.values, order.failed, again, lean.read, leanRead, work, archives])
  const openTopic = route.name === 'topic' && yours ? topicOfD(yours, route.d)?.address : undefined
  return {
    topics,
    ...(openTopic ? { openTopic } : {}),
  }
}

/** Before the workspace is read: nothing is archived, as nothing is drawn under a topic yet. */
const NO_ARCHIVES: Archives = { ofIssue: () => undefined, ofProject: () => undefined }
