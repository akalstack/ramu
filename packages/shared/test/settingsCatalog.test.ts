import { expect, it } from 'vitest'
import { AGENT_SETTINGS, SETTINGS_CATALOG, catalogEntryFor, findSettingsEntries } from '../src/settingsCatalog'
import { SETTINGS_MENU } from '../src/settingsMenu'

const label = (section: string) => SETTINGS_MENU.find((entry) => entry.id === section)!.label

it('names each setting on one row only, so a change card and search point at the same place', () => {
  const paths = [...SETTINGS_CATALOG, ...AGENT_SETTINGS].flatMap((entry) => (entry.path ? [entry.path] : []))
  expect(new Set(paths).size).toBe(paths.length)
  expect(catalogEntryFor('warnModelChange')).toMatchObject({ section: 'chats', title: 'Warn before changing model' })
})

it('finds rows by every word of the query, title matches first', () => {
  expect(findSettingsEntries('warn model', label)[0]).toMatchObject({ path: 'warnModelChange' })
  expect(findSettingsEntries('commit style', label)[0]).toMatchObject({ path: 'commitStyle' })
  expect(findSettingsEntries('remote pair', label).map((entry) => entry.title)).toContain('Connect a device')
  expect(findSettingsEntries('   ', label)).toEqual([])
})

it('finds the default commit action and terminal tab position on the pages that hold them, each on one row', () => {
  expect(catalogEntryFor('defaultCommitAction')).toMatchObject({ section: 'git', title: 'Default commit action' })
  expect(catalogEntryFor('terminalTabPosition')).toMatchObject({ section: 'editor', title: 'Default terminal tabs' })
  expect(findSettingsEntries('commit action', label)[0]).toMatchObject({ path: 'defaultCommitAction' })
  const tabs = findSettingsEntries('terminal tabs', label)
  expect(tabs[0]).toMatchObject({ path: 'terminalTabPosition' })
  expect(tabs.filter((entry) => /terminal tabs/i.test(entry.title))).toHaveLength(1)
})

it('keeps credential-like, per-device layout and legacy settings away from agents', () => {
  for (const path of [
    'providerBinaries.codex.binary',
    'providerBinaries.codex.accountId',
    'sidebarWidth',
    'threadRowBranches',
  ])
    expect([path, catalogEntryFor(path)]).toEqual([path, undefined])
})
