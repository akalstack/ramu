import { afterEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { markUpdateRestart, takeUpdateRestart } from '../src/main/updateRestart'

let directory = ''
afterEach(() => rmSync(directory, { recursive: true, force: true }))

it('restarts the service only on the first start of another release after a restart to update', () => {
  directory = mkdtempSync(join(tmpdir(), 'ramu-update-restart-'))
  expect(takeUpdateRestart(directory, '1.1.0')).toBe(false)
  markUpdateRestart(directory, '1.1.0')
  expect(takeUpdateRestart(directory, '1.2.0')).toBe(true)
  expect(takeUpdateRestart(directory, '1.2.0')).toBe(false)
})
it('forgets the note when the install did not take', () => {
  directory = mkdtempSync(join(tmpdir(), 'ramu-update-restart-'))
  markUpdateRestart(directory, '1.1.0')
  expect(takeUpdateRestart(directory, '1.1.0')).toBe(false)
  expect(takeUpdateRestart(directory, '1.2.0')).toBe(false)
})
