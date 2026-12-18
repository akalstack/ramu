import { describe, expect, it } from 'vitest'
import {
  HOST_ONLY_SECTIONS,
  SECTION_ALIASES,
  SETTINGS_MENU,
  SETTINGS_MENU_GROUPS,
  settingsSectionOf,
} from '../src/settingsMenu'

const pages = (group: string) => SETTINGS_MENU.filter((entry) => entry.group === group).map((entry) => entry.id)

describe('settings menu', () => {
  it('has five groups named for what the person is doing there', () => {
    expect(SETTINGS_MENU_GROUPS).toEqual(['You', 'Agents', 'Tools', 'Hosts and devices', 'App'])
    expect(pages('You')).toEqual(['providers', 'account', 'identities', 'memory', 'notifications'])
    expect(pages('Agents')).toEqual(['models', 'usage', 'threads', 'agent-setup', 'goals', 'review', 'routines'])
    expect(pages('Tools')).toEqual([
      'workflows',
      'browser',
      'computer',
      'devices',
      'git',
      'connectors',
      'skills',
      'projects',
    ])
    expect(pages('Hosts and devices')).toEqual(['remote', 'system', 'chat-apps'])
    expect(pages('App')).toEqual(['appearance', 'editor', 'shortcuts', 'about'])
  })

  it('lists Providers first and the Ramu account right after it, on the desktop and the phone alike', () => {
    expect(SETTINGS_MENU_GROUPS[0]).toBe('You')
    expect(SETTINGS_MENU.slice(0, 2).map((entry) => entry.id)).toEqual(['providers', 'account'])
    expect(SETTINGS_MENU.slice(0, 2).every((entry) => entry.group === 'You' && entry.phone)).toBe(true)
  })

  it('names the sections for the work, with connectors and skills beside the other settings', () => {
    const ids: string[] = SETTINGS_MENU.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    const label = (id: string) => SETTINGS_MENU.find((entry) => entry.id === id)?.label
    // Customize keeps the id links and saved commands name.
    expect(label('connectors')).toBe('Customize')
    // The person's Ramu account and the agent providers' logins are two sections.
    expect(label('account')).toBe('Ramu account')
    expect(label('providers')).toBe('Providers')
    expect(label('agent-setup')).toBe('Permissions')
    expect(label('goals')).toBe('Goals and advisor')
    expect(label('system')).toBe('Running in background')
    expect(label('usage')).toBe('Usage and limits')
    expect(label('devices')).toBe('Test devices')
    for (const gone of ['archived', 'environment', 'accounts', 'access', 'plugins']) expect(ids).not.toContain(gone)
  })

  it('opens a section by its id, a folded section by its old id, and nothing for an unknown id', () => {
    expect(settingsSectionOf('git')).toBe('git')
    expect(settingsSectionOf('providers')).toBe('providers')
    expect(settingsSectionOf('account')).toBe('account')
    // Accounts held both before the split; its id alone opens the Ramu account.
    expect(settingsSectionOf('accounts')).toBe('account')
    expect(settingsSectionOf('customize')).toBeUndefined()
    // Every alias leads to a section the menu still has, and never hides one of its own.
    for (const [alias, section] of Object.entries(SECTION_ALIASES)) {
      expect(SETTINGS_MENU.map((entry) => entry.id)).toContain(section)
      expect(SETTINGS_MENU.map((entry) => entry.id as string)).not.toContain(alias)
    }
  })

  it('leaves the list of every host’s projects and the host keyboard and screen pages to the host', () => {
    expect(HOST_ONLY_SECTIONS).toEqual(['Projects', 'Editor and terminal', 'Keyboard shortcuts'])
  })
})
