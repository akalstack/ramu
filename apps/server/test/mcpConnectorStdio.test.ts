import { afterEach, expect, it, vi } from 'vitest'
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import type { McpConnectorConnectionError } from '../src/connectors/mcp/errors'
import { commandOutput, connectMcpConnectorStdio, keepOutput } from '../src/connectors/mcp/stdio'

afterEach(() => vi.unstubAllEnvs())
const fixture = fileURLToPath(new URL('./fixtures/mcp-connector.mjs', import.meta.url))
const connection: McpConnectorConnection = {
  id: 'connection',
  hostId: 'host',
  name: 'Local service',
  serviceAccountId: 'alice',
  revision: '1',
  enabled: true,
  scope: { projectIds: ['project'], hostWide: false },
  providers: ['codex'],
  transport: {
    type: 'stdio',
    command: process.execPath,
    args: [fixture, '$(echo do-not-execute)'],
    cwd: dirname(fixture),
    envSecretRefs: {},
  },
}

it('runs a real stdio handshake without a shell or inherited provider/unrelated secrets', async () => {
  vi.stubEnv('RAMU_MCP_TOKEN', 'provider-token')
  vi.stubEnv('MCP_CONNECTOR_TEST_PRIVATE', 'unrelated-secret')
  const client = await connectMcpConnectorStdio(connection, AbortSignal.timeout(10_000))
  try {
    expect((await client.listTools()).tools[0]?.name).toBe('inspect_environment')
    const result = await client.callTool({ name: 'inspect_environment', arguments: {} })
    expect(result.content).toEqual([
      {
        type: 'text',
        text: JSON.stringify({
          cwd: dirname(fixture),
          argument: '$(echo do-not-execute)',
          providerTokenPresent: false,
          unrelatedSecretPresent: false,
        }),
      },
    ])
  } finally {
    await client.close()
  }
})

it('resolves only explicit secret references bound to host, connection and service account', async () => {
  const local = {
    ...connection,
    transport: { ...connection.transport, envSecretRefs: { SERVICE_TEST_KEY: 'secret-ref' } },
  } as McpConnectorConnection
  const read = vi.fn(async () => 'test-service-key')
  const client = await connectMcpConnectorStdio(local, AbortSignal.timeout(10_000), { read })
  try {
    expect(read).toHaveBeenCalledExactlyOnceWith({
      hostId: 'host',
      connectionId: 'connection',
      serviceAccountId: 'alice',
      reference: 'secret-ref',
    })
    const result = await client.callTool({ name: 'inspect_environment', arguments: {} })
    expect(result.content).toEqual([expect.objectContaining({ text: expect.stringContaining('test-service-key') })])
  } finally {
    await client.close()
  }
})

it('fails closed when the secure store is missing or locked, without launching the command', async () => {
  const local = {
    ...connection,
    transport: { ...connection.transport, envSecretRefs: { SERVICE_TEST_KEY: 'secret-ref' } },
  } as McpConnectorConnection
  await expect(connectMcpConnectorStdio(local, AbortSignal.timeout(10_000))).rejects.toThrow(
    'secure host credential store',
  )
  await expect(
    connectMcpConnectorStdio(local, AbortSignal.timeout(10_000), {
      read: async () => {
        throw new Error('Store locked')
      },
    }),
  ).rejects.toThrow('unavailable or locked')
})

it.each(['NODE_OPTIONS', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES', 'RAMU_MCP_TOKEN', 'CODEX_HOME'])(
  'rejects process control variable %s',
  async (name) => {
    const local = {
      ...connection,
      transport: { ...connection.transport, envSecretRefs: { [name]: 'ref' } },
    } as McpConnectorConnection
    const read = vi.fn(async () => 'secret')
    await expect(connectMcpConnectorStdio(local, AbortSignal.timeout(10_000), { read })).rejects.toThrow(
      'not supported',
    )
    expect(read).not.toHaveBeenCalled()
  },
)

it('does not launch a cancelled connection', async () => {
  await expect(connectMcpConnectorStdio(connection, AbortSignal.abort())).rejects.toThrow()
})

const SECRET = 'made-up-service-key'
/** A command that runs this program. */
const program = (code: string, change: Partial<Extract<McpConnectorConnection['transport'], { type: 'stdio' }>> = {}) =>
  ({
    ...connection,
    id: `program-${Math.random()}`,
    transport: { ...connection.transport, args: ['--input-type=module', '-e', code], ...change },
  }) as McpConnectorConnection
const problemOf = (local: McpConnectorConnection, signal = AbortSignal.timeout(10_000)) =>
  connectMcpConnectorStdio(local, signal, { read: async () => SECRET }).then(
    () => null,
    (error: McpConnectorConnectionError) => ({ ...error.problem, message: error.message }),
  )

it.each<[string, McpConnectorConnection, object]>([
  ['the command is not there', program('', { command: '/nowhere/mcp-server' }), { start: 'not-found' }],
  ['its folder is not there', program('', { cwd: '/nowhere' }), { start: 'no-folder' }],
  ['it ends with a code', program('process.exit(3)'), { start: 'exited', exitCode: 3 }],
  ['it never answers', program('setInterval(() => {}, 1000)'), { start: 'no-answer' }],
])('says how a command failed when %s', async (_name, local, detail) => {
  const problem = await problemOf(local, AbortSignal.timeout(1500))
  expect(problem).toMatchObject({ kind: 'service-unavailable', ...detail })
})

it('keeps the last error lines for the details alone, without the secrets it was given', async () => {
  const token = `ghp_${'a1B2c3D4e5'.repeat(4)}`
  const local = program(
    `for (let i = 0; i < 40; i++) console.error('line ' + i)
     console.error('\\u001b[31mkey ' + process.env.SERVICE_KEY + ' and ${token}')
     process.exitCode = 1`,
    { envSecretRefs: { SERVICE_KEY: 'ref' } },
  )
  const problem = await problemOf(local)
  const output = commandOutput(local.id)
  expect(output).toHaveLength(20)
  expect(output.at(-1)).toBe('key [redacted] and [redacted]')
  expect(JSON.stringify(problem)).not.toContain('line')
  expect(JSON.stringify([problem, output])).not.toContain(SECRET)
})

it('never cuts a secret in two so that a part of it shows', () => {
  const output = keepOutput('split', [SECRET])
  output.write(`start ${SECRET.slice(0, 8)}`)
  output.write(`${SECRET.slice(8)} end\n${'x'.repeat(490)}${SECRET}\n${'y'.repeat(20_000)}${SECRET}`)
  output.write(`${SECRET}\nafter`)
  output.end()
  const lines = commandOutput('split')
  expect(lines[0]).toBe('start [redacted] end')
  expect(lines.at(-1)).toBe('after')
  expect(lines.join('\n')).not.toContain(SECRET.slice(0, 8))
})

it('finds the program a command needs beside it, whatever PATH the service was started with', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-mcp-path-'))
  try {
    symlinkSync(process.execPath, join(dir, 'made-up-node'))
    const script = join(dir, 'server.mjs')
    writeFileSync(script, `#!/usr/bin/env made-up-node\nimport ${JSON.stringify(fixture)}\n`)
    chmodSync(script, 0o755)
    vi.stubEnv('PATH', '/usr/bin:/bin')
    const client = await connectMcpConnectorStdio(
      { ...connection, transport: { ...connection.transport, command: script, args: [] } } as McpConnectorConnection,
      AbortSignal.timeout(10_000),
    )
    expect((await client.listTools()).tools).toHaveLength(1)
    await client.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('leaves no server running behind the command that started it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-mcp-left-'))
  try {
    const pid = join(dir, 'pid')
    // Ignores the end of its input, as a server that never looks at it does.
    const child = `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(pid)}, String(process.pid)); setInterval(() => {}, 1000); await import(${JSON.stringify(fixture)})`
    const local = program(
      `import { spawn } from 'node:child_process'
       spawn(process.execPath, ['--input-type=module', '-e', ${JSON.stringify(child)}], { stdio: 'inherit' })`,
    )
    const client = await connectMcpConnectorStdio(local, AbortSignal.timeout(10_000))
    const server = Number(readFileSync(pid, 'utf8'))
    expect(() => process.kill(server, 0)).not.toThrow()
    await client.close()
    await vi.waitFor(() => expect(() => process.kill(server, 0)).toThrow(), 5000)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 20_000)
