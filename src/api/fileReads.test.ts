import { describe, expect, it } from 'vitest'
import { readFileReads } from './fileReads'

/*
  6d75ae75: which types the relay finds by their words comes from its NIP-11. One read that fails must not leave
  search finding nothing by words for the rest of the tab: the next search asks again.
*/
describe("the relay's NIP-11, read for search", () => {
  it('asks again on the next search after a failed read, and then searches what the relay lists', async () => {
    let reads: Promise<unknown> | undefined
    let answers = [Promise.reject(new Error('502')), Promise.resolve({ file_search: { types: ['osnova.artifact'] } })]
    let asked = 0
    const info = () => {
      asked++
      const [next, ...rest] = answers
      answers = rest
      return next!
    }
    const now = () => (reads ??= readFileReads(info, () => (reads = undefined)))
    expect(await now()).toEqual({ search: [] })
    expect(await now()).toMatchObject({ search: ['osnova.artifact'] })
    expect(await now()).toMatchObject({ search: ['osnova.artifact'] })
    expect(asked).toBe(2)
  })
})
