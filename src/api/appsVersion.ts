/** The workspace's apps changed while the tab was open (ANE-4): said by `followApps`, heard by whatever draws from them. */
import { useSyncExternalStore } from 'react'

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
