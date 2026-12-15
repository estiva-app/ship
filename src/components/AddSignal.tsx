import { useEffect, useState } from 'react'
import { CommandPalette, CommandPaletteSearch, type CommandPaletteRow } from '@estiva-app/ui'
import type { SignalHit } from '@/api/signalSearch'
import type { SignalTab } from '@/api/useSuggestedSignals'

/** How long typing pauses before the relay is asked, as Ctrl+K waits. */
export const SEARCH_PAUSE_MS = 250

const WORD_LABEL: Record<string, string> = {
  insight: 'Insight',
  question: 'Question',
  concern: 'Concern',
  blocker: 'Blocker',
  decision: 'Decision',
  update: 'Update',
  todo: 'To-do',
}

const PLACEHOLDER: Record<SignalTab, string> = {
  insights: 'Find an insight…',
  risks: 'Find a risk or question…',
  journal: 'Find a decision or update…',
  issues: 'Find a To-do…',
}

export interface AddSignalProps {
  tab: SignalTab
  /** The signals this project has already: shown as added, opened rather than added again. */
  here: ReadonlySet<string>
  search: (text: string, tab: SignalTab) => Promise<SignalHit[]>
  /** Resolves true once the add is written; the window closes then. */
  onAdd: (signal: SignalHit) => Promise<boolean>
  onOpenHere: (signal: SignalHit) => void
  onClose: () => void
}

/**
 * Add a signal (Miky, 15 Dec): the kit's find-and-act window, as Add to initiative uses it, searching the signals of
 * the tab's word the reader can read, from any app. A row adds it to the project; one already here says Added and
 * opens it.
 */
export function AddSignal({ tab, here, search, onAdd, onOpenHere, onClose }: AddSignalProps) {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<{ asked: string; hits: SignalHit[] } | 'failed' | undefined>()
  const [adding, setAdding] = useState(false)
  const asked = query.trim()
  useEffect(() => {
    if (!asked) return
    let live = true
    const timer = setTimeout(() => {
      search(asked, tab)
        .then((hits) => live && setFound({ asked, hits }))
        .catch(() => live && setFound('failed'))
    }, SEARCH_PAUSE_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [asked, tab, search])
  const hits = typeof found === 'object' && asked ? found.hits : []
  const rows: CommandPaletteRow[] = hits.map((hit) => ({
    id: hit.address,
    label: hit.title,
    description: WORD_LABEL[hit.word] ?? hit.word,
    ...(here.has(hit.d) ? { aside: 'Added' } : {}),
    onSelect: () => {
      if (here.has(hit.d)) return onOpenHere(hit)
      if (adding) return
      setAdding(true)
      void onAdd(hit).then((ok) => (ok ? onClose() : setAdding(false)))
    },
  }))
  const waiting = asked && (found === undefined || (typeof found === 'object' && found.asked !== asked))
  return (
    <CommandPalette open onOpenChange={(open) => !open && onClose()} label="Add signal">
      <CommandPaletteSearch
        query={query}
        onQueryChange={setQuery}
        placeholder={PLACEHOLDER[tab]}
        groups={rows.length ? [{ label: 'Signals', rows }] : []}
        pending={adding ? 'Adding…' : waiting ? 'Searching…' : undefined}
        empty={found === 'failed' ? 'Signals could not be searched. Try again.' : asked ? 'Nothing found' : 'Type to find a signal.'}
      />
    </CommandPalette>
  )
}
