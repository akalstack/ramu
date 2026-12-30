import { expect, it } from 'vitest'
import type { McpConnectorManagement } from '../src/mcp'
import { indonesian } from '../src/locales/id'
import {
  mcpProblemView,
  mcpServerHost,
  movedMcpServer,
  type McpConnectionProblem,
  type McpProblemKind,
} from '../src/mcpProblem'

type Entry = McpConnectorManagement['connections'][number]
const entry = (change: Partial<Entry> = {}, refs: Record<string, string> = {}): Entry => ({
  connection: {
    id: 'c',
    hostId: 'h',
    revision: '1',
    name: 'Atlassian',
    serviceAccountId: 'default',
    enabled: true,
    scope: { projectIds: [], hostWide: true },
    providers: ['codex'],
    transport: { type: 'http', url: 'https://mcp.tracker.example/v2/mcp', headerSecretRefs: refs },
  },
  status: 'failed',
  checkedAt: 1,
  ...change,
})
const fill = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key]))
const jira = { id: 'connector', name: 'jira' }
const KINDS: McpProblemKind[] = [
  'sign-in-required',
  'insufficient-permission',
  'service-unavailable',
  'no-network',
  'private-address',
  'certificate',
  'wrong-address',
  'not-mcp',
]
const viewOf = (kind: McpProblemKind, change: Partial<Entry> = {}, refs?: Record<string, string>) =>
  mcpProblemView(
    entry({ status: kind === 'sign-in-required' ? kind : 'failed', problem: { kind }, ...change }, refs),
    fill,
  )!

it('gives every kind one sentence and an action, and offers Edit only for a server the person added', () => {
  const actions = (change: Partial<Entry>) => KINDS.map((kind) => viewOf(kind, change).action)
  expect(actions({})).toEqual(['sign-in', 'sign-in', 'try-again', 'try-again', 'edit', 'try-again', 'edit', 'edit'])
  expect(actions({ connector: jira })).not.toContain('edit')
  // The address is only the person's to fix where they typed it.
  expect(viewOf('not-mcp').state).toBe('Wrong address')
  expect(viewOf('not-mcp', { connector: jira }).state).toBe('Cannot be reached')
})

it('names a connector’s server as the person knows it', () => {
  expect(viewOf('sign-in-required', { connector: jira }, { 'mcp-oauth': 'r' }).text).toBe(
    'Your sign-in to Jira has ended. Sign in again.',
  )
  expect(viewOf('sign-in-required', { connector: jira }).text).toBe('Jira asks you to sign in with your account.')
  expect(
    viewOf('sign-in-required', {
      connector: jira,
      problem: { kind: 'sign-in-required', signIn: 'declined' },
    }).text,
  ).toBe('Jira declined the sign-in. Start it again.')
})

it('asks for a new key where a key is used, since such a server has no sign-in page', () => {
  expect(viewOf('sign-in-required', {}, { Authorization: 'r' })).toMatchObject({
    action: 'edit',
    text: 'The saved key for Atlassian does not work. Enter a new one.',
  })
  expect(viewOf('sign-in-required', { connector: jira }, { Authorization: 'r' }).action).toBe('connector')
})

it('shows an older host’s own words, and nothing for a server that works or is off', () => {
  const old = 'Check the server URL, service sign-in and host network policy.'
  expect(mcpProblemView(entry({ reason: old }), fill)).toMatchObject({ text: old, action: 'try-again' })
  expect(mcpProblemView(entry({ status: 'sign-in-required' }), fill)?.action).toBe('sign-in')
  expect(mcpProblemView(entry({ status: 'connected' }), fill)).toBeNull()
  const off = entry({ problem: { kind: 'no-network' } })
  off.connection.enabled = false
  expect(mcpProblemView(off, fill)).toBeNull()
})

const DETAILS: McpConnectionProblem[] = [
  { kind: 'service-unavailable', storeLocked: true },
  { kind: 'insufficient-permission', moreAccess: true },
  { kind: 'service-unavailable', statusCode: 429 },
  { kind: 'service-unavailable', statusCode: 429, retryAfter: 30 },
  { kind: 'wrong-address', oldTransport: true },
  { kind: 'wrong-address', movedTo: 'https://new.example/mcp' },
  { kind: 'service-unavailable' },
  { kind: 'not-mcp' },
  { kind: 'not-mcp', start: 'not-found' },
  { kind: 'not-mcp', start: 'no-folder' },
  { kind: 'not-mcp', start: 'exited' },
  { kind: 'not-mcp', start: 'exited', exitCode: 3 },
  { kind: 'service-unavailable', start: 'no-answer' },
  { kind: 'service-unavailable', start: 'stopped' },
]
const command = (problem: McpConnectionProblem) => {
  const local = entry({ problem })
  local.connection.transport = { type: 'stdio', command: '/bin/tool', args: [], cwd: '/tmp', envSecretRefs: {} }
  return local
}

it('says why a local command is not running, and never asks for an address', () => {
  expect(mcpProblemView(command({ kind: 'not-mcp', start: 'exited', exitCode: 3 }), fill)?.text).toBe(
    'The command of Atlassian ended with code 3 before it was ready.',
  )
  for (const problem of DETAILS.filter((item) => item.start || item.kind === 'not-mcp'))
    expect(mcpProblemView(command(problem), fill)?.text).not.toMatch(/address/)
})

it('keeps a locked store and a busy service apart from a sign-in that ended', () => {
  const action = (problem: McpConnectionProblem) =>
    mcpProblemView(entry({ problem }, { 'mcp-oauth': 'r' }), fill)?.action
  expect(action({ kind: 'service-unavailable', storeLocked: true })).toBe('try-again')
  expect(action({ kind: 'service-unavailable', statusCode: 429, retryAfter: 30 })).toBe('try-again')
  expect(action({ kind: 'insufficient-permission', moreAccess: true })).toBe('sign-in')
})

it('takes over a new address only for a server the person added, and leaves the private network behind', () => {
  const moved = entry({ problem: { kind: 'wrong-address', movedTo: 'https://new.example/mcp' } })
  const at = moved.connection.transport
  if (at.type === 'http') at.allowPrivateNetwork = true
  expect(mcpProblemView(moved, fill)).toMatchObject({
    action: 'use-address',
    text: expect.stringContaining('https://new.example/mcp'),
  })
  expect(movedMcpServer(moved)?.transport).toEqual({
    type: 'http',
    url: 'https://new.example/mcp',
    headerSecretRefs: {},
  })
  moved.problem!.movedTo = 'https://mcp.tracker.example/v3'
  expect(movedMcpServer(moved)?.transport).toMatchObject({ allowPrivateNetwork: true })
  expect(mcpProblemView({ ...moved, connector: jira }, fill)?.action).toBe('try-again')
  expect(movedMcpServer(entry())).toBeNull()
})

it('has an Indonesian text for each sentence and state', () => {
  const missing: string[] = []
  const note = (text: string) => {
    if (!(text in indonesian)) missing.push(text)
    return text
  }
  for (const kind of KINDS)
    for (const change of [{}, { connector: jira }])
      for (const refs of [{}, { 'mcp-oauth': 'r' }, { Authorization: 'r' }] as Record<string, string>[])
        mcpProblemView(
          entry({ status: kind === 'sign-in-required' ? kind : 'failed', problem: { kind }, ...change }, refs),
          note,
        )
  for (const problem of DETAILS)
    for (const change of [{}, { connector: jira }]) {
      mcpProblemView(entry({ problem, ...change }), note)
      mcpProblemView(command(problem), note)
    }
  expect(missing).toEqual([])
})

it('shortens an address to its host', () => {
  expect(mcpServerHost(entry().connection)).toBe('mcp.tracker.example')
})

it('says a server without a sign-in asks for one for a single tool, and not that yours lacks access', () => {
  const lacks: Partial<Entry> = {
    status: 'insufficient-permission',
    problem: { kind: 'insufficient-permission', moreAccess: true },
  }
  expect(viewOf('insufficient-permission', lacks)).toMatchObject({ state: 'A tool needs sign-in', action: 'sign-in' })
  expect(viewOf('insufficient-permission', lacks, { 'mcp-oauth': 'r' }).state).toBe('Needs more access')
})
