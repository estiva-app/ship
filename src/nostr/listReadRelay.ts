/**
 * Ship's relay: a list read asked in one request (ISS-9), every answer heard by the copy on the device (SPD-4), and a
 * reopen's reads caught up from it (SPD-6). The shared package's `ListReadRelay` since e52a0229, which Leaf and Peek
 * read through too; `src/api/store.ts` connects its hooks to Ship's copy.
 */
export { isWholeListRead, ListReadRelay } from '@estiva-app/platform'
