import { afterEach, expect, it, vi } from 'vitest'
import { RepeatedFailures } from '../src/background/repeatedFailures'

afterEach(() => vi.restoreAllMocks())

it('logs a failure once in one line, and again when it changes or comes back', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const failures = new RepeatedFailures('Pull request list')
  const refused = () => Object.assign(new Error('Refused\nwith details'), { status: 403 })
  failures.failed('one', refused())
  failures.failed('one', refused())
  failures.failed('two', refused())
  failures.failed('one', new Error('No network'))
  failures.worked('one')
  failures.failed('one', new Error('No network'))
  expect(log.mock.calls).toEqual([
    ['Pull request list: one Refused'],
    ['Pull request list: two Refused'],
    ['Pull request list: one No network'],
    ['Pull request list: one No network'],
  ])
})
