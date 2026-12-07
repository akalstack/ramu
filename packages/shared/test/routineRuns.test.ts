import { expect, it } from 'vitest'
import { runGlyph, runTone } from '../src/routineRuns'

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

it('shows a routine run with the status glyph a thread in the same state shows', () => {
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
  expect(statuses.map(runGlyph)).toEqual([
    'running',
    'running',
    'needs-you',
    'idle',
    'failed',
    'failed',
    'done',
    'idle',
  ])
})
