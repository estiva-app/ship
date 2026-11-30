/**
 * An opened Journal entry draws its text as words, whoever wrote it (THEJ-3): a Claude session's entry carries a
 * block document tagged `estiva-blocks-1` on its change, Ship's own box writes untagged marker text.
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { serializeBlockDocument } from '@estiva-app/protocol'
import { ShipRichText } from '@/components/ui/ShipRichText'
import { entryText } from './JournalEntryColumn'

afterEach(cleanup)

const nameOf = (key: string) => key
const drawn = (description: { value: string; format?: string } | undefined) => {
  const text = entryText(description)
  if (!text) return null
  return render(<ShipRichText value={text.value} format={text.format} nameOf={nameOf} />).container
}

describe('an opened Journal entry’s text', () => {
  it('a block document Claude wrote draws as its words, not as JSON', () => {
    const value = serializeBlockDocument({
      type: 'doc',
      content: [{ type: 'paragraph', id: '15ca4f7d0eff', content: [{ type: 'text', text: 'Peek and Ship, both. The dark theme check covers them.' }] }],
    } as never)
    const container = drawn({ value, format: 'estiva-blocks-1' })!
    expect(screen.getByText('Peek and Ship, both. The dark theme check covers them.')).toBeTruthy()
    expect(container.textContent).not.toContain('"type"')
  })

  it('text written in Ship’s own Journal box, with no format, still draws as marker text', () => {
    const container = drawn({ value: 'We keep five minutes in OPT-3.\nKaterina checks it.' })!
    expect(container.textContent).toContain('We keep five minutes in OPT-3.')
    expect(container.textContent).toContain('Katerina checks it.')
  })

  it('an entry with no text draws nothing', () => {
    expect(entryText(undefined)).toBeNull()
    expect(entryText({ value: '' })).toBeNull()
  })
})
