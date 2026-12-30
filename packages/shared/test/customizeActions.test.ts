import { describe, expect, it } from 'vitest'
import {
  editServer,
  giveItem,
  plainWebAddress,
  setItemOn,
  stopKeepingOn,
  type CustomizeCall,
} from '../src/customizeActions'
import { cannotTake } from '../src/customizeList'
import type { PortableTool } from '../src/toolSync'

const web = (extra: Record<string, unknown> = {}, rest: Record<string, unknown> = {}): PortableTool =>
  ({
    kind: 'mcp',
    name: 'docs',
    transport: { type: 'http', url: 'https://docs.example/mcp', headers: [], ...extra },
    providers: ['codex'],
    tools: {},
    ...rest,
  }) as PortableTool
const command = {
  ...web(),
  transport: { type: 'stdio', command: 'npx', args: [], cwd: '~', env: [] },
} as unknown as PortableTool
const skill: PortableTool = { kind: 'skill', name: 'notes', description: '', source: null, content: 'Short.' }

/** One host that records what it is asked, answering from `answers`. */
function host(answers: Record<string, unknown> = {}) {
  const calls: [string, ...unknown[]][] = []
  const call = (async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args])
    const answer = answers[method]
    if (answer instanceof Error) throw answer
    if (method === 'mcpConnectors.save') return { id: 'docs-id', ...(args[0] as object) }
    return answer ?? {}
  }) as unknown as CustomizeCall
  return { call, calls, asked: () => calls.map(([method]) => method) }
}
const connection = (extra: object = {}) => ({
  id: 'docs-id',
  hostId: 'h',
  revision: 'r',
  name: 'docs',
  serviceAccountId: 'public',
  enabled: true,
  scope: { hostWide: true, projectIds: [] },
  providers: ['codex'],
  transport: {
    type: 'http',
    url: 'https://docs.example/mcp',
    headerSecretRefs: { Authorization: 'ref' },
    allowPrivateNetwork: true,
  },
  ...extra,
})
const granted = [{ provider: 'codex', accountId: 'default', tools: [] }]

describe('giving an item to another host', () => {
  it('adds only a plain public web address without a review there', async () => {
    expect(plainWebAddress(web())).toBe(true)
    for (const tool of [
      web({ headers: ['Authorization'] }),
      web({ allowPrivateNetwork: true }),
      web({ url: 'https://192.168.1.5/mcp' }),
      web({}, { project: { remote: 'git.example/shop', name: 'shop' } }),
      command,
      skill,
    ])
      expect(plainWebAddress(tool)).toBe(false)
  })

  it('asks again there for a tool that always ran here', async () => {
    const there = host()
    expect(await giveItem(there.call, web({}, { tools: { read: 'allow', write: 'off' } }), 'Mac', false)).toBe('added')
    expect(there.calls.find(([method]) => method === 'mcpConnectors.turnOn')?.slice(3)).toEqual([
      { read: 'ask', write: 'off' },
      'off',
    ])
  })

  it('stays added when it cannot connect yet', async () => {
    const there = host({ 'mcpConnectors.turnOn': new Error('Sign in first') })
    expect(await giveItem(there.call, web(), 'Mac', false)).toBe('added')
  })

  it.each([
    ['a command', command, false],
    ['a skill', skill, false],
    ['a web address where that host has another version', web(), true],
  ])('leaves %s waiting for a review there', async (_what, tool, otherVersion) => {
    const there = host({ 'toolSync.status': { waiting: [{ key: `${tool.kind}:${tool.name}`, state: 'new' }] } })
    expect(await giveItem(there.call, tool, 'Mac', otherVersion)).toBe('review')
    expect(there.asked()).toEqual(['toolSync.receive', 'toolSync.status'])
  })

  it('says when that host dismissed it before', async () => {
    expect(await giveItem(host({ 'toolSync.status': { waiting: [] } }).call, skill, 'Mac', false)).toBe('declined')
  })

  it('offers a repository’s item only where that repository is', () => {
    const t = (text: string) => text
    const row = { kind: 'mcp' as const, tool: web({}, { project: { remote: 'git.example/shop', name: 'shop' } }) }
    const on = (remotes: string[]) => ({ hostId: 'h', sync: { portable: {}, waiting: [], remotes } })
    expect(cannotTake(row, on(['git.example/shop']), t)).toBeNull()
    expect(cannotTake(row, on(['git.example/other']), t)).toBe('It does not have that repository.')
    expect(cannotTake(row, { hostId: 'h', mcp: { connections: [], canAdminister: false } }, t)).toBeTruthy()
  })
})

describe('changing an item on one host', () => {
  it('leaves a server that waits for a sign-in to ask for it', async () => {
    const waits = { connections: [{ connection: connection(), status: 'sign-in-required' }] }
    const there = host({ 'mcpConnectors.status': waits })
    await setItemOn(there.call, 'mcp', 'docs-id', true)
    expect(there.asked()).toEqual(['mcpConnectors.status'])
  })

  it('turns a new server on for its logins, and one used before with its tools as they were', async () => {
    const fresh = host({
      'mcpConnectors.status': { connections: [{ connection: connection(), status: 'not-connected' }] },
    })
    await setItemOn(fresh.call, 'mcp', 'docs-id', true)
    expect(fresh.asked()).toContain('mcpConnectors.turnOn')
    const off = { connection: connection({ enabled: false }), status: 'disabled', granted }
    const used = host({ 'mcpConnectors.status': { connections: [off] } })
    await setItemOn(used.call, 'mcp', 'docs-id', true)
    expect(used.asked()).toEqual(['mcpConnectors.status', 'mcpConnectors.save'])
  })

  it('takes leave for a private network only to the same site', async () => {
    const answers = {
      'mcpConnectors.status': { connections: [{ connection: connection(), status: 'connected', granted }] },
    }
    const saved = async (url: string) => {
      const there = host(answers)
      await editServer(there.call, 'docs-id', 'docs', url)
      return (there.calls.find(([method]) => method === 'mcpConnectors.save')![1] as { transport: object }).transport
    }
    expect(await saved('https://docs.example/v2')).toHaveProperty('allowPrivateNetwork', true)
    expect(await saved('https://else.example/mcp')).not.toHaveProperty('allowPrivateNetwork')
  })

  it('stops keeping an item on the one host it was removed from', async () => {
    const kept = async (availability: object | undefined) => {
      const there = host()
      const status = { hostId: 'a', availability: availability ? { 'mcp:docs': availability } : {} }
      await stopKeepingOn(there.call, 'mcp:docs', status as never, 'b', ['a', 'b', 'c'])
      return there.calls[0]?.[2]
    }
    expect(await kept({ all: true })).toEqual({ hosts: ['c'] })
    expect(await kept({ hosts: ['b'] })).toBeNull()
    expect(await kept({ hosts: ['c'] })).toBeUndefined()
    expect(await kept(undefined)).toBeUndefined()
  })
})
