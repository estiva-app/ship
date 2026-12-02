import { useEffect, useSyncExternalStore } from 'react'
import { keepsCopy } from './index'

/**
 * A read answered from the copy on the device once per page load, for a screen to draw while the relay's own read
 * runs (SPD-5). It never replaces the relay's answer: a hook draws `value()` only while its relay read has none. A read
 * the copy cannot answer (`NotInCopy`, nobody signed in) leaves it `undefined`, and the screen waits for the relay.
 */
export interface CopyFirst<T> {
  ask(): void
  value(): T | undefined
  subscribe(listener: () => void): () => void
}

export function copyFirst<T>(read: () => Promise<T>): CopyFirst<T> {
  let value: T | undefined
  let asked = false
  const listeners = new Set<() => void>()
  return {
    ask() {
      if (asked || !keepsCopy) return
      asked = true
      void read().then(
        (answer) => {
          value = answer
          for (const listener of listeners) listener()
        },
        () => undefined,
      )
    },
    value: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/** What the copy answered for `read`, asked on first use while `on`. */
export function useCopyFirst<T>(read: CopyFirst<T>, on = true): T | undefined {
  useEffect(() => {
    if (on) read.ask()
  }, [read, on])
  return useSyncExternalStore(read.subscribe, read.value)
}
