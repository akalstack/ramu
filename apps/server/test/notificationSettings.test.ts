import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { appPreferences, appPreferencesSchema } from '../src/ipc/preferences'
import { applySettingEdits } from '../src/sharedSettings'
import { portableSettings } from '@ramu/shared/settingsCompatibility'
import { SettingsStore } from '../src/settings/settingsStore'

const saved = (notifications: Record<string, unknown>) =>
  appPreferences.parse({ ...DEFAULT_APP_PREFERENCES, notifications }).notifications

it('keeps finished-thread notices on for someone who had them on before the switch, and off for whoever had not', () => {
  // The settings every earlier release wrote: finished threads on by default.
  expect(
    saved({ reachMeOn: 'phone', secondTry: true, muted: [], quietUntilNeeded: { onlyUrgent: false } }),
  ).toMatchObject({ notifyFinished: true })
  expect(saved({ muted: ['review', 'usage'] }).notifyFinished).toBe(true)
  // Threads that finished turned off, alone, with All notifications off, or held back by Quiet until needed.
  expect(saved({ muted: ['done'] }).notifyFinished).toBe(false)
  expect(
    saved({ muted: ['input', 'failed', 'done', 'scheduled', 'review', 'usage', 'artifacts'] }).notifyFinished,
  ).toBe(false)
  expect(saved({ muted: [], quietUntilNeeded: { onlyUrgent: true } }).notifyFinished).toBe(false)
  // Once saved, the switch is what counts.
  expect(saved({ muted: ['done'], notifyFinished: true }).notifyFinished).toBe(true)
  expect(saved({ muted: [], notifyFinished: false }).notifyFinished).toBe(false)
})

it('starts a new host with finished-thread notices off', () => {
  expect(appPreferences.parse(DEFAULT_APP_PREFERENCES).notifications.notifyFinished).toBe(false)
  const store = new SettingsStore(mkdtempSync(join(tmpdir(), 'ramu-notify-new-')), () => {})
  expect(store.preferences().notifications).toMatchObject({ reachMeOn: 'phone', notifyFinished: false })
})

it('reads an earlier settings.json without error, keeps its other choices and carries its finished-thread choice into the new switch', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ramu-notify-old-'))
  const old = {
    reachMeOn: 'phone',
    quietHours: { enabled: true, start: '23:00', end: '06:30' },
    secondTry: false,
    muted: ['done', 'quiet', 'no-such-kind'],
    quietUntilNeeded: { onlyUrgent: false },
  }
  writeFileSync(join(directory, 'settings.json'), JSON.stringify({ newModelNotices: false, notifications: old }))
  const store = new SettingsStore(directory, () => {
    throw new Error('settings.json was refused')
  })
  expect(store.preferences().notifications).toMatchObject({
    reachMeOn: 'phone',
    quietHours: old.quietHours,
    notifyFinished: false,
    notifyQuestions: true,
  })
  store.set({ ...store.preferences(), notifications: { ...store.preferences().notifications, notifyFinished: true } })
  const written = JSON.parse(readFileSync(join(directory, 'settings.json'), 'utf8'))
  expect(written.notifications).toEqual({
    ...DEFAULT_APP_PREFERENCES.notifications,
    quietHours: old.quietHours,
    notifyFinished: true,
  })
  expect(new SettingsStore(directory).preferences().notifications.notifyFinished).toBe(true)
})

it('keeps every kind turned off before the switches off, through the write that drops the old list', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ramu-notify-muted-'))
  writeFileSync(
    join(directory, 'settings.json'),
    JSON.stringify({ notifications: { muted: ['input', 'review', 'artifacts'] } }),
  )
  const store = new SettingsStore(directory)
  store.set({ ...store.preferences(), nickname: 'Sam' })
  expect(new SettingsStore(directory).preferences().notifications).toMatchObject({
    notifyApprovals: false,
    notifyQuestions: false,
    notifyReviews: false,
    notifyArtifacts: false,
    notifyFinished: true,
    notifyFailures: true,
    notifyRoutines: true,
  })
})

it('changes both halves of Needs you when an earlier app or an agent changes one', () => {
  const current = appPreferences.parse(DEFAULT_APP_PREFERENCES)
  const edited = (path: string, value: boolean, from = current) => {
    const field = portableSettings(appPreferencesSchema, from).find((entry) => entry.path === path)!
    const edit = { path, schema: field.schema, before: field.value, value }
    return applySettingEdits(appPreferencesSchema, appPreferences, from, [edit])
  }
  const off = edited('notifications.notifyApprovals', false)
  expect(off.notifications).toMatchObject({ notifyApprovals: false, notifyQuestions: false, notifyFailures: true })
  expect(edited('notifications.notifyQuestions', true, off).notifications).toMatchObject({
    notifyApprovals: true,
    notifyQuestions: true,
  })
})
