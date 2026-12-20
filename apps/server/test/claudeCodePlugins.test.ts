import { mkdirSync, mkdtempSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { claudeCodeArgs } from '@ramu/shared/claudeCodePlugins'
import { readClaudeCodePlugins, runClaudeCode } from '../src/plugins/claudeCode'

function configDir() {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-claude-plugins-'))
  const plugins = join(dir, 'plugins')
  const market = join(plugins, 'marketplaces', 'claude-plugins-official')
  const installPath = join(plugins, 'cache', 'a', '1')
  mkdirSync(join(market, '.claude-plugin'), { recursive: true })
  mkdirSync(join(installPath, '.claude-plugin'), { recursive: true })
  writeFileSync(
    join(market, '.claude-plugin', 'marketplace.json'),
    JSON.stringify({
      plugins: [
        { name: 'alpha', description: 'First', category: 'dev' },
        { name: 'beta', description: 'Second' },
      ],
    }),
  )
  writeFileSync(join(installPath, '.claude-plugin', 'plugin.json'), JSON.stringify({ description: 'Installed alpha' }))
  writeFileSync(
    join(plugins, 'installed_plugins.json'),
    JSON.stringify({
      version: 2,
      plugins: { 'alpha@claude-plugins-official': [{ scope: 'user', version: '1', installPath }] },
    }),
  )
  writeFileSync(
    join(plugins, 'known_marketplaces.json'),
    JSON.stringify({
      'claude-plugins-official': {
        source: { source: 'github', repo: 'anthropics/claude-plugins-official' },
        installLocation: market,
      },
    }),
  )
  writeFileSync(
    join(dir, 'settings.json'),
    JSON.stringify({ enabledPlugins: { 'alpha@claude-plugins-official': false } }),
  )
  return dir
}

describe('Claude Code plugins', () => {
  it('lists installed plugins, marketplaces and what they offer from the login folder', async () => {
    const read = await readClaudeCodePlugins(configDir(), 'default')
    expect(read.installed).toEqual([
      expect.objectContaining({ id: 'alpha@claude-plugins-official', description: 'Installed alpha', enabled: false }),
    ])
    const [market] = read.marketplaces
    expect(market?.source).toBe('anthropics/claude-plugins-official')
    expect(market?.plugins.map((plugin) => [plugin.name, plugin.installed])).toEqual([
      ['alpha', true],
      ['beta', false],
    ])
    expect(market?.plugins[1]?.command).toBe('claude plugin install beta@claude-plugins-official')
    expect(read.addRamu?.command).toBe('claude plugin marketplace add akalstack/ramu-plugins')
  })

  it('answers empty for a login with no plugin files', async () => {
    const read = await readClaudeCodePlugins(mkdtempSync(join(tmpdir(), 'ramu-claude-empty-')), 'default')
    expect(read.installed).toEqual([])
    expect(read.marketplaces).toEqual([])
  })

  it('passes on only well-formed names', () => {
    expect(claudeCodeArgs({ kind: 'install', id: 'x@y' })).toEqual(['plugin', 'install', 'x@y'])
    expect(claudeCodeArgs({ kind: 'install', id: '--scope@y' })).toBeNull()
    expect(claudeCodeArgs({ kind: 'marketplace-add', source: '-x/y' })).toBeNull()
    expect(claudeCodeArgs({ kind: 'marketplace-add', source: 'https://evil.example/x' })).toBeNull()
  })

  it('runs the command it shows, with the login environment, on a stand-in binary', async () => {
    const bin = join(mkdtempSync(join(tmpdir(), 'ramu-claude-bin-')), 'claude')
    writeFileSync(bin, '#!/bin/sh\necho "$CLAUDE_CONFIG_DIR $@"\n')
    chmodSync(bin, 0o755)
    const run = await runClaudeCode(bin, { CLAUDE_CONFIG_DIR: '/tmp/login' }, { kind: 'install', id: 'x@y' })
    expect(run).toEqual({ command: 'claude plugin install x@y', output: '/tmp/login plugin install x@y' })
    await expect(runClaudeCode(bin, {}, { kind: 'install', id: 'nope' })).rejects.toThrow()
  })
})
