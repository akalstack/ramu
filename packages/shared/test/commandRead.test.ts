import { expect, it } from 'vitest'
import { NO_COMMAND_READ, commandAnswered, commandReadFailed, commandReadNotice } from '../src/chat/commandRead'

it('draws nothing again for an answer that changed nothing', () => {
  const first = commandAnswered(NO_COMMAND_READ, { output: 'a', truncated: false })
  expect(commandAnswered(first, { output: 'a', truncated: false })).toBe(first)
  expect(commandAnswered(first, { output: 'ab', truncated: false }).output).toBe('ab')
})

it('keeps what was read when a later read fails, and recovers with the next one', () => {
  const read = commandAnswered(NO_COMMAND_READ, { output: 'a', truncated: false })
  const failed = commandReadFailed(read, new Error('offline'))
  expect(failed).toMatchObject({ output: 'a', problem: 'failed' })
  expect(commandReadFailed(failed, new Error('offline'))).toBe(failed)
  expect(commandAnswered(failed, null)).toMatchObject({ output: 'a', problem: 'missing' })
  expect(commandAnswered(failed, { output: 'ab', truncated: false })).toMatchObject({ output: 'ab', problem: null })
})

it('always says why there is nothing, or nothing newer, to show', () => {
  const read = commandAnswered(NO_COMMAND_READ, { output: 'a', truncated: false })
  expect(commandReadNotice(read, true, true)).toBeNull()
  expect(commandReadNotice(read, true, false)).toContain('Reconnect')
  expect(commandReadNotice(NO_COMMAND_READ, true, true)).toBe('Loading output…')
  expect(commandReadNotice({ ...read, truncated: true }, false, true)).toContain('Earlier output is left out')
  const missing = commandAnswered(NO_COMMAND_READ, null)
  expect(commandReadNotice(missing, true, true)).toBe('No output to show yet.')
  expect(commandReadNotice(missing, false, true)).toContain('not on the host')
  const old = commandReadFailed(NO_COMMAND_READ, new Error('Unknown method agent.commandOutput'))
  expect(commandReadNotice(old, true, true)).toContain('Update Ramu on this host')
  expect(commandReadNotice(commandReadFailed(read, 'x'), true, true)).toBe('The output could not be loaded.')
})
