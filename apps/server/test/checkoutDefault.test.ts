import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { SettingsStore } from '../src/settings/settingsStore'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-checkout-default-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('starts new threads in the current checkout on a fresh host', () => {
  const store = new SettingsStore(dir)
  expect(store.preferences().defaultCheckoutMode).toBe('current')
  expect(DEFAULT_APP_PREFERENCES.defaultCheckoutMode).toBe('current')
  store.close()
})

it.each(['worktree', 'current'] as const)('keeps a saved %s across restarts and other saves', (saved) => {
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ ...DEFAULT_APP_PREFERENCES, defaultCheckoutMode: saved }))
  const store = new SettingsStore(dir)
  expect(store.preferences().defaultCheckoutMode).toBe(saved)
  store.set({ ...store.preferences(), language: 'id' })
  store.close()
  const restarted = new SettingsStore(dir)
  expect(restarted.preferences()).toMatchObject({ defaultCheckoutMode: saved, language: 'id' })
  restarted.close()
})
