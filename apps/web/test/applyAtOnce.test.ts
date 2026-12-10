import { expect, it, vi } from 'vitest'
import { DEFAULT_APP_PREFERENCES, type AppPreferences } from '@ramu/shared/types'
import { autoSaveStep, restoreBefore, savedBefore, shortensDeleteWindow, undoTitle } from '../src/settings/applyAtOnce'

const prefs = (patch: Partial<AppPreferences> = {}): AppPreferences => ({
  ...structuredClone(DEFAULT_APP_PREFERENCES),
  ...patch,
})

it('keeps what a save replaced, so Undo puts back exactly those settings', () => {
  const saved = prefs({ suggestNextMessage: true, cleanupArchivedDays: 30 })
  const before = savedBefore(saved, ['suggestNextMessage', 'suggestNextMessage', '$models'], null, [])
  expect(before.paths).toEqual([['suggestNextMessage', true]])
  // The person turned it off, and then changed another setting the Undo must leave alone.
  const draft = prefs({ suggestNextMessage: false, cleanupArchivedDays: 90 })
  const undone = restoreBefore(draft, before)
  expect(undone.suggestNextMessage).toBe(true)
  expect(undone.cleanupArchivedDays).toBe(90)
  expect(draft.suggestNextMessage).toBe(false)
})

it('restores nested settings and values the save later changed in place', () => {
  const saved = prefs()
  const before = savedBefore(saved, ['notifications.quietHours.start'], null, [])
  saved.notifications.quietHours.start = '23:30'
  const draft = prefs()
  draft.notifications.quietHours.start = '21:00'
  expect(restoreBefore(draft, before).notifications.quietHours.start).toBe(
    DEFAULT_APP_PREFERENCES.notifications.quietHours.start,
  )
})

it('names the one setting a save changed, or says settings changed, and offers no Undo for nothing', () => {
  const one = savedBefore(prefs(), ['suggestNextMessage'], null, [])
  expect(undoTitle(one)).toEqual({ title: 'Suggest next message' })
  const two = savedBefore(prefs(), ['suggestNextMessage', 'autoTitles'], null, [])
  expect(undoTitle(two)).toEqual({ many: true })
  const staged = savedBefore(prefs(), [], null, [{ value: true, saved: false, apply: vi.fn() }])
  expect(undoTitle(staged)).toEqual({ many: true })
  expect(undoTitle(savedBefore(prefs(), [], null, []))).toBeNull()
})

it('saves a change at once, but waits for a text field to lose focus', () => {
  const base = { typing: false, committing: false, failed: false, savedDays: 30, days: 30, allowedDays: null }
  expect(autoSaveStep(base)).toBe('save')
  expect(autoSaveStep({ ...base, typing: true })).toBe('wait')
  expect(autoSaveStep({ ...base, typing: true, committing: true })).toBe('save')
  // A refused save is not repeated on every refresh; the next change or leaving the field tries again.
  expect(autoSaveStep({ ...base, failed: true })).toBe('wait')
  expect(autoSaveStep({ ...base, failed: true, committing: true })).toBe('save')
})

it('asks once before archived threads are deleted sooner', () => {
  const base = { typing: false, committing: false, failed: false, allowedDays: null }
  expect(autoSaveStep({ ...base, savedDays: 30, days: 7 })).toBe('confirm-shorter')
  expect(autoSaveStep({ ...base, savedDays: 0, days: 365 })).toBe('confirm-shorter')
  expect(autoSaveStep({ ...base, savedDays: 30, days: 7, allowedDays: 7 })).toBe('save')
  // Longer, or never, deletes nothing sooner.
  expect(autoSaveStep({ ...base, savedDays: 7, days: 30 })).toBe('save')
  expect(autoSaveStep({ ...base, savedDays: 7, days: 0 })).toBe('save')
  expect(shortensDeleteWindow(90, 30)).toBe(true)
  expect(shortensDeleteWindow(30, 30)).toBe(false)
})
