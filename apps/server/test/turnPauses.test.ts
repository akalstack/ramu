import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { turnPauses } from '@ramu/shared/chat/turnPauses'
import {
  DEFAULT_AGENT_SETTINGS,
  type AgentEvent,
  type AgentSessionState,
  type AgentTask,
  type ThreadHold,
} from '@ramu/shared/types'
import { AgentService } from '../src/agent'
import { openDb, type Db } from '../src/db'
import { fakeQuery } from '../src/providers/fakeAgent'

const START = 1_800_000_000_000
const MINUTE = 60_000

let db: Db
let tmp: string
let svc: AgentService
let id: string

type Inside = {
  parts: { recorder: { record(id: string, event: AgentEvent): void; setState(id: string, s: AgentSessionState): void } }
  updateTask(id: string, agentId: string, patch: Partial<AgentTask>): void
}
const inside = () => svc as unknown as Inside
const record = (event: AgentEvent) => inside().parts.recorder.record(id, event)
const state = (next: AgentSessionState) => inside().parts.recorder.setState(id, next)
const at = (minutes: number) => vi.setSystemTime(START + minutes * MINUTE)
const call = (toolUseId: string, name = 'Bash') =>
  record({ kind: 'tool-use', toolUseId, name, input: {} } as unknown as AgentEvent)
const done = (toolUseId: string) =>
  record({ kind: 'tool-result', toolUseId, isError: false, summary: '' } as AgentEvent)
const ask = (requestId: string, responseMode: 'ramu' | 'message' = 'ramu') =>
  record({ kind: 'question', requestId, questions: [], responseMode })
const answer = (requestId: string) => record({ kind: 'request-resolved', requestId, outcome: 'answered' })
/** Each wait on the record, in minutes since the turn began. */
const waits = () =>
  turnPauses(svc.events(id)).map(({ why, from, to }) => [
    why,
    (from - START) / MINUTE,
    to === undefined ? null : (to - START) / MINUTE,
  ])
const paused = () => svc.turnPaused(id, START)

beforeEach(async () => {
  db = openDb(':memory:')
  tmp = mkdtempSync(join(tmpdir(), 'ramu-turn-pauses-'))
  db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0);
           INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'T', 'current', 'idle', 0);`)
  svc = new AgentService(db, () => {}, fakeQuery)
  const cwd = realpathSync(tmp)
  id = svc.start('t', { cwd, additionalDirs: [], covers: [cwd] }, 'hello', DEFAULT_AGENT_SETTINGS).id
  await vi.waitFor(() => expect(svc.get(id).state).toBe('idle'), 5000)
  vi.useFakeTimers({ toFake: ['Date'], now: START })
  state('running')
})
afterEach(async () => {
  vi.useRealTimers()
  svc.stopAll()
  // What a state change sets off runs before its database closes.
  await new Promise((resolve) => setTimeout(resolve, 50))
  db.close()
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

it('stops the clock while a blocking question waits, and counts on from there', () => {
  call('ask', 'mcp__ramu__ask_user')
  at(5)
  ask('q')
  state('needs-input')
  expect(waits()).toEqual([['person', 5, null]])
  expect(paused()).toEqual({ ms: 0, since: START + 5 * MINUTE, why: 'person' })
  at(65)
  answer('q')
  state('running')
  done('ask')
  expect(waits()).toEqual([['person', 5, 65]])
  expect(paused()).toEqual({ ms: 60 * MINUTE })
})

it('counts two waits at once as one', () => {
  call('one')
  call('two')
  at(2)
  record({ kind: 'permission-request', requestId: 'a', toolUseId: 'one', toolName: 'Bash', title: '', detail: '' })
  state('needs-input')
  at(4)
  record({ kind: 'permission-request', requestId: 'b', toolUseId: 'two', toolName: 'Bash', title: '', detail: '' })
  at(10)
  // The first one runs once it is allowed, so the turn moves again until only the second is left.
  answer('a')
  expect(waits()).toEqual([['person', 2, 10]])
  at(11)
  done('one')
  at(12)
  answer('b')
  state('running')
  expect(waits()).toEqual([
    ['person', 2, 10],
    ['person', 11, 12],
  ])
})

it('keeps counting while a sub-agent runs, and stops when it ends', () => {
  inside().updateTask(id, 'helper', { name: 'Look', status: 'running' })
  call('ask', 'mcp__ramu__ask_user')
  at(1)
  ask('q')
  state('needs-input')
  expect(waits()).toEqual([])
  at(9)
  inside().updateTask(id, 'helper', { status: 'completed' })
  expect(waits()).toEqual([['person', 9, null]])
})

it('counts on while a call begun before the question runs, not one sent along with it', () => {
  call('tests')
  call('ask', 'mcp__ramu__ask_user')
  call('behind')
  at(1)
  ask('q')
  state('needs-input')
  expect(waits()).toEqual([])
  at(3)
  done('tests')
  expect(waits()).toEqual([['person', 3, null]])
})

it('leaves a question the agent does not wait for out of it, until it waits', () => {
  ask('q', 'message')
  at(5)
  call('work')
  expect(waits()).toEqual([])
  done('work')
  call('status', 'mcp__ramu__question_status')
  record({ kind: 'question-state', requestId: 'q', waiting: true })
  state('needs-input')
  expect(waits()).toEqual([['person', 5, null]])
})

it('keeps a wait open over a restart, until the turn is carried on', () => {
  call('ask', 'mcp__ramu__ask_user')
  at(3)
  ask('q')
  state('needs-input')
  svc = new AgentService(db, () => {}, fakeQuery)
  db.prepare("UPDATE agent_sessions SET state = 'restored' WHERE id = ?").run(id)
  at(30)
  record({ kind: 'request-resolved', requestId: 'q', outcome: 'cancelled' })
  expect(waits()).toEqual([['person', 3, null]])
  at(33)
  state('running')
  expect(waits()).toEqual([['person', 3, 33]])
})

it('stops while the one call it stands on waits for room, and not while another runs', async () => {
  let hold: ThreadHold | null = null
  svc.threadHold = () => hold
  const queued = (toolUseId: string): ThreadHold => ({
    kind: 'command',
    commands: [{ id: 'c', command: 'pnpm test', ahead: 1, toolUseId }],
    running: 1,
    limit: 1,
  })
  const moved = async () => {
    svc.holdsChanged()
    await Promise.resolve()
  }
  call('build')
  at(1)
  hold = queued('build')
  await moved()
  expect(waits()).toEqual([['room', 1, null]])
  at(4)
  hold = null
  await moved()
  expect(waits()).toEqual([['room', 1, 4]])
  call('tests')
  hold = queued('tests')
  await moved()
  expect(waits()).toHaveLength(1)
})
