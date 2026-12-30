import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import type { ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, dirname } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { setTimeout as sleep } from 'node:timers/promises'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { redactSecrets } from '@ramu/shared/secrets'
import { readProcesses } from '../../background/resources'
import { CredentialAbsentError } from '../../credentials/store'
import { McpConnectorConnectionError } from './errors'

/** Shared by host-owned integrations. Implementations must fail when secure storage is unavailable/locked.
 * There is deliberately no plaintext, environment-variable or provider-token fallback. */
export interface HostSecretReader {
  read(input: { hostId: string; connectionId: string; serviceAccountId: string; reference: string }): Promise<string>
  /** Replaces the value behind an existing reference in place (OAuth refresh), keeping the definition unchanged. */
  write?(
    input: { hostId: string; connectionId: string; serviceAccountId: string; reference: string },
    value: string,
  ): Promise<void>
}

/** Variables a secret reference may not set: runtime startup hooks and Ramu/provider control credentials. */
export const RESERVED_ENV = /^(?:RAMU_|CODEX_|CLAUDE_|NODE_OPTIONS$|NODE_PATH$|LD_|DYLD_)/i

const OUTPUT_LINES = 20
const LINE_CHARS = 500
/** The last lines each server wrote to its error output, in memory alone: only its details on this host show them. */
const outputs = new Map<string, string[]>()
export const commandOutput = (connectionId: string): string[] => [...(outputs.get(connectionId) ?? [])]
export const forgetCommandOutput = (connectionId: string) => void outputs.delete(connectionId)

/** Keeps a server's last error lines, without the secrets it was given or anything else that looks like one. */
export function keepOutput(connectionId: string, secrets: readonly string[]) {
  const lines: string[] = []
  outputs.set(connectionId, lines)
  const known = secrets
    .flatMap((secret) => [secret, ...secret.split(/\r?\n/)])
    .filter((secret) => secret.length >= 4)
    .sort((a, b) => b.length - a.length)
  let rest = ''
  let skipping = false
  const add = (line: string) => {
    let text = line
    for (const secret of known) text = text.replaceAll(secret, '[redacted]')
    // Colors and other control sequences mean nothing outside a terminal.
    // eslint-disable-next-line no-control-regex -- matches terminal control sequences on purpose
    text = redactSecrets(text.replace(/\u001b\[[0-9;?]*[A-Za-z]|[\u0000-\u0008\u000b-\u001f\u007f]/g, '')).trimEnd()
    if (!text) return
    lines.push(text.length > LINE_CHARS ? `${text.slice(0, LINE_CHARS)}…` : text)
    if (lines.length > OUTPUT_LINES) lines.shift()
  }
  return {
    write(chunk: string) {
      const parts = (rest + chunk).split('\n')
      rest = parts.pop()!
      for (const part of parts) {
        if (!skipping) add(part)
        skipping = false
      }
      // A line this long is no message; its start is kept and the rest passes by.
      if (rest.length > 16_384) {
        if (!skipping) add(rest)
        skipping = true
        rest = ''
      }
    },
    end() {
      if (rest && !skipping) add(rest)
      rest = ''
    },
  }
}

/** Everything a process started, however deep. */
async function descendants(pid: number) {
  const rows = await readProcesses().catch(() => [])
  const found = new Map<number, number>()
  for (let parents = new Set([pid]); parents.size;) {
    const children = rows.filter((row) => parents.has(row.ppid) && !found.has(row.pid))
    for (const child of children) found.set(child.pid, child.ppid)
    parents = new Set(children.map((child) => child.pid))
  }
  return found
}

/**
 * Ends what a server left behind. Most commands are started through another (`npx`, `uvx`, a shell), and ending that one
 * does not end the server when it ignores its closed input.
 */
async function endLeftBehind(before: Map<number, number>) {
  for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
    if (!before.size) return
    const rows = await readProcesses().catch(() => [])
    // Only the same process: still under its parent, or handed to the system when that parent ended.
    const left = rows.filter(({ pid, ppid }) => before.has(pid) && (ppid === 1 || ppid === before.get(pid)))
    if (!left.length) return
    for (const { pid } of left)
      try {
        process.kill(pid, signal)
      } catch {
        // It ended by itself meanwhile.
      }
    if (signal === 'SIGTERM') await sleep(1000)
  }
}

/** Only explicitly reviewed local commands may reach this factory. This is host execution, not a sandbox.
 * The MCP SDK spawns an argument array without a shell and inherits only its small platform environment allowlist.
 * It does not inherit provider/gateway bearer tokens or arbitrary process environment values. */
export async function connectMcpConnectorStdio(
  connection: McpConnectorConnection,
  signal: AbortSignal,
  secrets?: HostSecretReader,
): Promise<Client> {
  if (connection.transport.type !== 'stdio') throw new Error('This connection needs an HTTP MCP client')
  signal.throwIfAborted()
  const env: Record<string, string> = {}
  for (const [name, reference] of Object.entries(connection.transport.envSecretRefs)) {
    // Secret references cannot inject runtime startup hooks or Ramu/provider control credentials.
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name) || RESERVED_ENV.test(name))
      throw new Error('This environment variable is not supported for external MCP servers')
    if (!secrets) throw new Error('Set up a secure host credential store before using environment secrets')
    try {
      env[name] = await secrets.read({
        hostId: connection.hostId,
        connectionId: connection.id,
        serviceAccountId: connection.serviceAccountId,
        reference,
      })
    } catch (error) {
      throw error instanceof CredentialAbsentError
        ? new McpConnectorConnectionError('sign-in-required', undefined, 'CREDENTIAL_UNREADABLE')
        : new McpConnectorConnectionError('service-unavailable', undefined, 'CREDENTIAL_STORE_LOCKED', {
            storeLocked: true,
          })
    }
    signal.throwIfAborted()
  }
  const { command, args, cwd } = connection.transport
  if (!existsSync(cwd))
    throw new McpConnectorConnectionError('service-unavailable', undefined, 'ENOENT', { start: 'no-folder' })
  const transport = new StdioClientTransport({
    command,
    args,
    cwd,
    env: {
      // What a tool starts by name usually sits beside it: `npx` needs the `node` it came with. The person's own PATH,
      // which the service completes at its start, goes first.
      PATH: [process.env.PATH, dirname(command)].filter(Boolean).join(delimiter),
      ...env,
    },
    stderr: 'pipe',
    maxBufferSize: 2 * 1024 * 1024,
  })
  const output = keepOutput(connection.id, Object.values(env))
  const decoder = new StringDecoder('utf8')
  transport.stderr?.on('data', (chunk: Buffer) => output.write(decoder.write(chunk)))
  transport.stderr?.on('end', () => output.end())
  let exitCode: number | null | undefined
  const start = transport.start.bind(transport)
  transport.start = async () => {
    await start()
    // The SDK keeps how the process ended to itself.
    const child = (transport as unknown as { _process?: ChildProcess })._process
    child?.once('exit', (code) => (exitCode = code))
  }
  const stop = transport.close.bind(transport)
  transport.close = async () => {
    const before = transport.pid ? await descendants(transport.pid) : new Map<number, number>()
    await stop()
    await endLeftBehind(before)
  }
  // Advertise no roots, sampling, elicitation or other unimplemented client capabilities.
  const client = new Client({ name: 'ramu-mcp-connector', version: '0.1.0' }, { capabilities: {} })
  try {
    await client.connect(transport, { signal, timeout: 60_000 })
    signal.throwIfAborted()
    return client
  } catch (error) {
    const exited = exitCode
    await client.close().catch(() => {})
    throw startProblem(error, signal, exited)
  }
}

/** Why a command is not a running server, with nothing it wrote. */
function startProblem(error: unknown, signal: AbortSignal, exitCode: number | null | undefined) {
  const failed = (start: 'not-found' | 'exited' | 'no-answer', code?: string, exit?: number) =>
    new McpConnectorConnectionError('service-unavailable', undefined, code, {
      start,
      ...(exit === undefined ? {} : { exitCode: exit }),
    })
  const { code } = error as { code?: unknown }
  if (code === 'ENOENT' || code === 'EACCES' || code === 'ENOEXEC') return failed('not-found', code)
  if (exitCode !== undefined) return failed('exited', `EXIT_${exitCode ?? 'SIGNAL'}`, exitCode ?? undefined)
  const late =
    (signal.aborted && (signal.reason as Error | undefined)?.name === 'TimeoutError') ||
    (error instanceof McpError && error.code === ErrorCode.RequestTimeout)
  if (late) return failed('no-answer')
  if (error instanceof McpError && error.code === ErrorCode.ConnectionClosed) return failed('exited')
  return new McpConnectorConnectionError('not-mcp')
}
