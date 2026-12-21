import { describe, expect, it } from 'vitest'
import {
  installsText,
  marketplaceOrigin,
  pluginLabel,
  secondQuestion,
  shownOrigin,
  skillPlugin,
  updateReadyText,
  versionChange,
  versionText,
  type PluginOrigin,
} from '../src/pluginOrigin'
import { claudeCodeRows, type ClaudeCodePlugins } from '../src/claudeCodePlugins'
import { filterBrowse, type BrowseItem } from '../src/browseCatalog'
import { mayAutoUpdate, needsExtraConfirm, type PluginTrust } from '../src/plugins'

const say = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]))
const official = { kind: 'claude-official' } as const
const NAME = 'claude-plugins-official'

describe('where a Claude Code plugin comes from', () => {
  it('is official only for Anthropic’s own repository, however Claude Code wrote its address', () => {
    for (const source of [
      { source: 'github', repo: 'anthropics/claude-plugins-official' },
      { source: 'github', repo: 'Anthropics/Claude-Plugins-Official' },
      { source: 'git', url: 'https://github.com/anthropics/claude-plugins-official.git' },
      { source: 'git', url: 'git@github.com:anthropics/claude-plugins-official.git' },
      { source: 'git', url: 'ssh://git@github.com/anthropics/claude-plugins-official' },
    ])
      expect(marketplaceOrigin('renamed', source)).toEqual(official)
  })

  it('never follows the name, or an address that only looks like Anthropic’s', () => {
    for (const source of [
      { source: 'github', repo: 'someone/claude-plugins-official' },
      { source: 'github', repo: 'anthropics/claude-plugins-community' },
      { source: 'github', repo: 'anthropics/claude-plugins-official', ref: 'refs/pull/9/head' },
      { source: 'github', repo: 'anthropics/claude-plugins-official', path: 'examples/marketplace.json' },
      { source: 'git', url: 'https://github.com.evil.example/anthropics/claude-plugins-official.git' },
      { source: 'git', url: 'https://evil.example/github.com/anthropics/claude-plugins-official' },
      { source: 'git', url: 'http://github.com/anthropics/claude-plugins-official' },
      { source: 'git', url: 'https://github.com/anthropics/claude-plugins-official/../../someone/else' },
      { source: 'git', url: 'anthropics/claude-plugins-official' },
      { source: 'directory', path: 'anthropics/claude-plugins-official' },
      { source: 'directory', repo: 'anthropics/claude-plugins-official', path: '/tmp/x' },
      { source: 'url', url: 'https://github.com/anthropics/claude-plugins-official' },
      {},
    ])
      expect(marketplaceOrigin(NAME, source)).toMatchObject({ kind: 'marketplace', name: NAME })
  })

  it('names a private marketplace and its place, without the password in its address', () => {
    expect(
      marketplaceOrigin('acme-tools', { source: 'git', url: 'https://bot:secret@git.acme.example/tools.git' }),
    ).toEqual({ kind: 'marketplace', name: 'acme-tools', source: 'https://git.acme.example/tools.git' })
  })
})

describe('what a plugin’s label says', () => {
  it('shows the origin for Claude Code’s plugins and trust for Ramu’s', () => {
    expect(pluginLabel('community', official)).toMatchObject({ mark: 'claude', title: 'Claude official' })
    const company = pluginLabel('community', { kind: 'marketplace', name: 'acme-tools', source: 'acme/tools' })
    expect(say(company.title, company.values)).toBe('From acme-tools')
    expect(say(company.help, company.values)).toContain('at acme/tools. Nothing vouches for it')
    // What Ramu's index lists as not reviewed keeps its own word.
    expect(pluginLabel('community')).toMatchObject({ mark: 'community', title: 'Community' })
    expect(pluginLabel('official')).toMatchObject({ mark: 'official', title: 'Ramu official' })
  })

  it('falls back to words that claim nothing for what only a newer host knows', () => {
    expect(pluginLabel('audited' as PluginTrust)).toMatchObject({ mark: 'unknown', title: 'Trust not known' })
    expect(pluginLabel('toString' as PluginTrust).mark).toBe('unknown')
    expect(shownOrigin({ kind: 'registry' } as unknown as PluginOrigin, 'a@acme')).toEqual({
      kind: 'marketplace',
      name: 'acme',
    })
    // Neither gets a right it was not given.
    expect(mayAutoUpdate('audited' as PluginTrust)).toBe(false)
  })

  it('leaves the marketplace’s name from an older host, and nothing for Ramu’s own plugins', () => {
    expect(shownOrigin(undefined, `atlassian@${NAME}`)).toEqual({ kind: 'marketplace', name: NAME })
    expect(shownOrigin(undefined, null)).toBeNull()
    expect(shownOrigin(official, `atlassian@${NAME}`)).toBe(official)
  })

  it('asks a second question that fits where the plugin comes from', () => {
    const claudeCode = { providers: [], claudeOnly: [] }
    expect(secondQuestion({}, null).title).toBe('Install a community plugin?')
    expect(secondQuestion({ claudeCode }, { kind: 'marketplace', name: 'acme' }).title).toBe(
      'Use a plugin from {marketplace}?',
    )
    expect(secondQuestion({ claudeCode }, official).text).toContain('does not show in full')
    expect(needsExtraConfirm('community')).toBe(true)
  })

  it('gives each marketplace’s offers their origin', () => {
    const offer = { id: 'a@m', name: 'a', description: '', category: null, installed: false, command: '' }
    const state: ClaudeCodePlugins = {
      available: true,
      accountId: 'default',
      installed: [],
      marketplaces: [{ name: 'm', source: 'anthropics/claude-plugins-official', origin: official, plugins: [offer] }],
    }
    expect(claudeCodeRows(state, []).offers[0]).toMatchObject({ marketplace: 'm', origin: official })
  })

  it('keeps a plugin of an unknown level in the catalogue, after the known ones', () => {
    const item = (name: string, trust?: string) =>
      ({
        key: name,
        kind: 'plugin',
        name,
        title: name,
        description: '',
        category: 'other',
        keywords: [],
        installed: false,
        trust,
      }) as BrowseItem
    const items = [item('a', 'audited'), item('b', 'community'), item('c', 'official')]
    expect(filterBrowse(items, { query: '', kind: 'all', category: 'all' }).map(({ name }) => name)).toEqual([
      'c',
      'b',
      'a',
    ])
  })
})

describe('facts that are not known', () => {
  const commit = `c9308d8${'0'.repeat(33)}`
  it('leaves a missing version out, or names the commit', () => {
    expect(versionText(say, '1.2.0', commit)).toBe('Version 1.2.0')
    for (const none of ['0.0.0', '', 'unknown', null, undefined]) {
      expect(versionText(say, none)).toBeNull()
      expect(versionText(say, none, commit)).toBe('Commit c9308d8')
    }
    // Claude Code's own stand-ins for a missing version.
    expect(versionText(say, 'c9308d8f85c0')).toBe('Commit c9308d8')
    expect(versionText(say, 'faf5305385de-6c7d9050')).toBe('Commit faf5305')
    expect(versionText(say, '123456789012', '123456789012'.padEnd(40, 'a'))).toBe('Commit 1234567')
    // A date is a version, though its digits could be a commit's.
    expect(versionText(say, '202612210930')).toBe('Version 202612210930')
  })

  it('names an update only by versions that are stated', () => {
    expect(versionChange(say, { version: '1.0.0' }, { version: '1.1.0' })).toBe('1.0.0 → 1.1.0')
    expect(versionChange(say, { version: '0.0.0' }, { version: '1.1.0' })).toBe('Version 1.1.0')
    expect(versionChange(say, { version: '0.0.0', commit }, { version: '1.1.0' })).toBe('c9308d8 → 1.1.0')
    expect(versionChange(say, { version: null }, { version: '0.0.0' })).toBeNull()
    expect(updateReadyText(say, { version: '0.0.0', commit: 'tree', widens: false })).toBe('An update is ready')
    expect(updateReadyText(say, { version: '2.0.0', commit: 'tree', widens: false })).toBe('Version 2.0.0 is ready')
  })

  it('leaves out an install count nobody gave, and names the plugin a skill came with', () => {
    expect(installsText(say, 0)).toBeNull()
    expect(installsText(say, 1200, 'en')).toBe('1.2K installs')
    expect(skillPlugin('ramu-plugin:sentry')).toBe('sentry')
    expect(skillPlugin('plugin:jira')).toBeNull()
    expect(skillPlugin(undefined)).toBeNull()
  })
})
