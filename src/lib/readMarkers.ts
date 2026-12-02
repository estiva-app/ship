import { fileIdContext, fileReadMarkers } from '@estiva-app/conversation'

/**
 * The read markers opening a file's conversation writes (§11.6): `fileReadMarkers`' (its address, and `file:<d>` for
 * a base kind). A file that converted (ATO-4) writes `file:<d>` whatever its form is now: a To-do turned back from an
 * issue is read in every app that keyed what was said on the issue by the file's id.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-files-unread-state-is-keyed-file-and-its-id.md
 */
export function topicReadMarkers(topic: { address: string; forms?: readonly string[] }): string[] {
  const keys = Object.keys(fileReadMarkers(topic.address, 0))
  const byId = topic.forms ? fileIdContext(topic.address.split(':').slice(2).join(':')) : undefined
  return byId && !keys.includes(byId) ? [byId, ...keys] : keys
}
