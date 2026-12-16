import { expect, it } from 'vitest'
import { noOtherHostNote } from '../src/hostSwitch'

it('says why there is no other host to choose', () => {
  expect(noOtherHostNote([false, true])).toBeNull()
  expect(noOtherHostNote([false, false])).toBe('No other linked host is reachable right now.')
  expect(noOtherHostNote([])).toBe('No other host is linked.')
})
