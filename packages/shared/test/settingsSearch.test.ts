import { expect, it } from 'vitest'
import { SETTINGS_MENU } from '../src/settingsMenu'
import { pageLabel, searchSettings } from '../src/settingsSearch'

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
  expect(first('archived')).toMatchObject({ kind: 'view', view: 'archived', title: 'Archived chats and threads' })
  for (const query of ['chat', 'archived thread', 'archived threads'])
    expect(searchSettings(query, (text) => text, label).map((result) => result.title)).toContain(
      'Archived chats and threads',
    )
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

it('finds connectors and skills by search, named for the Customize place that holds them', () => {
  const find = (query: string, title: string) =>
    searchSettings(query, (text) => text, pageLabel).find((result) => result.title === title)!
  expect(find('jira', 'Services')).toMatchObject({ kind: 'page', section: 'connectors', label: 'Customize' })
  expect(find('telegram', 'Linked chat apps')).toMatchObject({ section: 'chat-apps', label: 'Chat apps' })
  expect(find('chat apps', 'Chat in Ramu')).toMatchObject({ section: 'chat-apps', label: 'Chat apps' })
  expect(find('mcp servers', 'MCP servers')).toMatchObject({ section: 'connectors', label: 'Customize' })
  expect(find('skills', 'Skills')).toMatchObject({ section: 'skills', label: 'Skills' })
  expect(find('environment variables', 'Environment variables')).toMatchObject({ label: 'Permissions' })
  expect(find('default access', 'Default access')).toMatchObject({ section: 'agent-setup' })
  for (const result of searchSettings('e', (text) => text, pageLabel)) expect(result.label).toBeTruthy()
})

it('finds the holiday country under Routines and the pull request review under its own page', () => {
  expect(first('holiday')).toMatchObject({ kind: 'page', section: 'routines', title: 'Holiday country' })
  expect(first('review before pull')).toMatchObject({ kind: 'page', section: 'review' })
})

it('finds renamed rows by the names on screen, and old names still lead to them', () => {
  expect(first('model picker style')).toMatchObject({ section: 'models', title: 'Model picker style' })
  expect(first('default bar mode')).toMatchObject({ title: 'Model picker style' })
  expect(first('model presets')).toMatchObject({ section: 'models', title: 'Model presets' })
  expect(first('steps a goal')).toMatchObject({ section: 'goals', title: 'Steps a goal can take on its own' })
  expect(first('built-in goal mode')).toMatchObject({ section: 'goals' })
  expect(first('advisor')).toMatchObject({ section: 'goals', label: 'Goals and advisor' })
  expect(first('autonomy')).toMatchObject({ section: 'agent-setup', label: 'Permissions' })
  expect(first('provider binaries')).toMatchObject({ section: 'providers', label: 'Providers' })
  expect(first('provider logins')).toMatchObject({ section: 'providers', label: 'Providers' })
  expect(first('recovery code')).toMatchObject({ section: 'account', title: 'Ramu account' })
  expect(first('heavy commands')).toMatchObject({ section: 'system', label: 'Running in background' })
  expect(first('old ramu 1 data')).toMatchObject({ section: 'about', title: 'Data from an earlier Ramu beta' })
})

it('leaves removed rows out of search', () => {
  const titles = (query: string) => searchSettings(query, (text) => text, label).map((result) => result.title)
  expect(titles('keep this computer awake')).not.toContain('Keep this computer awake')
  expect(titles('model dates')).not.toContain('Look up model dates online')
  expect(titles('helper ready')).not.toContain('Keep a helper ready')
  expect(titles('writing model')).not.toContain('Writing model')
})
