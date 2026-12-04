import { describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ConnectorCli, ConnectorCredential } from '@ramu/shared/connectors'
import {
  cliCommand,
  cliCommandReads,
  cliOutput,
  credentialEnvironment,
  registerConnectorCliTools,
  runConnectorCli,
  type ConnectorCliTarget,
} from '../src/connectors/cli'
import type { ConnectorSecret } from '../src/connectors/service'

type Handler = (
  args: Record<string, unknown>,
  extra: { signal?: AbortSignal },
) => Promise<{ isError?: boolean; content: { text: string }[] }>

const slot: ConnectorCredential = {
  id: 'token',
  label: 'API token',
  env: 'CLOUDFLARE_API_TOKEN',
  kind: 'token',
  fields: [{ id: 'account', label: 'Account ID', env: 'CLOUDFLARE_ACCOUNT_ID', kind: 'text' }],
}
const cli: ConnectorCli = { binaries: ['wrangler'], npx: 'wrangler@4', reads: [['whoami'], ['d1', 'list']] }
const fly: ConnectorCliTarget = {
  connector: 'fly-cli',
  connectorId: 'p3',
  cli: { binaries: ['fly', 'flyctl'], reads: [['status'], ['releases']] },
}
const target: ConnectorCliTarget = { connector: 'cloudflare', connectorId: 'p1', cli, slot }
const secret: ConnectorSecret = { token: 'tok_secret', fields: { account: 'acc_1' }, account: 'Ana' }

function setup(approve: boolean, saved: ConnectorSecret | null = secret, entry: ConnectorCliTarget = target) {
  const tools = new Map<string, Handler>()
  const server = { registerTool: (name: string, _def: unknown, handler: Handler) => void tools.set(name, handler) }
  const asked: string[] = []
  const production: string[] = []
  const approveProduction = vi.fn(async (detail: string): Promise<string | null> => {
    production.push(detail)
    return approve ? 'Ran npm run migrate against production first.' : null
  })
  const source = { id: 's1', parentId: null, cwd: '/tmp/shop', settings: { access: 'full' } }
  const run = vi.fn(async () => ({ exitCode: 0, output: 'ok', timedOut: false }))
  const secretOf = vi.fn(async () => saved)
  registerConnectorCliTools(
    server as never,
    { clis: () => [entry], secret: secretOf },
    source as never,
    () => source as never,
    async (detail) => {
      asked.push(detail)
      return approve
    },
    approveProduction,
    run,
  )
  return { tool: tools.get('platform_cli')!, run, asked, production, secretOf, approveProduction }
}

describe('platform_cli', () => {
  it('is not offered when no installed connector has a CLI', () => {
    const tools = new Map<string, Handler>()
    const server = { registerTool: (name: string, _def: unknown, handler: Handler) => void tools.set(name, handler) }
    registerConnectorCliTools(
      server as never,
      { clis: () => [], secret: async () => null },
      {} as never,
      () => ({}) as never,
      async () => true,
      async () => null,
    )
    expect(tools.size).toBe(0)
  })

  it('runs a command that only reads without asking, in the thread’s checkout with the saved credential', async () => {
    const { tool, run, asked, secretOf } = setup(false)
    await tool({ platform: 'cloudflare', args: ['d1', 'list', '--json'] }, {})
    expect(asked).toEqual([])
    expect(secretOf).toHaveBeenCalledWith('p1', 'token')
    expect(run).toHaveBeenCalledWith(target, ['d1', 'list', '--json'], '/tmp/shop', secret, undefined)
  })

  it('asks with a card naming any other command, and runs nothing when refused', async () => {
    const { tool, run, asked } = setup(false)
    await expect(tool({ platform: 'cloudflare', args: ['d1', 'create', 'shop'] }, {})).rejects.toThrow('declined')
    expect(asked[0]).toBe('Run wrangler d1 create shop with your cloudflare account, in /tmp/shop.')
    expect(run).not.toHaveBeenCalled()
    const approved = setup(true)
    await approved.tool({ platform: 'cloudflare', args: ['d1', 'create', 'shop'] }, {})
    expect(approved.run).toHaveBeenCalled()
  })

  it('refuses sign-in and token arguments, a missing credential and a connector that is not installed', async () => {
    const { tool, run } = setup(true)
    await expect(tool({ platform: 'cloudflare', args: ['login'] }, {})).rejects.toThrow('Sign-in is the person’s')
    await expect(tool({ platform: 'cloudflare', args: ['deploy', '--api-token=x'] }, {})).rejects.toThrow(
      'Leave it out',
    )
    await expect(tool({ platform: 'railway', args: ['status'] }, {})).rejects.toThrow('No connector named railway')
    expect(run).not.toHaveBeenCalled()
    const unsaved = setup(true, null)
    await expect(unsaved.tool({ platform: 'cloudflare', args: ['whoami'] }, {})).rejects.toThrow(
      'API token for cloudflare is not saved',
    )
    expect(unsaved.run).not.toHaveBeenCalled()
  })

  it('runs a local tool with no credential, asking without naming an account', async () => {
    const godot: ConnectorCliTarget = {
      connector: 'godot',
      connectorId: 'p2',
      cli: { binaries: ['godot'], reads: [['--version']] },
    }
    const { tool, run, asked, secretOf } = setup(true, null, godot)
    await tool({ platform: 'godot', args: ['--version'] }, {})
    expect(run).toHaveBeenCalledWith(godot, ['--version'], '/tmp/shop', null, undefined)
    await tool({ platform: 'godot', args: ['--headless', '--export-release', 'Web', 'build/web/index.html'] }, {})
    expect(asked).toEqual(['Run godot --headless --export-release Web build/web/index.html in /tmp/shop.'])
    expect(secretOf).not.toHaveBeenCalled()
  })

  it('recognises deploys from the command itself: a preview runs, production asks for production and migrates', async () => {
    const wrangler = setup(true)
    await wrangler.tool({ platform: 'cloudflare', args: ['versions', 'upload'] }, {})
    expect(wrangler.asked).toEqual([])
    expect(wrangler.production).toEqual([])
    expect(wrangler.run).toHaveBeenCalledTimes(1)
    const { tool, run, asked, production } = setup(true, secret, fly)
    // A read prefix does not let a production command through.
    await tool({ platform: 'fly-cli', args: ['releases', 'rollback', 'v3'] }, {})
    await tool({ platform: 'fly-cli', args: ['deploy', '--detach'] }, {})
    expect(asked).toEqual([])
    expect(production).toEqual(['Run fly releases rollback v3 in /tmp/shop.', 'Run fly deploy --detach in /tmp/shop.'])
    expect(run).toHaveBeenCalledTimes(2)
    expect(JSON.parse((await tool({ platform: 'fly-cli', args: ['deploy'] }, {})).content[0]!.text)).toMatchObject({
      migrations: 'Ran npm run migrate against production first.',
    })
  })

  it('deploys nothing when production is refused or the migrations fail', async () => {
    const refused = setup(false, secret, fly)
    await expect(refused.tool({ platform: 'fly-cli', args: ['deploy'] }, {})).rejects.toThrow('declined')
    expect(refused.run).not.toHaveBeenCalled()
    const { tool, run, approveProduction } = setup(true, secret, fly)
    approveProduction.mockRejectedValueOnce(new Error('The migration (npm run migrate) failed.\nNothing was deployed.'))
    await expect(tool({ platform: 'fly-cli', args: ['deploy'] }, {})).rejects.toThrow('Nothing was deployed')
    expect(run).not.toHaveBeenCalled()
  })

  it('reports a failed command as an error result', async () => {
    const { tool, run } = setup(true)
    run.mockResolvedValueOnce({ exitCode: 1, output: 'Error: no project', timedOut: false })
    expect((await tool({ platform: 'cloudflare', args: ['d1', 'list'] }, {})).isError).toBe(true)
  })
})

describe('connector CLIs', () => {
  it('treats only the listed prefixes as reads', () => {
    expect(cliCommandReads(cli, ['d1', 'list', '--json'])).toBe(true)
    expect(cliCommandReads(cli, ['d1'])).toBe(false)
    expect(cliCommandReads(cli, ['d1', 'delete', 'db'])).toBe(false)
    expect(cliCommandReads({ reads: [] }, ['whoami'])).toBe(false)
  })

  it('uses the installed CLI, else its package through npx, else none', () => {
    const fly = { binaries: ['fly', 'flyctl'] }
    expect(cliCommand(fly, (name) => (name === 'flyctl' ? '/bin/flyctl' : null))).toEqual({
      executable: '/bin/flyctl',
      prefix: [],
    })
    expect(cliCommand(cli, (name) => (name === 'npx' ? '/bin/npx' : null))).toEqual({
      executable: '/bin/npx',
      prefix: ['--yes', 'wrangler@4'],
    })
    expect(cliCommand(fly, (name) => (name === 'npx' ? '/bin/npx' : null))).toBeNull()
  })

  it('sets the token and each saved field under their own variables', () => {
    expect(credentialEnvironment(slot, secret)).toEqual({
      CLOUDFLARE_API_TOKEN: 'tok_secret',
      CLOUDFLARE_ACCOUNT_ID: 'acc_1',
    })
    expect(credentialEnvironment(slot, { ...secret, fields: {} })).toEqual({ CLOUDFLARE_API_TOKEN: 'tok_secret' })
  })

  it('never returns a secret value, and keeps the end of a long output', () => {
    expect(cliOutput('\u001b[32mdeployed\u001b[0m with tok_secret on acc_1', ['tok_secret', 'acc_1'])).toBe(
      'deployed with [token] on [token]',
    )
    const long = cliOutput(`${'a'.repeat(60_000)}END`, ['xxxx'])
    expect(long.startsWith('…')).toBe(true)
    expect(long.endsWith('END')).toBe(true)
  })
})

describe.skipIf(process.platform === 'win32')('a signed-in CLI’s own HOME', () => {
  const node: ConnectorCliTarget = {
    connector: 'probe',
    connectorId: 'p9',
    cli: { binaries: ['node'], reads: [] },
    slot,
  }
  const secret: ConnectorSecret = { token: 't', fields: {}, account: '' }

  it('refuses a folder in the shared temporary folder that another account could have made or opened', async () => {
    const shared = mkdtempSync(join(tmpdir(), 'ramu-tmp-'))
    const previous = process.env.TMPDIR
    process.env.TMPDIR = shared
    try {
      const base = join(shared, `ramu-cli-${process.getuid!()}`)
      mkdirSync(base, { mode: 0o777 })
      await expect(runConnectorCli(node, ['-v'], shared, secret)).rejects.toThrow(/another account|others can open/)
      rmSync(base, { recursive: true })
      // A link planted where the folder goes could send the CLI's files anywhere.
      mkdirSync(join(shared, 'elsewhere'), { mode: 0o700 })
      symlinkSync(join(shared, 'elsewhere'), base)
      await expect(runConnectorCli(node, ['-v'], shared, secret)).rejects.toThrow(/another account|others can open/)
    } finally {
      if (previous === undefined) delete process.env.TMPDIR
      else process.env.TMPDIR = previous
      rmSync(shared, { recursive: true, force: true })
    }
  })
})
