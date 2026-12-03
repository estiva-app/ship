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
   *
   * It answers a caller's own read (`query`, `queryAll`), never inside `queryWithMatches`: a merged batch and a
   * `queryAll`'s first pages are cut back per caller by the relay's runs, one per filter, which a catch-up's answer
   * (one union, in relay order) is not.
   */
  catchUp?: (filters: Record<string, unknown>[], plain: (filters: Record<string, unknown>[]) => Promise<SignedEvent[]>) => Promise<SignedEvent[] | null>

  override async queryWithMatches(filters: Record<string, unknown>[]): ReturnType<Relay['queryWithMatches']> {
    const answer = await super.queryWithMatches(filters)
    this.onAnswer?.(filters, answer.events)
    return answer
  }

  /** One `POST /query`, neither merged nor kept: what a catch-up asks for what is new and fetches by id. */
  private async plainly(filters: Record<string, unknown>[]): Promise<SignedEvent[]> {
    return (await super.queryWithMatches(filters)).events
  }

  /**
   * `queryAll`s paging now. Their pages go through `query`, and their first pages are cut back by the relay's runs,
   * so no `query` is caught up meanwhile: one asked by a screen in those moments reads as before.
   */
  private paging = 0

  override async query(filters: Record<string, unknown>[]): Promise<SignedEvent[]> {
    if (this.catchUp && this.paging === 0 && filters.length && !filters.some((filter) => 'search' in filter)) {
      const caughtUp = await this.catchUp(filters, (asking) => this.plainly(asking))
      if (caughtUp) return caughtUp
    }
    return super.query(filters)
  }

  /**
   * A read this tab pages to its end, caught up whole from the copy instead of asked again page by page: a list read
   * the copy holds whole (SPD-5) with one comparison, where Miky's issues are two pages, 5.8 MB (2 Dec). `null` to page
   * it, as for a read the copy cannot judge.
   */
  private async caughtUpWhole(filter: Record<string, unknown>): Promise<SignedEvent[] | null> {
    if (!this.catchUp || filter.until !== undefined || filter.since !== undefined || 'search' in filter) return null
    const { limit: _limit, ...whole } = filter
    // What it asks is paged to its end too: one request with no limit could come back cut short and be kept as whole.
    return this.catchUp([whole], (asking) => this.pagedPlainly(asking))
  }

  /** `super.queryAll`, no `query` in it caught up: a whole question's plain read, page by page. */
  private async pagedPlainly(filters: Record<string, unknown>[]): Promise<SignedEvent[]> {
    // A fetch by id names every event it wants, and the catch-up asks at most a page of them at a time.
    if (filters.every((filter) => 'ids' in filter)) return this.plainly(filters)
    this.paging += 1
    try {
      return await super.queryAll(filters)
    } finally {
      this.paging -= 1
    }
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
    this.paging += 1
    let events: SignedEvent[]
    try {
      events = await super.queryAll(filters, options)
    } finally {
      this.paging -= 1
    }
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
