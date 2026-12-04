import { expect, it } from 'vitest'
import { runTone } from '../src/routineRuns'

it('colours a routine run the way thread marks are coloured', () => {
  const statuses = [
    'running',
    'queued',
    'needs-input',
    'missed',
    'failed',
    'interrupted',
    'completed',
    'cancelled',
  ] as const
  expect(statuses.map(runTone)).toEqual(['accent', 'accent', 'warn', 'warn', 'bad', 'bad', 'ok', 'muted'])
})
