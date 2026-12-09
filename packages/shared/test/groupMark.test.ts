import { expect, it } from 'vitest'
import { groupMarkIndex } from '../src/chat/agentTools'

it('marks a group by the call that changed files, then by a command, then by its first call', () => {
  expect(groupMarkIndex(['execute', 'execute', 'edit', 'execute'])).toBe(2)
  expect(groupMarkIndex(['read', 'execute', 'execute'])).toBe(1)
  expect(groupMarkIndex(['read', 'search'])).toBe(0)
  expect(groupMarkIndex([])).toBe(0)
})
