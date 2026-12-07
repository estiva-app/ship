import { useEffect, useRef, useState } from 'react'
import { setJournalDecider, setJournalStatus, writeJournalEntry, type JournalWrite, type SuggestionAnswer } from '@/api/journalWrites'
import type { JournalEntry, JournalRead } from '@/api/useJournal'
import type { Say } from './act'

/**
 * What a project's or an issue's page does to its Journal (THE-27): answer an entry that waits, change a status, mark a
 * decision replaced, write one by hand. Each write is read back by the Journal's next read (`reread`); a refusal is
 * said in the kit's toast and the entry stays as it was. An answered entry's buttons stay waiting until that read
 * lands, so a second click never writes a second answer.
 */
export function useJournalActions(say: Say, reread: () => void, read: JournalRead) {
  // A new list only when a read lands: the read object itself is rebuilt on every render.
  const entries = read.state === 'ready' ? read.entries : undefined
  const [answering, setAnswering] = useState<ReadonlySet<string>>(new Set())
  // Written, and waiting for the read that shows it: released by the next read that answers after the write.
  const written = useRef(new Set<string>())
  const hold = (address: string, on: boolean) =>
    setAnswering((held) => {
      const next = new Set(held)
      if (on) next.add(address)
      else next.delete(address)
      return next
    })
  useEffect(() => {
    if (!entries || !written.current.size) return
    const released = [...written.current]
    written.current.clear()
    for (const address of released) hold(address, false)
  }, [entries])
  const setStatus = async (entry: JournalEntry, status: string, replacement?: string, answers?: SuggestionAnswer): Promise<JournalWrite> => {
    hold(entry.address, true)
    const result = await setJournalStatus(entry, status, replacement, answers)
    if (result.ok) {
      written.current.add(entry.address)
      reread()
    } else {
      hold(entry.address, false)
      say(result.reason, 'error')
    }
    return result
  }
  const setDecider = async (entry: JournalEntry, decider: string): Promise<JournalWrite> => {
    hold(entry.address, true)
    const result = await setJournalDecider(entry, decider)
    if (result.ok) {
      written.current.add(entry.address)
      reread()
    } else {
      hold(entry.address, false)
      say(result.reason, 'error')
    }
    return result
  }
  return {
    answering,
    /**
     * An answer written outside these actions (Accept all, SCO-8): its buttons wait for the read that shows it, as one
     * written here does. The caller reads the Journal again once, after the last.
     */
    wrote: (address: string) => {
      written.current.add(address)
      hold(address, true)
    },
    onAnswer: (entry: JournalEntry, accept: boolean) => void setStatus(entry, accept ? 'accepted' : 'rejected'),
    setStatus,
    setDecider,
    write: async (args: Parameters<typeof writeJournalEntry>[0]): Promise<JournalWrite> => {
      const result = await writeJournalEntry(args)
      if (result.ok) reread()
      return result
    },
  }
}
