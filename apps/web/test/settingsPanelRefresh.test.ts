// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_APP_PREFERENCES, type AppPreferences } from '@ramu/shared/types'
import { recommendedSets } from '@ramu/shared/providers/modelDefaults'

// Saved settings can change under an open Settings page: a host connects, another device or an agent changes one.

const state = vi.hoisted(() => ({
  saved: {} as AppPreferences,
  saves: [] as AppPreferences[],
}))

vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? '')),
  useLanguage: () => 'en',
}))
vi.mock('../src/ipc', () => ({
  ramu: { on: () => () => {}, invoke: async () => null },
  bridge: {},
  invoke: async () => null,
  invokeOn: async () => null,
  invokeUncachedOn: async () => null,
  copyText: async () => {},
}))
const models = recommendedSets([])
vi.mock('../src/settings/SettingsScope', async () => {
  const { createContext } = await import('react')
  const dirty = { current: false }
  const edited = new Set<string>()
  const useSettingsScope = () => ({
    preferences: state.saved,
    models,
    catalogs: [],
    loading: false,
    loadKey: 'laptop:0',
    targets: [
      {
        id: '',
        snapshot: { settings: [{ path: 'cleanupArchivedDays' }, { path: 'reportsTogetherSeconds' }] },
      },
    ],
    peers: [],
    primaryId: '',
    currentId: '',
    edited,
    dirty,
    editable: true,
    stale: false,
    saving: false,
    error: null,
    save: async (draft: AppPreferences) => {
      state.saves.push(draft)
      state.saved = structuredClone(draft)
      return true
    },
    field: () => ({ disabled: false }),
    mark: () => {},
  })
  return {
    useSettingsScope,
    useScopedInvoke: () => async () => null,
    SettingsScopeContext: createContext(null),
  }
})
vi.mock('../src/settings/SettingsPage', () => ({
  SettingsPage: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  SETTINGS_SECTIONS: [],
  isTextField: () => false,
}))
vi.mock('../src/settings/SettingsAttention', () => ({ SettingsAttentionNotice: () => null }))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: state.saved, reload: async () => {} }),
  AppSettingsOverride: ({ children }: { children: React.ReactNode }) => children,
}))
vi.mock('../src/settings/NotificationSettings', () => ({
  NotificationSettings: ({ draft, onChange }: { draft: AppPreferences; onChange: (next: AppPreferences) => void }) =>
    createElement(
      'button',
      { onClick: () => onChange({ ...draft, cleanupArchivedDays: 7 }) },
      `Keep ${draft.cleanupArchivedDays} days, ${draft.reportsTogetherSeconds} seconds`,
    ),
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ tasks: [] }) }))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ preferences: models, catalogs: [], error: null, reload: async () => {} }),
  ModelSetsOverride: ({ children }: { children: React.ReactNode }) => children,
  recommendedSets: () => models,
  modelStepName: () => '',
}))

const { SettingsPanel } = await import('../src/settings/SettingsPanel')
const panel = () =>
  createElement(SettingsPanel, { onClose: () => {}, onClosed: () => {}, initialSection: 'notifications' })
const saved = (patch: Partial<AppPreferences>) => ({ ...structuredClone(DEFAULT_APP_PREFERENCES), ...patch })
const dialog = () => screen.queryByRole('alertdialog')

beforeEach(() => {
  state.saved = saved({ cleanupArchivedDays: 30, reportsTogetherSeconds: 4 })
  state.saves = []
})
afterEach(cleanup)

/** The saved settings change while the page stays on the same host, then the page draws again. */
async function refresh(view: ReturnType<typeof render>, patch: Partial<AppPreferences>) {
  state.saved = saved({ cleanupArchivedDays: 30, reportsTogetherSeconds: 4, ...patch })
  await act(async () => view.rerender(panel()))
}

it('takes a value changed elsewhere without asking or writing the old one back', async () => {
  const view = render(panel())
  for (const days of [90, 14, 0]) {
    await refresh(view, { cleanupArchivedDays: days, reportsTogetherSeconds: 8 })
    expect(dialog()).toBeNull()
    expect(screen.getByRole('button', { name: /^Keep/ }).textContent).toBe(`Keep ${days} days, 8 seconds`)
  }
  expect(state.saves).toEqual([])
})

it('asks before deleting sooner only for the person’s own change, which a refresh keeps', async () => {
  const view = render(panel())
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Keep/ })))
  expect(dialog()).not.toBeNull()
  await refresh(view, { reportsTogetherSeconds: 8 })
  expect(dialog()).not.toBeNull()
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Delete sooner' })))
  expect(state.saves.at(-1)).toMatchObject({ cleanupArchivedDays: 7, reportsTogetherSeconds: 8 })
})

it('closes the question when the window was already shortened elsewhere', async () => {
  const view = render(panel())
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Keep/ })))
  await refresh(view, { cleanupArchivedDays: 7 })
  expect(dialog()).toBeNull()
  expect(state.saves).toEqual([])
})
