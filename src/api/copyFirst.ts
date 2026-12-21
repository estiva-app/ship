import { copyFirst as shared, type CopyFirst } from '@estiva-app/platform'
import { useEffect, useSyncExternalStore } from 'react'
import { keepsCopy } from './index'

export type { CopyFirst }

/**
 * A read answered from the copy on the device once per page load, for a screen to draw while the relay's own read
 * runs (SPD-5): the shared package's `copyFirst` (e52a0229), asked only while Ship keeps a copy.
 */
export const copyFirst = <T,>(read: () => Promise<T>): CopyFirst<T> => shared(read, () => keepsCopy)

/** What the copy answered for `read`, asked on first use while `on`. */
export function useCopyFirst<T>(read: CopyFirst<T>, on = true): T | undefined {
  useEffect(() => {
    if (on) read.ask()
  }, [read, on])
  return useSyncExternalStore(read.subscribe, read.value)
}
