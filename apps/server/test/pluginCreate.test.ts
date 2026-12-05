import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { InstalledPlugin, PluginPublishCheck, PluginReview } from '@ramu/shared/plugins'
import { ToolRegistry } from '../src/agent/toolRegistry'
import { registerPluginTools } from '../src/plugins/tools'

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

function setup(approve = true) {
  const drafts = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-drafts-')))
  folders.push(drafts)
  const review = {
    stageId: 'stage-1',
    blocked: null,
    changes: [],
    byRamu: false,
    source: { location: join(drafts, 'rodin-3d'), path: null, commit: null, signedBy: null },
    contents: {
      name: 'rodin-3d',
      author: null,
      description: 'Rodin 3D models',
      license: null,
      skills: [],
      mcpServers: [],
      rule: null,
      credentials: [],
      cli: null,
      abilities: [],
      unused: [],
    },
  } as unknown as PluginReview
  const plugins = {
    browse: vi.fn(async () => []),
    list: vi.fn((): InstalledPlugin[] => []),
    publishCheck: vi.fn(async (): Promise<PluginPublishCheck> => ({
      problems: [],
      account: 'octo',
      failure: null,
      update: false,
    })),
    publish: vi.fn(
      async () =>
        ({
          id: 'p1',
          name: 'rodin-3d',
          publishFailure: null,
          publication: {
            repo: 'octo/rodin-3d',
            pullRequest: { url: 'https://github.com/akalstack/ramu-plugins/pull/7', number: 7 },
            installLink: 'ramu://plugin/install?source=https%3A%2F%2Fgithub.com%2Focto%2Frodin-3d',
          },
        }) as unknown as InstalledPlugin,
    ),
    stage: vi.fn(async () => review),
    cancel: vi.fn(async () => {}),
    confirm: vi.fn(
      async () =>
        ({
          id: 'p1',
          credentials: [{ id: 'token', label: 'Rodin API key', state: 'missing' }],
        }) as unknown as InstalledPlugin,
    ),
  }
  const approval = vi.fn(async (_detail: string) => approve)
  const installed = vi.fn()
  const registry = new ToolRegistry(new McpServer({ name: 'test', version: '1' }), true)
  registerPluginTools(registry.server, plugins, approval, installed, () => drafts)
  const extra = { signal: new AbortController().signal } as Parameters<typeof registry.invoke>[2]
  const call = async (args: Record<string, unknown>) => {
    const result = await registry.invoke('plugin_create', args, extra)
    const text = (result.content as { text: string }[])[0]!.text
    return { isError: !!result.isError, text, value: result.isError ? null : JSON.parse(text) }
  }
  return { drafts, plugins, approval, installed, call }
}

describe('plugin_create', () => {
  it('starts a folder, checks it and installs it as a Development plugin through the review card', async () => {
    const { drafts, plugins, approval, installed, call } = setup()
    const started = await call({ name: 'rodin-3d', step: 'start', mcp: false })
    expect(started.value.folder).toBe(join(drafts, 'rodin-3d'))
    const checked = await call({ name: 'rodin-3d', step: 'check' })
    expect(checked.value).toMatchObject({ passed: true, problems: [] })
    const done = await call({ name: 'rodin-3d', step: 'install' })
    expect(plugins.stage).toHaveBeenCalledWith({ source: join(drafts, 'rodin-3d') })
    expect(approval.mock.calls[0]![0]).toContain('Add the rodin-3d plugin')
    expect(plugins.confirm).toHaveBeenCalledWith('stage-1', {
      scope: { kind: 'all' },
      development: true,
      offerAbilities: true,
    })
    expect(installed).toHaveBeenCalledWith('p1')
    // The key goes on the card; the agent is told to ask for it there.
    expect(done.value.next).toContain('add Rodin API key for rodin-3d in Settings → Work and tools → Plugins')
  })

  it('refuses to install a folder with problems or one the person declined', async () => {
    const { call, plugins } = setup(false)
    expect((await call({ name: 'rodin-3d', step: 'install' })).text).toContain('Call plugin_create with step "start"')
    await call({ name: 'rodin-3d', step: 'start', mcp: false })
    const declined = await call({ name: 'rodin-3d', step: 'install' })
    expect(declined.isError).toBe(true)
    expect(declined.text).toContain('declined')
    expect(plugins.cancel).toHaveBeenCalledWith('stage-1')
  })
})

describe('plugin_create publish', () => {
  const developed = (drafts: string) =>
    ({
      id: 'p1',
      name: 'rodin-3d',
      source: { kind: 'development', location: join(drafts, 'rodin-3d') },
    }) as InstalledPlugin

  it('asks the person on a card naming the account before anything goes public, then returns the pull request', async () => {
    const { drafts, plugins, approval, call } = setup()
    await call({ name: 'rodin-3d', step: 'start', mcp: false })
    plugins.list.mockReturnValue([developed(drafts)])
    plugins.publish.mockImplementation(async () => {
      // Nothing is published until the card was answered.
      expect(approval).toHaveBeenCalledTimes(1)
      return {
        id: 'p1',
        name: 'rodin-3d',
        publishFailure: null,
        publication: {
          repo: 'octo/rodin-3d',
          pullRequest: { url: 'https://github.com/akalstack/ramu-plugins/pull/7', number: 7 },
          installLink: 'ramu://plugin/install?source=x',
        },
      } as unknown as InstalledPlugin
    })
    const done = await call({ name: 'rodin-3d', step: 'publish' })
    expect(approval.mock.calls[0]![0]).toContain(
      "Make a public repository on octo and send rodin-3d to Ramu's plugin index?",
    )
    expect(plugins.publish).toHaveBeenCalledWith('p1')
    expect(done.value).toMatchObject({
      published: true,
      repository: 'https://github.com/octo/rodin-3d',
      pullRequest: 'https://github.com/akalstack/ramu-plugins/pull/7',
      installLink: 'ramu://plugin/install?source=x',
    })
  })

  it('publishes nothing when the person declines, the folder has problems or GitHub is not signed in', async () => {
    const { drafts, plugins, approval, call } = setup(false)
    await call({ name: 'rodin-3d', step: 'start', mcp: false })
    expect((await call({ name: 'rodin-3d', step: 'publish' })).value.next).toContain('step "install"')
    plugins.list.mockReturnValue([developed(drafts)])
    const declined = await call({ name: 'rodin-3d', step: 'publish' })
    expect(declined.isError).toBe(true)
    expect(declined.text).toContain('declined')
    plugins.publishCheck.mockResolvedValueOnce({
      problems: [{ file: 'plugin.json', message: 'Broken.' }],
      account: 'octo',
      failure: null,
      update: false,
    })
    expect((await call({ name: 'rodin-3d', step: 'publish' })).value.problems).toHaveLength(1)
    plugins.publishCheck.mockResolvedValueOnce({
      problems: [],
      account: null,
      failure: { kind: 'sign-in', message: 'Sign in to GitHub first.' },
      update: false,
    })
    expect((await call({ name: 'rodin-3d', step: 'publish' })).value.next).toBe('Sign in to GitHub first.')
    expect(approval).toHaveBeenCalledTimes(1)
    expect(plugins.publish).not.toHaveBeenCalled()
  })
})

describe('plugin_install on all hosts', () => {
  it('names every host on the card and keeps the plugin on all of them once approved', async () => {
    const { plugins, approval } = setup()
    plugins.browse.mockResolvedValue([{ name: 'rodin-3d', index: 'https://example.com/index' }] as never)
    plugins.confirm.mockResolvedValue({
      id: 'p1',
      name: 'rodin-3d',
      credentials: [],
    } as unknown as InstalledPlugin)
    const kept = vi.fn()
    const registry = new ToolRegistry(new McpServer({ name: 'test', version: '1' }), true)
    registerPluginTools(registry.server, plugins, approval, vi.fn(), undefined, kept)
    const extra = { signal: new AbortController().signal } as Parameters<typeof registry.invoke>[2]
    const result = await registry.invoke('plugin_install', { name: 'rodin-3d', hosts: 'all' }, extra)
    expect(JSON.parse((result.content as { text: string }[])[0]!.text)).toMatchObject({ installed: true, hosts: 'all' })
    expect(approval.mock.calls[0]![0]).toContain('Also on all your hosts')
    expect(kept).toHaveBeenCalledWith('rodin-3d')
  })
})
