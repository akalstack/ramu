import { expect, it } from 'vitest'
import { SETTINGS_MENU } from '@ramu/shared/settingsMenu'
import { desktopCustomizeSection, desktopPageLabel, searchSettings } from '../src/settings/settingsSearch'

const label = (section: string) => SETTINGS_MENU.find((entry) => entry.id === section)!.label
const first = (query: string, translate = (text: string) => text) => searchSettings(query, translate, label)[0]

it('opens the page that owns each moved setting in one step', () => {
  expect(first('simulator')).toMatchObject({ kind: 'page', section: 'devices' })
  expect(first('emulator')).toMatchObject({ kind: 'page', section: 'devices' })
  expect(first('environment')).toMatchObject({ kind: 'page', section: 'agent-setup', title: 'Environment variables' })
  expect(first('fallback')).toMatchObject({ kind: 'page', section: 'models' })
  expect(first('export settings')).toMatchObject({ kind: 'page', section: 'account', title: 'Copy settings' })
})

it('finds archived threads as the sidebar view, not a settings page', () => {
  expect(first('archived')).toMatchObject({ kind: 'view', view: 'archived', title: 'Archived threads' })
})

it('matches translated titles and names the page each result is on', () => {
  const id = (text: string) => (text === 'Let agents use test devices' ? 'Izinkan agent memakai perangkat uji' : text)
  const hit = first('perangkat uji', id)
  expect(hit).toMatchObject({ kind: 'page', section: 'devices', label: 'Test devices' })
  expect(hit?.title).toBe('Izinkan agent memakai perangkat uji')
  expect(searchSettings('   ', id, label)).toEqual([])
})

it('only points at pages the menu has', () => {
  const sections = new Set<string>(SETTINGS_MENU.map((entry) => entry.id))
  for (const result of searchSettings('e', (text) => text, label))
    if (result.kind === 'page') expect(sections.has(result.section)).toBe(true)
})

it('finds rows agents can change by the same titles the page shows', () => {
  expect(first('warn before changing')).toMatchObject({
    kind: 'page',
    section: 'chats',
    title: 'Warn before changing model',
  })
  expect(first('terminal position')).toMatchObject({
    kind: 'page',
    section: 'editor',
    title: 'Default terminal position',
  })
})

it('names Customize as the page for plugin results, which the desktop keeps out of Settings', () => {
  expect(searchSettings('plugins', (text) => text, desktopPageLabel)[0]).toMatchObject({
    kind: 'page',
    section: 'plugins',
    label: 'Customize',
  })
  for (const result of searchSettings('e', (text) => text, desktopPageLabel)) expect(result.label).toBeTruthy()
})

it('sends MCP servers and Skills results to Customize, whoever declares them, and Rules to Agent setup', () => {
  const find = (query: string, title: string) =>
    searchSettings(query, (text) => text, desktopPageLabel).find((result) => result.title === title)!
  const mcp = find('mcp servers', 'MCP servers')
  const skills = find('skills', 'Skills')
  expect(mcp).toMatchObject({ label: 'Customize' })
  expect(skills).toMatchObject({ label: 'Customize' })
  expect(mcp.kind === 'page' && desktopCustomizeSection(mcp.section, mcp.source)).toBe('mcp')
  expect(skills.kind === 'page' && desktopCustomizeSection(skills.section, skills.source)).toBe('skills')
  const variables = find('environment variables', 'Environment variables')
  expect(variables).toMatchObject({ label: 'Agent setup' })
  expect(variables.kind === 'page' && desktopCustomizeSection(variables.section, variables.source)).toBeNull()
})
