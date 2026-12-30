/**
 * The words Ship draws its statuses with: its own manifest's, as the workspace holds it now (ANE-4), so a status is worded
 * the same here as in every app that draws an issue. Only the words. Which statuses there are, their order, their colour
 * and what each means are this build's, whatever a manifest says. Until it is read, and when it does not count, this
 * build's words too.
 */
import { useSyncExternalStore } from 'react'
import type { SignedEvent } from '@estiva-app/protocol'
import { ISSUE_STATUSES, PROJECT_STATUSES, lookupStatus, PROJECT_STATUS_ALIASES, type VocabEntry } from './kinds'
import { MANIFEST_ADDRESS } from './manifest-address'

const BUILT_IN = { statuses: PROJECT_STATUSES, issueStatuses: ISSUE_STATUSES }
let words = BUILT_IN
let version = 0
const listeners = new Set<() => void>()

/** The words `published` gives the statuses in `own`: anything it does not name, or names with nothing to draw, keeps this build's. */
function worded(own: VocabEntry[], published: unknown): VocabEntry[] {
  const labels = new Map(
    (Array.isArray(published) ? published : []).flatMap((entry: { value?: unknown; label?: unknown } | null) =>
      typeof entry?.value === 'string' && typeof entry.label === 'string' && entry.label.trim() ? [[entry.value, entry.label.trim()] as const] : [],
    ),
  )
  return own.map((entry) => ({ ...entry, label: labels.get(entry.value) ?? entry.label }))
}

function vocabulariesOf(manifest: SignedEvent | undefined): Record<string, unknown> {
  try {
    const { vocabularies } = JSON.parse(manifest?.content ?? '{}') as { vocabularies?: unknown }
    return vocabularies && typeof vocabularies === 'object' ? (vocabularies as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Take the words from `manifests`, the ones that count now (SPEC §2.1). */
export function takeStatusWords(manifests: readonly SignedEvent[]): void {
  const own = manifests.find((each) => `${each.kind}:${each.pubkey}:${each.tags.find((tag) => tag[0] === 'd')?.[1]}` === MANIFEST_ADDRESS)
  const published = vocabulariesOf(own)
  const next = { statuses: worded(PROJECT_STATUSES, published.statuses), issueStatuses: worded(ISSUE_STATUSES, published.issueStatuses) }
  if (JSON.stringify(next) === JSON.stringify(words)) return
  words = next
  version += 1
  for (const listener of [...listeners]) listener()
}

/** A project's statuses, as they are worded now. */
export const projectStatuses = (): VocabEntry[] => words.statuses
/** An issue's statuses, as they are worded now. */
export const issueStatuses = (): VocabEntry[] => words.issueStatuses

/** A project's status as it is worded now, an older writer's word read as the one it meant. */
export function projectStatus(value: string): VocabEntry {
  return lookupStatus(projectStatuses(), PROJECT_STATUS_ALIASES[value] ?? value)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const current = () => version

/** Draws again when a status is worded anew: how many times it was. */
export function useStatusWords(): number {
  return useSyncExternalStore(subscribe, current, current)
}
