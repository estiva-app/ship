/**
 * One list, asked about once per file (EVE-10).
 *
 * A page that draws a thousand issues asks the workspace's changes, or its
 * conversations, about each of them. Walking the whole list for each is issues
 * × changes, on every live update. So the list is grouped once, the first time
 * it is asked about, and each file looks up its own.
 *
 * The grouping is kept by the array itself: pass the workspace's own array, not
 * a fresh copy per file, and never change it after. A state is never changed,
 * only replaced, so its arrays hold to that.
 */
export function groupedBy<T>(keysOf: (item: T) => Iterable<string>): (list: readonly T[], key: string) => readonly T[] {
  const groups = new WeakMap<readonly T[], Map<string, T[]>>()
  return (list, key) => {
    let byKey = groups.get(list)
    if (!byKey) {
      groups.set(list, (byKey = new Map()))
      for (const item of list) {
        for (const at of new Set(keysOf(item))) {
          const held = byKey.get(at)
          if (held) held.push(item)
          else byKey.set(at, [item])
        }
      }
    }
    return byKey.get(key) ?? []
  }
}
