/** The workspace's apps changed while the tab was open (ANE-4): said by `followApps`, heard by whatever draws from them. */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { retryDelayMs } from '@estiva-app/platform'
import { failedOnTheWay, isRateLimited, isRelayBusy } from '@/lib/relayBudget'

const listeners = new Set<() => void>()
let version = 0

export function sayAppsChanged(): void {
  version += 1
  for (const listener of [...listeners]) listener()
}

/** Called after each change, once every read answers from the apps as they are now. */
export function onAppsChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** How many times the apps have changed since the tab opened. */
export const appsVersion = (): number => version

/** The same, drawing again at each: a reason to read again what was drawn from them. */
export function useAppsVersion(): number {
  return useSyncExternalStore(onAppsChanged, appsVersion, appsVersion)
}

/**
 * For a list read once and kept on screen: `again` is new each time the apps change, and after a while when the read
 * made for that change `failed` on the way, so the effect that reads it runs once more. What is drawn is the reader's to keep.
 */
export function useReadForApps(): { again: string; answered: () => void; failed: (error?: unknown) => void } {
  const apps = useAppsVersion()
  const [tries, setTries] = useState(0)
  const [reads] = useState(() => {
    let read = version
    let failures = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    return {
      stop: () => clearTimeout(timer),
      answered: () => {
        clearTimeout(timer)
        read = version
        failures = 0
      },
      failed: (error?: unknown) => {
        // Nothing changed since the last answer: an ordinary refresh, which the next one makes good.
        if (read === version) return
        clearTimeout(timer)
        // Refused, which the relay says again however often it is asked: not until the apps change once more.
        if (error !== undefined && !failedOnTheWay(error) && !isRelayBusy(error) && !isRateLimited(error instanceof Error ? error.message : String(error))) return void (read = version)
        failures += 1
        timer = setTimeout(() => setTries((n) => n + 1), retryDelayMs(failures, error))
      },
    }
  })
  useEffect(() => reads.stop, [reads])
  return { again: `${apps} ${tries}`, answered: reads.answered, failed: reads.failed }
}
