import { useState } from 'react'
import { setJournalStatus, writeJournalEntry, type JournalWrite } from '@/api/journalWrites'
import type { JournalEntry } from '@/api/useJournal'
import type { Say } from './act'

/**
 * What a project's or an issue's page does to its Journal (THE-27): answer an entry that waits, change a status, mark a
 * decision replaced, write one by hand. Each write is read back by the Journal's next read (`reread`); a refusal is
 * said in the kit's toast and the entry stays as it was.
 */
export function useJournalActions(say: Say, reread: () => void) {
  const [answering, setAnswering] = useState<ReadonlySet<string>>(new Set())
  const hold = (address: string, on: boolean) =>
    setAnswering((held) => {
      const next = new Set(held)
      if (on) next.add(address)
      else next.delete(address)
      return next
    })
  const setStatus = async (entry: JournalEntry, status: string, replacement?: string): Promise<JournalWrite> => {
    hold(entry.address, true)
    const written = await setJournalStatus(entry, status, replacement)
    hold(entry.address, false)
    if (written.ok) reread()
    else say(`Not changed: ${written.reason}`, 'error')
    return written
  }
  return {
    answering,
    onAnswer: (entry: JournalEntry, accept: boolean) => void setStatus(entry, accept ? 'accepted' : 'rejected'),
    setStatus,
    write: async (args: Parameters<typeof writeJournalEntry>[0]): Promise<JournalWrite> => {
      const written = await writeJournalEntry(args)
      if (written.ok) reread()
      return written
    },
  }
}
