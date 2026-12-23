import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

const memory = vi.hoisted(() => new Map<string, string>())

vi.mock('../src/deviceStorage', async () => {
  const { createDeviceStorage } = await vi.importActual<typeof import('../src/deviceStorage')>('../src/deviceStorage')
  return {
    deviceStorage: createDeviceStorage(undefined, {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => void memory.set(key, value),
      removeItem: (key: string) => void memory.delete(key),
      key: (index: number) => [...memory.keys()][index] ?? null,
      get length() {
        return memory.size
      },
    }),
  }
})
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (value: string, args: Record<string, string> = {}) =>
    value.replace(/\{(\w+)\}/g, (_, key: string) => args[key] ?? `{${key}}`),
}))
// A row's host notices read the settings scope, which needs a host; this row edits a device setting.
vi.mock('../src/settings/SettingsScope', () => ({
  SettingsField: ({ children }: { children: unknown }) => children,
  SettingsFieldNotice: () => null,
  SettingTitleHosts: () => null,
}))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({
    preferences: { providerBinaries: { 'claude-code': { binary: '', accounts: [{ id: 'work', name: 'Work' }] } } },
  }),
}))

const names = await import('../src/settings/accountNames')

beforeEach(() => memory.clear())

const toggle = (place: 'usage' | 'picker' | 'accounts') =>
  renderToStaticMarkup(createElement(names.AccountNamesToggle, { place }))

it('draws every place’s eye toggle as the same eye and words, offering to hide names by default', () => {
  for (const place of ['usage', 'picker', 'accounts'] as const) {
    const html = toggle(place)
    expect(html).toContain('aria-label="Hide account names"')
    // The control corner, with the eye drawn open while names show; a page header's controls are 28px.
    expect(html).toContain('rounded-(--radius-control)')
    expect(html).toContain(place === 'usage' ? 'min-h-7' : 'min-h-6')
    expect(html).toContain('>Hide account</span>')
    expect(html).toContain('title="Hide account names"')
    expect(html).toContain('lucide-eye"')
  }
})

it('remembers each place’s toggle on its own, starting from the global setting', () => {
  names.setAccountNamesShownIn('usage', false)
  expect(toggle('usage')).toContain('aria-label="Show account names"')
  expect(toggle('usage')).toContain('lucide-eye-off')
  expect(toggle('usage')).toContain('>Show account</span>')
  expect(toggle('picker')).toContain('aria-label="Hide account names"')
  expect(names.accountNamesShownIn('mention')).toBe(true)
})

it('hiding names globally, as the command menu does, hides them in every place and resets each toggle', () => {
  names.setAccountNamesShownIn('accounts', true)
  names.setShowAccountNames(false)
  for (const place of ['usage', 'picker', 'accounts'] as const)
    expect(toggle(place)).toContain('aria-label="Show account names"')
  expect(names.accountNamesShownIn('mention')).toBe(false)
  names.setShowAccountNames(true)
  expect(names.accountNamesShownIn('accounts')).toBe(true)
})

it('shows the global setting in Settings › About › Privacy as a switch', () => {
  expect(renderToStaticMarkup(createElement(names.ShowAccountNamesRow))).toContain('aria-checked="true"')
  names.setShowAccountNames(false)
  expect(renderToStaticMarkup(createElement(names.ShowAccountNamesRow))).toContain('aria-checked="false"')
})
