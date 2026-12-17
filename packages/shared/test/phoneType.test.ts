import { expect, test } from 'vitest'
import { PHONE_TYPE } from '../src/tokens'

test('list rows sit a step under reading text', () => {
  expect(PHONE_TYPE.title).toBeLessThan(PHONE_TYPE.body)
  expect(PHONE_TYPE.secondary).toBeLessThan(PHONE_TYPE.title)
  expect(PHONE_TYPE.secondary).toBeGreaterThanOrEqual(PHONE_TYPE.caption)
})
