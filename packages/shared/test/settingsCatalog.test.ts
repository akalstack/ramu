import { expect, it } from 'vitest'
import {
  AGENT_SETTINGS,
  SETTINGS_CATALOG,
  catalogEntryFor,
  findRetiredSettings,
  findSettingsEntries,
  retiredSetting,
  settingsLinkSection,
} from '../src/settingsCatalog'
import { SETTINGS_MENU } from '../src/settingsMenu'

const label = (section: string) => SETTINGS_MENU.find((entry) => entry.id === section)!.label

it('names each setting on one row only, so a change card and search point at the same place', () => {
  const paths = [...SETTINGS_CATALOG, ...AGENT_SETTINGS].flatMap((entry) => (entry.path ? [entry.path] : []))
  expect(new Set(paths).size).toBe(paths.length)
  expect(catalogEntryFor('suggestNextMessage')).toMatchObject({ section: 'threads', title: 'Suggest next message' })
})

it('finds rows by every word of the query, title matches first', () => {
  expect(findSettingsEntries('suggest next', label)[0]).toMatchObject({ path: 'suggestNextMessage' })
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

it('keeps credential-like and per-device layout settings away from agents', () => {
  for (const path of ['providerBinaries.codex.binary', 'providerBinaries.codex.accountId', 'sidebarWidth'])
    expect([path, catalogEntryFor(path)]).toEqual([path, undefined])
})

it('opens a link at the section that now holds its row, keeping old ids and rows working', () => {
  // Goals and the advisor moved off What Ramu can do; old links still name it with the row.
  expect(settingsLinkSection('workflows', 'Automatic goals')).toBe('goals')
  expect(settingsLinkSection('workflows', 'Advisor')).toBe('goals')
  // Retired switches open the page they belonged with.
  expect(settingsLinkSection('workflows', 'Browser control')).toBe('browser')
  expect(settingsLinkSection('computer', 'Let agents use this computer')).toBe('computer')
  // Accounts split into Account and Providers: an old Accounts link opens the one holding its row; Autonomy moved to
  // Permissions.
  expect(settingsLinkSection('providers')).toBe('providers')
  expect(settingsLinkSection('providers', 'Provider binaries')).toBe('providers')
  expect(settingsLinkSection('accounts')).toBe('account')
  expect(settingsLinkSection('accounts', 'Ramu account')).toBe('account')
  expect(settingsLinkSection('accounts', 'Copy settings')).toBe('account')
  for (const row of ['Provider logins', 'Provider binaries', 'Check provider updates', 'Models in the picker'])
    expect(settingsLinkSection('accounts', row)).toBe('providers')
  expect(settingsLinkSection('threads', 'Autonomy')).toBe('agent-setup')
  // A row the catalog does not know leaves the section as named.
  expect(settingsLinkSection('threads', 'Something else')).toBe('threads')
  expect(settingsLinkSection('nowhere', 'Autonomy')).toBeUndefined()
})

it('finds renamed rows by their new titles and their old words', () => {
  expect(findSettingsEntries('model picker style', label)[0]).toMatchObject({ path: '$models.defaultBarMode' })
  expect(findSettingsEntries('default bar mode', label)[0]).toMatchObject({ title: 'Model picker style' })
  expect(findSettingsEntries('continuation turns', label)[0]).toMatchObject({ path: 'goals.maxTurns' })
  expect(findSettingsEntries('built-in goal', label)[0]).toMatchObject({ path: 'goals.native' })
  // Quiet hours are one row, and searching for the morning no longer turns them up.
  expect(findSettingsEntries('quiet hours', label)[0]).toMatchObject({ path: 'notifications.quietHours.enabled' })
  expect(findSettingsEntries('morning', label)).toEqual([])
})

it('keeps removed rows out of Settings while their stored values still work for agents', () => {
  const rows = SETTINGS_CATALOG.flatMap((entry) => (entry.path ? [entry.path] : []))
  for (const path of ['modelCatalogLookups', 'warmHelpers', 'commitModel', 'titleModel', 'asideModel'])
    expect(rows).not.toContain(path)
  for (const path of ['commitModel', 'titleModel', 'asideModel', 'notifications.quietHours.start'])
    expect(catalogEntryFor(path)).toBeDefined()
  expect(SETTINGS_CATALOG.some((entry) => entry.title === 'Keep this computer awake')).toBe(false)
})

it('gives the phone each fixed choice, marked Advanced and New threads as Settings draws them', () => {
  const entry = (path: string) => catalogEntryFor(path)!
  expect(entry('busyMessageAction').options).toEqual([
    { value: 'steer', label: 'Send now' },
    { value: 'queue', label: 'Send when done' },
  ])
  expect(entry('defaultAccess').options?.map((option) => option.value)).toEqual(['edits', 'auto', 'full'])
  expect(entry('goals.maxTurns').options?.at(-1)).toEqual({ value: null, label: 'Unlimited' })
  // The cleanup limits are all on the Threads page, in view.
  for (const path of [
    'doneArchiveDays',
    'cleanupArchivedDays',
    'toolDetailsDays',
    'chatHistoryDays',
    'memory.staleAfterDays',
    'intelligence.archiveSkillDays',
  ]) {
    expect(entry(path)).toMatchObject({ section: 'threads' })
    expect(entry(path).advanced).toBeUndefined()
  }
  expect(entry('goals.providerOverrides.cursor')).toMatchObject({ advanced: true })
  expect(entry('memory.enabled')).toMatchObject({ newThreads: true })
  for (const item of [...SETTINGS_CATALOG, ...AGENT_SETTINGS])
    for (const option of item.options ?? []) expect(typeof option.label).toBe('string')
})

it('no longer offers the browser and computer switches, and says so to an agent looking for them', () => {
  expect(catalogEntryFor('browserControl')).toBeUndefined()
  expect(findSettingsEntries('browser control', label).map((entry) => entry.path)).not.toContain('browserControl')
  expect(retiredSetting('browserControl')?.note).toMatch(/no longer a setting.*access mode/)
  expect(findRetiredSettings('browser control').map((entry) => entry.title)).toEqual(['Browser control'])
  expect(findRetiredSettings('agents use this computer').map((entry) => entry.section)).toEqual(['computer'])
  expect(findRetiredSettings('commit message')).toEqual([])
})
