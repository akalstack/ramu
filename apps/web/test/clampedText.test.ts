import { expect, it } from 'vitest'
import { clampOverflows } from '../src/components/clamped-text'

it('offers Show more only when clamped text hides lines, not for a pixel of rounding', () => {
  expect(clampOverflows({ scrollHeight: 240, clientHeight: 120 })).toBe(true)
  expect(clampOverflows({ scrollHeight: 121, clientHeight: 120 })).toBe(false)
  expect(clampOverflows({ scrollHeight: 120, clientHeight: 120 })).toBe(false)
})
