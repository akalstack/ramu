import { expect, it, vi } from 'vitest'
import type { SettingsSnapshot } from '@ramu/shared/settingsCompatibility'

vi.mock('../src/deviceStorage', async () => {
  const { createDeviceStorage } = await vi.importActual<typeof import('../src/deviceStorage')>('../src/deviceStorage')
  const data = new Map<string, string>()
  return {
    deviceStorage: createDeviceStorage(undefined, {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
      removeItem: (key) => void data.delete(key),
      key: (index) => [...data.keys()][index] ?? null,
      get length() {
        return data.size
      },
    }),
  }
})

const { lastKnownHostSettings, rememberHostSettings } = await import('../src/settings/settingsLastKnown')

it("keeps an offline host's model catalogs, so the Models page still offers its models, but not its agents' marks", () => {
  const catalogs = [{ provider: 'codex', models: [{ id: 'gpt-5', name: 'GPT-5' }] }]
  rememberHostSettings(
    'mini',
    { catalogs, agentMarks: [{ taskId: 't1' }], preferences: {} } as unknown as SettingsSnapshot,
    1234,
  )
  const known = lastKnownHostSettings('mini')
  expect(known?.at).toBe(1234)
  expect(known?.value.catalogs).toEqual(catalogs)
  expect(known?.value.agentMarks).toBeUndefined()
})
