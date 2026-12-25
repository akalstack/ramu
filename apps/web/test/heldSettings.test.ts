import { beforeEach, expect, it, vi } from 'vitest'
import type { SettingEdit } from '@ramu/shared/settingsCompatibility'

const state = vi.hoisted(() => ({
  stored: new Map<string, string>(),
  values: {} as Record<string, unknown>,
  notices: [] as string[],
  online: true,
}))
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: {
    getItem: (key: string) => state.stored.get(key) ?? null,
    setItem: (key: string, value: string) => void state.stored.set(key, value),
    removeItem: (key: string) => void state.stored.delete(key),
    subscribe: () => () => {},
  },
}))
vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? '')),
}))
vi.mock('../src/components/app-toaster', () => ({
  notify: { add: ({ title }: { title: string }) => void state.notices.push(title) },
}))
vi.mock('../src/ipc', () => ({
  ramu: { on: () => () => {} },
  invoke: async (method: string, _host: string, edits?: SettingEdit[]) => {
    if (!state.online) throw new Error('offline')
    if (method === 'computers.settings.patch') {
      if (edits!.some((edit) => edit.path === 'modelPerTask')) throw new Error('Unsupported setting: modelPerTask')
      for (const edit of edits!) state.values[edit.path] = edit.value
    }
    return {
      settings: Object.entries(state.values).map(([path, value]) => ({ path, value, schema: {} })),
    }
  },
}))

const { applyHeldSettings, heldSettings, holdSettingWrites } = await import('../src/settings/settingsQueue')
const write = (path: string, value: unknown) => ({ host: 'mini', path, value, at: 1 })

beforeEach(() => {
  state.stored.clear()
  state.values = { reportsTogetherSeconds: 4, modelPerTask: true }
  state.notices = []
  state.online = true
})

it('applies the other held changes when the host refuses one, and drops that one with a notice', async () => {
  holdSettingWrites([write('modelPerTask', false), write('reportsTogetherSeconds', 8)])
  expect(await applyHeldSettings('mini', 'Mini')).toBe(false)
  expect(state.values).toEqual({ reportsTogetherSeconds: 8, modelPerTask: true })
  expect(heldSettings('mini')).toEqual([])
  expect(state.notices).toEqual([expect.stringContaining('Unsupported setting: modelPerTask')])
})

it('keeps every held change while the host cannot be reached', async () => {
  holdSettingWrites([write('reportsTogetherSeconds', 8)])
  state.online = false
  expect(await applyHeldSettings('mini', 'Mini')).toBe(false)
  expect(heldSettings('mini')).toHaveLength(1)
})
