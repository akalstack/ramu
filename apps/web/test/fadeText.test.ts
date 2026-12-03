import { expect, it } from 'vitest'
import { slideDuration } from '../src/FadeText'

it('slides every title at one pace, however much of it is hidden', () => {
  const pace = (overflow: number) => overflow / slideDuration(overflow)
  expect(pace(12)).toBeCloseTo(pace(90))
  expect(pace(90)).toBeCloseTo(pace(600))
  expect(slideDuration(600)).toBe(10 * slideDuration(60))
  expect(slideDuration(0)).toBe(0)
})
