import { describe, expect, it } from 'vitest'
import { pluginAppliesIn } from '../src/pluginUse'
import {
  diffIsEmpty,
  entryRefusal,
  entryTrust,
  latestChanges,
  mayAutoUpdate,
  needsExtraConfirm,
  permissionDiff,
  permissionsOf,
  ramuFields,
  pluginJsonSchema,
  PLUGIN_SCHEMA_URL,
  pluginSignals,
  widensPermissions,
  type PluginPermissions,
} from '../src/plugins'

const none: PluginPermissions = {
  connectors: [],
  skills: [],
  mcpServers: [],
  network: [],
  commands: [],
  cli: [],
  secrets: [],
  routines: [],
}

describe('trust levels', () => {
  it('trusts a plugin inside the index as official, a signed external one as verified, the rest as community', () => {
    expect(entryTrust({ source: './plugins/vercel' })).toBe('official')
    expect(entryTrust({ source: './community/thing' })).toBe('community')
    const external = { source: 'github', repo: 'someone/plugin', sha: 'a'.repeat(40) } as const
    expect(entryTrust({ source: external, extensions: { 'dev.getramu': { signingKey: 'ssh-ed25519 AAA' } } })).toBe(
      'verified',
    )
    expect(
      entryTrust({
        source: external,
        extensions: { 'dev.getramu': { signingKey: 'ssh-ed25519 AAA', trust: 'community' } },
      }),
    ).toBe('community')
    expect(entryTrust({ source: external })).toBe('community')
  })

  it('refuses an external plugin that is not pinned to a commit or has no signing key', () => {
    expect(entryRefusal({ name: 'x', source: { source: 'github', repo: 'a/b' } })).toMatch(/commit/)
    expect(entryRefusal({ name: 'x', source: { source: 'github', repo: 'a/b', sha: 'b'.repeat(40) } })).toMatch(/key/)
    expect(entryRefusal({ name: 'x', source: './plugins/x' })).toBeNull()
  })

  it('refuses a plugin signed with a kind of key it does not know, and none of the others', () => {
    const signed = (signingKey: string) =>
      entryRefusal({
        name: 'x',
        source: { source: 'github', repo: 'a/b', sha: 'b'.repeat(40) },
        extensions: { 'dev.getramu': { signingKey } },
      })
    expect(signed('ssh-ed25519 AAAA someone')).toBeNull()
    expect(signed('-----BEGIN PGP PUBLIC KEY BLOCK-----\nx\n-----END PGP PUBLIC KEY BLOCK-----')).toBeNull()
    expect(signed('ssh-mldsa44-ed25519 AAAA someone')).toMatch(/kind of key/)
  })

  it('asks twice only for community plugins and auto-updates only official ones', () => {
    expect(needsExtraConfirm('community')).toBe(true)
    expect(needsExtraConfirm('verified')).toBe(false)
    expect(mayAutoUpdate('official')).toBe(true)
    expect(mayAutoUpdate('verified')).toBe(false)
    expect(mayAutoUpdate('community')).toBe(false)
  })
})

describe('permission diff', () => {
  it('lists what an update adds and removes, and asks again only when it lets the plugin do more', () => {
    const before = { ...none, network: ['api.vercel.com'], skills: ['deploy'] }
    const more = { ...before, network: ['api.vercel.com', 'example.com'] }
    const fewer = { ...before, skills: [], routines: ['weekly-report'] }
    const diff = permissionDiff(before, more)
    expect(diff.network).toEqual({ added: ['example.com'], removed: [] })
    expect(widensPermissions(diff)).toBe(true)
    // Losing a skill and gaining a routine template changes nothing the plugin may do on its own.
    const quiet = permissionDiff(before, fewer)
    expect(quiet.skills.removed).toEqual(['deploy'])
    expect(widensPermissions(quiet)).toBe(false)
    expect(diffIsEmpty(permissionDiff(before, before))).toBe(true)
  })

  it('keeps the newest changelog section only', () => {
    const log = '# Changelog\n\n## 1.2.0\n\n- Adds previews\n\n## 1.1.0\n\n- Older\n'
    expect(latestChanges(log)).toBe('## 1.2.0\n\n- Adds previews')
    expect(latestChanges('Just text')).toBe('Just text')
  })
})

describe('project suggestions and per-project use', () => {
  it('offers a plugin for the files a project has, built-in or named by its entry, never an installed one', () => {
    const listings = [
      { name: 'fly-cli', installed: false },
      { name: 'godot', installed: true },
      { name: 'terraform', installed: false, signals: ['*.tf'] },
    ]
    expect(pluginSignals(['fly.toml', 'project.godot', 'main.tf'], listings)).toEqual([
      { name: 'fly-cli', file: 'fly.toml' },
      { name: 'terraform', file: 'main.tf' },
    ])
  })

  it('applies a plugin everywhere except the projects it is turned off in', () => {
    const plugin = { enabled: true, disabledProjects: ['p2'] }
    expect(pluginAppliesIn(plugin, 'p1')).toBe(true)
    expect(pluginAppliesIn(plugin, 'p2')).toBe(false)
    expect(pluginAppliesIn(plugin, null)).toBe(true)
    expect(pluginAppliesIn({ ...plugin, enabled: false }, 'p1')).toBe(false)
  })
})

describe('manifest JSON Schema', () => {
  it('spells out Ramu fields under their extension key, at the address manifests name', () => {
    const schema = pluginJsonSchema() as {
      $id: string
      properties: { extensions: { properties: Record<string, { properties: Record<string, unknown> }> } }
    }
    expect(schema.$id).toBe(PLUGIN_SCHEMA_URL)
    const ramu = schema.properties.extensions.properties['dev.getramu']
    expect(Object.keys(ramu?.properties ?? {})).toEqual(
      expect.arrayContaining(['category', 'connectors', 'cli', 'network']),
    )
  })
})

it('asks again when an update brings new or changed scripts, not for a plain skill', () => {
  const skills = (names: string[]) =>
    permissionDiff(
      permissionsOf({ extension: ramuFields({}), skills: ['deploy #00000000'], mcpServers: [] }),
      permissionsOf({ extension: ramuFields({}), skills: names, mcpServers: [] }),
    )
  expect(widensPermissions(skills(['deploy #00000000', 'notes']))).toBe(false)
  expect(widensPermissions(skills(['deploy #11111111']))).toBe(true)
})
