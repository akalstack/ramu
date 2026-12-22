import { expect, it } from 'vitest'
import type { BackgroundTerminalInfo } from '../src/api'
import { backgroundCommands } from '../src/chat/backgroundCommands'
import { runningWork } from '../src/chat/runningWork'
import type { ThreadServer } from '../src/servers'
import type { AgentTask } from '../src/types'

const terminal = (id: string) =>
  ({ id, command: `run ${id}`, state: 'running', startedAt: 1 }) as BackgroundTerminalInfo
const provider = (agentId: string) =>
  ({ agentId, name: `task ${agentId}`, taskType: 'local_bash', status: 'running', startedAt: 2 }) as AgentTask
const server = (port: number, owner: ThreadServer['owner'], pid = port): ThreadServer => ({
  taskId: 't',
  port,
  pid,
  host: '127.0.0.1',
  process: 'node',
  web: true,
  owner,
  orphaned: false,
})
const ids = (work: ReturnType<typeof runningWork>) => [
  ...work.servers.map((row) => row.key),
  ...work.commands.map((command) => command.id),
]

it('shows a server and the command that runs it once, servers first', () => {
  const work = runningWork(
    [server(5173, { kind: 'command', id: 'dev', name: 'run dev' })],
    backgroundCommands([terminal('build'), terminal('dev')], []),
  )
  expect(ids(work)).toEqual(['5173:5173', 'build'])
  expect(work.count).toBe(2)
  expect(work.servers[0]).toMatchObject({ command: { id: 'dev' }, stopsCommand: true })
})

it('stops one of several servers a command runs by itself, and the command when they are one process', () => {
  const owner = { kind: 'command', id: 'dev', name: 'run dev' } as const
  const commands = backgroundCommands([terminal('dev')], [])
  const apart = runningWork([server(3000, owner), server(4000, owner)], commands)
  expect(apart.count).toBe(2)
  expect(apart.servers.map((row) => row.stopsCommand)).toEqual([false, false])
  const together = runningWork([server(3000, owner, 7), server(4000, owner, 7)], commands)
  expect(together.servers.map((row) => row.stopsCommand)).toEqual([true, true])
})

it('keeps a command no server can be matched to in its own row', () => {
  // The provider runs this one itself, so its server names only the agent; an ended command leaves its server behind.
  const work = runningWork(
    [
      server(3000, { kind: 'agent', id: 'a', name: 'Claude' }),
      server(4000, { kind: 'command', id: 'gone', name: 'run gone' }),
    ],
    backgroundCommands([], [provider('p')]),
  )
  expect(ids(work)).toEqual(['3000:3000', '4000:4000', 'p'])
  expect(work.servers.every((row) => !row.command && !row.stopsCommand)).toBe(true)
  expect(runningWork([], []).count).toBe(0)
})
