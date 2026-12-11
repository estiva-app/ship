import { useEffect, useState } from 'react'
import { resolveForeign } from './foreign'
import { passageStates, type Passage, type PassageState } from './passageStates'

/**
 * The states of a signal's passages on its page, read once when it is opened: one read of the page's text (load cost,
 * HIGH-8). Undefined while reading, when there is no page, or when it cannot be read. Several signals can come from
 * one page, so the states belong to these passages on this page, and another signal's are never shown.
 */
export function usePassageStates(page: string | undefined, passages: readonly Passage[]): PassageState[] | undefined {
  const [states, setStates] = useState<{ key: string; states: PassageState[] }>()
  const judged = passages.some((p) => p.blocks?.length)
  const key = `${page ?? ''}\n${JSON.stringify(passages)}`
  useEffect(() => {
    if (!page || !judged) return
    let live = true
    const asked = JSON.parse(key.slice(key.indexOf('\n') + 1)) as Passage[]
    resolveForeign(page, { full: true })
      .then((object) => {
        const body = object?.slots.body
        if (live && body) setStates({ key, states: passageStates(asked, body.value, body.format) })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [page, judged, key])
  return states && states.key === key ? states.states : undefined
}
