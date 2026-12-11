import { useEffect, useState } from 'react'
import { resolveForeign } from './foreign'
import { passageStates, type PassageState } from './passageStates'

/**
 * The states of a signal's passages on its page, read once when it is opened: one read of the page's text (load cost,
 * HIGH-8). Undefined while reading, when there is no page, or when it cannot be read.
 */
export function usePassageStates(page: string | undefined, passages: readonly { start: string; end?: string; blocks?: readonly string[] }[]): PassageState[] | undefined {
  const [states, setStates] = useState<{ page: string; states: PassageState[] }>()
  const judged = passages.some((p) => p.blocks?.length)
  useEffect(() => {
    if (!page || !judged) return
    let live = true
    resolveForeign(page, { full: true })
      .then((object) => {
        const body = object?.slots.body
        if (live && body) setStates({ page, states: passageStates(passages, body.value, body.format) })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
    // The passages are the signal's, fixed for a page: read again only for another page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, judged])
  return states && states.page === page ? states.states : undefined
}
