import { expect, it } from 'vitest'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import {
  allowedConnections,
  chooseDuplicate,
  duplicateConnectionIds,
  hiddenConnections,
} from '../src/connectors/mcp/duplicates'
import { buildSetupSnapshot } from '../src/agent/effectiveSetup'

const remote = (id: string, url: string): Pick<McpConnectorConnection, 'id' | 'transport'> => ({
  id,
  transport: { type: 'http', url, headerSecretRefs: {} },
})

it('finds only managed servers the agent already loads, whatever the trailing slash or command path', () => {
  const connections = [
    remote('a', 'https://docs.example/mcp'),
    remote('b', 'https://other.example/mcp'),
    {
      id: 'c',
      transport: {
        type: 'stdio' as const,
        command: '/usr/local/bin/npx',
        args: ['-y', 'x'],
        cwd: '/',
        envSecretRefs: {},
      },
    },
  ]
  const native = [
    { transport: { type: 'http' as const, url: 'https://docs.example/mcp/' } },
    { transport: { type: 'stdio' as const, command: 'npx', args: ['-y', 'x'] } },
    { transport: { type: 'stdio' as const, command: 'npx', args: ['-y', 'y'] } },
  ]
  expect([...duplicateConnectionIds(connections, native)]).toEqual(['a', 'c'])
})

it('gives a session one copy unless the chat chose both, and leaves servers from before that rule alone', () => {
  const twice = new Set(['a', 'old'])
  expect(hiddenConnections({}, 's1', twice, ['old'])).toEqual(['a'])
  let choices = chooseDuplicate({}, 's1', 'a', 'both')
  expect(hiddenConnections(choices, 's1', twice, ['old'])).toEqual([])
  expect(hiddenConnections(choices, 's2', twice, ['old'])).toEqual(['a'])
  choices = chooseDuplicate(choices, 's1', 'old', 'native')
  expect(hiddenConnections(choices, 's1', twice, ['old'])).toEqual(['old'])
  choices = chooseDuplicate(choices, 's1', 'a', 'native')
  expect(hiddenConnections(choices, 's1', twice, ['old']).sort()).toEqual(['a', 'old'])
  expect(allowedConnections(['a'], [{ id: 'a' }, { id: 'b' }])).toEqual(['b'])
  expect(allowedConnections([], [{ id: 'a' }])).toBeUndefined()
})

it('tells a thread about a duplicate and what it chose, without hiding the item', () => {
  const input = {
    sessionId: 's',
    provider: 'codex' as const,
    accountId: 'x',
    projectId: 'p',
    startedAt: 0,
    rules: [],
    addedServers: [],
    sharedSkills: [],
    connections: [{ connectionId: 'a', name: 'Docs', status: 'ready' as const }],
    duplicates: new Set(['a']),
    now: 1,
  }
  const both = buildSetupSnapshot(input).items[0]!
  expect(both).toMatchObject({ state: 'configured', duplicate: { connectionId: 'a', use: 'both' } })
  const native = buildSetupSnapshot({ ...input, hidden: ['a'] }).items[0]!
  expect(native).toMatchObject({ state: 'omitted', duplicate: { use: 'native' } })
})
