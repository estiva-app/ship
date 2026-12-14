/**
 * An agent's face is the robot wherever Ship draws a face (ui 0.97.0, Katerina, 1 November): the profile's `bot`
 * reaches the kit's face, never initials like a person's. The kit draws the robot as a picture with no letters.
 */
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { History } from './History'
import { mentionPeople } from './editing/mentionables'

const ME = 'c'.repeat(64)
const AGENT = 'a'.repeat(64)

/** A face drawn as the robot: no initials, and the robot's glyph. */
const isRobot = (face: Element) => face.textContent === '' && face.querySelector('svg path') !== null

describe('an agent’s face in Ship', () => {
  // Members draws no agent at all since NOA-6, so it has no robot face to draw: Members.test.tsx pins that.
  it('is the robot in History', () => {
    const { container } = render(<History entries={[{ id: '1', by: { name: 'Claude', bot: true }, at: 1, text: 'set status to Done' }]} />)
    expect(isRobot(container.querySelector('li')!.firstElementChild!)).toBe(true)
  })

  it('is the robot in the list @ offers', () => {
    const people = mentionPeople([AGENT], ME, {
      nameOf: () => 'Claude',
      personOf: () => ({ name: 'Claude', bot: true }),
      profileOf: () => ({ pubkey: AGENT, name: 'Claude', bot: true, createdAt: 1 }),
    })
    const { container } = render(<>{people[0]?.avatar}</>)
    expect(isRobot(container.firstElementChild!)).toBe(true)
  })
})
