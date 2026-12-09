import { describe, expect, it } from 'vitest'
import { transferChanges, settingsExportSchema, type SettingsExport } from '../src/settingsTransfer'
import { DEFAULT_APP_PREFERENCES } from '../src/types'
import {
  availableOn,
  keptOn,
  portableToolSchema,
  rehosted,
  toolOfferSchema,
  waitingToolsSchema,
  toolKey,
  toolState,
  type PortableTool,
  type ToolHost,
  type ToolsHere,
} from '../src/toolSync'

const here = (overrides: Partial<ToolsHere> = {}): ToolsHere => ({
  skills: [],
  mcp: [],
  hasCommand: () => true,
  projectFor: () => null,
  ...overrides,
})

const review: PortableTool = {
  kind: 'skill',
  name: 'review',
  description: 'Review a diff',
  source: 'acme/skills',
  content: null,
}
/** A plugin as Ramu before 2.0 sent and kept it. */
const olderPlugin = {
  kind: 'plugin',
  name: 'linear',
  index: 'https://github.com/akalstack/ramu-plugins',
  location: 'https://github.com/linear/linear-plugin',
  path: '',
  commit: 'abc1234',
  identityId: null,
  servers: { linear: { list_issues: 'allow' } },
}

const server = (transport: Extract<PortableTool, { kind: 'mcp' }>['transport']): PortableTool => ({
  kind: 'mcp',
  name: 'Docs',
  transport,
  providers: ['claude-code', 'codex'],
  tools: { search: 'allow' },
})

describe('tools across hosts', () => {
  it('leaves out plugins an older Ramu sent or kept, keeping the rest of the list', () => {
    const offer = toolOfferSchema.parse({
      from: 'laptop',
      tools: [
        { tool: olderPlugin, availability: { all: true } },
        { tool: review, availability: { all: true } },
      ],
      removed: [olderPlugin],
    })
    expect(offer.tools.map((entry) => entry.tool)).toEqual([review])
    expect(offer.removed).toEqual([])
    const waiting = waitingToolsSchema.parse([
      { key: 'plugin:linear', tool: olderPlugin, from: 'laptop', receivedAt: 1 },
      { key: 'skill:review', tool: review, from: 'laptop', receivedAt: 1 },
    ])
    expect(waiting.map((entry) => entry.key)).toEqual(['skill:review'])
    expect(portableToolSchema.safeParse(olderPlugin).success).toBe(false)
  })

  it('compares an installed skill by source and a written one by its text', () => {
    const installed: PortableTool = {
      kind: 'skill',
      name: 'review',
      description: 'Review a diff',
      source: 'acme/skills',
      content: null,
    }
    expect(
      toolState(
        installed,
        here({ skills: [{ name: 'review', source: 'acme/skills', content: 'x', projectId: null }] }),
      ),
    ).toBe('same')
    const written: PortableTool = { ...installed, source: null, content: 'Check tests first.' }
    expect(
      toolState(
        written,
        here({ skills: [{ name: 'review', source: null, content: 'Something else', projectId: null }] }),
      ),
    ).toBe('update')
  })

  it('matches a server by its address, and asks to connect one whose command this host lacks', () => {
    const http = server({ type: 'http', url: 'https://docs.example.com/mcp/', headers: ['Authorization'] })
    expect(toolState(http, here({ mcp: [{ name: 'Other name', address: 'https://docs.example.com/mcp' }] }))).toBe(
      'same',
    )
    const stdio = server({ type: 'stdio', command: 'uvx', args: ['docs-mcp'], cwd: '~', env: ['DOCS_TOKEN'] })
    expect(toolState(stdio, here({ hasCommand: () => false }))).toBe('connect-here')
    expect(toolState(stdio, here())).toBe('new')
  })

  it('never takes a secret value or a folder outside the home folder', () => {
    const stdio = server({ type: 'stdio', command: 'uvx', args: [], cwd: '/srv/docs', env: [] })
    expect(portableToolSchema.safeParse(stdio).success).toBe(false)
    const withValue = {
      ...server({ type: 'http', url: 'https://docs.example.com/mcp', headers: [] }),
      tools: { search: 'yes' },
    }
    expect(portableToolSchema.safeParse(withValue).success).toBe(false)
    expect(toolKey(review)).toBe('skill:review')
  })

  it('keeps a tool on the hosts chosen for it', () => {
    expect(availableOn(undefined, 'home')).toBe(false)
    expect(availableOn({ all: true }, 'home')).toBe(true)
    expect(availableOn({ hosts: ['work'] }, 'home')).toBe(false)
  })

  it('lists tools in Copy settings as waiting for review, only in the chosen groups', () => {
    const file: SettingsExport = settingsExportSchema.parse({
      format: 'ramu-settings',
      version: 2,
      exportedAt: 1,
      host: 'laptop',
      groups: ['plugins', 'skills', 'mcp'],
      preferences: {},
      tools: [olderPlugin, review, server({ type: 'stdio', command: 'uvx', args: [], cwd: '~', env: [] })],
      skippedTools: [{ kind: 'plugin', name: 'linear', reason: 'folder' }],
    })
    const current = {
      preferences: DEFAULT_APP_PREFERENCES,
      models: null,
      rules: [],
      identities: { identities: [], accounts: {}, pins: {} },
      notes: [],
      tools: here({ hasCommand: () => false }),
    }
    expect(file.groups).toEqual(['skills', 'mcp'])
    expect(file.skippedTools).toEqual([])
    expect(transferChanges(current, file, ['skills', 'mcp']).map((change) => [change.label, change.before])).toEqual([
      ['Skill: review', null],
      ['MCP server: Docs', 'Not set up here'],
    ])
    expect(transferChanges(current, file, ['mcp'])).toHaveLength(1)
  })
})

describe('which hosts a tool goes to', () => {
  const home: ToolHost = { hostId: 'h2', hostName: 'home-server', remotes: [] }
  it('keeps a tool on All your hosts everywhere, and on chosen hosts only there', () => {
    expect(keptOn(review, { all: true }, home)).toBe(true)
    expect(keptOn(review, { hosts: ['h2'] }, home)).toBe(true)
    expect(keptOn(review, { hosts: ['h3'] }, home)).toBe(false)
  })
  it('sends a project tool only to hosts with a project on its remote', () => {
    const tool: PortableTool = { ...review, project: { remote: 'https://github.com/acme/api', name: 'api' } }
    expect(keptOn(tool, { all: true }, home)).toBe(false)
    expect(keptOn(tool, { all: true }, { ...home, remotes: ['https://github.com/acme/api'] })).toBe(true)
  })
  it('recognises a wiped host by its name and moves the choice to its new id', () => {
    const chosen = { hosts: ['old', 'h3'], names: { old: 'home-server', h3: 'laptop' } }
    expect(keptOn(review, chosen, home)).toBe(true)
    expect(rehosted(chosen, home)).toEqual({ hosts: ['h2', 'h3'], names: { h3: 'laptop', h2: 'home-server' } })
    expect(rehosted(chosen, { ...home, hostName: 'other' })).toBeNull()
    expect(rehosted({ all: true }, home)).toBeNull()
  })
  it('compares a project skill with the skill of the same project here', () => {
    const skill: PortableTool = {
      kind: 'skill',
      name: 'deploy',
      description: '',
      source: null,
      content: 'Run make deploy.',
      project: { remote: 'https://github.com/acme/api', name: 'api' },
    }
    const skills = [{ name: 'deploy', source: null, content: 'Run make deploy.', projectId: 'p1' }]
    expect(toolState(skill, here({ skills, projectFor: () => 'p1' }))).toBe('same')
    expect(toolState(skill, here({ skills, projectFor: () => 'p2' }))).toBe('new')
  })
})
