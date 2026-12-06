import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { adoptWorktreeDefault, WORKTREE_DEFAULT_KEY } from '../src/workspace/checkoutDefault'
import { SettingsStore } from '../src/settings/settingsStore'

function state(initial: Record<string, unknown>) {
  const values = new Map(Object.entries(initial))
  return {
    values,
    getAppState: <T>(key: string, fallback: T) => (values.has(key) ? (values.get(key) as T) : fallback),
    setAppState: (key: string, value: unknown) => void values.set(key, value),
  }
}

it('gives new threads their own worktree on a fresh host', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-checkout-default-'))
  try {
    expect(new SettingsStore(dir).preferences().defaultCheckoutMode).toBe('worktree')
    expect(DEFAULT_APP_PREFERENCES.defaultCheckoutMode).toBe('worktree')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('moves a host saved with the old shared-checkout default to worktrees once, then keeps a later choice', () => {
  const host = state({
    'app-preferences': { ...DEFAULT_APP_PREFERENCES, defaultCheckoutMode: 'current', fontSize: 15 },
  })
  expect(adoptWorktreeDefault(host)).toBe(true)
  expect(host.values.get('app-preferences')).toMatchObject({ defaultCheckoutMode: 'worktree', fontSize: 15 })
  expect(host.values.get(WORKTREE_DEFAULT_KEY)).toBe(true)

  // The person chose the shared checkout again afterwards: it stays.
  host.setAppState('app-preferences', { ...DEFAULT_APP_PREFERENCES, defaultCheckoutMode: 'current' })
  expect(adoptWorktreeDefault(host)).toBe(false)
  expect(host.values.get('app-preferences')).toMatchObject({ defaultCheckoutMode: 'current' })
})

it('only marks the move on a host with nothing saved or already on worktrees', () => {
  const fresh = state({})
  expect(adoptWorktreeDefault(fresh)).toBe(false)
  expect(fresh.values.has('app-preferences')).toBe(false)
  expect(fresh.values.get(WORKTREE_DEFAULT_KEY)).toBe(true)
})
