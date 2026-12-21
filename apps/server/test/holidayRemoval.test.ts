import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES, NO_PROJECT } from '@ramu/shared/types'
import { openDb } from '../src/db'
import { nextOccurrence, routineSchema } from '../src/background/routines'
import { appPreferences } from '../src/ipc/preferences'

// Public holidays are no longer read or skipped; what older versions saved or sent still loads.

afterEach(() => vi.unstubAllGlobals())

it('loads saved preferences and a phone update that still carry holidayCountry, and drops it', () => {
  const parsed = appPreferences.parse({ ...DEFAULT_APP_PREFERENCES, holidayCountry: 'ID' })
  expect(parsed).not.toHaveProperty('holidayCountry')
  expect(parsed.fontSize).toBe(DEFAULT_APP_PREFERENCES.fontSize)
})

it('keeps a saved routine with skipHolidays and runs it every Monday to Friday, with no network call', () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const rule = {
    kind: 'timing' as const,
    every: { unit: 'day' as const, count: 1 },
    start: '2026-12-01T00:00:00+07:00',
    times: ['09:00'],
    workingDays: true,
    skipHolidays: true,
  }
  const saved = routineSchema.parse({
    name: 'Standup',
    prompt: 'Summarise yesterday',
    rule,
    timezone: 'Asia/Jakarta',
    projectId: NO_PROJECT,
    missedPolicy: 'latest',
    settings: DEFAULT_AGENT_SETTINGS,
  })
  expect(saved.rule).toMatchObject({ workingDays: true, skipHolidays: true, times: ['09:00'] })
  // Friday 25 December is a public holiday in many places; the routine still fires, and Saturday and Sunday are skipped.
  const friday = Date.parse('2026-12-24T09:00:00+07:00')
  const next = nextOccurrence(saved.rule, 'Asia/Jakarta', friday)
  expect(next).toBe(Date.parse('2026-12-25T09:00:00+07:00'))
  expect(nextOccurrence(saved.rule, 'Asia/Jakarta', next!)).toBe(Date.parse('2026-12-28T09:00:00+07:00'))
  expect(fetch).not.toHaveBeenCalled()
})

it('removes the saved holiday lists once, and keeps other saved state', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-holidays-'))
  try {
    const before = openDb(join(dir, 'ramu.db'), [])
    before.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)').run('holidays:ID:2026', '{"dates":[]}')
    before.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)').run('other', '1')
    before.close()
    const after = openDb(join(dir, 'ramu.db'))
    expect(after.prepare('SELECT key FROM app_state ORDER BY key').all()).toEqual([{ key: 'other' }])
    after.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
