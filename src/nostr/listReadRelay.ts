/**
 * Ship's relay: a list read is asked in one request, never paged (ISS-9).
 *
 * A list read (SPEC §6.13, `fields: 'newest'`) naming its files by `#d`, with
 * a `limit` of at least as many files, is whole in one answer: the relay's
 * `limit` counts first records there, and each comes with its fields' current
 * changes beside it. `Relay.queryAll` pages it as any other filter instead.
 * Its batched first page cannot settle a list read, because the changes make
 * the answer longer than any page this relay has delivered yet, so each filter
 * was then asked again in a request of its own. Interop asks one such filter
 * per author and kind (`listReadFilters`), so a cold Ship open with issues read
 * by their fields made 55 relay reads where it had made 39 (18 Nov,
 * production): 17 of them were the Folder listing's list reads, asked twice.
 *
 * The rest of a `queryAll` is paged as before, in its own request: the relay
 * refuses one mixing list reads with plain filters.
 */
import { MAX_FILTERS_PER_QUERY, RELAY_PAGE_CEILING, Relay, type QueryAllOptions, type SignedEvent } from '@estiva-app/protocol'

/**
 * Whether one answer holds all of this filter: a list read of one author's files by `#d`, its `limit` covering
 * every file it names. One author, as interop's `listReadOf` asks: two authors may each hold a file under one `d`.
 */
export function isWholeListRead(filter: Record<string, unknown>): boolean {
  if (filter.fields !== 'newest') return false
  if (!Array.isArray(filter.authors) || filter.authors.length !== 1) return false
  const ds = filter['#d']
  if (!Array.isArray(ds) || ds.length === 0 || ds.length > RELAY_PAGE_CEILING) return false
  if (filter.until !== undefined || filter.since !== undefined) return false
  return typeof filter.limit === 'number' && filter.limit >= new Set(ds).size
}

export class ListReadRelay extends Relay {
  /**
   * Hears every answer to a `POST /query`, with the filters sent in it: the copy on the device keeps them (SPD-4).
   * Every read reaches the relay through here: one alone, a merged batch, and each page of a `queryAll`.
   */
  onAnswer?: (filters: Record<string, unknown>[], events: SignedEvent[]) => void

  /**
   * A reopen's catch-up from the copy on the device (SPD-6): the answer asking would have given, downloading only what
   * changed, or `null` to ask as before. `plain` is the read over HTTP, not kept: what the catch-up asks for what is
   * new and fetches by id. A search, which ranks its files besides its events, is never caught up.
   */
  catchUp?: (filters: Record<string, unknown>[], plain: (filters: Record<string, unknown>[]) => Promise<SignedEvent[]>) => Promise<SignedEvent[] | null>

  override async queryWithMatches(filters: Record<string, unknown>[]): ReturnType<Relay['queryWithMatches']> {
    if (this.catchUp && !filters.some((filter) => 'search' in filter)) {
      const caughtUp = await this.catchUp(filters, async (asking) => (await super.queryWithMatches(asking)).events)
      if (caughtUp) return { events: caughtUp, matches: [] }
    }
    const answer = await super.queryWithMatches(filters)
    this.onAnswer?.(filters, answer.events)
    return answer
  }

  /**
   * A list read this tab pages to its end, caught up whole from the copy that holds it whole (SPD-5) with one
   * comparison, instead of asked again page by page: Miky's issues are two pages, 5.8 MB (2 Dec). `null` to page it.
   */
  private async caughtUpWhole(filter: Record<string, unknown>): Promise<SignedEvent[] | null> {
    if (!this.catchUp || filter.fields !== 'newest' || filter.until !== undefined || filter.since !== undefined) return null
    const { limit: _limit, ...whole } = filter
    return this.catchUp([whole], async (asking) => (await super.queryWithMatches(asking)).events)
  }

  /**
   * A list read (`fields`) this tab read to its end through `queryAll`, every page's answer together (SPD-5). Only a
   * reader that paged to the end knows the list is whole: the relay leaves deleted files out of a page, so a page
   * short of its limit may still have more after it. `queryAll` pages until a page comes back empty, and throws
   * rather than return part of a list.
   */
  onWhole?: (filter: Record<string, unknown>, events: SignedEvent[]) => void

  /** `super.queryAll`, and each list read in it said to be whole once every page has come. */
  private async pagedToTheEnd(filters: Record<string, unknown>[], options?: QueryAllOptions): Promise<SignedEvent[]> {
    const events = await super.queryAll(filters, options)
    for (const filter of filters) if (filter.fields === 'newest' && filter.until === undefined) this.onWhole?.(filter, events)
    return events
  }

  override async queryAll(filters: Record<string, unknown>[], options?: QueryAllOptions): Promise<SignedEvent[]> {
    const lists = filters.filter(isWholeListRead)
    const paged = filters.filter((filter) => !isWholeListRead(filter))
    const reads: Promise<SignedEvent[]>[] = []
    for (let at = 0; at < lists.length; at += MAX_FILTERS_PER_QUERY) reads.push(this.query(lists.slice(at, at + MAX_FILTERS_PER_QUERY)))
    const caughtUp = await Promise.all(paged.map((filter) => this.caughtUpWhole(filter)))
    for (const events of caughtUp) if (events) reads.push(Promise.resolve(events))
    const rest = paged.filter((_, at) => !caughtUp[at])
    if (rest.length) reads.push(this.pagedToTheEnd(rest, options))
    const seen = new Set<string>()
    return (await Promise.all(reads)).flat().filter((event) => !seen.has(event.id) && !!seen.add(event.id))
  }
}
