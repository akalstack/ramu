import { expect, it } from 'vitest'
import { heavyCommand } from '@ramu/shared/heavyCommands'
import { commandGate, whenRoom } from '../src/agent/commandGate'
import { CommandQueue } from '../src/background/commandQueue'
import { crowdedRoom } from './testRoom'

const tick = () => new Promise((done) => setTimeout(done, 0))

function gateFor(queue: CommandQueue, sessionId: string, project: string[] = []) {
  return commandGate(queue, { taskId: `task-${sessionId}`, sessionId }, (command) => heavyCommand(command, { project }))
}

it('lets a light command through at once, without taking room', () => {
  const queue = new CommandQueue(crowdedRoom())
  const ran: string[] = []
  whenRoom(gateFor(queue, 'a'), 'git status', 'call-1', () => ran.push('git status'))
  whenRoom(gateFor(queue, 'a'), undefined, undefined, () => ran.push('no command'))
  whenRoom(undefined, 'pnpm install', undefined, () => ran.push('no gate'))
  expect(ran).toEqual(['git status', 'no command', 'no gate'])
  expect(queue.runningCount()).toBe(0)
})

it('holds a second provider’s heavy command until the first one’s call ends', async () => {
  const queue = new CommandQueue(crowdedRoom())
  const [codex, openCode] = [gateFor(queue, 'codex'), gateFor(queue, 'opencode')]
  const ran: string[] = []
  whenRoom(codex, 'pnpm build', 'call-1', () => ran.push('codex'))
  whenRoom(openCode, 'cd app && pnpm test', undefined, () => ran.push('opencode'))
  await tick()
  expect(ran).toEqual(['codex'])
  expect(queue.holdOf('task-opencode')).toMatchObject({ kind: 'command' })
  // Another call of the first session ending frees nothing; its own does.
  codex.ended('call-other')
  await tick()
  expect(ran).toEqual(['codex'])
  codex.ended('call-1')
  await tick()
  expect(ran).toEqual(['codex', 'opencode'])
  // A command that named no call keeps its room until its turn ends.
  expect(queue.runningCount()).toBe(1)
  queue.turnEnded('opencode', () => false)
  expect(queue.runningCount()).toBe(0)
})

it('never runs a command whose session stopped while it waited, and counts the project’s own heavy commands', async () => {
  const queue = new CommandQueue(crowdedRoom())
  const ran: string[] = []
  whenRoom(gateFor(queue, 'first', ['./scripts/e2e.sh']), './scripts/e2e.sh', 'call-1', () => ran.push('first'))
  whenRoom(gateFor(queue, 'second'), 'cargo build', 'call-2', () => ran.push('second'))
  await tick()
  expect(ran).toEqual(['first'])
  queue.leave('second')
  queue.turnEnded('first', () => false)
  await tick()
  expect(ran).toEqual(['first'])
  expect(queue.runningCount()).toBe(0)
})

it('lets Start now push a waiting provider command through', async () => {
  const queue = new CommandQueue(crowdedRoom())
  const ran: string[] = []
  whenRoom(gateFor(queue, 'first'), 'pnpm install', 'call-1', () => ran.push('first'))
  whenRoom(gateFor(queue, 'second'), 'pnpm install', 'call-2', () => ran.push('second'))
  await tick()
  expect(queue.startNow('task-second')).toBe(true)
  await tick()
  expect(ran).toEqual(['first', 'second'])
})

it('makes whole-project typechecks take turns, while one package’s or one file’s check runs at once', async () => {
  const queue = new CommandQueue(crowdedRoom())
  const ran: string[] = []
  const gates = new Map<string, ReturnType<typeof gateFor>>()
  const run = (session: string, command: string) => {
    gates.set(session, gateFor(queue, session))
    whenRoom(gates.get(session), command, `call-${session}`, () => ran.push(command))
  }
  run('a', 'pnpm typecheck')
  run('b', 'cargo check --workspace')
  run('c', 'mypy .')
  run('d', 'pnpm --filter @ramu/web typecheck')
  run('e', 'mypy src/app.py')
  await tick()
  expect(ran).toEqual(['pnpm --filter @ramu/web typecheck', 'mypy src/app.py', 'pnpm typecheck'])
  expect(queue.holdOf('task-b')).toMatchObject({ kind: 'command' })
  gates.get('a')!.ended('call-a')
  await tick()
  expect(ran.at(-1)).toBe('cargo check --workspace')
  expect(queue.holdOf('task-c')).toMatchObject({ kind: 'command' })
})
