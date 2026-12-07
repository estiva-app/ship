/**
 * Which refused writes reach the error reports (SHI-63): a refusal the write answers itself is not one.
 */
import { afterEach, expect, it } from 'vitest'
import { heardRefusal, reportRefusalsTo } from './failureReports'

const heard: string[] = []
reportRefusalsTo((code) => heard.push(code))

afterEach(() => {
  heard.length = 0
})

it('a conflict the change writer answers by sending again after the newer change is not reported', () => {
  heardRefusal('conflict')
  expect(heard).toEqual([])
})

it('every other refusal is reported by its code', () => {
  for (const code of ['archived', 'requires-prev', 'rate-limited', 'busy', 'not-member', 'uncoded']) heardRefusal(code)
  expect(heard).toEqual(['archived', 'requires-prev', 'rate-limited', 'busy', 'not-member', 'uncoded'])
})
