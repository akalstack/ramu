import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string>) => text.replace('{0}', values?.[0] ?? ''),
  useLanguage: () => 'en',
}))

// Where a setting stands on each host needs the hosts; these rows are about this panel's own draft.
vi.mock('../src/settings/SettingsScope', () => ({
  SettingsField: ({ children }: { children: unknown }) => children,
  SettingsFieldNotice: () => null,
  SettingTitleHosts: () => null,
}))

const { SettingsRow, SettingsLabel } = await import('../src/components/settings-row')
const { SettingsDraftContext } = await import('../src/settings/settingsField')

/** One Settings row for `path`, showing `value` against the host's `fallback`. */
const row = (path: string, title: string, value: unknown, fallback: unknown) =>
  renderToStaticMarkup(
    createElement(
      SettingsDraftContext.Provider,
      { value: { value: () => value, defaultOf: () => fallback, reset: () => {} } },
      createElement(SettingsRow, { setting: path }, createElement(SettingsLabel, { title }), 'control'),
    ),
  )

it('offers Reset on a row that differs from its default, named for the row', () => {
  const html = row('cleanupArchivedDays', 'Delete archived threads after', 7, 30)
  expect(html).toContain('>Reset<')
  expect(html).toContain('aria-label="Reset Delete archived threads after to its default"')
})

it('offers no Reset on a row at its default, on a switch, or where the host names no default', () => {
  expect(row('cleanupArchivedDays', 'Delete archived threads after', 30, 30)).not.toContain('>Reset<')
  expect(row('suggestNextMessage', 'Suggest next message', false, true)).not.toContain('>Reset<')
  expect(row('cleanupArchivedDays', 'Delete archived threads after', 7, undefined)).not.toContain('>Reset<')
})

it('tags a row whose change reaches only new threads', () => {
  expect(row('memory.enabled', 'Shared memory', true, true)).toContain('New threads')
  expect(row('suggestNextMessage', 'Suggest next message', true, true)).not.toContain('New threads')
})

it('draws no Reset outside the Settings panel', () => {
  const html = renderToStaticMarkup(
    createElement(SettingsRow, { setting: 'cleanupArchivedDays' }, createElement(SettingsLabel, { title: 'X' }), 'c'),
  )
  expect(html).not.toContain('>Reset<')
})
