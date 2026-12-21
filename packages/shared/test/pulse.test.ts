import { expect, it } from 'vitest'
import { pulsePhase } from '../src/pulse'
import { PULSE } from '../src/tokens'

it('reads the phase off the clock, so what starts later stands where the rest are', () => {
  const quarter = PULSE.periodMs / 4
  expect(pulsePhase(0)).toBe(0)
  expect(pulsePhase(quarter)).toBe(0.25)
  expect(pulsePhase(quarter + 7 * PULSE.periodMs)).toBe(0.25)
  expect(pulsePhase(-quarter)).toBe(0.75)
})
