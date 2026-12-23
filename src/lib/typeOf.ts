import type { ForeignObject } from '@estiva-app/interop'
import { thingKindOf } from '@estiva-app/ui'

/** What another app's file is, as Leaf's rows say it: its app's own noun for it ("Board"), else its kind. */
export function typeOf(file: ForeignObject): string {
  const noun = file.noun ?? thingKindOf(file.kind, file.namedType)
  return noun.charAt(0).toUpperCase() + noun.slice(1)
}
