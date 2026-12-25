// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_APP_PREFERENCES, type AppPreferences } from '@ramu/shared/types'
import { recommendedSets } from '@ramu/shared/providers/modelDefaults'

// Every way out of Settings works at any moment: with nothing to save, while a save waits for a slow host, after a
// save failed, and with the page's host offline. What was changed is saved behind the closed window.

const state = vi.hoisted(() => ({
  saved: {} as AppPreferences,
  saves: [] as AppPreferences[],
  /** What the next save does; a test holds one open to stand for a host that is slow to answer. */
  answer: async (): Promise<boolean> => true,
  editable: true,
  errors: [] as string[],
}))

vi.mock('../src/i18n', () => ({
  t: (text: string) => text,
  useLanguage: () => 'en',
  formatLocale: () => 'en',
}))
vi.mock('../src/ipc', () => ({
  ramu: { on: () => () => {}, invoke: async () => null },
  bridge: {},
  invoke: async () => null,
  invokeOn: async () => null,
  invokeUncachedOn: async () => null,
  copyText: async () => {},
}))
vi.mock('../src/chat/Notifications', () => ({
  notifyError: (message: string, source: string) => state.errors.push(`${source}: ${message}`),
}))
const models = recommendedSets([])
vi.mock('../src/settings/SettingsScope', async () => {
  const { createContext, useState } = await import('react')
  const dirty = { current: false }
  const useSettingsScope = () => {
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const target = { id: '', name: 'Laptop', snapshot: { settings: [{ path: 'reportsTogetherSeconds' }] } }
    return {
      preferences: state.saved,
      models,
      catalogs: [],
      loading: false,
      loadKey: 'laptop:0',
      target: '',
      targets: [target],
      available: [target],
      connectedHosts: [target],
      readOnlyHosts: [],
      permissionHosts: [],
      peers: [],
      primaryId: '',
      currentId: '',
      edited: new Set<string>(),
      dirty,
      editable: state.editable,
      stale: false,
      saving,
      error,
      save: async (draft: AppPreferences) => {
        state.saves.push(draft)
        setSaving(true)
        const saved = await state.answer()
        if (saved) state.saved = structuredClone(draft)
        else setError('Laptop: not reachable')
        setSaving(false)
        return saved
      },
      field: () => ({ disabled: false }),
      mark: () => {},
    }
  }
  return {
    useSettingsScope,
    useScopedInvoke: () => async () => null,
    isCurrentEnvironmentSection: () => false,
    SettingsScopeContext: createContext(null),
  }
})
vi.mock('../src/settings/AccountProfile', () => ({ SettingsAccountRow: () => null }))
vi.mock('../src/settings/DevicePermissions', () => ({ PermissionNeeded: () => null }))
vi.mock('../src/settings/SettingsAttention', () => ({ SettingsAttentionNotice: () => null }))
vi.mock('../src/workspace/HostUnreachable', () => ({ HostUnreachable: () => null }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: state.saved, reload: async () => {} }),
  AppSettingsOverride: ({ children }: { children: React.ReactNode }) => children,
}))
vi.mock('../src/settings/NotificationSettings', () => ({
  NotificationSettings: ({ draft, onChange }: { draft: AppPreferences; onChange: (next: AppPreferences) => void }) =>
    createElement('input', {
      'aria-label': 'Number field',
      value: draft.reportsTogetherSeconds,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
        onChange({ ...draft, reportsTogetherSeconds: Number(event.target.value) }),
    }),
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ tasks: [] }) }))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ preferences: models, catalogs: [], error: null, reload: async () => {} }),
  ModelSetsOverride: ({ children }: { children: React.ReactNode }) => children,
  recommendedSets: () => models,
  modelStepName: () => '',
}))

const { SettingsPanel } = await import('../src/settings/SettingsPanel')

/** Settings as the window holds it: closed at once, removed when its last changes are saved. */
function Window() {
  const [shown, setShown] = useState<'open' | 'closing' | 'closed'>('open')
  return createElement(
    'div',
    null,
    createElement('output', null, shown),
    shown !== 'closed' &&
      createElement(SettingsPanel, {
        open: shown === 'open',
        onClose: () => setShown('closing'),
        onClosed: () => setShown('closed'),
        initialSection: 'notifications',
        shortcuts: [{ id: 'settings.open', title: 'Open settings', category: 'Preferences', keys: 'ctrl+,' }],
      }),
  )
}
const settings = () => screen.queryByRole('dialog', { name: 'Settings' })
const step = () => document.querySelector('output')!.textContent
const type = (value: string) => {
  const field = screen.getByLabelText('Number field')
  act(() => field.focus())
  fireEvent.change(field, { target: { value } })
  return field
}
/** Changes a setting and leaves the field, which starts its save. */
const change = async (value: string) => {
  const field = type(value)
  await act(async () => field.blur())
}
const pressOutside = () => {
  const outside = document.querySelector('[data-slot="dialog-overlay"]')!
  fireEvent.pointerDown(outside, { pointerType: 'mouse', button: 0 })
  fireEvent.mouseDown(outside, { button: 0 })
  fireEvent.click(outside, { button: 0 })
}
const WAYS: Record<string, () => unknown> = {
  'the close button': () => fireEvent.click(screen.getByRole('button', { name: 'Close settings' })),
  Escape: () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }),
  'a click outside': pressOutside,
  'the shortcut that opened it': () =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key: ',', code: 'Comma', ctrlKey: true }),
}

beforeEach(() => {
  state.saved = { ...structuredClone(DEFAULT_APP_PREFERENCES), reportsTogetherSeconds: 4 }
  state.saves = []
  state.errors = []
  state.editable = true
  state.answer = async () => true
})
afterEach(cleanup)

for (const [name, leave] of Object.entries(WAYS)) {
  it(`closes with ${name}`, async () => {
    render(createElement(Window))
    await act(async () => void leave())
    await waitFor(() => expect(settings()).toBeNull())
    expect(step()).toBe('closed')
  })

  it(`closes with ${name} while a change is being saved, and finishes the save`, async () => {
    let finish = (_saved: boolean) => {}
    state.answer = () => new Promise((resolve) => (finish = resolve))
    render(createElement(Window))
    await change('7')
    expect(state.saves).toHaveLength(1)
    await act(async () => void leave())
    await waitFor(() => expect(settings()).toBeNull())
    expect(step()).toBe('closing')
    await act(async () => finish(true))
    await waitFor(() => expect(step()).toBe('closed'))
    expect(state.saved.reportsTogetherSeconds).toBe(7)
    expect(state.errors).toEqual([])
  })
}

it('saves a field still being typed in when Escape closes Settings', async () => {
  render(createElement(Window))
  type('9')
  expect(state.saves).toEqual([])
  await act(async () => void WAYS.Escape!())
  await waitFor(() => expect(step()).toBe('closed'))
  expect(state.saved.reportsTogetherSeconds).toBe(9)
})

it('closes at once after a refused save, and says the change was not saved', async () => {
  state.answer = async () => false
  render(createElement(Window))
  await change('7')
  await act(async () => void WAYS['the close button']!())
  await waitFor(() => expect(settings()).toBeNull())
  await waitFor(() => expect(step()).toBe('closed'))
  expect(state.errors).toEqual(['Settings closed without saving your last changes: Laptop: not reachable'])
})

it('closes with an unsaved change on a host that went offline', async () => {
  const view = render(createElement(Window))
  type('7')
  state.editable = false
  view.rerender(createElement(Window))
  await act(async () => void WAYS['the close button']!())
  await waitFor(() => expect(settings()).toBeNull())
  await waitFor(() => expect(step()).toBe('closed'))
  expect(state.saves).toEqual([])
})
