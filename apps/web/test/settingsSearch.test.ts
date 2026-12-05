import { expect, it } from 'vitest'
import { SETTINGS_MENU } from '@ramu/shared/settingsMenu'
import { pageLabel, searchSettings } from '../src/settings/settingsSearch'

const label = (section: string) => SETTINGS_MENU.find((entry) => entry.id === section)!.label
const first = (query: string, translate = (text: string) => text) => searchSettings(query, translate, label)[0]

it('opens the page that owns each moved setting in one step', () => {
  expect(first('simulator')).toMatchObject({ kind: 'page', section: 'devices' })
  expect(first('emulator')).toMatchObject({ kind: 'page', section: 'devices' })
  expect(first('environment')).toMatchObject({ kind: 'page', section: 'agent-setup', title: 'Environment variables' })
  expect(first('fallback')).toMatchObject({ kind: 'page', section: 'models' })
  expect(first('export settings')).toMatchObject({ kind: 'page', section: 'providers', title: 'Copy settings' })
})

it('finds archived threads as the sidebar view, not a settings page', () => {
  expect(first('archived')).toMatchObject({ kind: 'view', view: 'archived', title: 'Archived threads' })
})

it('matches translated titles and names the page each result is on', () => {
  const id = (text: string) => (text === 'Let threads use test devices' ? 'Izinkan thread memakai perangkat uji' : text)
  const hit = first('perangkat uji', id)
  expect(hit).toMatchObject({ kind: 'page', section: 'devices', label: 'Test devices' })
  expect(hit?.title).toBe('Izinkan thread memakai perangkat uji')
  expect(searchSettings('   ', id, label)).toEqual([])
})

it('only points at pages the menu has', () => {
  const sections = new Set<string>(SETTINGS_MENU.map((entry) => entry.id))
  for (const result of searchSettings('e', (text) => text, label))
    if (result.kind === 'page') expect(sections.has(result.section)).toBe(true)
})

it('finds rows agents can change by the same titles the page shows', () => {
  expect(first('suggest next')).toMatchObject({
    kind: 'page',
    section: 'threads',
    title: 'Suggest next message',
  })
  expect(first('terminal position')).toMatchObject({
    kind: 'page',
    section: 'editor',
    title: 'Default terminal position',
  })
})

it('keeps plugins, connectors and skills in Settings, under the pages that hold them', () => {
  const find = (query: string, title: string) =>
    searchSettings(query, (text) => text, pageLabel).find((result) => result.title === title)!
  expect(find('marketplace', 'Plugins')).toMatchObject({ kind: 'page', section: 'plugins', label: 'Plugins' })
  expect(find('jira', 'Services')).toMatchObject({ kind: 'page', section: 'connectors', label: 'Connectors' })
  expect(find('telegram', 'Linked chat apps')).toMatchObject({ section: 'chat-apps', label: 'Chat apps' })
  expect(find('mcp servers', 'MCP servers')).toMatchObject({ section: 'connectors', label: 'Connectors' })
  expect(find('skills', 'Skills')).toMatchObject({ section: 'skills', label: 'Skills' })
  expect(find('environment variables', 'Environment variables')).toMatchObject({ label: 'Rules and environment' })
  expect(find('default access', 'Default access')).toMatchObject({ section: 'agent-setup' })
  for (const result of searchSettings('e', (text) => text, pageLabel)) expect(result.label).toBeTruthy()
})

it('finds the holiday country under Routines and the pull request review under its own page', () => {
  expect(first('holiday')).toMatchObject({ kind: 'page', section: 'routines', title: 'Holiday country' })
  expect(first('review before pull')).toMatchObject({ kind: 'page', section: 'review' })
})
