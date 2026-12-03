/**
 * The full comparison after a reopen's quick catch-up found something the screen does not show yet (SPD-6): an issue
 * deleted while Ship was closed, or one the quick ask could not see. Nothing on the socket says so, and with the socket
 * live the workspace's poll stands down, so the screen reads again when this says so (decided: a deleted issue may show
 * for a few minutes after a reopen, never until a reload).
 */
const listeners = new Set<() => void>()

/** Read again when the comparison after a reopen changed what the copy holds. Returns an unsubscribe. */
export function subscribeCaughtUpLater(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function caughtUpLater(): void {
  for (const listener of [...listeners]) listener()
}
