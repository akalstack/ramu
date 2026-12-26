import { afterEach, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { markUpdateRestart, startsQuietly, takeUpdateRestart } from '../src/main/updateRestart'

let directory = ''
afterEach(() => {
  vi.useRealTimers()
  rmSync(directory, { recursive: true, force: true })
})
const none = { restartService: false, quiet: false }

it('restarts the service only on the first start of another release after a restart to update', () => {
  directory = mkdtempSync(join(tmpdir(), 'ramu-update-restart-'))
  expect(takeUpdateRestart(directory, '1.1.0')).toEqual(none)
  markUpdateRestart(directory, '1.1.0')
  expect(takeUpdateRestart(directory, '1.2.0')).toEqual({ restartService: true, quiet: false })
  expect(takeUpdateRestart(directory, '1.2.0')).toEqual(none)
})
it('forgets the note when the install did not take', () => {
  directory = mkdtempSync(join(tmpdir(), 'ramu-update-restart-'))
  markUpdateRestart(directory, '1.1.0')
  expect(takeUpdateRestart(directory, '1.1.0')).toEqual(none)
  expect(takeUpdateRestart(directory, '1.2.0')).toEqual(none)
})
it('shows nothing after an install the closed app made, whether or not it took', () => {
  directory = mkdtempSync(join(tmpdir(), 'ramu-update-restart-'))
  markUpdateRestart(directory, '1.1.0', true)
  expect(startsQuietly(directory, '1.2.0')).toBe(true)
  expect(takeUpdateRestart(directory, '1.2.0')).toEqual({ restartService: true, quiet: true })
  expect(startsQuietly(directory, '1.2.0')).toBe(false)
  markUpdateRestart(directory, '1.1.0', true)
  expect(takeUpdateRestart(directory, '1.1.0')).toEqual({ restartService: false, quiet: true })
})
it('opens its window for a person who starts Ramu long after an install that never came back', () => {
  directory = mkdtempSync(join(tmpdir(), 'ramu-update-restart-'))
  vi.useFakeTimers()
  markUpdateRestart(directory, '1.1.0', true)
  vi.advanceTimersByTime(6 * 60_000)
  expect(takeUpdateRestart(directory, '1.2.0')).toEqual({ restartService: true, quiet: false })
})
