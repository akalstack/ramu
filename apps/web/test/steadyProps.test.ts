import { expect, it } from 'vitest'
import { sameFields } from '../src/lib/steadyProps'

it('keeps an object while its fields are the same, and takes the new one when any changes', () => {
  const rows = [1]
  const held = { rows, live: true, onRetry: undefined as (() => void) | undefined }
  expect(sameFields(held, { ...held })).toBe(held)
  const changed = { ...held, rows: [1] }
  expect(sameFields(held, changed)).toBe(changed)
  // A handler that comes or goes shows or hides its button.
  const offered = { ...held, onRetry: () => {} }
  expect(sameFields(held, offered)).toBe(offered)
  expect(sameFields(offered, held)).toBe(held)
})

it('tells a missing field from one that is undefined', () => {
  const held: { a?: number; b?: number } = { a: undefined }
  const next: { a?: number; b?: number } = { b: undefined }
  expect(sameFields(held, next)).toBe(next)
})
