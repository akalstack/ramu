import { expect, it } from 'vitest'
import { exitClosesTab } from '../src/terminalExit'

it('closes a terminal tab when its shell exits, but keeps one that failed at once so its error can be read', () => {
  expect(exitClosesTab(0, 50)).toBe(true)
  expect(exitClosesTab(130, 60_000)).toBe(true)
  expect(exitClosesTab(1, 300)).toBe(false)
})
