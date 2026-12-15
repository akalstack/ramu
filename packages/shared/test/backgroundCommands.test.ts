import { expect, it } from 'vitest'
import {
  appendTerminal,
  backgroundCommands,
  commandAwaited,
  commandState,
  terminalLog,
} from '../src/chat/backgroundCommands'
import type { BackgroundTerminalInfo } from '../src/api'
import type { AgentTask } from '../src/types'

const terminal = (id: string, more: Partial<BackgroundTerminalInfo> = {}) =>
  ({ id, command: `run ${id}`, state: 'running', startedAt: 1, ...more }) as BackgroundTerminalInfo
const task = (agentId: string, more: Partial<AgentTask> = {}) =>
  ({ agentId, name: `task ${agentId}`, taskType: 'local_bash', status: 'running', ...more }) as AgentTask
const only = (command: BackgroundTerminalInfo | AgentTask) =>
  ('agentId' in command ? backgroundCommands([], [command]) : backgroundCommands([command], []))[0]!

it('lists both kinds together by when they started, in an order that holds still', () => {
  const list = backgroundCommands(
    [terminal('late', { startedAt: 30 }), terminal('b', { startedAt: 10 })],
    [task('middle', { startedAt: 20 }), task('unknown'), task('a', { startedAt: 10 })],
  )
  expect(list.map((command) => command.id)).toEqual(['a', 'b', 'middle', 'late', 'unknown'])
  expect(list.map((command) => command.name)[1]).toBe('run b')
})

it('says what matters about a command, never which program runs it', () => {
  expect(commandState(only(terminal('t')))).toEqual(['Keeps running'])
  expect(commandState(only(task('p')))).toEqual(['Running'])
  for (const waited of [only(terminal('t', { agentWaiting: true })), only(task('p', { awaited: true }))]) {
    expect(commandState(waited)).toEqual(['Agent is waiting'])
    expect(commandAwaited(waited)).toBe(true)
  }
  expect(commandState(only(terminal('t', { state: 'stopping', stoppedBy: 'user', agentWaiting: true })))).toEqual([
    'Stopping',
    'Stop requested by you',
  ])
  expect(commandState(only(terminal('t', { state: 'exited', startedBy: 'helper', stoppedBy: 'agent' })))).toEqual([
    'Stopped',
    'Started by a sub-agent',
    'Stop requested by agent',
  ])
  expect(commandState(only(task('p', { status: 'stopped', awaited: true })))).toEqual(['Stopped'])
  expect(commandState(only(terminal('t', { state: 'failed' })))).toEqual(['Failed'])
})

it('reads a terminal as a person saw it: no codes, and a redrawn line once', () => {
  expect(terminalLog('\u001b[32mready\u001b[0m in 3 s\r\n10%\r50%\r100%\r\nhttp://localhost:5173/\r\n\r\n')).toBe(
    'ready in 3 s\n100%\nhttp://localhost:5173/',
  )
  expect(terminalLog('')).toBe('')
})

it('reads a running command on from what is held, and starts again where the host cannot carry on from it', () => {
  const first = appendTerminal(undefined, { output: 'abc', cursor: 3 })
  expect(appendTerminal(first, { output: 'de', cursor: 5 })).toEqual({ output: 'abcde', cursor: 5 })
  expect(appendTerminal(first, { output: '', cursor: 3 })).toEqual(first)
  expect(appendTerminal(first, { output: 'xyz', cursor: 90 })).toEqual({ output: 'xyz', cursor: 90 })
  expect(appendTerminal(undefined, { output: 'x'.repeat(300_000), cursor: 300_000 }).output).toHaveLength(256_000)
})

it('says a command that was asked to stop was stopped, not that it completed', () => {
  const state = (more: Partial<BackgroundTerminalInfo>) => commandState(only(terminal('a', more)))
  expect(state({ state: 'exited' })).toEqual(['Completed'])
  expect(state({ state: 'exited', stoppedBy: 'user' })).toEqual(['Stopped', 'Stop requested by you'])
})

it('shows a command run from the scratchpad by its place there, not the long host path', () => {
  const scratchpad = '/home/me/.ramu/scratch/t1'
  const command = only(terminal('s', { command: `node ${scratchpad}/merge.mjs --dry`, scratchpad }))
  expect(command.name).toBe('node scratchpad/merge.mjs --dry')
  expect(commandState(command)).toEqual(['Keeps running', 'Runs from the scratchpad'])
  expect(only(terminal('plain')).name).toBe('run plain')
})
