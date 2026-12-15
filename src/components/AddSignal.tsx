import { useEffect, useState } from 'react'
import { CommandPalette, CommandPaletteSearch, type CommandPaletteRow } from '@estiva-app/ui'
import type { SignalHit, SignalSearch } from '@/api/signalSearch'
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

const GROUP: Record<SignalTab, string> = {
  insights: 'Insights',
  risks: 'Risks and questions',
  journal: 'Decisions and updates',
  issues: 'To-dos',
}

export interface AddSignalProps {
  tab: SignalTab
  /** The signals this project has already: shown as added, opened rather than added again. */
  here: ReadonlySet<string>
  search: (text: string, tab: SignalTab) => Promise<SignalSearch>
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
  const [found, setFound] = useState<({ asked: string } & SignalSearch) | { asked: string; failed: true } | undefined>()
  const [adding, setAdding] = useState(false)
  const asked = query.trim()
  useEffect(() => {
    if (!asked) return
    let live = true
    const timer = setTimeout(() => {
      search(asked, tab)
        .then((answer) => live && setFound({ asked, ...answer }))
        .catch(() => live && setFound({ asked, failed: true }))
    }, SEARCH_PAUSE_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [asked, tab, search])
  const hits = found && 'hits' in found && asked ? found.hits : []
  const failed = !!found && 'failed' in found && found.asked === asked
  // The relay's page was full and none were of this tab's words: they may be past it, so "Nothing found" would mislead.
  const crowded = !!found && 'full' in found && found.full && found.asked === asked
  // The word only where a tab holds several (Risks & questions, the Journal): on Insights or Issues it says nothing new.
  const manyWords = tab === 'risks' || tab === 'journal'
  const rows: CommandPaletteRow[] = hits.map((hit) => ({
    id: hit.address,
    label: hit.title,
    ...(manyWords ? { description: WORD_LABEL[hit.word] ?? hit.word } : {}),
    ...(here.has(hit.d) ? { aside: 'Added' } : {}),
    onSelect: () => {
      if (here.has(hit.d)) return onOpenHere(hit)
      if (adding) return
      setAdding(true)
      void onAdd(hit).then((ok) => (ok ? onClose() : setAdding(false)))
    },
  }))
  const waiting = asked && (found === undefined || found.asked !== asked)
  return (
    <CommandPalette open onOpenChange={(open) => !open && onClose()} label="Add signal">
      <CommandPaletteSearch
        query={query}
        onQueryChange={setQuery}
        placeholder={PLACEHOLDER[tab]}
        groups={rows.length ? [{ label: GROUP[tab], rows }] : []}
        pending={adding ? 'Adding…' : waiting ? 'Searching…' : undefined}
        empty={failed ? 'Signals could not be searched. Try again.' : crowded ? 'None found yet. Type more of its title.' : asked ? 'Nothing found' : 'Type to find a signal.'}
      />
    </CommandPalette>
  )
}
