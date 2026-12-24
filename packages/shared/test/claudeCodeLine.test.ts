import { describe, expect, it } from 'vitest'
import {
  claudeCodeAvailability,
  claudeCodeLine,
  MIRROR_PROVIDERS,
  type ClaudeCodeInstalledPlugin,
} from '../src/claudeCodePlugins'

const say = (text: string, params: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(params[key]))
const parts = { skills: ['a', 'b'], commands: ['c'], agents: [], mcp: ['m'], claudeOnly: ['Hooks'] }
const mirror = { id: 'x', enabled: true, stale: false, providers: [...MIRROR_PROVIDERS], skills: 3, mcp: 1 }
const plugin = (extra: Partial<ClaudeCodeInstalledPlugin> = {}) => ({ enabled: true, parts, mirror: null, ...extra })

describe('where a Claude Code plugin works', () => {
  it('never lists Claude Code among the providers a copy is made for', () => {
    expect(MIRROR_PROVIDERS).toEqual(['codex', 'opencode', 'cursor', 'antigravity'])
  })

  it('says Claude only until the plugin is added for other providers, and that hooks stay there', () => {
    expect(claudeCodeLine(plugin(), say)).toBe('Skills 3 · MCP 1 — Claude only · Hooks — Claude only')
  })

  it('names the providers once added, shortened to stay one quiet line', () => {
    expect(claudeCodeLine(plugin({ mirror }), say)).toBe(
      'Skills 3 · MCP 1 — Claude, Codex +3 more · Hooks — Claude only',
    )
  })

  it('follows the one switch: off in Claude Code and in the copy leaves nothing', () => {
    expect(claudeCodeAvailability(plugin({ enabled: false, mirror: { ...mirror, enabled: false } })).providers).toEqual(
      [],
    )
    expect(claudeCodeLine(plugin({ enabled: false, mirror: { ...mirror, enabled: false } }), say)).toBe(
      'Off · Hooks — Claude only',
    )
    // Off in Claude Code alone leaves the others on until the switch is used.
    expect(claudeCodeAvailability(plugin({ enabled: false, mirror })).names).toEqual([
      'Codex',
      'OpenCode',
      'Grok Build',
      'Antigravity',
    ])
  })

  it('has nothing to say about providers for a plugin with only hooks, and marks an outdated copy', () => {
    const hooksOnly = { skills: [], commands: [], agents: [], mcp: [], claudeOnly: ['Hooks'] }
    expect(claudeCodeLine(plugin({ parts: hooksOnly }), say)).toBe('Hooks — Claude only')
    expect(claudeCodeLine(plugin({ mirror: { ...mirror, stale: true } }), say)).toMatch(/Update for other providers$/)
  })
})
