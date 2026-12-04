import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { KeepAwakeSettings } from '../src/settings/KeepAwakeSettings'
import { ToggleRow } from '../src/settings/ToggleRow'
vi.mock('../src/settings/SettingsScope', async () => ({
  SettingsFieldNotice: () => null,
  SettingTitleHosts: () => null,
  SettingsField: ({ children }: { children: ReactNode }) => children,
  SettingsScopeContext: (await import('react')).createContext(null),
}))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))

it('turns keeping the host working on and off as one switch', () => {
  const draft = { ...DEFAULT_APP_PREFERENCES, keepAwake: false }
  const onChange = vi.fn()
  const toggle = KeepAwakeSettings({ draft, onChange, busy: false })!
  const switchControl = ToggleRow(toggle.props).props.children[1]
  switchControl.props.onCheckedChange(true)
  expect(onChange).toHaveBeenCalledWith({ ...draft, keepAwake: true })
  const html = renderToStaticMarkup(createElement(KeepAwakeSettings, { draft, onChange, busy: false }))
  expect(html).toContain('aria-label="Keep working while I’m away"')
  expect(html).not.toContain('<select')
})

it('leaves the row out on a host that cannot keep itself awake', () => {
  const draft = { ...DEFAULT_APP_PREFERENCES, keepAwake: true }
  expect(
    renderToStaticMarkup(createElement(KeepAwakeSettings, { draft, onChange: vi.fn(), busy: false, supported: false })),
  ).toBe('')
})
