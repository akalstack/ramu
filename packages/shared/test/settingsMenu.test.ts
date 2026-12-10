import { describe, expect, it } from 'vitest'
import { HOST_ONLY_SECTIONS, SETTINGS_MENU, SETTINGS_MENU_GROUPS, settingsSectionOf } from '../src/settingsMenu'

const pages = (group: string) => SETTINGS_MENU.filter((entry) => entry.group === group).map((entry) => entry.id)

describe('settings menu', () => {
  it('has four groups named for what the person is doing there', () => {
    expect(SETTINGS_MENU_GROUPS).toEqual(['You', 'Work and tools', 'Hosts and devices', 'App'])
    expect(pages('You')).toEqual(['identities', 'accounts', 'memory', 'notifications'])
    expect(pages('Work and tools')).toEqual([
      'workflows',
      'review',
      'providers',
      'models',
      'connectors',
      'skills',
      'projects',
      'threads',
      'routines',
      'browser',
      'computer',
      'devices',
      'git',
      'agent-setup',
      'usage',
    ])
    expect(pages('Hosts and devices')).toEqual(['remote', 'chat-apps', 'system'])
    expect(pages('App')).toEqual(['appearance', 'editor', 'shortcuts', 'about'])
  })

  it('names the sections for the work, with connectors and skills beside the other settings', () => {
    const ids: string[] = SETTINGS_MENU.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    const label = (id: string) => SETTINGS_MENU.find((entry) => entry.id === id)?.label
    // Customize keeps the id links and saved commands name.
    expect(label('connectors')).toBe('Customize')
    expect(label('accounts')).toBe('Accounts')
    expect(label('providers')).toBe('Providers')
    expect(label('agent-setup')).toBe('Rules and environment')
    expect(label('usage')).toBe('Usage and limits')
    expect(label('devices')).toBe('Test devices')
    for (const gone of ['archived', 'environment', 'account', 'access', 'plugins']) expect(ids).not.toContain(gone)
  })

  it('opens a section by its id, and nothing for an unknown id', () => {
    expect(settingsSectionOf('git')).toBe('git')
    expect(settingsSectionOf('account')).toBeUndefined()
    expect(settingsSectionOf('customize')).toBeUndefined()
  })

  it('leaves the list of every host’s projects, the host keyboard and screen pages, and linking chat apps, to the host', () => {
    expect(HOST_ONLY_SECTIONS).toEqual(['Projects', 'Chat apps', 'Editor and terminal', 'Keyboard shortcuts'])
  })
})
